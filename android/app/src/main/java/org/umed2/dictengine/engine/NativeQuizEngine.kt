package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Native Kotlin Quiz Evaluation, Identity Fingerprinting & Scoring Engine.
 *
 * Provides 1:1 parity with src/services/quizEngineService.ts behind the existing
 * UMEDT UI with zero design or feature changes.
 */
object NativeQuizEngine {

    private val DIACRITICS_REGEX = Regex("[\\u0300-\\u036f\\u064B-\\u065F\\u0670]")
    private val NON_TOKEN_REGEX = Regex("[^a-z0-9\\u0600-\\u06FF]+")
    private val MULTI_SPACE_REGEX = Regex("\\s+")
    private val STEM_PREFIX_REGEX = Regex(
        "^(?:q\\s*\\d+|\\d+)\\s*[.):\\-\\u2013\\u2014]+\\s*",
        RegexOption.IGNORE_CASE
    )
    private val FREE_TEXT_PUNCT_REGEX = Regex("[.,;:!?'\"()\\-]+")
    private const val PLACEHOLDER_EXPLANATION = "Correct answer verified."

    fun normalizeTextToken(raw: String?): String {
        val text = raw ?: ""
        if (text.isEmpty()) return ""
        return Normalizer.normalize(text, Normalizer.Form.NFKD)
            .replace(DIACRITICS_REGEX, "")
            .lowercase(Locale.ROOT)
            .replace(NON_TOKEN_REGEX, " ")
            .replace(MULTI_SPACE_REGEX, " ")
            .trim()
    }

    fun normalizeQuestionStemKey(raw: String?): String {
        val withoutPrefix = (raw ?: "")
            .trim()
            .replace(STEM_PREFIX_REGEX, "")
            .trim()
        return normalizeTextToken(withoutPrefix)
    }

    private val AR_TASHKEEL_REGEX = Regex("[\u064B-\u065F\u0670\u0640]")
    private val AR_ALEF_REGEX = Regex("[أإآٱ]")
    private val EXT_PUNCT_REGEX = Regex("""[.,;:!?'"()\[\]{}\-_/\\،؛؟]+""")

    private fun cleanFreeText(raw: String): String {
        return raw
            .trim()
            .lowercase(Locale.ROOT)
            .replace(AR_TASHKEEL_REGEX, "")
            .replace(AR_ALEF_REGEX, "ا")
            .replace("ة", "ه")
            .replace("ى", "ي")
            .replace(EXT_PUNCT_REGEX, " ")
            .replace(MULTI_SPACE_REGEX, " ")
            .trim()
    }

    private fun isFuzzyMedicalMatch(userClean: String, accClean: String): Boolean {
        if (userClean.isEmpty() || accClean.isEmpty()) return false
        if (userClean == accClean) return true
        if (accClean.length >= 3 && userClean.contains(accClean)) return true
        if (accClean.length < 6 || kotlin.math.abs(userClean.length - accClean.length) > 1) return false
        val m = userClean.length
        val n = accClean.length
        val prev = IntArray(n + 1) { it }
        val curr = IntArray(n + 1)
        for (i in 1..m) {
            curr[0] = i
            for (j in 1..n) {
                val cost = if (userClean[i - 1] == accClean[j - 1]) 0 else 1
                curr[j] = minOf(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
            }
            for (j in 0..n) prev[j] = curr[j]
        }
        return prev[n] <= 1
    }

    private fun firstNonNullString(arr: JSONArray?): String? {
        if (arr == null || arr.length() == 0 || arr.isNull(0)) return null
        return arr.optString(0, "")
    }

    private fun toUpperStringList(arr: JSONArray?): List<String> {
        if (arr == null || arr.length() == 0) return emptyList()
        val out = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            if (!arr.isNull(i)) {
                out.add(arr.optString(i, "").uppercase(Locale.ROOT))
            }
        }
        return out
    }

    private fun trimmedField(obj: JSONObject, key: String): String {
        if (!obj.has(key) || obj.isNull(key)) return ""
        return obj.optString(key, "").trim()
    }

    private fun hasNonEmptyField(obj: JSONObject, key: String): Boolean {
        if (!obj.has(key) || obj.isNull(key)) return false
        return obj.optString(key, "").isNotEmpty()
    }

    fun evaluateQuizQuestionAnswer(questionJson: String?, userResponseJson: String?): Boolean {
        if (questionJson.isNullOrBlank()) return false
        return try {
            val question = JSONObject(questionJson)
            val userResponse = if (userResponseJson.isNullOrBlank()) {
                JSONObject()
            } else {
                JSONObject(userResponseJson)
            }
            val selfGrade = if (userResponse.has("selfGrade") && !userResponse.isNull("selfGrade")) {
                userResponse.optString("selfGrade", "")
            } else ""
            if (selfGrade == "correct") return true
            if (selfGrade == "incorrect") return false

            val type = question.optString("type", "")
            val optsArr = question.optJSONArray("options")
            val isImageSpotter = type == "image_based" && (optsArr == null || optsArr.length() < 2)

            if (type == "fill_blank" || type == "short_answer" || isImageSpotter) {
                val rawUser = if (userResponse.has("textAnswer") && !userResponse.isNull("textAnswer")) {
                    userResponse.optString("textAnswer", "")
                } else ""
                val cleanUser = cleanFreeText(rawUser)
                if (cleanUser.isEmpty()) return false
                val acceptable = question.optJSONArray("acceptableAnswers") ?: return false
                for (i in 0 until acceptable.length()) {
                    if (acceptable.isNull(i)) continue
                    val acc = cleanFreeText(acceptable.optString(i, ""))
                    if (isFuzzyMedicalMatch(cleanUser, acc)) return true
                }
                return false
            }

            when (type) {
                "single_choice", "true_false", "image_based" -> {
                    val selected = firstNonNullString(userResponse.optJSONArray("selectedKeys"))
                        ?.uppercase(Locale.ROOT)
                    val expected = firstNonNullString(question.optJSONArray("correctOptionKeys"))
                        ?.uppercase(Locale.ROOT)
                    !selected.isNullOrEmpty() && !expected.isNullOrEmpty() && selected == expected
                }

                "multiple_select" -> {
                    val selectedSet = toUpperStringList(userResponse.optJSONArray("selectedKeys")).toSet()
                    val expectedSet = toUpperStringList(question.optJSONArray("correctOptionKeys")).toSet()
                    if (selectedSet.size != expectedSet.size || expectedSet.isEmpty()) {
                        false
                    } else {
                        selectedSet == expectedSet
                    }
                }

                "matching" -> {
                    val pairs = question.optJSONArray("matchingPairs")
                    val map = userResponse.optJSONObject("matchingMap")
                    if (pairs == null || pairs.length() == 0) return false
                    for (i in 0 until pairs.length()) {
                        val pair = pairs.optJSONObject(i) ?: return false
                        val id = pair.optString("id", "")
                        val rightEn = pair.optString("rightEn", "")
                        if (map == null || !map.has(id) || map.isNull(id)) return false
                        if (map.optString(id, "") != rightEn) return false
                    }
                    true
                }

                "fill_blank", "short_answer" -> {
                    val rawUser = if (userResponse.has("textAnswer") && !userResponse.isNull("textAnswer")) {
                        userResponse.optString("textAnswer", "")
                    } else {
                        ""
                    }
                    val cleanUser = cleanFreeText(rawUser)
                    if (cleanUser.isEmpty()) return false
                    val acceptable = question.optJSONArray("acceptableAnswers") ?: return false
                    for (i in 0 until acceptable.length()) {
                        if (acceptable.isNull(i)) continue
                        val acc = cleanFreeText(acceptable.optString(i, ""))
                        if (cleanUser == acc || cleanUser.contains(acc)) {
                            return true
                        }
                    }
                    false
                }

                else -> false
            }
        } catch (_: Exception) {
            false
        }
    }

    fun computeQuestionIdentityFingerprint(questionJson: String?): String {
        if (questionJson.isNullOrBlank()) return ""
        return try {
            val q = JSONObject(questionJson)
            val stemKey = normalizeQuestionStemKey(q.optString("questionEn", ""))
            val rawType = if (q.has("type") && !q.isNull("type")) q.optString("type", "") else ""
            val typeKey = (if (rawType.isEmpty()) "single_choice" else rawType).lowercase(Locale.ROOT)
            if (stemKey.isEmpty()) return ""

            when (typeKey) {
                "matching" -> {
                    val pairs = q.optJSONArray("matchingPairs")
                    val list = ArrayList<String>()
                    if (pairs != null) {
                        for (i in 0 until pairs.length()) {
                            val p = pairs.optJSONObject(i) ?: continue
                            val item = "${normalizeTextToken(p.optString("leftEn", ""))}=${normalizeTextToken(p.optString("rightEn", ""))}"
                            if (item.isNotEmpty()) list.add(item)
                        }
                    }
                    list.sort()
                    "$typeKey::$stemKey::${list.joinToString("|")}"
                }

                "fill_blank", "short_answer" -> {
                    val acceptable = q.optJSONArray("acceptableAnswers")
                    val list = ArrayList<String>()
                    if (acceptable != null) {
                        for (i in 0 until acceptable.length()) {
                            if (acceptable.isNull(i)) continue
                            val token = normalizeTextToken(acceptable.optString(i, ""))
                            if (token.isNotEmpty()) list.add(token)
                        }
                    }
                    list.sort()
                    "$typeKey::$stemKey::${list.joinToString("|")}"
                }

                "true_false" -> "$typeKey::$stemKey"

                "image_based" -> {
                    val options = q.optJSONArray("options")
                    val optsList = ArrayList<String>()
                    if (options != null) {
                        for (i in 0 until options.length()) {
                            val o = options.optJSONObject(i) ?: continue
                            val token = normalizeTextToken(o.optString("textEn", ""))
                            if (token.isNotEmpty()) optsList.add(token)
                        }
                    }
                    optsList.sort()

                    val acceptable = q.optJSONArray("acceptableAnswers")
                    val ansList = ArrayList<String>()
                    if (acceptable != null) {
                        for (i in 0 until acceptable.length()) {
                            if (acceptable.isNull(i)) continue
                            val token = normalizeTextToken(acceptable.optString(i, ""))
                            if (token.isNotEmpty()) ansList.add(token)
                        }
                    }
                    ansList.sort()

                    val capKey = normalizeTextToken(trimmedField(q, "imageCaption"))
                    val imgRaw = trimmedField(q, "imageUrl")
                    val imgKey = if (imgRaw.isEmpty()) {
                        ""
                    } else if (imgRaw.startsWith("data:")) {
                        val head = imgRaw.take(48)
                        val tail = if (imgRaw.length > 32) imgRaw.takeLast(32) else imgRaw
                        "data:${imgRaw.length}:$head:$tail"
                    } else {
                        imgRaw.lowercase(Locale.ROOT)
                    }
                    "$typeKey::$stemKey::${optsList.joinToString("|")}::${ansList.joinToString("|")}::$capKey::$imgKey"
                }

                else -> {
                    val options = q.optJSONArray("options")
                    val list = ArrayList<String>()
                    if (options != null) {
                        for (i in 0 until options.length()) {
                            val o = options.optJSONObject(i) ?: continue
                            val token = normalizeTextToken(o.optString("textEn", ""))
                            if (token.isNotEmpty()) list.add(token)
                        }
                    }
                    list.sort()
                    "$typeKey::$stemKey::${list.joinToString("|")}"
                }
            }
        } catch (_: Exception) {
            ""
        }
    }

    fun isQuestionContentEquivalent(existingJson: String?, incomingJson: String?): Boolean {
        if (existingJson.isNullOrBlank() || incomingJson.isNullOrBlank()) return false
        return try {
            val existing = JSONObject(existingJson)
            val incoming = JSONObject(incomingJson)

            if (existing.optString("type", "") != incoming.optString("type", "")) {
                return false
            }
            if (normalizeQuestionStemKey(existing.optString("questionEn", "")) !=
                normalizeQuestionStemKey(incoming.optString("questionEn", ""))
            ) {
                return false
            }
            if (trimmedField(incoming, "questionAr").isNotEmpty() &&
                trimmedField(existing, "questionAr").isEmpty()
            ) {
                return false
            }
            if (trimmedField(incoming, "explanationAr").isNotEmpty() &&
                trimmedField(existing, "explanationAr").isEmpty()
            ) {
                return false
            }
            val inExpEn = trimmedField(incoming, "explanationEn")
            val exExpEn = trimmedField(existing, "explanationEn")
            if (inExpEn.isNotEmpty() &&
                inExpEn != PLACEHOLDER_EXPLANATION &&
                (exExpEn.isEmpty() || exExpEn == PLACEHOLDER_EXPLANATION)
            ) {
                return false
            }
            if (trimmedField(incoming, "imageUrl").isNotEmpty() &&
                trimmedField(existing, "imageUrl").isEmpty()
            ) {
                return false
            }
            val inMasks = incoming.optJSONArray("occlusionMasks")?.length() ?: 0
            val exMasks = existing.optJSONArray("occlusionMasks")?.length() ?: 0
            if (inMasks > 0 && inMasks != exMasks) {
                return false
            }
            if (hasNonEmptyField(incoming, "topicId") && !hasNonEmptyField(existing, "topicId")) {
                return false
            }
            if (hasNonEmptyField(incoming, "subjectId") && !hasNonEmptyField(existing, "subjectId")) {
                return false
            }
            if (hasNonEmptyField(incoming, "blockId") && !hasNonEmptyField(existing, "blockId")) {
                return false
            }

            val existingCorrect = toUpperStringList(existing.optJSONArray("correctOptionKeys"))
                .sorted()
                .joinToString(",")
            val incomingCorrect = toUpperStringList(incoming.optJSONArray("correctOptionKeys"))
                .sorted()
                .joinToString(",")
            existingCorrect == incomingCorrect
        } catch (_: Exception) {
            false
        }
    }

    fun scoreQuizAttemptJson(totalQuestions: Int, answersJson: String?): String {
        val safeTotal = max(0, totalQuestions)
        var correctCount = 0
        try {
            if (!answersJson.isNullOrBlank()) {
                val arr = JSONArray(answersJson)
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    if (item.optBoolean("isCorrect", false)) {
                        correctCount++
                    }
                }
            }
        } catch (_: Exception) {
            // keep default 0
        }
        val wrongCount = max(0, safeTotal - correctCount)
        val scorePercent = if (safeTotal > 0) {
            ((correctCount.toDouble() / safeTotal.toDouble()) * 100.0).roundToInt()
        } else {
            0
        }
        return JSONObject()
            .put("totalQuestions", safeTotal)
            .put("correctCount", correctCount)
            .put("wrongCount", wrongCount)
            .put("scorePercent", scorePercent)
            .toString()
    }
}
