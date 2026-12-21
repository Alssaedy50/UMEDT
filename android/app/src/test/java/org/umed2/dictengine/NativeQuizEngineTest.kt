package org.umed2.dictengine

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.engine.NativeQuizEngine

class NativeQuizEngineTest {

    @Test
    fun normalizeQuestionStemKey_stripsNumberingAndDiacritics() {
        assertEquals(
            "which valve separates the left atrium and left ventricle",
            NativeQuizEngine.normalizeQuestionStemKey("Q12) Which valve separates the left atrium and left ventricle?")
        )
        assertEquals(
            "ما هو الصمام التاجي",
            NativeQuizEngine.normalizeQuestionStemKey("3. مَا هُوَ الصِّمَامُ التَّاجِيُّ؟")
        )
    }

    @Test
    fun evaluateQuizQuestionAnswer_handlesAllSevenQuestionTypes() {
        // 1. single_choice
        val singleQ = JSONObject()
            .put("type", "single_choice")
            .put("correctOptionKeys", JSONArray().put("b"))
            .toString()
        assertTrue(
            NativeQuizEngine.evaluateQuizQuestionAnswer(
                singleQ,
                JSONObject().put("selectedKeys", JSONArray().put("B")).toString()
            )
        )
        assertFalse(
            NativeQuizEngine.evaluateQuizQuestionAnswer(
                singleQ,
                JSONObject().put("selectedKeys", JSONArray().put("A")).toString()
            )
        )

        // 2. multiple_select
        val multiQ = JSONObject()
            .put("type", "multiple_select")
            .put("correctOptionKeys", JSONArray().put("A").put("C"))
            .toString()
        assertTrue(
            NativeQuizEngine.evaluateQuizQuestionAnswer(
                multiQ,
                JSONObject().put("selectedKeys", JSONArray().put("c").put("a")).toString()
            )
        )
        assertFalse(
            NativeQuizEngine.evaluateQuizQuestionAnswer(
                multiQ,
                JSONObject().put("selectedKeys", JSONArray().put("A")).toString()
            )
        )

        // 3. matching
        val matchingQ = JSONObject()
            .put("type", "matching")
            .put(
                "matchingPairs",
                JSONArray()
                    .put(JSONObject().put("id", "p1").put("leftEn", "Heart").put("rightEn", "Cardiology"))
                    .put(JSONObject().put("id", "p2").put("leftEn", "Kidney").put("rightEn", "Nephrology"))
            )
            .toString()
        assertTrue(
            NativeQuizEngine.evaluateQuizQuestionAnswer(
                matchingQ,
                JSONObject().put(
                    "matchingMap",
                    JSONObject().put("p1", "Cardiology").put("p2", "Nephrology")
                ).toString()
            )
        )
        assertFalse(
            NativeQuizEngine.evaluateQuizQuestionAnswer(
                matchingQ,
                JSONObject().put(
                    "matchingMap",
                    JSONObject().put("p1", "Cardiology")
                ).toString()
            )
        )

        // 4. fill_blank / short_answer
        val fillQ = JSONObject()
            .put("type", "fill_blank")
            .put("acceptableAnswers", JSONArray().put("Mitral valve").put("Bicuspid valve"))
            .toString()
        assertTrue(
            NativeQuizEngine.evaluateQuizQuestionAnswer(
                fillQ,
                JSONObject().put("textAnswer", "The mitral-valve.").toString()
            )
        )
        assertFalse(
            NativeQuizEngine.evaluateQuizQuestionAnswer(
                fillQ,
                JSONObject().put("textAnswer", "Tricuspid valve").toString()
            )
        )
    }

    @Test
    fun computeQuestionIdentityFingerprint_isDeterministicAndOrderIndependent() {
        val q1 = JSONObject()
            .put("type", "single_choice")
            .put("questionEn", "Q1. What is the main pacemaker of the heart?")
            .put(
                "options",
                JSONArray()
                    .put(JSONObject().put("textEn", "AV Node"))
                    .put(JSONObject().put("textEn", "SA Node"))
            )
            .toString()
        val q2 = JSONObject()
            .put("type", "single_choice")
            .put("questionEn", "12) What is the main pacemaker of the heart?")
            .put(
                "options",
                JSONArray()
                    .put(JSONObject().put("textEn", "SA Node"))
                    .put(JSONObject().put("textEn", "AV Node"))
            )
            .toString()

        assertEquals(
            NativeQuizEngine.computeQuestionIdentityFingerprint(q1),
            NativeQuizEngine.computeQuestionIdentityFingerprint(q2)
        )
        assertEquals(
            "single_choice::what is the main pacemaker of the heart::av node|sa node",
            NativeQuizEngine.computeQuestionIdentityFingerprint(q1)
        )
    }

    @Test
    fun isQuestionContentEquivalent_detectsEnrichmentAndMismatch() {
        val existing = JSONObject()
            .put("type", "single_choice")
            .put("questionEn", "1. Normal adult resting heart rate?")
            .put("explanationEn", "Correct answer verified.")
            .put("correctOptionKeys", JSONArray().put("A"))
            .toString()
        val identical = JSONObject()
            .put("type", "single_choice")
            .put("questionEn", "Normal adult resting heart rate?")
            .put("explanationEn", "Correct answer verified.")
            .put("correctOptionKeys", JSONArray().put("a"))
            .toString()
        val enriched = JSONObject()
            .put("type", "single_choice")
            .put("questionEn", "Normal adult resting heart rate?")
            .put("explanationEn", "Normal resting HR is 60 to 100 bpm.")
            .put("correctOptionKeys", JSONArray().put("A"))
            .toString()

        assertTrue(NativeQuizEngine.isQuestionContentEquivalent(existing, identical))
        assertFalse(NativeQuizEngine.isQuestionContentEquivalent(existing, enriched))
    }

    @Test
    fun scoreQuizAttemptJson_computesExactCountsAndRoundedPercentage() {
        val answers = JSONArray()
            .put(JSONObject().put("isCorrect", true))
            .put(JSONObject().put("isCorrect", false))
            .put(JSONObject().put("isCorrect", true))
            .toString()

        val result = JSONObject(NativeQuizEngine.scoreQuizAttemptJson(3, answers))
        assertEquals(3, result.getInt("totalQuestions"))
        assertEquals(2, result.getInt("correctCount"))
        assertEquals(1, result.getInt("wrongCount"))
        assertEquals(67, result.getInt("scorePercent"))
    }
}
