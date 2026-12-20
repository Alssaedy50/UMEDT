package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

data class MorphologicalPartModel(
    val affix: String,
    val meaningAr: String,
    val meaningEn: String,
    val role: String = ""
)

data class MorphologicalDecompositionModel(
    val word: String,
    val foundInStaticLexicon: Boolean,
    val prefix: MorphologicalPartModel?,
    val root: MorphologicalPartModel?,
    val roots: List<MorphologicalPartModel>,
    val suffix: MorphologicalPartModel?,
    val synthesizedAr: String,
    val confidence: String
)

/**
 * Native Kotlin medical morphology decomposer, inflection generator,
 * and inline bilingual pair extractor (1:1 parity with src/engine/hybridTranslator.ts).
 */
object MedicalMorphologyEngine {

    private val CLEAN_WORD_REGEX = Regex("[.,;:!?()\\[\\]\"]")
    private val PAREN_BLOCK_REGEX = Regex("\\([^)]*\\)")
    private val TOKEN_SPLIT_REGEX = Regex("[\\s\\-/]+")
    private val NON_ALPHA_REGEX = Regex("[^a-zA-Z]")
    private val MEANING_SPLIT_REGEX = Regex("[/(،·]")
    private val INLINE_BILINGUAL_REGEX = Regex("([A-Za-z][A-Za-z0-9\\s/-]{1,48})\\s*\\(([^)]*[\\u0600-\\u06FF][^)]*)\\)")

    private val sortedPrefixes: List<MorphologicalAffixItem> by lazy {
        MedicalMorphologyAffixes.BUILTIN
            .filter { it.type == "prefix" && it.cleanKey.isNotEmpty() }
            .sortedByDescending { it.cleanKey.length }
    }

    private val sortedRoots: List<MorphologicalAffixItem> by lazy {
        MedicalMorphologyAffixes.BUILTIN
            .filter { it.type == "root" && it.cleanKey.length >= 2 }
            .sortedByDescending { it.cleanKey.length }
    }

    private val sortedSuffixes: List<MorphologicalAffixItem> by lazy {
        MedicalMorphologyAffixes.BUILTIN
            .filter { it.type == "suffix" && it.cleanKey.length >= 2 }
            .sortedByDescending { it.cleanKey.length }
    }

    private fun cleanPrimaryArMeaning(meaningAr: String): String {
        return meaningAr.split(MEANING_SPLIT_REGEX).firstOrNull()?.trim() ?: meaningAr.trim()
    }

    fun decomposeMedicalWord(rawWord: String?): MorphologicalDecompositionModel {
        val cleaned = (rawWord ?: "").trim().replace(CLEAN_WORD_REGEX, "")
        val lower = cleaned.lowercase(Locale.ROOT)
        if (lower.isEmpty()) {
            return MorphologicalDecompositionModel(
                word = cleaned,
                foundInStaticLexicon = false,
                prefix = null,
                root = null,
                roots = emptyList(),
                suffix = null,
                synthesizedAr = "مصطلح غير محدد",
                confidence = "Partial Heuristic"
            )
        }

        // Step A: Longest matching suffix leaving >= 3 chars for stem/root
        var matchedSuffix: MorphologicalAffixItem? = null
        var remainingAfterSuffix = lower
        for (s in sortedSuffixes) {
            if (lower.endsWith(s.cleanKey) && lower.length - s.cleanKey.length >= 3) {
                matchedSuffix = s
                remainingAfterSuffix = lower.substring(0, lower.length - s.cleanKey.length)
                break
            }
        }

        fun trimConnectingVowelEnd(stem: String): String {
            if (stem.length > 4 && (stem.endsWith("o") || stem.endsWith("i"))) {
                val isDirectRoot = sortedRoots.any { it.cleanKey == stem }
                if (!isDirectRoot) {
                    return stem.dropLast(1)
                }
            }
            return stem
        }

        // Step B: Check if remainingAfterSuffix starts with a long known root before assuming a prefix
        var matchedPrefix: MorphologicalAffixItem? = null
        var stemForRoots = remainingAfterSuffix
        val startsWithLongRoot = sortedRoots.firstOrNull {
            it.cleanKey.length >= 5 && remainingAfterSuffix.startsWith(it.cleanKey)
        }

        if (startsWithLongRoot == null) {
            for (p in sortedPrefixes) {
                if (!remainingAfterSuffix.startsWith(p.cleanKey)) continue
                val remAfterPrefix = remainingAfterSuffix.substring(p.cleanKey.length)
                val isExactPrefixWithRootBearingSuffix =
                    matchedSuffix != null && (remAfterPrefix.isEmpty() || remAfterPrefix == "o" || remAfterPrefix == "i")

                if (remainingAfterSuffix.length - p.cleanKey.length >= 3 || isExactPrefixWithRootBearingSuffix) {
                    val hasKnownRootInRemaining = sortedRoots.any { remAfterPrefix.contains(it.cleanKey) }
                    if (
                        p.cleanKey.length >= 3 ||
                        isExactPrefixWithRootBearingSuffix ||
                        (hasKnownRootInRemaining && matchedSuffix != null)
                    ) {
                        matchedPrefix = p
                        stemForRoots = if (isExactPrefixWithRootBearingSuffix) "" else remAfterPrefix
                        break
                    }
                }
            }
        }

        // Step C: Multi-root left-to-right extraction
        val matchedRoots = ArrayList<MorphologicalAffixItem>()
        var cursor = trimConnectingVowelEnd(stemForRoots)
        var guard = 0
        while (cursor.length >= 2 && guard < 6) {
            guard += 1
            if (matchedRoots.isNotEmpty() && cursor.length >= 3 && (cursor.startsWith("o") || cursor.startsWith("i"))) {
                val withoutVowel = cursor.substring(1)
                if (sortedRoots.any { withoutVowel.startsWith(it.cleanKey) }) {
                    cursor = withoutVowel
                }
            }

            val suffixInitialVowel = matchedSuffix?.cleanKey?.firstOrNull()?.takeIf { it in "aeiou" }
            val directRootAtStart = sortedRoots.firstOrNull { cursor.startsWith(it.cleanKey) }
            val elidedRootMatch = if (directRootAtStart == null && suffixInitialVowel != null) {
                val restored = cursor + suffixInitialVowel
                sortedRoots.firstOrNull { it.cleanKey == restored }
            } else {
                null
            }
            val rootAtStart = directRootAtStart ?: elidedRootMatch
            if (rootAtStart != null) {
                if (matchedRoots.none { it.cleanKey == rootAtStart.cleanKey }) {
                    matchedRoots.add(rootAtStart)
                }
                cursor = if (elidedRootMatch != null) {
                    ""
                } else {
                    cursor.substring(rootAtStart.cleanKey.length)
                }
                if (cursor.startsWith("o") || cursor.startsWith("i")) {
                    cursor = cursor.substring(1)
                }
            } else {
                val rootInside = sortedRoots.firstOrNull { it.cleanKey.length >= 3 && cursor.contains(it.cleanKey) }
                if (rootInside != null) {
                    if (matchedRoots.none { it.cleanKey == rootInside.cleanKey }) {
                        matchedRoots.add(rootInside)
                    }
                    val idx = cursor.indexOf(rootInside.cleanKey)
                    cursor = cursor.substring(idx + rootInside.cleanKey.length)
                } else {
                    break
                }
            }
        }

        if (matchedRoots.isEmpty() && matchedPrefix != null) {
            val fullRootMatch = sortedRoots.firstOrNull {
                it.cleanKey.length >= 3 && remainingAfterSuffix.contains(it.cleanKey)
            }
            if (fullRootMatch != null) {
                matchedPrefix = null
                matchedRoots.add(fullRootMatch)
            }
        }

        if (matchedPrefix != null || matchedRoots.isNotEmpty() || matchedSuffix != null) {
            val prefixPart = matchedPrefix?.let {
                MorphologicalPartModel(it.affix, it.meaningAr, it.meaningEn, "prefix")
            }
            val rootParts = matchedRoots.map {
                MorphologicalPartModel(it.affix, it.meaningAr, it.meaningEn, "root")
            }
            val suffixPart = matchedSuffix?.let {
                MorphologicalPartModel(it.affix, it.meaningAr, it.meaningEn, "suffix")
            }

            val synthesisPieces = ArrayList<String>(4)
            if (suffixPart != null) synthesisPieces.add(cleanPrimaryArMeaning(suffixPart.meaningAr))
            if (rootParts.isNotEmpty()) {
                synthesisPieces.add(rootParts.joinToString(" و") { cleanPrimaryArMeaning(it.meaningAr) })
            }
            if (prefixPart != null) synthesisPieces.add("(${cleanPrimaryArMeaning(prefixPart.meaningAr)})")

            val synthesizedAr = if (synthesisPieces.isNotEmpty()) {
                synthesisPieces.joinToString(" ")
            } else {
                cleaned
            }
            val totalParts = (if (prefixPart != null) 1 else 0) + rootParts.size + (if (suffixPart != null) 1 else 0)
            val confidence = if (totalParts >= 2) "High (Rule-Matched)" else "Partial Heuristic"

            return MorphologicalDecompositionModel(
                word = cleaned,
                foundInStaticLexicon = false,
                prefix = prefixPart,
                root = rootParts.firstOrNull(),
                roots = rootParts,
                suffix = suffixPart,
                synthesizedAr = synthesizedAr,
                confidence = confidence
            )
        }

        return MorphologicalDecompositionModel(
            word = cleaned,
            foundInStaticLexicon = false,
            prefix = null,
            root = null,
            roots = emptyList(),
            suffix = null,
            synthesizedAr = "مصطلح أحادي الجذر",
            confidence = "Partial Heuristic"
        )
    }

    fun decomposeMedicalWordJson(rawWord: String?): String {
        val m = decomposeMedicalWord(rawWord)
        return JSONObject().apply {
            put("word", m.word)
            put("foundInStaticLexicon", m.foundInStaticLexicon)
            m.prefix?.let { put("prefix", partToJson(it)) }
            m.root?.let { put("root", partToJson(it)) }
            put("roots", JSONArray().apply { m.roots.forEach { put(partToJson(it)) } })
            m.suffix?.let { put("suffix", partToJson(it)) }
            put("synthesizedAr", m.synthesizedAr)
            put("confidence", m.confidence)
        }.toString()
    }

    fun deriveCompoundTermMorphologyJson(termText: String?): String {
        val raw = (termText ?: "").trim()
        if (raw.isEmpty()) return ""
        val tokens = raw
            .replace(PAREN_BLOCK_REGEX, " ")
            .split(TOKEN_SPLIT_REGEX)
            .map { it.replace(NON_ALPHA_REGEX, "") }
            .filter { it.length >= 6 }
            .sortedByDescending { it.length }

        for (tok in tokens) {
            val analysis = decomposeMedicalWord(tok)
            val parts = ArrayList<MorphologicalPartModel>()
            analysis.prefix?.let { parts.add(it.copy(role = "prefix")) }
            val validRoots = analysis.roots.filter {
                it.meaningAr.isNotEmpty() && it.meaningAr != "جذر طبي قيد التحليل"
            }
            for (r in validRoots) {
                parts.add(r.copy(role = "root"))
            }
            analysis.suffix?.let { parts.add(it.copy(role = "suffix")) }
            if (parts.size >= 2) {
                return JSONObject().apply {
                    put("parts", JSONArray().apply { parts.forEach { put(partToJson(it, includeRole = true)) } })
                    analysis.prefix?.let { put("prefix", partToJson(it)) }
                    validRoots.firstOrNull()?.let { put("root", partToJson(it)) }
                    analysis.suffix?.let { put("suffix", partToJson(it)) }
                    put("literalSynthesisAr", analysis.synthesizedAr)
                }.toString()
            }
        }
        return ""
    }

    fun buildEnglishInflectionCandidates(rawWord: String?): List<String> {
        val lower = (rawWord ?: "").trim().lowercase(Locale.ROOT)
        if (lower.isEmpty()) return emptyList()
        val candidates = LinkedHashSet<String>()
        candidates.add(lower)

        if (lower.contains("-")) {
            candidates.add(lower.replace("-", " "))
        }
        if (lower.length > 3 && lower.endsWith("s") && !lower.endsWith("ss")) {
            candidates.add(lower.dropLast(1))
        }
        if (lower.length > 4 && lower.endsWith("es")) {
            candidates.add(lower.dropLast(2))
        }
        if (lower.length > 4 && lower.endsWith("ies")) {
            candidates.add("${lower.dropLast(3)}y")
        }
        if (lower.length > 4 && lower.endsWith("ves")) {
            candidates.add("${lower.dropLast(3)}f")
            candidates.add("${lower.dropLast(3)}fe")
        }
        if (lower.length > 4 && lower.endsWith("ed")) {
            candidates.add(lower.dropLast(2))
            candidates.add(lower.dropLast(1))
        }
        if (lower.length > 5 && lower.endsWith("ied")) {
            candidates.add("${lower.dropLast(3)}y")
        }
        if (lower.length > 5 && lower.endsWith("ing")) {
            val base = lower.dropLast(3)
            candidates.add(base)
            candidates.add("${base}e")
        }
        if (lower.length > 4 && lower.endsWith("ly")) {
            candidates.add(lower.dropLast(2))
        }
        return candidates.toList()
    }

    fun buildEnglishInflectionCandidatesJson(rawWord: String?): String {
        val arr = JSONArray()
        buildEnglishInflectionCandidates(rawWord).forEach { arr.put(it) }
        return arr.toString()
    }

    fun extractInlineBilingualPairsFromText(text: String?): Map<String, String> {
        if (text.isNullOrEmpty()) return emptyMap()
        val pairs = LinkedHashMap<String, String>()
        for (m in INLINE_BILINGUAL_REGEX.findAll(text)) {
            val en = m.groupValues[1].trim().lowercase(Locale.ROOT)
            val ar = m.groupValues[2].trim()
            if (en.length >= 2 && ar.length >= 2 && !pairs.containsKey(en)) {
                pairs[en] = ar
            }
        }
        return pairs
    }

    fun extractInlineBilingualPairsJson(text: String?): String {
        val obj = JSONObject()
        for ((k, v) in extractInlineBilingualPairsFromText(text)) {
            obj.put(k, v)
        }
        return obj.toString()
    }

    private fun partToJson(part: MorphologicalPartModel, includeRole: Boolean = false): JSONObject {
        return JSONObject().apply {
            put("affix", part.affix)
            put("meaningAr", part.meaningAr)
            put("meaningEn", part.meaningEn)
            if (includeRole && part.role.isNotEmpty()) {
                put("role", part.role)
            }
        }
    }
}
