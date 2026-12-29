package org.umed2.dictengine.nativebridge

import org.json.JSONObject
import java.io.File
import java.util.Locale

data class UpdateDiskMeta(
    val url: String,
    val version: String,
    val fileName: String,
    val totalBytes: Long,
    val downloadedBytes: Long,
    val state: String,
    val userPaused: Boolean,
    val updatedAt: Long
)

data class ResolvedUpdateFiles(
    val dir: File,
    val targetFile: File,
    val partFile: File,
    val metaFile: File,
    val meta: UpdateDiskMeta?,
    val safeVersion: String,
    val safeFileName: String
)

enum class DownloadHttpDecision {
    RESUME_APPEND,
    RESTART_FULL,
    COMPLETE_FROM_416,
    RESET_AND_RETRY,
    FAIL
}

object ApkUpdateSupport {

    const val MIN_VALID_APK_BYTES = 100_000L
    const val MAX_AUTO_RETRIES = 5
    const val OFFLINE_WAIT_MAX_MS = 90_000L
    const val NOTIFICATION_MIN_INTERVAL_MS = 600L

    fun sanitizeApkFileName(rawName: String?, version: String): String {
        val safeVer = version.trim().ifEmpty { "latest" }
        val base = rawName?.trim().takeUnless { it.isNullOrEmpty() } ?: "UMEDT-$safeVer-release.apk"
        val cleaned = base.replace(Regex("[^A-Za-z0-9._-]"), "_")
        return if (cleaned.endsWith(".apk", ignoreCase = true)) cleaned else "$cleaned.apk"
    }

    fun parseTotalFromContentRange(header: String?): Long {
        if (header.isNullOrBlank()) return -1L
        val slash = header.lastIndexOf('/')
        if (slash == -1 || slash + 1 >= header.length) return -1L
        val tail = header.substring(slash + 1).trim()
        if (tail == "*") return -1L
        return tail.toLongOrNull() ?: -1L
    }

    fun computeDownloadPercent(downloaded: Long, total: Long): Int {
        if (total <= 0L || downloaded <= 0L) return 0
        return ((downloaded * 100L) / total).toInt().coerceIn(0, 100)
    }

    fun computeRetryBackoffMs(attempt: Int): Long {
        val shift = (attempt - 1).coerceIn(0, 4)
        return (1_500L * (1L shl shift)).coerceAtMost(20_000L)
    }

    fun shouldAcceptResumeMeta(
        existing: UpdateDiskMeta?,
        requestUrl: String,
        requestVersion: String
    ): Boolean {
        if (existing == null) return true
        val urlOk = existing.url.isEmpty() || existing.url == requestUrl
        val verOk = existing.version.isEmpty() || existing.version == requestVersion
        return urlOk && verOk
    }

    fun resolveHttpDecision(
        statusCode: Int,
        totalBytes: Long,
        downloadedBytes: Long,
        minValidApkBytes: Long = MIN_VALID_APK_BYTES
    ): DownloadHttpDecision {
        return when (statusCode) {
            206 -> DownloadHttpDecision.RESUME_APPEND
            200 -> DownloadHttpDecision.RESTART_FULL
            416 -> {
                if (totalBytes > 0L && downloadedBytes >= totalBytes && downloadedBytes >= minValidApkBytes) {
                    DownloadHttpDecision.COMPLETE_FROM_416
                } else {
                    DownloadHttpDecision.RESET_AND_RETRY
                }
            }
            else -> DownloadHttpDecision.FAIL
        }
    }

    fun shouldEmitNotification(
        lastEmitMs: Long,
        nowMs: Long,
        lastPercent: Int,
        nextPercent: Int,
        stateChanged: Boolean
    ): Boolean {
        if (stateChanged) return true
        if (nowMs - lastEmitMs >= NOTIFICATION_MIN_INTERVAL_MS) return true
        if (nextPercent == 100 && lastPercent != 100) return true
        return nextPercent - lastPercent >= 2
    }

    fun formatBytesCompact(bytes: Long): String {
        if (bytes <= 0L) return "0 B"
        if (bytes < 1024L) return "$bytes B"
        if (bytes < 1024L * 1024L) {
            return String.format(Locale.US, "%.1f KB", bytes / 1024.0)
        }
        return String.format(Locale.US, "%.2f MB", bytes / (1024.0 * 1024.0))
    }

    fun writeUpdateMetaAtomic(metaFile: File, meta: UpdateDiskMeta) {
        try {
            metaFile.parentFile?.let { if (!it.exists()) it.mkdirs() }
            val obj = JSONObject().apply {
                put("url", meta.url)
                put("version", meta.version)
                put("fileName", meta.fileName)
                put("totalBytes", meta.totalBytes)
                put("downloadedBytes", meta.downloadedBytes)
                put("state", meta.state)
                put("userPaused", meta.userPaused)
                put("updatedAt", meta.updatedAt)
            }
            val tmpFile = File(metaFile.parentFile, "${metaFile.name}.tmp")
            tmpFile.writeText(obj.toString())
            if (metaFile.exists()) {
                metaFile.delete()
            }
            if (!tmpFile.renameTo(metaFile)) {
                tmpFile.copyTo(metaFile, overwrite = true)
                tmpFile.delete()
            }
        } catch (_: Exception) {
        }
    }

    fun readUpdateMeta(metaFile: File): UpdateDiskMeta? {
        return try {
            if (!metaFile.exists()) return null
            val obj = JSONObject(metaFile.readText())
            UpdateDiskMeta(
                url = obj.optString("url", ""),
                version = obj.optString("version", ""),
                fileName = obj.optString("fileName", ""),
                totalBytes = obj.optLong("totalBytes", -1L),
                downloadedBytes = obj.optLong("downloadedBytes", 0L),
                state = obj.optString("state", ""),
                userPaused = obj.optBoolean("userPaused", false),
                updatedAt = obj.optLong("updatedAt", 0L)
            )
        } catch (_: Exception) {
            null
        }
    }

    fun resolveUpdateFiles(
        primaryDir: File,
        legacyDir: File?,
        requestedVersion: String?,
        requestedFileName: String?
    ): ResolvedUpdateFiles? {
        val cleanVersion = requestedVersion?.trim().orEmpty()
        val cleanName = requestedFileName?.trim().orEmpty()
        val candidateDirs = listOfNotNull(primaryDir, legacyDir?.takeIf { it.absolutePath != primaryDir.absolutePath })

        if (cleanVersion.isNotEmpty() || cleanName.isNotEmpty()) {
            val resolvedVersion = cleanVersion.ifEmpty { "latest" }
            val resolvedName = sanitizeApkFileName(cleanName.ifEmpty { null }, resolvedVersion)

            for (dir in candidateDirs) {
                val target = File(dir, resolvedName)
                val part = File(dir, "$resolvedName.part")
                val metaFile = File(dir, "$resolvedName.meta.json")
                if (target.exists() || part.exists() || metaFile.exists()) {
                    return ResolvedUpdateFiles(
                        dir = dir,
                        targetFile = target,
                        partFile = part,
                        metaFile = metaFile,
                        meta = readUpdateMeta(metaFile),
                        safeVersion = resolvedVersion,
                        safeFileName = resolvedName
                    )
                }
            }
            return ResolvedUpdateFiles(
                dir = primaryDir,
                targetFile = File(primaryDir, resolvedName),
                partFile = File(primaryDir, "$resolvedName.part"),
                metaFile = File(primaryDir, "$resolvedName.meta.json"),
                meta = null,
                safeVersion = resolvedVersion,
                safeFileName = resolvedName
            )
        }

        // No specific version/file requested: discover the newest meta, partial, or APK on disk
        var bestResolved: ResolvedUpdateFiles? = null
        var bestUpdatedAt = -1L

        for (dir in candidateDirs) {
            val files = dir.listFiles() ?: continue
            val baseNames = linkedSetOf<String>()
            for (f in files) {
                if (!f.isFile) continue
                when {
                    f.name.endsWith(".meta.json") -> baseNames.add(f.name.removeSuffix(".meta.json"))
                    f.name.endsWith(".part") -> baseNames.add(f.name.removeSuffix(".part"))
                    f.name.endsWith(".apk", ignoreCase = true) -> baseNames.add(f.name)
                }
            }
            for (base in baseNames) {
                val target = File(dir, base)
                val part = File(dir, "$base.part")
                val metaFile = File(dir, "$base.meta.json")
                val meta = readUpdateMeta(metaFile)
                val ts = maxOf(
                    meta?.updatedAt ?: 0L,
                    if (target.exists()) target.lastModified() else 0L,
                    if (part.exists()) part.lastModified() else 0L
                )
                if (ts >= bestUpdatedAt) {
                    bestUpdatedAt = ts
                    val ver = meta?.version?.takeIf { it.isNotBlank() } ?: inferVersionFromFileName(base)
                    bestResolved = ResolvedUpdateFiles(
                        dir = dir,
                        targetFile = target,
                        partFile = part,
                        metaFile = metaFile,
                        meta = meta,
                        safeVersion = ver,
                        safeFileName = base
                    )
                }
            }
        }
        return bestResolved
    }

    fun inferVersionFromFileName(fileName: String): String {
        val match = Regex("(v?\\d+\\.\\d+\\.\\d+)").find(fileName)
        return match?.groupValues?.getOrNull(1) ?: "latest"
    }

    fun resolveDiskStatus(
        primaryDir: File,
        legacyDir: File?,
        requestedVersion: String?,
        requestedFileName: String?,
        isCurrentlyDownloading: Boolean,
        minValidApkBytes: Long = MIN_VALID_APK_BYTES
    ): JSONObject {
        val resolved = resolveUpdateFiles(primaryDir, legacyDir, requestedVersion, requestedFileName)
            ?: return buildStatusJson(
                state = "idle",
                percent = 0,
                downloadedBytes = 0L,
                totalBytes = -1L,
                version = requestedVersion?.trim().orEmpty().ifEmpty { "latest" },
                fileName = sanitizeApkFileName(requestedFileName, requestedVersion ?: "latest"),
                message = null
            )

        val meta = resolved.meta
        val expectedTotal = meta?.totalBytes ?: -1L
        val targetFile = resolved.targetFile
        val partFile = resolved.partFile

        if (targetFile.exists() && targetFile.length() >= minValidApkBytes) {
            if (expectedTotal <= 0L || targetFile.length() == expectedTotal) {
                return buildStatusJson(
                    state = "downloaded",
                    percent = 100,
                    downloadedBytes = targetFile.length(),
                    totalBytes = targetFile.length(),
                    version = resolved.safeVersion,
                    fileName = resolved.safeFileName,
                    message = "تم تحميل التحديث مسبقاً — جاهز للتثبيت."
                )
            }
        }

        if (partFile.exists() && partFile.length() > 0L) {
            val downloaded = partFile.length()
            val percent = computeDownloadPercent(downloaded, expectedTotal).coerceIn(0, 99)
            val state = if (isCurrentlyDownloading) "downloading" else "paused"
            val msg = if (isCurrentlyDownloading) {
                "يستمر التحميل في الخلفية حتى عند الخروج من التطبيق."
            } else {
                "تم حفظ $percent% من التحميل — اضغط استكمال للمتابعة."
            }
            return buildStatusJson(
                state = state,
                percent = percent,
                downloadedBytes = downloaded,
                totalBytes = expectedTotal,
                version = resolved.safeVersion,
                fileName = resolved.safeFileName,
                message = msg
            )
        }

        return buildStatusJson(
            state = "idle",
            percent = 0,
            downloadedBytes = 0L,
            totalBytes = -1L,
            version = resolved.safeVersion,
            fileName = resolved.safeFileName,
            message = null
        )
    }

    fun buildStatusJson(
        state: String,
        percent: Int,
        downloadedBytes: Long,
        totalBytes: Long,
        version: String,
        fileName: String,
        message: String?
    ): JSONObject {
        return JSONObject().apply {
            put("ok", true)
            put("state", state)
            put("percent", percent)
            put("downloadedBytes", downloadedBytes)
            put("totalBytes", totalBytes)
            put("version", version)
            put("fileName", fileName)
            if (!message.isNullOrBlank()) {
                put("message", message)
            }
        }
    }

    fun cleanupOtherVersionFiles(dir: File, keepBaseName: String) {
        try {
            dir.listFiles()?.forEach { f ->
                if (f.isFile && !f.name.startsWith(keepBaseName)) {
                    f.delete()
                }
            }
        } catch (_: Exception) {
        }
    }
}
