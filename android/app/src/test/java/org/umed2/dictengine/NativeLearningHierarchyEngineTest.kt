package org.umed2.dictengine

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.umed2.dictengine.engine.NativeLearningHierarchyEngine

class NativeLearningHierarchyEngineTest {

    @Test
    fun resolveEffectiveTopicHierarchy_healsMissingBlockIdFromParentSubject() {
        val topic = JSONObject()
            .put("id", "tp-heart-failure")
            .put("subjectId", "subj-cardiology")
            .put("blockId", "")
            .toString()
        val subjects = JSONArray()
            .put(JSONObject().put("id", "subj-cardiology").put("blockId", "block-clinical-medicine"))
            .toString()

        val result = JSONObject(NativeLearningHierarchyEngine.resolveEffectiveTopicHierarchyJson(topic, subjects))
        assertEquals("block-clinical-medicine", result.getString("blockId"))
        assertEquals("subj-cardiology", result.getString("subjectId"))
    }

    @Test
    fun splitBilingualHeading_handlesEmDashInBothOrders() {
        val enFirst = JSONObject(
            NativeLearningHierarchyEngine.splitBilingualHeadingJson("Pathophysiology — الفيزيولوجيا المرضية")
        )
        assertEquals("Pathophysiology", enFirst.getString("headingEn"))
        assertEquals("الفيزيولوجيا المرضية", enFirst.getString("headingAr"))

        val arFirst = JSONObject(
            NativeLearningHierarchyEngine.splitBilingualHeadingJson("التشخيص — Diagnosis")
        )
        assertEquals("Diagnosis", arFirst.getString("headingEn"))
        assertEquals("التشخيص", arFirst.getString("headingAr"))
    }

    @Test
    fun normalizeAcademicBookResource_infersFormatAndBackfillsFields() {
        val raw = JSONObject()
            .put("id", "book-1")
            .put("titleEn", "Harrison Internal Medicine")
            .put("url", "https://example.org/harrison.epub")
            .put("year", 2025)
            .toString()

        val normalized = JSONObject(NativeLearningHierarchyEngine.normalizeAcademicBookResourceJson(raw))
        assertEquals("epub", normalized.getString("format"))
        assertEquals("epub", normalized.getString("fileFormat"))
        assertEquals("https://example.org/harrison.epub", normalized.getString("downloadUrl"))
        assertEquals("https://example.org/harrison.epub", normalized.getString("pdfUrl"))
        assertEquals(2025, normalized.getInt("publicationYear"))
        assertEquals("Harrison Internal Medicine", normalized.getString("titleAr"))
    }

    @Test
    fun normalizeAcademicExamPackage_synchronizesPassingPercentage() {
        val raw = JSONObject()
            .put("id", "exam-1")
            .put("titleAr", "اختبار الباطنية")
            .put("passingPercent", 75)
            .toString()

        val normalized = JSONObject(NativeLearningHierarchyEngine.normalizeAcademicExamPackageJson(raw))
        assertEquals("اختبار الباطنية", normalized.getString("titleEn"))
        assertEquals(75, normalized.getInt("passingScorePercent"))
        assertEquals(75, normalized.getInt("passingPercent"))
    }

    @Test
    fun normalizeMediaAssetRecord_infersKindFormatAndLinkedTopicId() {
        val raw = JSONObject()
            .put("id", "media-1")
            .put("fileName", "ecg_diagram.svg")
            .put("mediaUrl", "https://example.org/assets/ecg_diagram.svg")
            .put("linkedEntityType", "topic")
            .put("linkedEntityId", "tp-ecg")
            .toString()

        val normalized = JSONObject(NativeLearningHierarchyEngine.normalizeMediaAssetRecordJson(raw))
        assertEquals("diagram", normalized.getString("kind"))
        assertEquals("diagram", normalized.getString("mediaType"))
        assertEquals("svg", normalized.getString("format"))
        assertEquals("tp-ecg", normalized.getString("topicId"))
        assertEquals("ecg_diagram.svg", normalized.getString("titleEn"))
        assertEquals("ecg_diagram.svg", normalized.getString("titleAr"))
    }
}
