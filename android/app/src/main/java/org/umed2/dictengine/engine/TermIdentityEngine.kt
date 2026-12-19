package org.umed2.dictengine.engine

import java.text.Normalizer
import java.util.Locale
import kotlin.math.min

/**
 * Native Kotlin implementation of UMEDT canonical medical term identity,
 * Arabic/English search normalization, vocabulary category normalization,
 * and match scoring algorithms (1:1 parity with src/utils/termIdentity.ts
 * and src/services/offlineDictionaryService.ts).
 */
object TermIdentityEngine {

    private val ZERO_WIDTH_REGEX = Regex("[\\u200B-\\u200D\\uFEFF\\u00AD]")
    private val APOSTROPHE_REGEX = Regex("['’‘`´]")
    private val DASH_REGEX = Regex("[‐‑‒–—-]+")
    private val NON_CANONICAL_REGEX = Regex("[^a-z0-9\\u0370-\\u03ff\\u0600-\\u06ff]+")
    private val MULTI_SPACE_REGEX = Regex("\\s+")

    private val ARABIC_DIACRITICS_REGEX = Regex("[\\u064B-\\u065F\\u0670\\u06D6-\\u06ED\\u0640]")
    private val ARABIC_ALEF_REGEX = Regex("[أإآٱ]")
    private val ARABIC_SEGMENT_SPLIT_REGEX = Regex("[،,;؛/()\\[\\]]+")

    /**
     * Canonical medical term normalization:
     * NFKC -> strip zero-width/soft-hyphen -> lowercase -> drop apostrophes ->
     * unify dashes & punctuation to single spaces -> trim.
     */
    fun normalizeMedicalTermKey(value: String?): String {
        if (value.isNullOrEmpty()) return ""
        val nfkc = Normalizer.normalize(value, Normalizer.Form.NFKC)
        return nfkc
            .replace(ZERO_WIDTH_REGEX, "")
            .lowercase(Locale.ROOT)
            .replace(APOSTROPHE_REGEX, "")
            .replace(DASH_REGEX, " ")
            .replace(NON_CANONICAL_REGEX, " ")
            .replace(MULTI_SPACE_REGEX, " ")
            .trim()
    }

    /**
     * Canonical Arabic normalization for tolerant offline dictionary matching:
     * strips diacritics/tatweel, unifies alef forms, taa marbuta, alif maqsura, and hamzas.
     */
    fun normalizeArabicForSearch(text: String?): String {
        if (text.isNullOrEmpty()) return ""
        return text
            .replace(ARABIC_DIACRITICS_REGEX, "")
            .replace(ARABIC_ALEF_REGEX, "ا")
            .replace('ة', 'ه')
            .replace('ى', 'ي')
            .replace('ؤ', 'و')
            .replace('ئ', 'ي')
            .replace(MULTI_SPACE_REGEX, " ")
            .trim()
    }

    fun normalizeVocabularyCategory(value: String?): String? {
        val trimmed = value?.trim() ?: return null
        if (trimmed.isEmpty()) return null
        if (trimmed == "Medical" || trimmed == "General") return trimmed
        return when (trimmed.lowercase(Locale.ROOT)) {
            "medical", "clinical", "medicine", "طبي", "طبية", "طب" -> "Medical"
            "general", "everyday", "common", "عام", "عامة",
            "academic", "research", "أكاديمي", "أكاديمية", "اكاديمي",
            "scientific", "science", "ai", "programming", "technology", "tech",
            "علمي", "علمية", "علوم" -> "General"
            else -> null
        }
    }

    fun scoreEnglishMatch(termLower: String, queryLower: String): Int {
        if (termLower == queryLower) return 1000
        if (termLower.startsWith("$queryLower ") || termLower.startsWith("$queryLower(")) return 800
        if (termLower.startsWith(queryLower)) return 600 - min(200, termLower.length)
        if (termLower.contains(" $queryLower")) return 300 - min(150, termLower.length)
        if (termLower.contains(queryLower)) return 150 - min(100, termLower.length)
        return 0
    }

    fun scoreArabicMatch(arNormalized: String, qNormalized: String): Int {
        if (arNormalized.isEmpty() || qNormalized.isEmpty()) return 0
        if (arNormalized == qNormalized) return 1000
        val segments = arNormalized.split(ARABIC_SEGMENT_SPLIT_REGEX)
        for (rawSeg in segments) {
            val seg = rawSeg.trim()
            if (seg.isEmpty()) continue
            if (seg == qNormalized) return 950
            if (seg.startsWith("$qNormalized ")) return 750
            if (seg.startsWith(qNormalized)) return 620 - min(180, seg.length)
        }
        if (arNormalized.contains(" $qNormalized")) return 360 - min(120, arNormalized.length)
        if (arNormalized.contains(qNormalized)) return 200 - min(100, arNormalized.length)
        return 0
    }
}
