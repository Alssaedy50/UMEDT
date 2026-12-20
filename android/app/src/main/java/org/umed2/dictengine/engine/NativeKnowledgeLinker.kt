package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Native Kotlin Knowledge Linker engine.
 * Indexes dictionary terms by rarest English token and rarest 3-char Arabic anchor
 * for fast, lossless term detection inside clinical texts and topic sections.
 */
object NativeKnowledgeLinker {

    private val EN_TOKEN_REGEX = Regex("[a-z0-9]+")
    private val ARABIC_CHAR_REGEX = Regex("[\\u0600-\\u06FF]")

    private data class CandidateEntry(
        val keyLower: String,
        val termId: String,
        val term: String,
        val translation: String,
        val matchSource: String,
        val isArabic: Boolean,
        val rank: Int
    )

    fun detectTermsInTextJson(text: String?, termsJson: String?): String {
        if (text.isNullOrBlank() || termsJson.isNullOrBlank()) return "[]"
        return try {
            val termsArr = JSONArray(termsJson)
            if (termsArr.length() == 0) return "[]"

            val rawCandidates = ArrayList<CandidateEntry>(termsArr.length() * 2)
            for (i in 0 until termsArr.length()) {
                val obj = termsArr.optJSONObject(i) ?: continue
                val id = obj.optString("id", "").trim()
                val term = obj.optString("term", "").trim()
                val translation = obj.optString("translation", "").trim()
                if (id.isEmpty() || term.isEmpty()) continue

                val enLower = term.lowercase(Locale.ROOT)
                if (enLower.length >= 2) {
                    rawCandidates.add(
                        CandidateEntry(
                            keyLower = enLower,
                            termId = id,
                            term = term,
                            translation = translation,
                            matchSource = "term_en",
                            isArabic = ARABIC_CHAR_REGEX.containsMatchIn(enLower),
                            rank = 0
                        )
                    )
                }

                val arNorm = TermIdentityEngine.normalizeArabicForSearch(translation)
                if (arNorm.length >= 3 && ARABIC_CHAR_REGEX.containsMatchIn(arNorm)) {
                    rawCandidates.add(
                        CandidateEntry(
                            keyLower = arNorm,
                            termId = id,
                            term = term,
                            translation = translation,
                            matchSource = "term_ar",
                            isArabic = true,
                            rank = 0
                        )
                    )
                }

                val relations = obj.optJSONObject("relations")
                val synonyms = relations?.optJSONArray("synonyms")
                if (synonyms != null) {
                    for (sIdx in 0 until synonyms.length()) {
                        val syn = synonyms.optString(sIdx, "").trim()
                        val synLower = syn.lowercase(Locale.ROOT)
                        if (synLower.length >= 3) {
                            rawCandidates.add(
                                CandidateEntry(
                                    keyLower = synLower,
                                    termId = id,
                                    term = term,
                                    translation = translation,
                                    matchSource = "synonym",
                                    isArabic = ARABIC_CHAR_REGEX.containsMatchIn(synLower),
                                    rank = 0
                                )
                            )
                        }
                    }
                }
            }

            // Sort longest surface first so compound phrases match before sub-terms
            val sorted = rawCandidates
                .sortedByDescending { it.keyLower.length }
                .mapIndexed { index, entry -> entry.copy(rank = index) }

            val enTokenFreq = HashMap<String, Int>()
            val arGramFreq = HashMap<String, Int>()
            val entryEnTokens = arrayOfNulls<List<String>>(sorted.size)
            val entryArGrams = arrayOfNulls<List<String>>(sorted.size)

            for (i in sorted.indices) {
                val entry = sorted[i]
                if (entry.isArabic) {
                    val k = entry.keyLower
                    if (k.length >= 3) {
                        val grams = ArrayList<String>(3)
                        val startGram = k.substring(0, 3)
                        grams.add(startGram)
                        if (k.length >= 6) {
                            val midStart = (k.length - 3) / 2
                            val midGram = k.substring(midStart, midStart + 3)
                            if (!grams.contains(midGram)) grams.add(midGram)
                        }
                        val endGram = k.substring(k.length - 3)
                        if (!grams.contains(endGram)) grams.add(endGram)
                        entryArGrams[i] = grams
                        for (g in grams) {
                            arGramFreq[g] = (arGramFreq[g] ?: 0) + 1
                        }
                    }
                } else {
                    val toks = EN_TOKEN_REGEX.findAll(entry.keyLower).map { it.value }.toList()
                    if (toks.isNotEmpty()) {
                        entryEnTokens[i] = toks
                        for (tok in toks) {
                            enTokenFreq[tok] = (enTokenFreq[tok] ?: 0) + 1
                        }
                    }
                }
            }

            val enByRarestToken = HashMap<String, MutableList<CandidateEntry>>()
            val arByRarestGram = HashMap<String, MutableList<CandidateEntry>>()
            val arShort = ArrayList<CandidateEntry>()

            for (i in sorted.indices) {
                val entry = sorted[i]
                if (entry.isArabic) {
                    val grams = entryArGrams[i]
                    if (!grams.isNullOrEmpty()) {
                        var bestGram = grams[0]
                        var bestFreq = arGramFreq[bestGram] ?: 0
                        for (g in 1 until grams.size) {
                            val f = arGramFreq[grams[g]] ?: 0
                            if (f < bestFreq) {
                                bestFreq = f
                                bestGram = grams[g]
                            }
                        }
                        arByRarestGram.getOrPut(bestGram) { ArrayList() }.add(entry)
                    } else {
                        arShort.add(entry)
                    }
                } else {
                    val toks = entryEnTokens[i]
                    if (!toks.isNullOrEmpty()) {
                        var bestTok = toks[0]
                        var bestFreq = enTokenFreq[bestTok] ?: 0
                        for (t in 1 until toks.size) {
                            val f = enTokenFreq[toks[t]] ?: 0
                            if (f < bestFreq || (f == bestFreq && toks[t].length > bestTok.length)) {
                                bestFreq = f
                                bestTok = toks[t]
                            }
                        }
                        enByRarestToken.getOrPut(bestTok) { ArrayList() }.add(entry)
                    }
                }
            }

            val textLower = text.lowercase(Locale.ROOT)
            val textArNorm = TermIdentityEngine.normalizeArabicForSearch(text)
            val candidatePool = LinkedHashSet<CandidateEntry>()

            for (tokMatch in EN_TOKEN_REGEX.findAll(textLower)) {
                enByRarestToken[tokMatch.value]?.let { candidatePool.addAll(it) }
            }
            if (ARABIC_CHAR_REGEX.containsMatchIn(textArNorm)) {
                candidatePool.addAll(arShort)
                if (textArNorm.length >= 3) {
                    val seenGrams = HashSet<String>()
                    for (pos in 0..(textArNorm.length - 3)) {
                        val gram = textArNorm.substring(pos, pos + 3)
                        if (seenGrams.add(gram)) {
                            arByRarestGram[gram]?.let { candidatePool.addAll(it) }
                        }
                    }
                }
            }

            val matchedByTermId = LinkedHashMap<String, JSONObject>()
            for (cand in candidatePool.sortedBy { it.rank }) {
                if (matchedByTermId.containsKey(cand.termId)) continue
                val count = if (cand.isArabic) {
                    countSubstringOccurrences(textArNorm, cand.keyLower)
                } else {
                    val regex = Regex("(?<![a-z0-9])${Regex.escape(cand.keyLower)}(?![a-z0-9])")
                    regex.findAll(textLower).count()
                }
                if (count > 0) {
                    matchedByTermId[cand.termId] = JSONObject().apply {
                        put("termId", cand.termId)
                        put("term", cand.term)
                        put("translation", cand.translation)
                        put("matchedSurface", cand.keyLower)
                        put("matchSource", cand.matchSource)
                        put("occurrences", count)
                    }
                }
            }

            val out = JSONArray()
            matchedByTermId.values.forEach { out.put(it) }
            out.toString()
        } catch (_: Exception) {
            "[]"
        }
    }

    private fun countSubstringOccurrences(haystack: String, needle: String): Int {
        if (needle.isEmpty() || haystack.length < needle.length) return 0
        var count = 0
        var idx = 0
        while (true) {
            val found = haystack.indexOf(needle, idx)
            if (found == -1) break
            count += 1
            idx = found + needle.length
        }
        return count
    }
}
