package org.umed2.dictengine.engine

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.max

/**
 * Native Kotlin offline dictionary indexing and search engine.
 * Reads bundled WHO Unified Medical Dictionary shards (assets/public/umd/<shard>.json)
 * and General English shards (assets/public/general-dict/<shard>.json) directly in ART,
 * caching normalized shards lazily for fast English and Arabic search.
 */
class NativeOfflineDictionaryEngine(private val context: Context) {

    data class IndexedRow(
        val en: String,
        val ar: String,
        val enLower: String,
        val arNorm: String
    )

    private data class ScoredEntry(
        val score: Int,
        val term: String,
        val translation: String,
        val source: String,
        val vocabCategory: String
    )

    private val umdShardCache = ConcurrentHashMap<String, List<IndexedRow>>()
    private val generalShardCache = ConcurrentHashMap<String, List<IndexedRow>>()

    private fun shardKeyForWord(word: String): String {
        val clean = word.trim().lowercase(Locale.ROOT)
        if (clean.isEmpty()) return "other"
        val first = clean[0]
        return if (first in 'a'..'z') first.toString() else "other"
    }

    private fun loadShardFromAssets(assetPath: String): List<IndexedRow> {
        return try {
            val jsonText = context.assets.open(assetPath).use { input ->
                BufferedReader(InputStreamReader(input, StandardCharsets.UTF_8)).readText()
            }
            val arr = JSONArray(jsonText)
            val rows = ArrayList<IndexedRow>(arr.length())
            for (i in 0 until arr.length()) {
                val tuple = arr.optJSONArray(i) ?: continue
                if (tuple.length() < 2) continue
                val en = tuple.optString(0, "")
                val ar = tuple.optString(1, "")
                if (en.isEmpty()) continue
                rows.add(
                    IndexedRow(
                        en = en,
                        ar = ar,
                        enLower = en.lowercase(Locale.ROOT),
                        arNorm = TermIdentityEngine.normalizeArabicForSearch(ar)
                    )
                )
            }
            rows
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun getUmdShard(key: String): List<IndexedRow> {
        return umdShardCache.computeIfAbsent(key) {
            loadShardFromAssets("public/umd/$key.json")
        }
    }

    private fun getGeneralShard(key: String): List<IndexedRow> {
        if (key == "other") return emptyList()
        return generalShardCache.computeIfAbsent(key) {
            loadShardFromAssets("public/general-dict/$key.json")
        }
    }

    fun searchOfflineDictionariesJson(
        rawQuery: String?,
        scope: String?,
        limit: Int
    ): String {
        val q = rawQuery?.trim() ?: ""
        if (q.length < 2) return "[]"
        val safeLimit = limit.coerceIn(1, 200)
        val normalizedScope = when (scope?.trim()) {
            "Medical" -> "Medical"
            "General" -> "General"
            else -> "all"
        }

        val qLower = q.lowercase(Locale.ROOT)
        val isLatin = qLower[0] in 'a'..'z'
        val scored = ArrayList<ScoredEntry>(safeLimit * 2)

        if (isLatin) {
            val shardKey = shardKeyForWord(qLower)
            if (normalizedScope != "General") {
                val umdRows = getUmdShard(shardKey)
                for (row in umdRows) {
                    val s = TermIdentityEngine.scoreEnglishMatch(row.enLower, qLower)
                    if (s > 0) {
                        scored.add(ScoredEntry(s + 5, row.en, row.ar, "who_umd", "Medical"))
                    }
                }
            }
            if (normalizedScope != "Medical") {
                val genRows = getGeneralShard(shardKey)
                for (row in genRows) {
                    val s = TermIdentityEngine.scoreEnglishMatch(row.enLower, qLower)
                    if (s > 0) {
                        scored.add(ScoredEntry(s, row.en, row.ar, "general_pack", "General"))
                    }
                }
            }
        } else {
            val qNorm = TermIdentityEngine.normalizeArabicForSearch(q)
            if (qNorm.length < 2) return "[]"
            val maxCandidates = max(safeLimit * 4, 80)
            for (ch in 'a'..'z') {
                val k = ch.toString()
                if (normalizedScope != "General") {
                    val umdRows = getUmdShard(k)
                    for (row in umdRows) {
                        if (!row.arNorm.contains(qNorm)) continue
                        val s = TermIdentityEngine.scoreArabicMatch(row.arNorm, qNorm)
                        if (s > 0) {
                            scored.add(ScoredEntry(s + 5, row.en, row.ar, "who_umd", "Medical"))
                        }
                    }
                }
                if (normalizedScope != "Medical") {
                    val genRows = getGeneralShard(k)
                    for (row in genRows) {
                        if (!row.arNorm.contains(qNorm)) continue
                        val s = TermIdentityEngine.scoreArabicMatch(row.arNorm, qNorm)
                        if (s > 0) {
                            scored.add(ScoredEntry(s, row.en, row.ar, "general_pack", "General"))
                        }
                    }
                }
                if (scored.size >= maxCandidates) break
            }
        }

        scored.sortWith(
            compareByDescending<ScoredEntry> { it.score }
                .thenBy { it.term.length }
        )

        val seen = HashSet<String>(safeLimit * 2)
        val out = JSONArray()
        for (item in scored) {
            val key = item.term.lowercase(Locale.ROOT)
            if (!seen.add(key)) continue
            out.put(
                JSONObject().apply {
                    put("term", item.term)
                    put("translation", item.translation)
                    put("source", item.source)
                    put("vocabCategory", item.vocabCategory)
                }
            )
            if (out.length() >= safeLimit) break
        }
        return out.toString()
    }

    fun getStatsJson(): String {
        val umdLoadedCount = umdShardCache.values.sumOf { it.size }
        val generalLoadedCount = generalShardCache.values.sumOf { it.size }
        return JSONObject().apply {
            put("engine", "kotlin_native_offline_dictionary")
            put("umdShardsCached", umdShardCache.size)
            put("generalShardsCached", generalShardCache.size)
            put("umdEntriesCached", umdLoadedCount)
            put("generalEntriesCached", generalLoadedCount)
        }.toString()
    }
}
