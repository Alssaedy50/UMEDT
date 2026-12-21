package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max

/**
 * Native Kotlin Telegram Backup Sanitization, Token Redaction & Schedule Engine.
 *
 * Provides 1:1 parity with core privacy redaction, inline binary media stripping,
 * and scheduled backup due checks in src/services/telegramBackupService.ts
 * behind the exact existing UMEDT UI.
 */
object NativeTelegramBackupEngine {

    private val ZERO_WIDTH_AND_SPACE_REGEX = Regex("[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2069\\uFEFF\\s]")
    private val BOT_URL_TOKEN_REGEX = Regex("bot\\d{6,15}:[A-Za-z0-9_-]{20,}")
    private val RAW_BOT_TOKEN_REGEX = Regex("\\b\\d{6,15}:[A-Za-z0-9_-]{25,}\\b")

    fun sanitizeTelegramInput(raw: String?): String {
        return (raw ?: "")
            .replace(ZERO_WIDTH_AND_SPACE_REGEX, "")
            .trim()
    }

    fun maskBotTokenForDisplay(token: String?): String {
        val clean = sanitizeTelegramInput(token)
        if (clean.isEmpty()) return ""
        if (clean.length <= 8) return "••••••••"
        return "${clean.substring(0, 4)}••••••••••••${clean.substring(clean.length - 3)}"
    }

    fun redactBotTokenFromText(text: String?, token: String?): String {
        var output = text ?: ""
        val cleanToken = sanitizeTelegramInput(token)
        if (cleanToken.length >= 6) {
            output = output.replace(cleanToken, "[REDACTED_BOT_TOKEN]")
        }
        output = output.replace(BOT_URL_TOKEN_REGEX, "bot[REDACTED_BOT_TOKEN]")
        output = output.replace(RAW_BOT_TOKEN_REGEX, "[REDACTED_BOT_TOKEN]")
        return output
    }

    private fun isInlineBinaryDataUrl(value: String?): Boolean {
        if (value.isNullOrEmpty()) return false
        return value.trim().startsWith("data:")
    }

    private fun estimateBytesFromDataUrl(dataUrl: String): Long {
        val commaIdx = dataUrl.indexOf(',')
        val payloadLen = if (commaIdx != -1) dataUrl.length - commaIdx - 1 else dataUrl.length
        return max(1L, (payloadLen.toLong() * 3L) / 4L)
    }

    private fun extractMimeFromDataUrl(dataUrl: String, fallback: String): String {
        if (!dataUrl.startsWith("data:")) return fallback
        val endIdx = dataUrl.indexOf(';')
        val commaIdx = dataUrl.indexOf(',')
        val cut = if (endIdx != -1 && (commaIdx == -1 || endIdx < commaIdx)) endIdx else commaIdx
        if (cut > 5) {
            val extracted = dataUrl.substring(5, cut).trim()
            if (extracted.isNotEmpty()) return extracted
        }
        return fallback
    }

    private fun optNonEmpty(obj: JSONObject, key: String): String {
        if (!obj.has(key) || obj.isNull(key)) return ""
        return obj.optString(key, "")
    }

    fun stripBinaryMediaFromTopicsForBackupJson(topicsJson: String?): String {
        if (topicsJson.isNullOrBlank()) return "[]"
        return try {
            val topics = JSONArray(topicsJson)
            for (i in 0 until topics.length()) {
                val topic = topics.optJSONObject(i) ?: continue
                val topicId = optNonEmpty(topic, "id")

                val images = topic.optJSONArray("images")
                if (images != null) {
                    for (j in 0 until images.length()) {
                        val img = images.optJSONObject(j) ?: continue
                        val url = optNonEmpty(img, "url")
                        if (isInlineBinaryDataUrl(url)) {
                            val imgId = optNonEmpty(img, "id")
                            val refKey = optNonEmpty(img, "mediaIdbKey").ifEmpty { "img-ref-$topicId-$imgId" }
                            val extUrl = optNonEmpty(img, "externalUrl")
                            img.put("url", extUrl.ifEmpty { "idb://$refKey" })
                            img.put("mediaIdbKey", refKey)
                            if (optNonEmpty(img, "mimeType").isEmpty()) {
                                img.put("mimeType", extractMimeFromDataUrl(url, "image/png"))
                            }
                            if (!img.has("sizeBytes") || img.isNull("sizeBytes") || img.optLong("sizeBytes", 0L) <= 0L) {
                                img.put("sizeBytes", estimateBytesFromDataUrl(url))
                            }
                            img.put("isLocalMediaRef", true)
                        }
                    }
                }

                val attachments = topic.optJSONArray("attachments")
                if (attachments != null) {
                    for (j in 0 until attachments.length()) {
                        val att = attachments.optJSONObject(j) ?: continue
                        val content = optNonEmpty(att, "contentDataUrlOrText")
                        if (isInlineBinaryDataUrl(content)) {
                            val attId = optNonEmpty(att, "id")
                            val refKey = optNonEmpty(att, "mediaIdbKey").ifEmpty { "att-ref-$topicId-$attId" }
                            val extUrl = optNonEmpty(att, "externalUrl")
                            att.put("contentDataUrlOrText", extUrl.ifEmpty { "idb://$refKey" })
                            att.put("mediaIdbKey", refKey)
                            if (optNonEmpty(att, "mimeType").isEmpty()) {
                                att.put("mimeType", extractMimeFromDataUrl(content, "application/pdf"))
                            }
                            if (!att.has("sizeBytes") || att.isNull("sizeBytes") || att.optLong("sizeBytes", 0L) <= 0L) {
                                att.put("sizeBytes", estimateBytesFromDataUrl(content))
                            }
                            att.put("isLocalMediaRef", true)
                        }
                    }
                }

                val sections = topic.optJSONArray("sections")
                if (sections != null) {
                    for (s in 0 until sections.length()) {
                        val sec = sections.optJSONObject(s) ?: continue
                        val blocks = sec.optJSONArray("contentBlocks") ?: continue
                        for (b in 0 until blocks.length()) {
                            val blk = blocks.optJSONObject(b) ?: continue
                            val mediaUrl = optNonEmpty(blk, "mediaUrl")
                            if (isInlineBinaryDataUrl(mediaUrl)) {
                                val blkId = optNonEmpty(blk, "id")
                                val refKey = optNonEmpty(blk, "mediaIdbKey").ifEmpty { "blk-media-$blkId" }
                                val extUrl = optNonEmpty(blk, "externalUrl")
                                blk.put("mediaUrl", extUrl.ifEmpty { "idb://$refKey" })
                                blk.put("mediaIdbKey", refKey)
                                if (optNonEmpty(blk, "mediaMimeType").isEmpty()) {
                                    blk.put(
                                        "mediaMimeType",
                                        extractMimeFromDataUrl(mediaUrl, "application/octet-stream")
                                    )
                                }
                                if (!blk.has("mediaSizeBytes") ||
                                    blk.isNull("mediaSizeBytes") ||
                                    blk.optLong("mediaSizeBytes", 0L) <= 0L
                                ) {
                                    blk.put("mediaSizeBytes", estimateBytesFromDataUrl(mediaUrl))
                                }
                                blk.put("isLocalMediaRef", true)
                            }
                        }
                    }
                }
            }
            topics.toString()
        } catch (_: Exception) {
            topicsJson
        }
    }

    fun stripBinaryMediaFromBooksForBackupJson(booksJson: String?): String {
        if (booksJson.isNullOrBlank()) return "[]"
        return try {
            val books = JSONArray(booksJson)
            val result = JSONArray()
            for (i in 0 until books.length()) {
                val rawBk = books.optJSONObject(i) ?: continue
                val normalized = JSONObject(
                    NativeLearningHierarchyEngine.normalizeAcademicBookResourceJson(rawBk.toString())
                )
                val refKey = optNonEmpty(normalized, "mediaIdbKey").ifEmpty { optNonEmpty(normalized, "id") }
                val idbFallback = "idb://$refKey"
                if (isInlineBinaryDataUrl(optNonEmpty(normalized, "downloadUrl"))) {
                    normalized.put("downloadUrl", idbFallback)
                }
                if (isInlineBinaryDataUrl(optNonEmpty(normalized, "pdfUrl"))) {
                    normalized.put("pdfUrl", idbFallback)
                }
                if (isInlineBinaryDataUrl(optNonEmpty(normalized, "coverUrl"))) {
                    normalized.remove("coverUrl")
                }
                result.put(normalized)
            }
            result.toString()
        } catch (_: Exception) {
            booksJson
        }
    }

    fun isScheduleDueByElapsedHours(
        schedule: String?,
        customIntervalHours: Double,
        elapsedHours: Double
    ): Boolean {
        return when (schedule) {
            "1h" -> elapsedHours >= 1.0
            "6h" -> elapsedHours >= 6.0
            "12h" -> elapsedHours >= 12.0
            "daily" -> elapsedHours >= 24.0
            "weekly" -> elapsedHours >= 168.0
            "custom_hours" -> {
                val hrs = if (customIntervalHours > 0.0) max(0.25, customIntervalHours) else 4.0
                elapsedHours >= hrs
            }
            else -> false
        }
    }
}
