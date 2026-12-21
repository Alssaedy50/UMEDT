package org.umed2.dictengine

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.engine.NativeTelegramBackupEngine

class NativeTelegramBackupEngineTest {

    @Test
    fun maskAndRedactBotToken_neverLeaksSecret() {
        val sampleToken = "123456789:AAH1234567890abcdefghijklmnop_XYZ"
        val masked = NativeTelegramBackupEngine.maskBotTokenForDisplay("  $sampleToken\u200B ")
        assertEquals("1234••••••••••••XYZ", masked)

        val logLine = "Request failed for https://api.telegram.org/bot$sampleToken/sendDocument"
        val redacted = NativeTelegramBackupEngine.redactBotTokenFromText(logLine, sampleToken)
        assertFalse(redacted.contains("AAH1234567890"))
        assertTrue(redacted.contains("[REDACTED_BOT_TOKEN]"))
    }

    @Test
    fun stripBinaryMediaFromTopics_replacesInlineDataUrlsWithIdbRefs() {
        val topics = JSONArray().put(
            JSONObject()
                .put("id", "tp-1")
                .put(
                    "images",
                    JSONArray().put(
                        JSONObject()
                            .put("id", "img-1")
                            .put("url", "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==")
                    )
                )
                .put(
                    "sections",
                    JSONArray().put(
                        JSONObject()
                            .put("id", "sec-1")
                            .put(
                                "contentBlocks",
                                JSONArray().put(
                                    JSONObject()
                                        .put("id", "blk-1")
                                        .put("mediaUrl", "data:application/pdf;base64,JVBERi0xLjQK")
                                )
                            )
                    )
                )
        ).toString()

        val stripped = JSONArray(NativeTelegramBackupEngine.stripBinaryMediaFromTopicsForBackupJson(topics))
        val topic = stripped.getJSONObject(0)
        val img = topic.getJSONArray("images").getJSONObject(0)
        assertEquals("idb://img-ref-tp-1-img-1", img.getString("url"))
        assertEquals("image/jpeg", img.getString("mimeType"))
        assertTrue(img.getBoolean("isLocalMediaRef"))

        val blk = topic.getJSONArray("sections").getJSONObject(0).getJSONArray("contentBlocks").getJSONObject(0)
        assertEquals("idb://blk-media-blk-1", blk.getString("mediaUrl"))
        assertEquals("application/pdf", blk.getString("mediaMimeType"))
        assertTrue(blk.getBoolean("isLocalMediaRef"))
    }

    @Test
    fun stripBinaryMediaFromBooks_replacesInlinePdfAndDropsInlineCover() {
        val books = JSONArray().put(
            JSONObject()
                .put("id", "bk-1")
                .put("titleEn", "Clinical Anatomy")
                .put("downloadUrl", "data:application/pdf;base64,JVBERi0xLjQK")
                .put("coverUrl", "data:image/png;base64,iVBORw0KGgo=")
        ).toString()

        val stripped = JSONArray(NativeTelegramBackupEngine.stripBinaryMediaFromBooksForBackupJson(books))
        val bk = stripped.getJSONObject(0)
        assertEquals("idb://bk-1", bk.getString("downloadUrl"))
        assertEquals("idb://bk-1", bk.getString("pdfUrl"))
        assertFalse(bk.has("coverUrl"))
    }

    @Test
    fun isScheduleDueByElapsedHours_matchesAllIntervals() {
        assertTrue(NativeTelegramBackupEngine.isScheduleDueByElapsedHours("1h", 0.0, 1.0))
        assertFalse(NativeTelegramBackupEngine.isScheduleDueByElapsedHours("6h", 0.0, 5.9))
        assertTrue(NativeTelegramBackupEngine.isScheduleDueByElapsedHours("daily", 0.0, 24.5))
        assertTrue(NativeTelegramBackupEngine.isScheduleDueByElapsedHours("custom_hours", 0.1, 0.25))
        assertFalse(NativeTelegramBackupEngine.isScheduleDueByElapsedHours("off", 0.0, 999.0))
    }
}
