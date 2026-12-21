package org.umed2.dictengine.engine

import org.json.JSONObject
import java.net.URI
import java.net.URLDecoder
import java.util.Locale

/**
 * Native Kotlin Media Classification, MIME Normalization & URL Validation Engine.
 *
 * Provides 1:1 parity with normalizeMediaMimeType, detectExternalMediaKind, and
 * isDownloadableMediaUrl in src/services/mediaStorageService.ts behind the exact existing UI.
 */
object NativeMediaStorageEngine {

    private val VALID_MIME_REGEX = Regex("^[a-z0-9.+-]+/[a-z0-9.+-]+$", RegexOption.IGNORE_CASE)
    private val YOUTUBE_REGEX = Regex(
        "(?:youtube\\.com/(?:watch\\?(?:.*&)?v=|embed/|shorts/|live/)|youtu\\.be/)([a-zA-Z0-9_-]{6,15})",
        RegexOption.IGNORE_CASE
    )
    private val VIMEO_REGEX = Regex("vimeo\\.com/(?:video/)?(\\d{5,15})", RegexOption.IGNORE_CASE)
    private val GDRIVE_REGEX = Regex("drive\\.google\\.com/file/d/([a-zA-Z0-9_-]+)", RegexOption.IGNORE_CASE)
    private val IMAGE_EXT_REGEX = Regex("\\.(png|jpe?g|gif|webp|svg|bmp|avif)$", RegexOption.IGNORE_CASE)
    private val VIDEO_EXT_REGEX = Regex("\\.(mp4|webm|ogg|mov|m4v|mkv)$", RegexOption.IGNORE_CASE)
    private val AUDIO_EXT_REGEX = Regex("\\.(mp3|wav|ogg|m4a|aac|flac|opus)$", RegexOption.IGNORE_CASE)
    private val PDF_EXT_REGEX = Regex("\\.pdf$", RegexOption.IGNORE_CASE)
    private val TEXT_DOC_EXT_REGEX = Regex("\\.(txt|json|csv|md|xml)$", RegexOption.IGNORE_CASE)
    private val DOWNLOADABLE_DOC_EXT_REGEX = Regex(
        "\\.(txt|json|csv|md|xml|epub|zip|docx?|xlsx?|pptx?)$",
        RegexOption.IGNORE_CASE
    )

    fun normalizeMediaMimeType(
        explicitMime: String?,
        fileName: String?,
        urlOrContent: String?
    ): String {
        val trimmedUrl = (urlOrContent ?: "").trim()
        if (trimmedUrl.startsWith("data:")) {
            val commaIdx = trimmedUrl.indexOf(',')
            val header = if (commaIdx != -1) trimmedUrl.substring(5, commaIdx) else trimmedUrl.substring(5)
            val headerMime = header.substringBefore(';').trim().lowercase(Locale.ROOT)
            if (VALID_MIME_REGEX.matches(headerMime)) {
                return headerMime
            }
        }

        val cleanExplicit = (explicitMime ?: "").substringBefore(';').trim().lowercase(Locale.ROOT)
        if (cleanExplicit.isNotEmpty() &&
            cleanExplicit != "application/octet-stream" &&
            VALID_MIME_REGEX.matches(cleanExplicit)
        ) {
            return cleanExplicit
        }

        val targetName = (fileName?.ifEmpty { null }
            ?: trimmedUrl.substringBefore('?').substringBefore('#'))
            .lowercase(Locale.ROOT)

        when {
            targetName.endsWith(".pdf") -> return "application/pdf"
            targetName.endsWith(".svg") -> return "image/svg+xml"
            targetName.endsWith(".png") -> return "image/png"
            targetName.endsWith(".jpg") || targetName.endsWith(".jpeg") -> return "image/jpeg"
            targetName.endsWith(".webp") -> return "image/webp"
            targetName.endsWith(".gif") -> return "image/gif"
            targetName.endsWith(".mp4") -> return "video/mp4"
            targetName.endsWith(".webm") -> return "video/webm"
            targetName.endsWith(".mov") -> return "video/quicktime"
            targetName.endsWith(".mp3") -> return "audio/mpeg"
            targetName.endsWith(".wav") -> return "audio/wav"
            targetName.endsWith(".ogg") -> return "audio/ogg"
            targetName.endsWith(".m4a") -> return "audio/mp4"
            targetName.endsWith(".json") -> return "application/json"
            targetName.endsWith(".csv") -> return "text/csv"
            targetName.endsWith(".md") -> return "text/markdown"
            targetName.endsWith(".txt") -> return "text/plain"
            targetName.endsWith(".epub") -> return "application/epub+zip"
            targetName.endsWith(".zip") -> return "application/zip"
        }

        if (cleanExplicit.contains("text") || cleanExplicit.contains("study sheet")) {
            return "text/plain"
        }
        if (cleanExplicit.contains("json")) {
            return "application/json"
        }
        if (cleanExplicit.contains("pdf")) {
            return "application/pdf"
        }

        return if (cleanExplicit.isNotEmpty() && VALID_MIME_REGEX.matches(cleanExplicit)) {
            cleanExplicit
        } else {
            "application/octet-stream"
        }
    }

    fun detectExternalMediaKindJson(
        rawUrl: String?,
        explicitMime: String?,
        explicitFileName: String?
    ): String {
        val url = (rawUrl ?: "").trim()
        val lower = url.lowercase(Locale.ROOT).substringBefore('?').substringBefore('#')
        val mimeLower = (explicitMime ?: "").lowercase(Locale.ROOT)
        val nowMs = System.currentTimeMillis()

        var fallbackName = explicitFileName ?: ""
        if (fallbackName.isEmpty() && url.startsWith("http")) {
            try {
                val parsed = URI(url)
                val path = parsed.rawPath ?: ""
                val lastSeg = path.split('/').lastOrNull { it.isNotEmpty() } ?: ""
                if (lastSeg.isNotEmpty()) {
                    fallbackName = URLDecoder.decode(lastSeg, "UTF-8")
                }
            } catch (_: Exception) {
                // ignore malformed URL
            }
        }

        val ytMatch = YOUTUBE_REGEX.find(url)
        if (ytMatch != null) {
            val id = ytMatch.groupValues[1]
            return JSONObject()
                .put("kind", "video_embed")
                .put("mimeType", "text/html")
                .put("embedUrl", "https://www.youtube.com/embed/$id?rel=0")
                .put("suggestedFileName", fallbackName.ifEmpty { "youtube-$id.mp4" })
                .toString()
        }

        val vimeoMatch = VIMEO_REGEX.find(url)
        if (vimeoMatch != null) {
            val id = vimeoMatch.groupValues[1]
            return JSONObject()
                .put("kind", "video_embed")
                .put("mimeType", "text/html")
                .put("embedUrl", "https://player.vimeo.com/video/$id")
                .put("suggestedFileName", fallbackName.ifEmpty { "vimeo-$id.mp4" })
                .toString()
        }

        val gdriveMatch = GDRIVE_REGEX.find(url)
        if (gdriveMatch != null) {
            val id = gdriveMatch.groupValues[1]
            return JSONObject()
                .put("kind", "video_embed")
                .put("mimeType", "text/html")
                .put("embedUrl", "https://drive.google.com/file/d/$id/preview")
                .put("suggestedFileName", fallbackName.ifEmpty { "gdrive-$id.pdf" })
                .toString()
        }

        if (mimeLower.startsWith("image/") ||
            IMAGE_EXT_REGEX.containsMatchIn(lower) ||
            url.startsWith("data:image/")
        ) {
            val mime = normalizeMediaMimeType(explicitMime, fallbackName, url).ifEmpty { "image/png" }
            val suggested = fallbackName.ifEmpty {
                if (url.contains("svg") || mimeLower.contains("svg")) {
                    "medical-diagram-$nowMs.svg"
                } else {
                    "medical-image-$nowMs.png"
                }
            }
            return JSONObject()
                .put("kind", "image")
                .put("mimeType", mime)
                .put("suggestedFileName", suggested)
                .toString()
        }

        if (mimeLower.startsWith("video/") ||
            VIDEO_EXT_REGEX.containsMatchIn(lower) ||
            url.startsWith("data:video/")
        ) {
            val mime = normalizeMediaMimeType(explicitMime, fallbackName, url).ifEmpty { "video/mp4" }
            return JSONObject()
                .put("kind", "video_direct")
                .put("mimeType", mime)
                .put("suggestedFileName", fallbackName.ifEmpty { "medical-video-$nowMs.mp4" })
                .toString()
        }

        if (mimeLower.startsWith("audio/") ||
            AUDIO_EXT_REGEX.containsMatchIn(lower) ||
            url.startsWith("data:audio/")
        ) {
            val mime = normalizeMediaMimeType(explicitMime, fallbackName, url).ifEmpty { "audio/mpeg" }
            return JSONObject()
                .put("kind", "audio")
                .put("mimeType", mime)
                .put("suggestedFileName", fallbackName.ifEmpty { "medical-audio-$nowMs.mp3" })
                .toString()
        }

        if (mimeLower == "application/pdf" ||
            PDF_EXT_REGEX.containsMatchIn(lower) ||
            url.startsWith("data:application/pdf")
        ) {
            return JSONObject()
                .put("kind", "pdf")
                .put("mimeType", "application/pdf")
                .put("suggestedFileName", fallbackName.ifEmpty { "medical-document-$nowMs.pdf" })
                .toString()
        }

        if (TEXT_DOC_EXT_REGEX.containsMatchIn(lower)) {
            return JSONObject()
                .put("kind", "link")
                .put("mimeType", normalizeMediaMimeType(explicitMime, fallbackName, url))
                .put("suggestedFileName", fallbackName.ifEmpty { "resource-$nowMs.txt" })
                .toString()
        }

        val fallbackMime = if (!explicitMime.isNullOrBlank() &&
            VALID_MIME_REGEX.matches(explicitMime.substringBefore(';').trim())
        ) {
            explicitMime
        } else {
            "text/html"
        }

        return JSONObject()
            .put("kind", "link")
            .put("mimeType", fallbackMime)
            .put("suggestedFileName", fallbackName.ifEmpty { "resource-$nowMs" })
            .toString()
    }

    fun isDownloadableMediaUrl(
        rawUrl: String?,
        explicitMime: String?,
        explicitFileName: String?
    ): Boolean {
        val cleanUrl = (rawUrl ?: "").trim()
        if (cleanUrl.isEmpty()) return false
        if (cleanUrl.startsWith("data:")) {
            return !cleanUrl.lowercase(Locale.ROOT).startsWith("data:text/html")
        }
        val detected = JSONObject(detectExternalMediaKindJson(cleanUrl, explicitMime, explicitFileName))
        val kind = detected.optString("kind", "link")
        if (kind == "video_embed") return false
        if (kind == "image" || kind == "video_direct" || kind == "audio" || kind == "pdf") {
            return true
        }
        val lowerPath = cleanUrl.lowercase(Locale.ROOT).substringBefore('?').substringBefore('#')
        if (DOWNLOADABLE_DOC_EXT_REGEX.containsMatchIn(lowerPath)) {
            return true
        }
        val mimeLower = (explicitMime ?: "").lowercase(Locale.ROOT)
        if (mimeLower.isNotEmpty() &&
            mimeLower != "text/html" &&
            mimeLower != "application/octet-stream" &&
            VALID_MIME_REGEX.matches(mimeLower.substringBefore(';').trim())
        ) {
            return true
        }
        return false
    }
}
