package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import org.umed2.dictengine.storage.NativeUmedtDatabase
import java.util.Locale

data class NativeMedicalBlock(
    val id: String,
    val code: String,
    val titleEn: String,
    val titleAr: String,
    val descriptionEn: String,
    val descriptionAr: String,
    val colorAccent: String,
    val order: Int
)

data class NativeMedicalSubject(
    val id: String,
    val code: String,
    val blockId: String,
    val isStandalone: Boolean,
    val titleEn: String,
    val titleAr: String,
    val descriptionEn: String,
    val descriptionAr: String,
    val order: Int
)

data class NativeTopicContentBlock(
    val id: String,
    val type: String,
    val order: Int,
    val titleEn: String,
    val titleAr: String,
    val text: String,
    val textAr: String,
    val tableHeaders: List<String>,
    val tableRows: List<List<String>>,
    val captionEn: String,
    val captionAr: String,
    val externalUrl: String,
    val noteSeverity: String,
    val mediaFileName: String,
    val mediaMimeType: String
)

data class NativeTopicSection(
    val id: String,
    val heading: String,
    val headingEn: String,
    val headingAr: String,
    val paragraphs: List<String>,
    val contentBlocks: List<NativeTopicContentBlock>
)

data class NativeTopicLink(
    val id: String,
    val title: String,
    val url: String,
    val description: String,
    val mediaType: String
)

data class NativeTopicAttachment(
    val id: String,
    val fileName: String,
    val fileType: String,
    val fileSizeLabel: String
)

data class NativeTopicArticle(
    val id: String,
    val title: String,
    val titleEn: String,
    val titleAr: String,
    val subtitle: String,
    val category: String,
    val blockId: String,
    val subjectId: String,
    val relatedTopicIds: List<String>,
    val relatedDrugIds: List<String>,
    val author: String,
    val publishedAt: String,
    val readingTimeMinutes: Int,
    val favorite: Boolean,
    val sections: List<NativeTopicSection>,
    val imageCount: Int,
    val links: List<NativeTopicLink>,
    val attachments: List<NativeTopicAttachment>,
    val lastOpenedAt: String
)

data class NativeTopicsSnapshot(
    val blocks: List<NativeMedicalBlock>,
    val subjects: List<NativeMedicalSubject>,
    val topics: List<NativeTopicArticle>
)

object NativeTopicsRepository {

    const val TOPICS_STORAGE_KEY = "dictengine_umd_topics_v2"
    const val BLOCKS_STORAGE_KEY = "dictengine_umd_blocks_v2"
    const val SUBJECTS_STORAGE_KEY = "dictengine_umd_subjects_v2"

    private val DIACRITICS_REGEX = Regex("[\\u064B-\\u065F\\u0670]")

    fun normalizeToken(value: String?): String {
        if (value.isNullOrBlank()) return ""
        return value
            .trim()
            .lowercase(Locale.ROOT)
            .replace(DIACRITICS_REGEX, "")
            .replace(Regex("\\s+"), " ")
    }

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

    fun parseBlocksJson(rawJson: String?): List<NativeMedicalBlock> {
        if (rawJson.isNullOrBlank()) return emptyList()
        val out = ArrayList<NativeMedicalBlock>()
        try {
            val arr = JSONArray(rawJson)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.str("id")
                if (id.isEmpty()) continue
                out.add(
                    NativeMedicalBlock(
                        id = id,
                        code = obj.str("code"),
                        titleEn = obj.str("titleEn"),
                        titleAr = obj.str("titleAr"),
                        descriptionEn = obj.str("descriptionEn"),
                        descriptionAr = obj.str("descriptionAr"),
                        colorAccent = obj.str("colorAccent"),
                        order = obj.optInt("order", i)
                    )
                )
            }
        } catch (_: Exception) {
        }
        return out.sortedBy { it.order }
    }

    fun parseSubjectsJson(rawJson: String?): List<NativeMedicalSubject> {
        if (rawJson.isNullOrBlank()) return emptyList()
        val out = ArrayList<NativeMedicalSubject>()
        try {
            val arr = JSONArray(rawJson)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.str("id")
                if (id.isEmpty()) continue
                out.add(
                    NativeMedicalSubject(
                        id = id,
                        code = obj.str("code"),
                        blockId = obj.str("blockId"),
                        isStandalone = obj.optBoolean("isStandalone", false),
                        titleEn = obj.str("titleEn"),
                        titleAr = obj.str("titleAr"),
                        descriptionEn = obj.str("descriptionEn"),
                        descriptionAr = obj.str("descriptionAr"),
                        order = obj.optInt("order", i)
                    )
                )
            }
        } catch (_: Exception) {
        }
        return out.sortedBy { it.order }
    }

    fun parseTopicsJson(rawJson: String?): List<NativeTopicArticle> {
        if (rawJson.isNullOrBlank()) return emptyList()
        val out = ArrayList<NativeTopicArticle>()
        try {
            val arr = JSONArray(rawJson)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.str("id").ifEmpty { "topic-$i" }
                val title = obj.str("title")
                val titleEn = obj.str("titleEn")
                val titleAr = obj.str("titleAr")
                if (title.isEmpty() && titleEn.isEmpty() && titleAr.isEmpty()) continue

                val sectionsArr = obj.optJSONArray("sections")
                val sections = ArrayList<NativeTopicSection>()
                if (sectionsArr != null) {
                    for (sIdx in 0 until sectionsArr.length()) {
                        val sObj = sectionsArr.optJSONObject(sIdx) ?: continue
                        val blocksArr = sObj.optJSONArray("contentBlocks")
                        val contentBlocks = ArrayList<NativeTopicContentBlock>()
                        if (blocksArr != null) {
                            for (bIdx in 0 until blocksArr.length()) {
                                val bObj = blocksArr.optJSONObject(bIdx) ?: continue
                                val rowsArr = bObj.optJSONArray("tableRows")
                                val tableRows = ArrayList<List<String>>()
                                if (rowsArr != null) {
                                    for (rIdx in 0 until rowsArr.length()) {
                                        val rowArr = rowsArr.optJSONArray(rIdx) ?: continue
                                        val cells = ArrayList<String>(rowArr.length())
                                        for (cIdx in 0 until rowArr.length()) {
                                            cells.add(rowArr.optString(cIdx, "").trim())
                                        }
                                        tableRows.add(cells)
                                    }
                                }
                                contentBlocks.add(
                                    NativeTopicContentBlock(
                                        id = bObj.str("id").ifEmpty { "blk-$sIdx-$bIdx" },
                                        type = bObj.str("type").ifEmpty { "text" },
                                        order = bObj.optInt("order", bIdx),
                                        titleEn = bObj.str("titleEn"),
                                        titleAr = bObj.str("titleAr"),
                                        text = bObj.str("text"),
                                        textAr = bObj.str("textAr"),
                                        tableHeaders = bObj.strList("tableHeaders"),
                                        tableRows = tableRows,
                                        captionEn = bObj.str("captionEn"),
                                        captionAr = bObj.str("captionAr"),
                                        externalUrl = bObj.str("externalUrl"),
                                        noteSeverity = bObj.str("noteSeverity"),
                                        mediaFileName = bObj.str("mediaFileName"),
                                        mediaMimeType = bObj.str("mediaMimeType")
                                    )
                                )
                            }
                        }
                        sections.add(
                            NativeTopicSection(
                                id = sObj.str("id").ifEmpty { "sec-$sIdx" },
                                heading = sObj.str("heading"),
                                headingEn = sObj.str("headingEn"),
                                headingAr = sObj.str("headingAr"),
                                paragraphs = sObj.strList("paragraphs"),
                                contentBlocks = contentBlocks.sortedBy { it.order }
                            )
                        )
                    }
                }

                val linksArr = obj.optJSONArray("links")
                val links = ArrayList<NativeTopicLink>()
                if (linksArr != null) {
                    for (lIdx in 0 until linksArr.length()) {
                        val lObj = linksArr.optJSONObject(lIdx) ?: continue
                        val url = lObj.str("url")
                        if (url.isEmpty()) continue
                        links.add(
                            NativeTopicLink(
                                id = lObj.str("id").ifEmpty { "lnk-$lIdx" },
                                title = lObj.str("title").ifEmpty { url },
                                url = url,
                                description = lObj.str("description"),
                                mediaType = lObj.str("mediaType").ifEmpty { "link" }
                            )
                        )
                    }
                }

                val attArr = obj.optJSONArray("attachments")
                val attachments = ArrayList<NativeTopicAttachment>()
                if (attArr != null) {
                    for (aIdx in 0 until attArr.length()) {
                        val aObj = attArr.optJSONObject(aIdx) ?: continue
                        val fileName = aObj.str("fileName")
                        if (fileName.isEmpty()) continue
                        attachments.add(
                            NativeTopicAttachment(
                                id = aObj.str("id").ifEmpty { "att-$aIdx" },
                                fileName = fileName,
                                fileType = aObj.str("fileType"),
                                fileSizeLabel = aObj.str("fileSizeLabel")
                            )
                        )
                    }
                }

                out.add(
                    NativeTopicArticle(
                        id = id,
                        title = title,
                        titleEn = titleEn,
                        titleAr = titleAr,
                        subtitle = obj.str("subtitle"),
                        category = obj.str("category").ifEmpty { "Medical" },
                        blockId = obj.str("blockId"),
                        subjectId = obj.str("subjectId"),
                        relatedTopicIds = obj.strList("relatedTopicIds"),
                        relatedDrugIds = obj.strList("relatedDrugIds"),
                        author = obj.str("author"),
                        publishedAt = obj.str("publishedAt"),
                        readingTimeMinutes = obj.optInt("readingTimeMinutes", 5).coerceAtLeast(1),
                        favorite = obj.optBoolean("favorite", false),
                        sections = sections,
                        imageCount = obj.optJSONArray("images")?.length() ?: 0,
                        links = links,
                        attachments = attachments,
                        lastOpenedAt = obj.str("lastOpenedAt")
                    )
                )
            }
        } catch (_: Exception) {
        }
        return out
    }

    fun loadSnapshot(database: NativeUmedtDatabase): NativeTopicsSnapshot {
        val blocks = parseBlocksJson(database.getItem(BLOCKS_STORAGE_KEY))
        val subjects = parseSubjectsJson(database.getItem(SUBJECTS_STORAGE_KEY))
        val topics = parseTopicsJson(database.getItem(TOPICS_STORAGE_KEY))
        return NativeTopicsSnapshot(blocks = blocks, subjects = subjects, topics = topics)
    }

    fun findContinueReadingTopic(topics: List<NativeTopicArticle>): NativeTopicArticle? {
        return topics
            .filter { it.lastOpenedAt.isNotEmpty() }
            .maxByOrNull { it.lastOpenedAt }
    }

    fun searchTopics(
        topics: List<NativeTopicArticle>,
        blocks: List<NativeMedicalBlock>,
        subjects: List<NativeMedicalSubject>,
        query: String?,
        blockIdFilter: String?,
        subjectIdFilter: String?,
        favoritesOnly: Boolean
    ): List<NativeTopicArticle> {
        val qNorm = normalizeToken(query)
        val blockById = blocks.associateBy { it.id }
        val subjectById = subjects.associateBy { it.id }

        return topics.filter { topic ->
            if (favoritesOnly && !topic.favorite) return@filter false
            if (!blockIdFilter.isNullOrBlank() && blockIdFilter != "all" && topic.blockId != blockIdFilter) {
                return@filter false
            }
            if (!subjectIdFilter.isNullOrBlank() && subjectIdFilter != "all" && topic.subjectId != subjectIdFilter) {
                return@filter false
            }
            if (qNorm.isEmpty()) return@filter true

            val block = blockById[topic.blockId]
            val subject = subjectById[topic.subjectId]
            normalizeToken(topic.title).contains(qNorm) ||
                normalizeToken(topic.titleEn).contains(qNorm) ||
                normalizeToken(topic.titleAr).contains(qNorm) ||
                normalizeToken(topic.subtitle).contains(qNorm) ||
                normalizeToken(topic.category).contains(qNorm) ||
                normalizeToken(block?.titleAr).contains(qNorm) ||
                normalizeToken(block?.titleEn).contains(qNorm) ||
                normalizeToken(subject?.titleAr).contains(qNorm) ||
                normalizeToken(subject?.titleEn).contains(qNorm) ||
                topic.sections.any { sec ->
                    normalizeToken(sec.heading).contains(qNorm) ||
                        normalizeToken(sec.headingAr).contains(qNorm) ||
                        normalizeToken(sec.headingEn).contains(qNorm) ||
                        sec.paragraphs.any { normalizeToken(it).contains(qNorm) } ||
                        sec.contentBlocks.any { blk ->
                            normalizeToken(blk.titleAr).contains(qNorm) ||
                                normalizeToken(blk.titleEn).contains(qNorm) ||
                                normalizeToken(blk.textAr).contains(qNorm) ||
                                normalizeToken(blk.text).contains(qNorm)
                        }
                }
        }
    }

    fun resolveDisplayTitle(topic: NativeTopicArticle): String =
        topic.titleAr.ifEmpty { topic.title.ifEmpty { topic.titleEn } }

    fun formatTopicForClipboard(topic: NativeTopicArticle): String {
        val sb = StringBuilder()
        sb.append(resolveDisplayTitle(topic))
        if (topic.titleEn.isNotEmpty() && topic.titleEn != resolveDisplayTitle(topic)) {
            sb.append(" (").append(topic.titleEn).append(")")
        }
        sb.append('\n')
        if (topic.subtitle.isNotEmpty()) sb.append(topic.subtitle).append('\n')
        for (sec in topic.sections) {
            val h = sec.headingAr.ifEmpty { sec.heading.ifEmpty { sec.headingEn } }
            if (h.isNotEmpty()) sb.append("\n## ").append(h).append('\n')
            sec.paragraphs.forEach { sb.append(it).append('\n') }
            sec.contentBlocks.forEach { blk ->
                val bt = blk.textAr.ifEmpty { blk.text }
                if (bt.isNotEmpty()) sb.append(bt).append('\n')
            }
        }
        return sb.toString().trim()
    }
}
