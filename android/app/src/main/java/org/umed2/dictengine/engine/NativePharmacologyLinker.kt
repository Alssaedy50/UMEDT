package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Native Kotlin Bidirectional Pharmacology Linker (Topics <-> Drug Library).
 * 1:1 parity with src/services/pharmacologyLinkService.ts.
 */
object NativePharmacologyLinker {

    private val NON_TOKEN_REGEX = Regex("[^a-z0-9\\u0600-\\u06FF]+")
    private val MULTI_SPACE_REGEX = Regex("\\s+")

    fun normalizeToken(value: String?): String {
        if (value.isNullOrBlank()) return ""
        return value
            .trim()
            .lowercase(Locale.ROOT)
            .replace(NON_TOKEN_REGEX, " ")
            .replace(MULTI_SPACE_REGEX, " ")
            .trim()
    }

    fun hasWholePhraseMatch(haystack: String, needle: String?): Boolean {
        val norm = normalizeToken(needle)
        if (norm.length < 4) return false
        return haystack.contains(" $norm ")
    }

    private fun buildTopicSearchHaystack(topic: JSONObject): String {
        val parts = ArrayList<String>()
        parts.add(topic.optString("title", ""))
        parts.add(topic.optString("titleEn", ""))
        parts.add(topic.optString("titleAr", ""))
        parts.add(topic.optString("subtitle", ""))
        val sections = topic.optJSONArray("sections")
        if (sections != null) {
            for (i in 0 until sections.length()) {
                val sec = sections.optJSONObject(i) ?: continue
                parts.add(sec.optString("heading", ""))
                parts.add(sec.optString("headingEn", ""))
                parts.add(sec.optString("headingAr", ""))
            }
        }
        return " ${normalizeToken(parts.joinToString(" "))} "
    }

    /**
     * Symmetrizes bidirectional links so if either a drug references a topic
     * or a topic references a drug, both sides remain consistent.
     */
    fun reconcileBidirectionalDrugTopicLinksJson(drugsJson: String?, topicsJson: String?): String {
        val res = JSONObject()
        try {
            val drugsArr = if (drugsJson.isNullOrBlank()) JSONArray() else JSONArray(drugsJson)
            val topicsArr = if (topicsJson.isNullOrBlank()) JSONArray() else JSONArray(topicsJson)

            val validDrugIds = HashSet<String>()
            val validTopicIds = HashSet<String>()
            val drugToTopics = LinkedHashMap<String, LinkedHashSet<String>>()
            val topicToDrugs = LinkedHashMap<String, LinkedHashSet<String>>()

            for (i in 0 until drugsArr.length()) {
                val d = drugsArr.optJSONObject(i) ?: continue
                val id = d.optString("id", "")
                if (id.isEmpty()) continue
                validDrugIds.add(id)
                val set = LinkedHashSet<String>()
                val rel = d.optJSONArray("relatedTopicIds")
                if (rel != null) {
                    for (j in 0 until rel.length()) {
                        val tid = rel.optString(j, "")
                        if (tid.isNotEmpty()) set.add(tid)
                    }
                }
                drugToTopics[id] = set
            }

            for (i in 0 until topicsArr.length()) {
                val t = topicsArr.optJSONObject(i) ?: continue
                val id = t.optString("id", "")
                if (id.isEmpty()) continue
                validTopicIds.add(id)
                val set = LinkedHashSet<String>()
                val rel = t.optJSONArray("relatedDrugIds")
                if (rel != null) {
                    for (j in 0 until rel.length()) {
                        val did = rel.optString(j, "")
                        if (did.isNotEmpty()) set.add(did)
                    }
                }
                topicToDrugs[id] = set
            }

            var changed = false
            for ((did, tids) in drugToTopics) {
                for (tid in tids) {
                    if (validTopicIds.contains(tid)) {
                        val targetSet = topicToDrugs.getOrPut(tid) { LinkedHashSet() }
                        if (targetSet.add(did)) changed = true
                    }
                }
            }
            for ((tid, dids) in topicToDrugs) {
                for (did in dids) {
                    if (validDrugIds.contains(did)) {
                        val targetSet = drugToTopics.getOrPut(did) { LinkedHashSet() }
                        if (targetSet.add(tid)) changed = true
                    }
                }
            }

            for (i in 0 until drugsArr.length()) {
                val d = drugsArr.optJSONObject(i) ?: continue
                val id = d.optString("id", "")
                val synced = drugToTopics[id] ?: continue
                d.put("relatedTopicIds", JSONArray(synced.toList()))
            }
            for (i in 0 until topicsArr.length()) {
                val t = topicsArr.optJSONObject(i) ?: continue
                val id = t.optString("id", "")
                val synced = topicToDrugs[id] ?: continue
                t.put("relatedDrugIds", JSONArray(synced.toList()))
            }

            res.put("ok", true)
            res.put("changed", changed)
            res.put("drugs", drugsArr)
            res.put("topics", topicsArr)
        } catch (e: Exception) {
            res.put("ok", false)
            res.put("changed", false)
            res.put("error", e.message ?: "Pharmacology reconciliation error")
        }
        return res.toString()
    }

    fun resolveSuggestedTopicIdsForDrugJson(drugJson: String?, topicsJson: String?): String {
        if (drugJson.isNullOrBlank() || topicsJson.isNullOrBlank()) return "[]"
        return try {
            val drug = JSONObject(drugJson)
            val topics = JSONArray(topicsJson)
            val drugId = drug.optString("id", "")
            val explicitIds = HashSet<String>()
            drug.optJSONArray("relatedTopicIds")?.let { arr ->
                for (i in 0 until arr.length()) explicitIds.add(arr.optString(i, ""))
            }
            val drugTokens = listOf(
                drug.optString("genericName", ""),
                drug.optString("genericNameAr", ""),
                drug.optString("drugClass", ""),
                drug.optString("therapeuticCategory", "")
            ).map { normalizeToken(it) }.filter { it.length >= 4 }

            val explicit = ArrayList<JSONObject>()
            val suggested = ArrayList<JSONObject>()
            for (i in 0 until topics.length()) {
                val topic = topics.optJSONObject(i) ?: continue
                val topicId = topic.optString("id", "")
                var isExplicit = explicitIds.contains(topicId)
                if (!isExplicit) {
                    topic.optJSONArray("relatedDrugIds")?.let { arr ->
                        for (j in 0 until arr.length()) {
                            if (arr.optString(j, "") == drugId) isExplicit = true
                        }
                    }
                }
                if (isExplicit) {
                    explicit.add(JSONObject().put("topicId", topicId).put("isExplicit", true))
                } else {
                    val haystack = buildTopicSearchHaystack(topic)
                    val matched = drugTokens.firstOrNull { hasWholePhraseMatch(haystack, it) }
                    if (matched != null) {
                        suggested.add(
                            JSONObject()
                                .put("topicId", topicId)
                                .put("isExplicit", false)
                                .put("matchReason", matched)
                        )
                    }
                }
            }
            val out = JSONArray()
            explicit.forEach { out.put(it) }
            suggested.take(6).forEach { out.put(it) }
            out.toString()
        } catch (_: Exception) {
            "[]"
        }
    }
}
