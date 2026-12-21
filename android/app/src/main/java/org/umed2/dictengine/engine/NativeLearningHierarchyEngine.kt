package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Native Kotlin Learning Hierarchy & Resource Normalization Engine.
 *
 * Provides 1:1 parity with core normalization and hierarchy resolution functions in
 * src/services/learningHierarchyService.ts behind the exact existing UMEDT UI.
 */
object NativeLearningHierarchyEngine {

    private val LATIN_CHAR_REGEX = Regex("[A-Za-z]")
    private val LATIN_WORD_REGEX = Regex("[A-Za-z]{3,}")
    private val ARABIC_CHAR_REGEX = Regex("[\\u0600-\\u06FF]")
    private val IMAGE_EXT_REGEX = Regex("\\.(png|jpe?g|webp|gif)$", RegexOption.IGNORE_CASE)
    private val AUDIO_EXT_REGEX = Regex("\\.(mp3|wav|ogg|m4a)$", RegexOption.IGNORE_CASE)
    private val VIDEO_EXT_REGEX = Regex("\\.(mp4|webm|mov)$", RegexOption.IGNORE_CASE)
    private val FORMAT_EXT_REGEX = Regex("\\.([a-z0-9]{2,6})(?:[?#].*)?$", RegexOption.IGNORE_CASE)

    private fun optNonEmptyString(obj: JSONObject, vararg keys: String): String {
        for (key in keys) {
            if (obj.has(key) && !obj.isNull(key)) {
                val value = obj.optString(key, "")
                if (value.isNotEmpty()) return value
            }
        }
        return ""
    }

    private fun optRawString(obj: JSONObject, key: String): String {
        if (!obj.has(key) || obj.isNull(key)) return ""
        return obj.optString(key, "")
    }

    fun resolveEffectiveTopicHierarchyJson(
        topicJson: String?,
        availableSubjectsJson: String?
    ): String {
        val out = JSONObject().put("blockId", "").put("subjectId", "")
        if (topicJson.isNullOrBlank()) return out.toString()

        return try {
            val topic = JSONObject(topicJson)
            val subjectBlockMap = HashMap<String, String>()
            if (!availableSubjectsJson.isNullOrBlank()) {
                val subjects = JSONArray(availableSubjectsJson)
                for (i in 0 until subjects.length()) {
                    val subject = subjects.optJSONObject(i) ?: continue
                    val subjectId = optRawString(subject, "id").trim()
                    val blockId = optRawString(subject, "blockId").trim()
                    if (subjectId.isNotEmpty() && blockId.isNotEmpty()) {
                        subjectBlockMap[subjectId] = blockId
                    }
                }
            }

            val rawSubjectId = optRawString(topic, "subjectId").trim()
            val rawBlockId = optRawString(topic, "blockId").trim()
            val healedBlockId = if (rawBlockId.isNotEmpty()) {
                rawBlockId
            } else if (rawSubjectId.isNotEmpty()) {
                subjectBlockMap[rawSubjectId] ?: ""
            } else {
                ""
            }

            JSONObject()
                .put("blockId", healedBlockId)
                .put("subjectId", rawSubjectId)
                .toString()
        } catch (_: Exception) {
            out.toString()
        }
    }

    fun splitBilingualHeadingJson(rawHeading: String?): String {
        val clean = (rawHeading ?: "").trim()
        if (clean.isEmpty()) {
            return JSONObject()
                .put("headingEn", "Section Overview")
                .put("headingAr", "Section Overview")
                .toString()
        }

        if (clean.contains("—")) {
            val parts = clean.split("—")
            if (parts.size >= 2) {
                val left = parts[0].trim()
                val right = parts[1].trim()
                val leftHasLatin = LATIN_CHAR_REGEX.containsMatchIn(left)
                val rightHasArabic = ARABIC_CHAR_REGEX.containsMatchIn(right)
                if (leftHasLatin && rightHasArabic) {
                    return JSONObject()
                        .put("headingEn", left)
                        .put("headingAr", right)
                        .toString()
                }
                if (ARABIC_CHAR_REGEX.containsMatchIn(left) && LATIN_CHAR_REGEX.containsMatchIn(right)) {
                    return JSONObject()
                        .put("headingEn", right)
                        .put("headingAr", left)
                        .toString()
                }
            }
        }

        // Fallback keeps original heading for both sides (1:1 parity with TS)
        val hasArabic = ARABIC_CHAR_REGEX.containsMatchIn(clean)
        val hasEnglish = LATIN_WORD_REGEX.containsMatchIn(clean)
        if ((hasEnglish && !hasArabic) || (hasArabic && !hasEnglish)) {
            return JSONObject().put("headingEn", clean).put("headingAr", clean).toString()
        }
        return JSONObject().put("headingEn", clean).put("headingAr", clean).toString()
    }

    fun normalizeAcademicBookResourceJson(rawJson: String?): String {
        if (rawJson.isNullOrBlank()) return "{}"
        return try {
            val raw = JSONObject(rawJson)
            val id = optRawString(raw, "id")
            val downloadUrl = optNonEmptyString(
                raw,
                "downloadUrl",
                "pdfUrl",
                "mediaUrl",
                "externalUrl",
                "rawUrl",
                "url"
            )
            val format = optNonEmptyString(raw, "format", "fileFormat").ifEmpty {
                if (downloadUrl.lowercase(Locale.ROOT).contains(".epub")) "epub" else "pdf"
            }
            val titleEn = optNonEmptyString(raw, "titleEn", "titleAr", "id").ifEmpty { "Medical Book" }
            val titleAr = optNonEmptyString(raw, "titleAr", "titleEn", "id").ifEmpty { "Medical Book" }

            raw.put("id", id)
            raw.put("titleEn", titleEn)
            raw.put("titleAr", titleAr)

            val hasYearNum = raw.has("year") && !raw.isNull("year") && raw.opt("year") is Number
            val hasPubYearNum = raw.has("publicationYear") && !raw.isNull("publicationYear") && raw.opt("publicationYear") is Number
            if (hasYearNum) {
                val yr = raw.optDouble("year")
                if (!hasPubYearNum) raw.put("publicationYear", yr)
            } else if (hasPubYearNum) {
                val pubYr = raw.optDouble("publicationYear")
                raw.put("year", pubYr)
            }

            raw.put("format", format)
            val fileFormat = optRawString(raw, "fileFormat").ifEmpty { format }
            raw.put("fileFormat", fileFormat)

            if (downloadUrl.isNotEmpty()) {
                raw.put("downloadUrl", downloadUrl)
                if (optRawString(raw, "pdfUrl").isEmpty()) {
                    raw.put("pdfUrl", downloadUrl)
                }
            }
            if (raw.has("bookmarks") && raw.optJSONArray("bookmarks") == null) {
                raw.remove("bookmarks")
            }
            raw.toString()
        } catch (_: Exception) {
            rawJson
        }
    }

    fun normalizeAcademicExamPackageJson(rawJson: String?): String {
        if (rawJson.isNullOrBlank()) return "{}"
        return try {
            val raw = JSONObject(rawJson)
            val id = optRawString(raw, "id")
            val titleEn = optNonEmptyString(raw, "titleEn", "titleAr", "id").ifEmpty { "Exam Package" }
            val titleAr = optNonEmptyString(raw, "titleAr", "titleEn", "id").ifEmpty { "Assessment Exam" }

            raw.put("id", id)
            raw.put("titleEn", titleEn)
            raw.put("titleAr", titleAr)

            val hasPassingScore = raw.has("passingScorePercent") &&
                !raw.isNull("passingScorePercent") &&
                raw.opt("passingScorePercent") is Number
            val hasPassing = raw.has("passingPercent") &&
                !raw.isNull("passingPercent") &&
                raw.opt("passingPercent") is Number

            if (hasPassingScore) {
                raw.put("passingPercent", raw.optDouble("passingScorePercent"))
            } else if (hasPassing) {
                raw.put("passingScorePercent", raw.optDouble("passingPercent"))
            }

            raw.toString()
        } catch (_: Exception) {
            rawJson
        }
    }

    fun normalizeMediaAssetRecordJson(rawJson: String?): String {
        if (rawJson.isNullOrBlank()) return "{}"
        return try {
            val raw = JSONObject(rawJson)
            val id = optRawString(raw, "id")
            val resolvedUrl = optNonEmptyString(
                raw,
                "url",
                "rawUrl",
                "downloadUrl",
                "fileUrl",
                "externalUrl",
                "mediaUrl",
                "src"
            )
            val linkedType = optRawString(raw, "linkedEntityType").lowercase(Locale.ROOT)
            val linkedId = optRawString(raw, "linkedEntityId")
            val mimeLower = optRawString(raw, "mimeType").lowercase(Locale.ROOT)
            val fileOrUrlLower = optNonEmptyString(raw, "fileName", "relativePath")
                .ifEmpty { resolvedUrl }
                .lowercase(Locale.ROOT)

            val rawKind = optNonEmptyString(raw, "kind", "mediaType").trim().lowercase(Locale.ROOT)
            val inferredKind = when {
                rawKind.isNotEmpty() -> rawKind
                mimeLower.contains("svg") || fileOrUrlLower.endsWith(".svg") -> "diagram"
                mimeLower.startsWith("image/") || IMAGE_EXT_REGEX.containsMatchIn(fileOrUrlLower) -> "image"
                mimeLower == "application/pdf" || fileOrUrlLower.endsWith(".pdf") -> "pdf"
                mimeLower.startsWith("audio/") || AUDIO_EXT_REGEX.containsMatchIn(fileOrUrlLower) -> "audio"
                mimeLower.startsWith("video/") || VIDEO_EXT_REGEX.containsMatchIn(fileOrUrlLower) -> "video"
                else -> "attachment"
            }

            val rawFmt = optRawString(raw, "format").trim().lowercase(Locale.ROOT)
            val extMatch = FORMAT_EXT_REGEX.find(fileOrUrlLower)
            val inferredFormat = when {
                rawFmt.isNotEmpty() -> rawFmt
                extMatch != null -> extMatch.groupValues[1].lowercase(Locale.ROOT)
                mimeLower.contains("/") -> mimeLower.substringAfter('/').substringBefore('+')
                else -> inferredKind
            }

            val titleEn = optNonEmptyString(raw, "titleEn", "captionEn", "fileName", "id")
            val titleAr = optNonEmptyString(raw, "titleAr", "captionAr").ifEmpty {
                titleEn.ifEmpty { id }
            }

            raw.put("id", id)
            raw.put("mediaType", optRawString(raw, "mediaType").ifEmpty { inferredKind })
            raw.put("kind", optRawString(raw, "kind").ifEmpty { inferredKind })
            raw.put("format", inferredFormat)
            raw.put("titleEn", titleEn)
            raw.put("titleAr", titleAr)
            raw.put("url", resolvedUrl)
            raw.put("rawUrl", optRawString(raw, "rawUrl").ifEmpty { resolvedUrl })

            if (optRawString(raw, "topicId").isEmpty() && linkedType == "topic" && linkedId.isNotEmpty()) {
                raw.put("topicId", linkedId)
            }
            if (optRawString(raw, "bookId").isEmpty() && linkedType == "book" && linkedId.isNotEmpty()) {
                raw.put("bookId", linkedId)
            }
            if (optRawString(raw, "subjectId").isEmpty() && linkedType == "subject" && linkedId.isNotEmpty()) {
                raw.put("subjectId", linkedId)
            }
            if (optRawString(raw, "blockId").isEmpty() && linkedType == "block" && linkedId.isNotEmpty()) {
                raw.put("blockId", linkedId)
            }

            raw.toString()
        } catch (_: Exception) {
            rawJson
        }
    }
}
