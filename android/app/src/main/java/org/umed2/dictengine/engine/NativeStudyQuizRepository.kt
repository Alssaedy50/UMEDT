package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import org.umed2.dictengine.storage.NativeUmedtDatabase
import java.util.Locale

data class NativeFlashcardTerm(
    val id: String,
    val term: String,
    val arabic: String,
    val definitionEn: String,
    val definitionAr: String,
    val category: String,
    val system: String,
    val pronunciation: String,
    val favorite: Boolean,
    val mastered: Boolean
)

data class NativeQuizOption(
    val key: String,
    val textEn: String,
    val textAr: String
)

data class NativeQuizQuestion(
    val id: String,
    val type: String,
    val questionEn: String,
    val questionAr: String,
    val options: List<NativeQuizOption>,
    val correctOptionKeys: List<String>,
    val acceptableAnswers: List<String>,
    val explanationEn: String,
    val explanationAr: String,
    val difficulty: String,
    val sourceLabel: String
)

data class NativeQuizAttemptSummary(
    val id: String,
    val scorePercent: Int,
    val correctCount: Int,
    val totalQuestions: Int,
    val completedAt: String
)

data class NativeStudyQuizSnapshot(
    val terms: List<NativeFlashcardTerm>,
    val questions: List<NativeQuizQuestion>,
    val attempts: List<NativeQuizAttemptSummary>
)

object NativeStudyQuizRepository {

    const val TERMS_STORAGE_KEY = "dictengine_umd_terms_v2"
    const val QUIZ_QUESTIONS_STORAGE_KEY = "dictengine_umd_quiz_questions_v2"
    const val QUIZ_ATTEMPTS_STORAGE_KEY = "dictengine_umd_quiz_attempts_v2"

    private fun JSONObject?.str(key: String): String =
        this?.optString(key, "")?.trim() ?: ""

    private fun JSONObject?.strList(key: String): List<String> {
        val arr = this?.optJSONArray(key) ?: return emptyList()
        val out = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val v = arr.optString(i, "").trim()
            if (v.isNotEmpty()) out.add(v)
        }
        return out
    }

    fun parseTermsJson(rawJson: String?): List<NativeFlashcardTerm> {
        if (rawJson.isNullOrBlank()) return emptyList()
        val out = ArrayList<NativeFlashcardTerm>()
        try {
            val arr = JSONArray(rawJson)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val term = obj.str("term").ifEmpty { obj.str("en") }
                if (term.isEmpty()) continue
                val arabic = obj.str("arabic").ifEmpty {
                    obj.str("arabicShort").ifEmpty { obj.str("ar") }
                }
                out.add(
                    NativeFlashcardTerm(
                        id = obj.str("id").ifEmpty { "term-$i" },
                        term = term,
                        arabic = arabic,
                        definitionEn = obj.str("definitionEn").ifEmpty { obj.str("definition") },
                        definitionAr = obj.str("definitionAr"),
                        category = obj.str("category"),
                        system = obj.str("system"),
                        pronunciation = obj.str("pronunciation"),
                        favorite = obj.optBoolean("favorite", false),
                        mastered = obj.optBoolean("mastered", false)
                    )
                )
            }
        } catch (_: Exception) {
        }
        return out
    }

    fun parseQuizQuestionsJson(rawJson: String?): List<NativeQuizQuestion> {
        if (rawJson.isNullOrBlank()) return emptyList()
        val out = ArrayList<NativeQuizQuestion>()
        try {
            val arr = JSONArray(rawJson)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val qEn = obj.str("questionEn")
                val qAr = obj.str("questionAr")
                if (qEn.isEmpty() && qAr.isEmpty()) continue

                val optArr = obj.optJSONArray("options")
                val options = ArrayList<NativeQuizOption>()
                if (optArr != null) {
                    for (j in 0 until optArr.length()) {
                        val o = optArr.optJSONObject(j) ?: continue
                        val key = o.str("key").ifEmpty { ('A' + j).toString() }
                        options.add(
                            NativeQuizOption(
                                key = key,
                                textEn = o.str("textEn"),
                                textAr = o.str("textAr")
                            )
                        )
                    }
                }

                out.add(
                    NativeQuizQuestion(
                        id = obj.str("id").ifEmpty { "q-$i" },
                        type = obj.str("type").ifEmpty { "single_choice" },
                        questionEn = qEn,
                        questionAr = qAr,
                        options = options,
                        correctOptionKeys = obj.strList("correctOptionKeys").map { it.uppercase(Locale.ROOT) },
                        acceptableAnswers = obj.strList("acceptableAnswers"),
                        explanationEn = obj.str("explanationEn"),
                        explanationAr = obj.str("explanationAr"),
                        difficulty = obj.str("difficulty").lowercase(Locale.ROOT),
                        sourceLabel = obj.str("sourceLabel")
                    )
                )
            }
        } catch (_: Exception) {
        }
        return out
    }

    fun parseQuizAttemptsJson(rawJson: String?): List<NativeQuizAttemptSummary> {
        if (rawJson.isNullOrBlank()) return emptyList()
        val out = ArrayList<NativeQuizAttemptSummary>()
        try {
            val arr = JSONArray(rawJson)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val total = obj.optInt("totalQuestions", 0)
                val correct = obj.optInt("correctCount", 0)
                val pct = if (obj.has("scorePercent")) {
                    obj.optInt("scorePercent", 0)
                } else if (total > 0) {
                    (correct * 100) / total
                } else {
                    0
                }
                out.add(
                    NativeQuizAttemptSummary(
                        id = obj.str("id").ifEmpty { "att-$i" },
                        scorePercent = pct.coerceIn(0, 100),
                        correctCount = correct,
                        totalQuestions = total,
                        completedAt = obj.str("completedAt")
                    )
                )
            }
        } catch (_: Exception) {
        }
        return out
    }

    fun loadSnapshot(database: NativeUmedtDatabase): NativeStudyQuizSnapshot {
        return NativeStudyQuizSnapshot(
            terms = parseTermsJson(database.getItem(TERMS_STORAGE_KEY)),
            questions = parseQuizQuestionsJson(database.getItem(QUIZ_QUESTIONS_STORAGE_KEY)),
            attempts = parseQuizAttemptsJson(database.getItem(QUIZ_ATTEMPTS_STORAGE_KEY))
        )
    }

    fun filterFlashcards(terms: List<NativeFlashcardTerm>, mode: String): List<NativeFlashcardTerm> {
        return when (mode) {
            "favorites" -> terms.filter { it.favorite }
            "unmastered" -> terms.filter { !it.mastered }
            else -> terms
        }
    }

    fun filterQuestions(questions: List<NativeQuizQuestion>, difficulty: String): List<NativeQuizQuestion> {
        if (difficulty.isBlank() || difficulty == "all") return questions
        return questions.filter { it.difficulty == difficulty.lowercase(Locale.ROOT) }
    }

    fun evaluateQuizAnswer(
        question: NativeQuizQuestion,
        selectedKeys: Set<String>,
        textAnswer: String
    ): Boolean {
        if (question.type == "fill_blank" || question.type == "short_answer") {
            val normUser = textAnswer.trim().lowercase(Locale.ROOT)
            if (normUser.isEmpty()) return false
            return question.acceptableAnswers.any { ans ->
                ans.trim().lowercase(Locale.ROOT) == normUser
            }
        }
        val expected = question.correctOptionKeys.map { it.trim().uppercase(Locale.ROOT) }.toSet()
        val actual = selectedKeys.map { it.trim().uppercase(Locale.ROOT) }.toSet()
        return expected.isNotEmpty() && expected == actual
    }
}
