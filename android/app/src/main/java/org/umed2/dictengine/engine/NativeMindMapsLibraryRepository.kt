package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import org.umed2.dictengine.storage.NativeUmedtDatabase
import java.util.Locale

data class NativeMindMapNode(
    val id: String,
    val label: String,
    val sublabel: String = "",
    val note: String = "",
    val parentId: String? = null,
    val role: String = "concept",
    val order: Int = 0,
    val shape: String = "rounded",
    val color: String = ""
)

data class NativeMindMapEdge(
    val id: String,
    val sourceId: String,
    val targetId: String,
    val label: String = "",
    val lineStyle: String = "solid",
    val directed: Boolean = true
)

data class NativeMindMapDocument(
    val id: String,
    val title: String,
    val titleEn: String = "",
    val subtitle: String = "",
    val style: String = "radial",
    val colorMode: String = "branch",
    val rootNodeId: String = "",
    val nodes: List<NativeMindMapNode> = emptyList(),
    val edges: List<NativeMindMapEdge> = emptyList(),
    val linkedTopicId: String = "",
    val tags: List<String> = emptyList(),
    val createdAt: String = "",
    val updatedAt: String = "",
    val schemaVersion: Int = 1
)

data class NativeMindMapOutlineItem(
    val node: NativeMindMapNode,
    val depth: Int,
    val childCount: Int
)

data class NativeAcademicBook(
    val id: String,
    val titleEn: String,
    val titleAr: String,
    val subtitleEn: String = "",
    val subtitleAr: String = "",
    val authors: List<String> = emptyList(),
    val publisher: String = "",
    val edition: String = "",
    val year: Int = 0,
    val resourceKind: String = "textbook",
    val fileFormat: String = "pdf",
    val pageCount: Int = 0,
    val favorite: Boolean = false,
    val lastReadPage: Int = 0,
    val readingProgressPercent: Int = 0,
    val tags: List<String> = emptyList(),
    val updatedAt: String = ""
)

data class NativeAcademicExam(
    val id: String,
    val titleEn: String,
    val titleAr: String,
    val examType: String = "comprehensive",
    val durationMinutes: Int = 0,
    val passingPercent: Int = 60,
    val questionCount: Int = 0,
    val difficulty: String = "medium",
    val tags: List<String> = emptyList(),
    val updatedAt: String = ""
)

data class NativeSyncQueueEntry(
    val id: String,
    val entityType: String,
    val entityId: String,
    val title: String,
    val status: String,
    val attempts: Int,
    val sizeBytes: Long,
    val updatedAt: String,
    val lastError: String = ""
)

data class NativeCloudSyncSummary(
    val lastSyncedAt: String = "",
    val pendingCount: Int = 0,
    val syncingCount: Int = 0,
    val failedCount: Int = 0,
    val syncedCount: Int = 0,
    val queue: List<NativeSyncQueueEntry> = emptyList()
)

data class NativeTelegramBackupStatus(
    val enabled: Boolean = false,
    val hasBotToken: Boolean = false,
    val chatIdMasked: String = "",
    val schedule: String = "daily",
    val backupMode: String = "single_complete_file",
    val backupFileFormat: String = "json",
    val lastBackupAt: String = "",
    val lastBackupFileName: String = "",
    val lastBackupSummaryText: String = "",
    val termsCount: Int = 0,
    val topicsCount: Int = 0,
    val drugsCount: Int = 0,
    val mindMapsCount: Int = 0
)

/**
 * Native Kotlin repository for Mind Maps, Academic Library (Books & Exams),
 * Cloud Sync queue status, and Telegram Backup status.
 * Mirrors the exact localStorage JSON schemas without mutating WebView data.
 */
object NativeMindMapsLibraryRepository {

    const val KEY_MIND_MAPS = "dictengine_umd_mind_maps_v1"
    const val KEY_BOOKS = "dictengine_umd_books_v2"
    const val KEY_EXAMS = "dictengine_umd_exams_v2"
    const val KEY_SYNC_QUEUE = "umed_cloud_sync_queue_v1"
    const val KEY_LAST_SYNCED_AT = "umed_cloud_last_synced_at_v1"
    const val KEY_TELEGRAM_CONFIG = "umed_telegram_backup_config_v1"

    fun loadMindMaps(db: NativeUmedtDatabase): List<NativeMindMapDocument> =
        parseMindMapsJson(db.getItem(KEY_MIND_MAPS))

    fun loadBooks(db: NativeUmedtDatabase): List<NativeAcademicBook> =
        parseBooksJson(db.getItem(KEY_BOOKS))

    fun loadExams(db: NativeUmedtDatabase): List<NativeAcademicExam> =
        parseExamsJson(db.getItem(KEY_EXAMS))

    fun loadCloudSyncSummary(db: NativeUmedtDatabase): NativeCloudSyncSummary =
        parseCloudSyncSummary(
            queueRaw = db.getItem(KEY_SYNC_QUEUE),
            lastSyncedAt = db.getItem(KEY_LAST_SYNCED_AT)
        )

    fun loadTelegramBackupStatus(db: NativeUmedtDatabase): NativeTelegramBackupStatus =
        parseTelegramBackupStatus(db.getItem(KEY_TELEGRAM_CONFIG))

    fun parseMindMapsJson(raw: String?): List<NativeMindMapDocument> {
        if (raw.isNullOrBlank()) return emptyList()
        return try {
            val arr = JSONArray(raw)
            val result = ArrayList<NativeMindMapDocument>(arr.length())
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id", "").trim()
                if (id.isEmpty()) continue
                val nodesArr = obj.optJSONArray("nodes") ?: continue
                val nodes = ArrayList<NativeMindMapNode>(nodesArr.length())
                for (nIdx in 0 until nodesArr.length()) {
                    val nObj = nodesArr.optJSONObject(nIdx) ?: continue
                    val nId = nObj.optString("id", "n-${nIdx + 1}").trim()
                    val label = nObj.optString("label", "").trim().ifEmpty { "Node ${nIdx + 1}" }
                    val parentRaw = if (nObj.isNull("parentId")) null else nObj.optString("parentId", "").trim().ifEmpty { null }
                    nodes.add(
                        NativeMindMapNode(
                            id = nId,
                            label = label,
                            sublabel = nObj.optString("sublabel", "").trim(),
                            note = nObj.optString("note", "").trim(),
                            parentId = parentRaw,
                            role = nObj.optString("role", if (nIdx == 0) "root" else "concept").trim(),
                            order = nObj.optInt("order", nIdx),
                            shape = nObj.optString("shape", "rounded").trim(),
                            color = nObj.optString("color", "").trim()
                        )
                    )
                }
                if (nodes.isEmpty()) continue

                val validIds = nodes.map { it.id }.toSet()
                val rootNodeId = obj.optString("rootNodeId", "").trim().takeIf { it in validIds }
                    ?: nodes.firstOrNull { it.parentId == null }?.id
                    ?: nodes.first().id

                val edgesArr = obj.optJSONArray("edges")
                val edges = ArrayList<NativeMindMapEdge>()
                if (edgesArr != null) {
                    for (eIdx in 0 until edgesArr.length()) {
                        val eObj = edgesArr.optJSONObject(eIdx) ?: continue
                        val src = eObj.optString("sourceId", "").trim()
                        val tgt = eObj.optString("targetId", "").trim()
                        if (src !in validIds || tgt !in validIds || src == tgt) continue
                        edges.add(
                            NativeMindMapEdge(
                                id = eObj.optString("id", "e-${eIdx + 1}").trim(),
                                sourceId = src,
                                targetId = tgt,
                                label = eObj.optString("label", "").trim(),
                                lineStyle = if (eObj.optString("lineStyle", "solid") == "dashed") "dashed" else "solid",
                                directed = eObj.optBoolean("directed", true)
                            )
                        )
                    }
                }

                result.add(
                    NativeMindMapDocument(
                        id = id,
                        title = obj.optString("title", "").trim().ifEmpty { nodes.first().label },
                        titleEn = obj.optString("titleEn", "").trim(),
                        subtitle = obj.optString("subtitle", "").trim(),
                        style = obj.optString("style", "radial").trim(),
                        colorMode = obj.optString("colorMode", "branch").trim(),
                        rootNodeId = rootNodeId,
                        nodes = nodes,
                        edges = edges,
                        linkedTopicId = obj.optString("linkedTopicId", "").trim(),
                        tags = parseStringArray(obj.optJSONArray("tags")),
                        createdAt = obj.optString("createdAt", "").trim(),
                        updatedAt = obj.optString("updatedAt", "").trim(),
                        schemaVersion = obj.optInt("schemaVersion", 1)
                    )
                )
            }
            result.sortedByDescending { it.updatedAt }
        } catch (_: Exception) {
            emptyList()
        }
    }

    /**
     * Builds a deterministic, cycle-safe depth-first outline of a MindMapDocument
     * starting from rootNodeId, followed by any disconnected nodes.
     */
    fun buildMindMapTreeOutline(
        doc: NativeMindMapDocument,
        collapsedNodeIds: Set<String> = emptySet()
    ): List<NativeMindMapOutlineItem> {
        if (doc.nodes.isEmpty()) return emptyList()
        val nodeById = doc.nodes.associateBy { it.id }
        val childrenByParent = HashMap<String, MutableList<NativeMindMapNode>>()
        for (node in doc.nodes) {
            val pid = node.parentId
            if (pid != null && pid != node.id && nodeById.containsKey(pid)) {
                childrenByParent.getOrPut(pid) { mutableListOf() }.add(node)
            }
        }
        childrenByParent.values.forEach { list -> list.sortBy { it.order } }

        val result = ArrayList<NativeMindMapOutlineItem>(doc.nodes.size)
        val visited = HashSet<String>()

        fun dfs(node: NativeMindMapNode, depth: Int) {
            if (!visited.add(node.id)) return
            val children = childrenByParent[node.id].orEmpty()
            result.add(NativeMindMapOutlineItem(node = node, depth = depth, childCount = children.size))
            if (node.id in collapsedNodeIds) return
            for (child in children) {
                dfs(child, depth + 1)
            }
        }

        val hiddenDescendants = HashSet<String>()
        fun markHidden(nodeId: String) {
            for (child in childrenByParent[nodeId].orEmpty()) {
                if (hiddenDescendants.add(child.id)) {
                    markHidden(child.id)
                }
            }
        }
        for (cid in collapsedNodeIds) {
            markHidden(cid)
        }

        val root = nodeById[doc.rootNodeId] ?: doc.nodes.first()
        dfs(root, 0)
        for (node in doc.nodes.sortedBy { it.order }) {
            if (node.id !in visited && node.id !in hiddenDescendants) {
                dfs(node, 0)
            }
        }
        return result
    }

    fun searchMindMaps(maps: List<NativeMindMapDocument>, query: String): List<NativeMindMapDocument> {
        val q = query.trim().lowercase(Locale.ROOT)
        if (q.isEmpty()) return maps
        return maps.filter { map ->
            map.title.lowercase(Locale.ROOT).contains(q) ||
                map.titleEn.lowercase(Locale.ROOT).contains(q) ||
                map.subtitle.lowercase(Locale.ROOT).contains(q) ||
                map.tags.any { it.lowercase(Locale.ROOT).contains(q) } ||
                map.nodes.any {
                    it.label.lowercase(Locale.ROOT).contains(q) ||
                        it.sublabel.lowercase(Locale.ROOT).contains(q) ||
                        it.note.lowercase(Locale.ROOT).contains(q)
                }
        }
    }

    fun parseBooksJson(raw: String?): List<NativeAcademicBook> {
        if (raw.isNullOrBlank()) return emptyList()
        return try {
            val arr = JSONArray(raw)
            val result = ArrayList<NativeAcademicBook>(arr.length())
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id", "").trim()
                if (id.isEmpty()) continue
                val titleEn = obj.optString("titleEn", "").trim()
                val titleAr = obj.optString("titleAr", "").trim()
                if (titleEn.isEmpty() && titleAr.isEmpty()) continue
                val year = obj.optInt("year", obj.optInt("publicationYear", 0))
                val format = obj.optString("fileFormat", obj.optString("format", "pdf")).trim()
                result.add(
                    NativeAcademicBook(
                        id = id,
                        titleEn = titleEn,
                        titleAr = titleAr,
                        subtitleEn = obj.optString("subtitleEn", "").trim(),
                        subtitleAr = obj.optString("subtitleAr", "").trim(),
                        authors = parseStringArray(obj.optJSONArray("authors")),
                        publisher = obj.optString("publisher", "").trim(),
                        edition = obj.optString("edition", "").trim(),
                        year = year,
                        resourceKind = obj.optString("resourceKind", "textbook").trim(),
                        fileFormat = format.ifEmpty { "pdf" },
                        pageCount = obj.optInt("pageCount", 0),
                        favorite = obj.optBoolean("favorite", false),
                        lastReadPage = obj.optInt("lastReadPage", 0),
                        readingProgressPercent = obj.optInt("readingProgressPercent", 0).coerceIn(0, 100),
                        tags = parseStringArray(obj.optJSONArray("tags")),
                        updatedAt = obj.optString("updatedAt", "").trim()
                    )
                )
            }
            result.sortedWith(compareByDescending<NativeAcademicBook> { it.favorite }.thenByDescending { it.updatedAt })
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun searchBooks(
        books: List<NativeAcademicBook>,
        query: String,
        favoritesOnly: Boolean
    ): List<NativeAcademicBook> {
        val q = query.trim().lowercase(Locale.ROOT)
        return books.filter { book ->
            if (favoritesOnly && !book.favorite) return@filter false
            if (q.isEmpty()) return@filter true
            book.titleEn.lowercase(Locale.ROOT).contains(q) ||
                book.titleAr.lowercase(Locale.ROOT).contains(q) ||
                book.publisher.lowercase(Locale.ROOT).contains(q) ||
                book.authors.any { it.lowercase(Locale.ROOT).contains(q) } ||
                book.tags.any { it.lowercase(Locale.ROOT).contains(q) }
        }
    }

    fun parseExamsJson(raw: String?): List<NativeAcademicExam> {
        if (raw.isNullOrBlank()) return emptyList()
        return try {
            val arr = JSONArray(raw)
            val result = ArrayList<NativeAcademicExam>(arr.length())
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id", "").trim()
                if (id.isEmpty()) continue
                val qIdsLen = obj.optJSONArray("questionIds")?.length() ?: 0
                val embeddedLen = obj.optJSONArray("questions")?.length() ?: 0
                val passing = obj.optInt("passingPercent", obj.optInt("passingScorePercent", 60))
                result.add(
                    NativeAcademicExam(
                        id = id,
                        titleEn = obj.optString("titleEn", "").trim(),
                        titleAr = obj.optString("titleAr", "").trim(),
                        examType = obj.optString("examType", "comprehensive").trim(),
                        durationMinutes = obj.optInt("durationMinutes", 0),
                        passingPercent = passing.coerceIn(0, 100),
                        questionCount = maxOf(qIdsLen, embeddedLen),
                        difficulty = obj.optString("difficulty", "medium").trim(),
                        tags = parseStringArray(obj.optJSONArray("tags")),
                        updatedAt = obj.optString("updatedAt", "").trim()
                    )
                )
            }
            result.sortedByDescending { it.updatedAt }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun parseCloudSyncSummary(queueRaw: String?, lastSyncedAt: String?): NativeCloudSyncSummary {
        val cleanLastSync = (lastSyncedAt ?: "").trim()
        if (queueRaw.isNullOrBlank()) {
            return NativeCloudSyncSummary(lastSyncedAt = cleanLastSync)
        }
        return try {
            val arr = JSONArray(queueRaw)
            val entries = ArrayList<NativeSyncQueueEntry>(arr.length())
            var pending = 0
            var syncing = 0
            var failed = 0
            var synced = 0
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val status = obj.optString("status", "pending").trim().lowercase(Locale.ROOT)
                when (status) {
                    "pending" -> pending++
                    "syncing" -> syncing++
                    "failed" -> failed++
                    "synced" -> synced++
                }
                entries.add(
                    NativeSyncQueueEntry(
                        id = obj.optString("id", "q-$i").trim(),
                        entityType = obj.optString("entityType", "").trim(),
                        entityId = obj.optString("entityId", "").trim(),
                        title = obj.optString("title", "").trim().ifEmpty { obj.optString("entityId", "Item") },
                        status = status,
                        attempts = obj.optInt("attempts", 0),
                        sizeBytes = obj.optLong("sizeBytes", 0L),
                        updatedAt = obj.optString("updatedAt", "").trim(),
                        lastError = obj.optString("lastError", "").trim()
                    )
                )
            }
            NativeCloudSyncSummary(
                lastSyncedAt = cleanLastSync,
                pendingCount = pending,
                syncingCount = syncing,
                failedCount = failed,
                syncedCount = synced,
                queue = entries
            )
        } catch (_: Exception) {
            NativeCloudSyncSummary(lastSyncedAt = cleanLastSync)
        }
    }

    /**
     * Parses Telegram backup status safely without ever exposing botToken or encryptedBotToken.
     */
    fun parseTelegramBackupStatus(configRaw: String?): NativeTelegramBackupStatus {
        if (configRaw.isNullOrBlank()) return NativeTelegramBackupStatus()
        return try {
            val obj = JSONObject(configRaw)
            val hasToken = obj.optBoolean("hasBotToken", false) ||
                obj.optString("botToken", "").isNotBlank() ||
                obj.optString("encryptedBotToken", "").isNotBlank()
            val rawChatId = obj.optString("chatId", "").trim()
            val maskedChatId = maskChatId(rawChatId)
            val summaryObj = obj.optJSONObject("lastBackupSummary")
            NativeTelegramBackupStatus(
                enabled = obj.optBoolean("enabled", false),
                hasBotToken = hasToken,
                chatIdMasked = maskedChatId,
                schedule = obj.optString("schedule", "daily").trim(),
                backupMode = obj.optString("backupMode", "single_complete_file").trim(),
                backupFileFormat = obj.optString("backupFileFormat", "json").trim(),
                lastBackupAt = obj.optString("lastBackupAt", "").trim(),
                lastBackupFileName = obj.optString("lastBackupFileName", "").trim(),
                lastBackupSummaryText = summaryObj?.optString("shortText", "")?.trim().orEmpty(),
                termsCount = summaryObj?.optInt("termsCount", 0) ?: 0,
                topicsCount = summaryObj?.optInt("topicsCount", 0) ?: 0,
                drugsCount = summaryObj?.optInt("drugsCount", 0) ?: 0,
                mindMapsCount = summaryObj?.optInt("mindMapsCount", 0) ?: 0
            )
        } catch (_: Exception) {
            NativeTelegramBackupStatus()
        }
    }

    fun maskChatId(raw: String): String {
        val clean = raw.trim()
        if (clean.isEmpty()) return ""
        if (clean.length <= 4) return "****"
        return "${clean.take(2)}***${clean.takeLast(3)}"
    }

    private fun parseStringArray(arr: JSONArray?): List<String> {
        if (arr == null) return emptyList()
        val list = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val value = arr.optString(i, "").trim()
            if (value.isNotEmpty()) list.add(value)
        }
        return list
    }
}
