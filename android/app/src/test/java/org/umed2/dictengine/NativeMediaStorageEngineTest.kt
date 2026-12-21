package org.umed2.dictengine

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.engine.NativeMediaStorageEngine

class NativeMediaStorageEngineTest {

    @Test
    fun normalizeMediaMimeType_handlesDataUrlsExtensionsAndFallbacks() {
        assertEquals(
            "image/webp",
            NativeMediaStorageEngine.normalizeMediaMimeType("", "", "data:image/webp;base64,UklGR==")
        )
        assertEquals(
            "application/pdf",
            NativeMediaStorageEngine.normalizeMediaMimeType("application/octet-stream", "chapter1.pdf", "")
        )
        assertEquals(
            "image/svg+xml",
            NativeMediaStorageEngine.normalizeMediaMimeType("", "", "https://example.org/heart.svg?v=2")
        )
        assertEquals(
            "application/octet-stream",
            NativeMediaStorageEngine.normalizeMediaMimeType("", "unknown_file", "")
        )
    }

    @Test
    fun detectExternalMediaKind_identifiesEmbedsAndDirectMedia() {
        val yt = JSONObject(
            NativeMediaStorageEngine.detectExternalMediaKindJson("https://youtu.be/dQw4w9WgXcQ", "", "")
        )
        assertEquals("video_embed", yt.getString("kind"))
        assertEquals("https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0", yt.getString("embedUrl"))

        val pdf = JSONObject(
            NativeMediaStorageEngine.detectExternalMediaKindJson("https://example.org/docs/atlas.pdf", "", "")
        )
        assertEquals("pdf", pdf.getString("kind"))
        assertEquals("application/pdf", pdf.getString("mimeType"))
        assertEquals("atlas.pdf", pdf.getString("suggestedFileName"))
    }

    @Test
    fun isDownloadableMediaUrl_rejectsEmbedsAndHtmlDataUrls() {
        assertTrue(NativeMediaStorageEngine.isDownloadableMediaUrl("https://example.org/pic.png", "", ""))
        assertTrue(NativeMediaStorageEngine.isDownloadableMediaUrl("https://example.org/notes.epub", "", ""))
        assertFalse(NativeMediaStorageEngine.isDownloadableMediaUrl("https://youtu.be/dQw4w9WgXcQ", "", ""))
        assertFalse(NativeMediaStorageEngine.isDownloadableMediaUrl("data:text/html;base64,PGgxPg==", "", ""))
    }
}
