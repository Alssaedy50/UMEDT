package org.umed2.dictengine.nativebridge

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

object NativeApkUpdater {

    private const val CONNECT_TIMEOUT_MS = 20_000
    private const val READ_TIMEOUT_MS = 25_000
    private const val MAX_REDIRECTS = 6
    private const val MAX_AUTO_RETRIES = 3
    private const val MIN_VALID_APK_BYTES = 100_000L

    private const val STOP_NONE = 0
    private const val STOP_PAUSE = 1
    private const val STOP_CANCEL = 2

    private val isDownloading = AtomicBoolean(false)
    private val stopMode = AtomicInteger(STOP_NONE)

    @Volatile
    private var lastDownloadedApkPath: String? = null

    @Volatile
    private var lastDownloadedVersion: String? = null

    fun getDownloadStatus(
        activity: Activity,
        versionTag: String?,
        fileName: String?
    ): String {
        val safeVersion = versionTag?.trim().takeUnless { it.isNullOrEmpty() } ?: "latest"
        val safeFileName = sanitizeApkFileName(fileName, safeVersion)
        val updatesDir = File(activity.cacheDir, "updates")
        val targetFile = File(updatesDir, safeFileName)
        val partFile = File(updatesDir, "$safeFileName.part")
        val metaFile = File(updatesDir, "$safeFileName.meta.json")

        val meta = readMeta(metaFile)
        val expectedTotal = meta?.optLong("totalBytes", -1L) ?: -1L

        if (targetFile.exists() && targetFile.length() >= MIN_VALID_APK_BYTES) {
            if (expectedTotal <= 0L || targetFile.length() == expectedTotal) {
                lastDownloadedApkPath = targetFile.absolutePath
                lastDownloadedVersion = safeVersion
                return JSONObject().apply {
                    put("ok", true)
                    put("state", "downloaded")
                    put("percent", 100)
                    put("downloadedBytes", targetFile.length())
                    put("totalBytes", targetFile.length())
                    put("version", safeVersion)
                    put("fileName", safeFileName)
                }.toString()
            }
        }

        if (partFile.exists() && partFile.length() > 0L) {
            val downloaded = partFile.length()
            val percent = if (expectedTotal > 0L) {
                ((downloaded * 100L) / expectedTotal).toInt().coerceIn(0, 99)
            } else {
                0
            }
            return JSONObject().apply {
                put("ok", true)
                put("state", if (isDownloading.get()) "downloading" else "paused")
                put("percent", percent)
                put("downloadedBytes", downloaded)
                put("totalBytes", expectedTotal)
                put("version", safeVersion)
                put("fileName", safeFileName)
            }.toString()
        }

        return JSONObject().apply {
            put("ok", true)
            put("state", "idle")
            put("percent", 0)
            put("downloadedBytes", 0L)
            put("totalBytes", -1L)
            put("version", safeVersion)
            put("fileName", safeFileName)
        }.toString()
    }

    fun startDownloadAndInstall(
        activity: Activity,
        urlString: String?,
        versionTag: String?,
        fileName: String?,
        dispatchJsEvent: (String, String) -> Unit
    ): String {
        val trimmedUrl = urlString?.trim().orEmpty()
        if (!trimmedUrl.startsWith("https://")) {
            return JSONObject().apply {
                put("ok", false)
                put("error", "رابط التحديث غير صالح (يجب أن يبدأ بـ https://).")
            }.toString()
        }

        if (!isDownloading.compareAndSet(false, true)) {
            return JSONObject().apply {
                put("ok", false)
                put("alreadyRunning", true)
                put("error", "يتم حالياً تحميل التحديث بالفعل.")
            }.toString()
        }

        stopMode.set(STOP_NONE)
        val safeVersion = versionTag?.trim().takeUnless { it.isNullOrEmpty() } ?: "latest"
        val safeFileName = sanitizeApkFileName(fileName, safeVersion)
        val hasExistingPartial = File(File(activity.cacheDir, "updates"), "$safeFileName.part").let { it.exists() && it.length() > 0L }

        Thread({
            val updatesDir = File(activity.cacheDir, "updates").apply {
                if (!exists()) mkdirs()
            }
            val targetFile = File(updatesDir, safeFileName)
            val partFile = File(updatesDir, "$safeFileName.part")
            val metaFile = File(updatesDir, "$safeFileName.meta.json")

            var totalBytes = readMeta(metaFile)?.optLong("totalBytes", -1L) ?: -1L
            var downloadedBytes = if (partFile.exists()) partFile.length() else 0L

            try {
                cleanupOtherVersionFiles(updatesDir, keepBaseName = safeFileName)

                // If the exact APK is already completely downloaded on disk, launch installer immediately
                if (targetFile.exists() && targetFile.length() >= MIN_VALID_APK_BYTES &&
                    (totalBytes <= 0L || targetFile.length() == totalBytes)
                ) {
                    lastDownloadedApkPath = targetFile.absolutePath
                    lastDownloadedVersion = safeVersion
                    emitProgress(
                        dispatchJsEvent = dispatchJsEvent,
                        state = "downloaded",
                        percent = 100,
                        downloadedBytes = targetFile.length(),
                        totalBytes = targetFile.length(),
                        version = safeVersion,
                        fileName = safeFileName,
                        message = "الملف محمّل بالفعل، جاري فتح المثبّت..."
                    )
                    launchApkInstallerOnUi(activity, targetFile, safeVersion, safeFileName, dispatchJsEvent)
                    return@Thread
                }

                // If metadata URL/version doesn't match the current request, discard stale .part
                val existingMeta = readMeta(metaFile)
                if (existingMeta != null) {
                    val prevUrl = existingMeta.optString("url", "")
                    val prevVersion = existingMeta.optString("version", "")
                    if ((prevUrl.isNotEmpty() && prevUrl != trimmedUrl) ||
                        (prevVersion.isNotEmpty() && prevVersion != safeVersion)
                    ) {
                        partFile.delete()
                        metaFile.delete()
                        downloadedBytes = 0L
                        totalBytes = -1L
                    }
                }

                var attempt = 0
                var completed = false

                while (!completed) {
                    var conn: HttpURLConnection? = null
                    try {
                        downloadedBytes = if (partFile.exists()) partFile.length() else 0L
                        val initialPercent = computePercent(downloadedBytes, totalBytes)
                        emitProgress(
                            dispatchJsEvent = dispatchJsEvent,
                            state = "downloading",
                            percent = initialPercent,
                            downloadedBytes = downloadedBytes,
                            totalBytes = totalBytes,
                            version = safeVersion,
                            fileName = safeFileName,
                            message = if (downloadedBytes > 0L) {
                                "جاري استكمال التحميل من $initialPercent%..."
                            } else {
                                "جاري الاتصال بخادم التحديث..."
                            }
                        )

                        conn = openFollowingRedirects(
                            initialUrl = trimmedUrl,
                            rangeStartBytes = if (downloadedBytes > 0L) downloadedBytes else null
                        )
                        val statusCode = conn.responseCode

                        var appendMode = false
                        when (statusCode) {
                            HttpURLConnection.HTTP_PARTIAL -> {
                                // 206 Partial Content: true resume!
                                appendMode = true
                                val parsedTotal = parseTotalFromContentRange(conn.getHeaderField("Content-Range"))
                                if (parsedTotal > 0L) {
                                    totalBytes = parsedTotal
                                } else if (conn.contentLengthLong > 0L) {
                                    totalBytes = downloadedBytes + conn.contentLengthLong
                                }
                            }
                            HttpURLConnection.HTTP_OK -> {
                                // 200 OK: server returned full file from byte 0
                                appendMode = false
                                downloadedBytes = 0L
                                if (conn.contentLengthLong > 0L) {
                                    totalBytes = conn.contentLengthLong
                                }
                            }
                            416 -> {
                                // 416 Range Not Satisfiable: either already complete or stale offset
                                conn.disconnect()
                                conn = null
                                if (totalBytes > 0L && downloadedBytes >= totalBytes && downloadedBytes >= MIN_VALID_APK_BYTES) {
                                    completed = true
                                    break
                                } else {
                                    partFile.delete()
                                    downloadedBytes = 0L
                                    continue
                                }
                            }
                            else -> {
                                throw IOException("فشل التحميل من الخادم (HTTP $statusCode).")
                            }
                        }

                        writeMeta(metaFile, trimmedUrl, safeVersion, safeFileName, totalBytes, downloadedBytes)

                        var lastEmitAt = 0L
                        var lastPercent = computePercent(downloadedBytes, totalBytes)
                        var bytesReadThisAttempt = 0L

                        BufferedInputStream(conn.inputStream, 32 * 1024).use { input ->
                            FileOutputStream(partFile, appendMode).use { output ->
                                val buffer = ByteArray(32 * 1024)
                                while (true) {
                                    val stop = stopMode.get()
                                    if (stop != STOP_NONE) {
                                        output.flush()
                                        if (stop == STOP_CANCEL) {
                                            output.close()
                                            partFile.delete()
                                            metaFile.delete()
                                            emitProgress(
                                                dispatchJsEvent = dispatchJsEvent,
                                                state = "cancelled",
                                                percent = 0,
                                                downloadedBytes = 0L,
                                                totalBytes = totalBytes,
                                                version = safeVersion,
                                                fileName = safeFileName,
                                                message = "تم إلغاء التحميل وحذف الملف المؤقت."
                                            )
                                        } else {
                                            writeMeta(metaFile, trimmedUrl, safeVersion, safeFileName, totalBytes, downloadedBytes)
                                            emitProgress(
                                                dispatchJsEvent = dispatchJsEvent,
                                                state = "paused",
                                                percent = computePercent(downloadedBytes, totalBytes),
                                                downloadedBytes = downloadedBytes,
                                                totalBytes = totalBytes,
                                                version = safeVersion,
                                                fileName = safeFileName,
                                                message = "تم إيقاف التحميل مؤقتاً — يمكنك الاستكمال من نفس النقطة."
                                            )
                                        }
                                        return@Thread
                                    }

                                    val read = input.read(buffer)
                                    if (read == -1) break
                                    output.write(buffer, 0, read)
                                    downloadedBytes += read
                                    bytesReadThisAttempt += read

                                    val now = System.currentTimeMillis()
                                    val percent = computePercent(downloadedBytes, totalBytes)
                                    if (now - lastEmitAt >= 180L ||
                                        (percent != lastPercent && (percent == 100 || percent - lastPercent >= 2))
                                    ) {
                                        lastEmitAt = now
                                        lastPercent = percent
                                        emitProgress(
                                            dispatchJsEvent = dispatchJsEvent,
                                            state = "downloading",
                                            percent = percent,
                                            downloadedBytes = downloadedBytes,
                                            totalBytes = totalBytes,
                                            version = safeVersion,
                                            fileName = safeFileName,
                                            message = null
                                        )
                                    }
                                }
                                output.flush()
                            }
                        }

                        // Reset retry counter if we made forward progress before an EOF
                        if (bytesReadThisAttempt > 0L) {
                            attempt = 0
                        }

                        // Verify completeness if totalBytes is known
                        if (totalBytes > 0L && downloadedBytes < totalBytes) {
                            throw IOException("انقطع الاتصال قبل اكتمال تحميل الحزمة.")
                        }

                        completed = true
                    } catch (ioe: Exception) {
                        // Preserve .part file on network error!
                        downloadedBytes = if (partFile.exists()) partFile.length() else downloadedBytes
                        writeMeta(metaFile, trimmedUrl, safeVersion, safeFileName, totalBytes, downloadedBytes)

                        val stop = stopMode.get()
                        if (stop == STOP_CANCEL) {
                            partFile.delete()
                            metaFile.delete()
                            emitProgress(
                                dispatchJsEvent = dispatchJsEvent,
                                state = "cancelled",
                                percent = 0,
                                downloadedBytes = 0L,
                                totalBytes = totalBytes,
                                version = safeVersion,
                                fileName = safeFileName,
                                message = "تم إلغاء التحميل."
                            )
                            return@Thread
                        }
                        if (stop == STOP_PAUSE) {
                            emitProgress(
                                dispatchJsEvent = dispatchJsEvent,
                                state = "paused",
                                percent = computePercent(downloadedBytes, totalBytes),
                                downloadedBytes = downloadedBytes,
                                totalBytes = totalBytes,
                                version = safeVersion,
                                fileName = safeFileName,
                                message = "تم إيقاف التحميل مؤقتاً — يمكنك الاستكمال من نفس النقطة."
                            )
                            return@Thread
                        }

                        attempt += 1
                        if (attempt <= MAX_AUTO_RETRIES) {
                            val delayMs = attempt * 2000L
                            emitProgress(
                                dispatchJsEvent = dispatchJsEvent,
                                state = "downloading",
                                percent = computePercent(downloadedBytes, totalBytes),
                                downloadedBytes = downloadedBytes,
                                totalBytes = totalBytes,
                                version = safeVersion,
                                fileName = safeFileName,
                                message = "انقطع الاتصال، جاري الاستكمال تلقائياً ($attempt/$MAX_AUTO_RETRIES)..."
                            )
                            try {
                                Thread.sleep(delayMs)
                            } catch (_: InterruptedException) {
                                break
                            }
                        } else {
                            // Keep .part so user can resume manually once internet returns!
                            if (downloadedBytes > 0L) {
                                emitProgress(
                                    dispatchJsEvent = dispatchJsEvent,
                                    state = "paused",
                                    percent = computePercent(downloadedBytes, totalBytes),
                                    downloadedBytes = downloadedBytes,
                                    totalBytes = totalBytes,
                                    version = safeVersion,
                                    fileName = safeFileName,
                                    message = "انقطع الإنترنت — تم حفظ ${computePercent(downloadedBytes, totalBytes)}% ويمكنك الاستكمال عند عودة الاتصال."
                                )
                            } else {
                                emitProgress(
                                    dispatchJsEvent = dispatchJsEvent,
                                    state = "error",
                                    percent = 0,
                                    downloadedBytes = 0L,
                                    totalBytes = totalBytes,
                                    version = safeVersion,
                                    fileName = safeFileName,
                                    message = ioe.message ?: "تعذر الاتصال بخادم التحديث. تحقق من الإنترنت وحاول مرة أخرى."
                                )
                            }
                            return@Thread
                        }
                    } finally {
                        try {
                            conn?.disconnect()
                        } catch (_: Exception) {
                        }
                    }
                }

                // Finalize completed file
                val finalSize = if (partFile.exists()) partFile.length() else 0L
                if (finalSize < MIN_VALID_APK_BYTES) {
                    partFile.delete()
                    metaFile.delete()
                    emitProgress(
                        dispatchJsEvent = dispatchJsEvent,
                        state = "error",
                        percent = 0,
                        downloadedBytes = 0L,
                        totalBytes = totalBytes,
                        version = safeVersion,
                        fileName = safeFileName,
                        message = "الملف المحمّل غير مكتمل أو تالف. أعد المحاولة."
                    )
                    return@Thread
                }

                if (targetFile.exists()) {
                    targetFile.delete()
                }
                if (!partFile.renameTo(targetFile)) {
                    partFile.copyTo(targetFile, overwrite = true)
                    partFile.delete()
                }
                writeMeta(metaFile, trimmedUrl, safeVersion, safeFileName, targetFile.length(), targetFile.length())

                lastDownloadedApkPath = targetFile.absolutePath
                lastDownloadedVersion = safeVersion

                emitProgress(
                    dispatchJsEvent = dispatchJsEvent,
                    state = "downloaded",
                    percent = 100,
                    downloadedBytes = targetFile.length(),
                    totalBytes = targetFile.length(),
                    version = safeVersion,
                    fileName = safeFileName,
                    message = "اكتمل التحميل، جاري فتح المثبّت..."
                )

                launchApkInstallerOnUi(activity, targetFile, safeVersion, safeFileName, dispatchJsEvent)
            } finally {
                isDownloading.set(false)
            }
        }, "umedt-apk-updater").start()

        return JSONObject().apply {
            put("ok", true)
            put("started", true)
            put("resuming", hasExistingPartial)
            put("fileName", safeFileName)
            put("version", safeVersion)
        }.toString()
    }

    fun pauseDownload(): String {
        if (!isDownloading.get()) {
            return JSONObject().apply {
                put("ok", true)
                put("wasRunning", false)
            }.toString()
        }
        stopMode.set(STOP_PAUSE)
        return JSONObject().apply {
            put("ok", true)
            put("wasRunning", true)
        }.toString()
    }

    fun cancelDownload(activity: Activity? = null): String {
        if (isDownloading.get()) {
            stopMode.set(STOP_CANCEL)
            return JSONObject().apply {
                put("ok", true)
                put("wasRunning", true)
            }.toString()
        }
        // Not actively downloading: clean any paused .part files in cache/updates
        try {
            val dir = activity?.let { File(it.cacheDir, "updates") }
            dir?.listFiles()?.forEach { f ->
                if (f.isFile && (f.name.endsWith(".part") || f.name.endsWith(".meta.json"))) {
                    f.delete()
                }
            }
        } catch (_: Exception) {
        }
        return JSONObject().apply {
            put("ok", true)
            put("wasRunning", false)
        }.toString()
    }

    fun installPendingApk(
        activity: Activity,
        dispatchJsEvent: (String, String) -> Unit
    ): String {
        var file: File? = lastDownloadedApkPath?.let { File(it) }
        if (file == null || !file.exists() || file.length() < MIN_VALID_APK_BYTES) {
            // Also scan cache/updates in case the app was restarted after download
            val updatesDir = File(activity.cacheDir, "updates")
            file = updatesDir.listFiles()
                ?.filter { it.isFile && it.name.endsWith(".apk", ignoreCase = true) && it.length() >= MIN_VALID_APK_BYTES }
                ?.maxByOrNull { it.lastModified() }
        }
        if (file == null || !file.exists()) {
            lastDownloadedApkPath = null
            return JSONObject().apply {
                put("ok", false)
                put("error", "لا يوجد ملف تحديث محمّل جاهز للتثبيت.")
            }.toString()
        }
        lastDownloadedApkPath = file.absolutePath
        val version = lastDownloadedVersion ?: "latest"
        launchApkInstallerOnUi(activity, file, version, file.name, dispatchJsEvent)
        return JSONObject().apply {
            put("ok", true)
            put("fileName", file.name)
        }.toString()
    }

    private fun launchApkInstallerOnUi(
        activity: Activity,
        apkFile: File,
        version: String,
        fileName: String,
        dispatchJsEvent: (String, String) -> Unit
    ) {
        activity.runOnUiThread {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                    !activity.packageManager.canRequestPackageInstalls()
                ) {
                    emitProgress(
                        dispatchJsEvent = dispatchJsEvent,
                        state = "permission_required",
                        percent = 100,
                        downloadedBytes = apkFile.length(),
                        totalBytes = apkFile.length(),
                        version = version,
                        fileName = fileName,
                        message = "فعّل خيار «السماح من هذا المصدر» ثم ارجع واضغط تثبيت الآن."
                    )
                    val settingsIntent = Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${activity.packageName}")
                    ).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    activity.startActivity(settingsIntent)
                    return@runOnUiThread
                }

                val apkUri = FileProvider.getUriForFile(
                    activity,
                    "${activity.packageName}.fileprovider",
                    apkFile
                )
                val installIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(apkUri, "application/vnd.android.package-archive")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(installIntent)
                emitProgress(
                    dispatchJsEvent = dispatchJsEvent,
                    state = "installing",
                    percent = 100,
                    downloadedBytes = apkFile.length(),
                    totalBytes = apkFile.length(),
                    version = version,
                    fileName = fileName,
                    message = "تم فتح مثبّت الأندرويد لإكمال التحديث."
                )
            } catch (e: Exception) {
                emitProgress(
                    dispatchJsEvent = dispatchJsEvent,
                    state = "error",
                    percent = 100,
                    downloadedBytes = apkFile.length(),
                    totalBytes = apkFile.length(),
                    version = version,
                    fileName = fileName,
                    message = e.message ?: "تعذر فتح مثبّت الحزمة على الجهاز."
                )
            }
        }
    }

    private fun openFollowingRedirects(
        initialUrl: String,
        rangeStartBytes: Long?
    ): HttpURLConnection {
        var currentUrl = initialUrl
        for (hop in 0..MAX_REDIRECTS) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                requestMethod = "GET"
                setRequestProperty("Accept", "application/octet-stream, */*")
                setRequestProperty("Accept-Encoding", "identity")
                setRequestProperty("User-Agent", "UMEDT-Android-Updater/2.8")
                if (rangeStartBytes != null && rangeStartBytes > 0L) {
                    setRequestProperty("Range", "bytes=$rangeStartBytes-")
                }
            }
            val code = conn.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val location = conn.getHeaderField("Location")
                conn.disconnect()
                if (location.isNullOrBlank()) {
                    throw IOException("رابط إعادة التوجيه غير صالح.")
                }
                currentUrl = URL(URL(currentUrl), location).toString()
            } else {
                return conn
            }
        }
        throw IOException("تجاوز التحميل الحد الأقصى لإعادة التوجيه.")
    }

    private fun parseTotalFromContentRange(header: String?): Long {
        if (header.isNullOrBlank()) return -1L
        val slash = header.lastIndexOf('/')
        if (slash == -1 || slash + 1 >= header.length) return -1L
        return header.substring(slash + 1).trim().toLongOrNull() ?: -1L
    }

    private fun computePercent(downloaded: Long, total: Long): Int {
        if (total <= 0L) return 0
        return ((downloaded * 100L) / total).toInt().coerceIn(0, 100)
    }

    private fun writeMeta(
        metaFile: File,
        url: String,
        version: String,
        fileName: String,
        totalBytes: Long,
        downloadedBytes: Long
    ) {
        try {
            val obj = JSONObject().apply {
                put("url", url)
                put("version", version)
                put("fileName", fileName)
                put("totalBytes", totalBytes)
                put("downloadedBytes", downloadedBytes)
                put("updatedAt", System.currentTimeMillis())
            }
            metaFile.writeText(obj.toString())
        } catch (_: Exception) {
        }
    }

    private fun readMeta(metaFile: File): JSONObject? {
        return try {
            if (!metaFile.exists()) return null
            JSONObject(metaFile.readText())
        } catch (_: Exception) {
            null
        }
    }

    private fun sanitizeApkFileName(rawName: String?, version: String): String {
        val base = rawName?.trim().takeUnless { it.isNullOrEmpty() } ?: "UMEDT-$version-release.apk"
        val cleaned = base.replace(Regex("[^A-Za-z0-9._-]"), "_")
        return if (cleaned.endsWith(".apk", ignoreCase = true)) cleaned else "$cleaned.apk"
    }

    private fun cleanupOtherVersionFiles(dir: File, keepBaseName: String) {
        try {
            dir.listFiles()?.forEach { f ->
                if (f.isFile && !f.name.startsWith(keepBaseName)) {
                    f.delete()
                }
            }
        } catch (_: Exception) {
        }
    }

    private fun emitProgress(
        dispatchJsEvent: (String, String) -> Unit,
        state: String,
        percent: Int,
        downloadedBytes: Long,
        totalBytes: Long,
        version: String,
        fileName: String,
        message: String?
    ) {
        val payload = JSONObject().apply {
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
        dispatchJsEvent("umed-apk-update-progress", payload.toString())
    }
}
