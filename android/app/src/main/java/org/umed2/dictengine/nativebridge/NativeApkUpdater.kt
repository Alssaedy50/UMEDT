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
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

object NativeApkUpdater {

    private const val CONNECT_TIMEOUT_MS = 20_000
    private const val READ_TIMEOUT_MS = 30_000
    private const val MAX_REDIRECTS = 6
    private const val MIN_VALID_APK_BYTES = 100_000L

    private val isDownloading = AtomicBoolean(false)
    private val cancelRequested = AtomicBoolean(false)

    @Volatile
    private var lastDownloadedApkPath: String? = null

    @Volatile
    private var lastDownloadedVersion: String? = null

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

        cancelRequested.set(false)
        val safeVersion = (versionTag?.trim().takeUnless { it.isNullOrEmpty() } ?: "latest")
        val safeFileName = sanitizeApkFileName(fileName, safeVersion)

        Thread({
            var conn: HttpURLConnection? = null
            var tempFile: File? = null
            try {
                emitProgress(
                    dispatchJsEvent = dispatchJsEvent,
                    state = "downloading",
                    percent = 0,
                    downloadedBytes = 0L,
                    totalBytes = -1L,
                    version = safeVersion,
                    fileName = safeFileName,
                    message = "جاري الاتصال بخادم التحديث..."
                )

                val updatesDir = File(activity.cacheDir, "updates").apply {
                    if (!exists()) mkdirs()
                }
                cleanupOldApks(updatesDir, keepFileName = safeFileName)

                val targetFile = File(updatesDir, safeFileName)
                tempFile = File(updatesDir, "$safeFileName.part")
                if (tempFile.exists()) {
                    tempFile.delete()
                }

                conn = openFollowingRedirects(trimmedUrl)
                val statusCode = conn.responseCode
                if (statusCode !in 200..299) {
                    throw IllegalStateException("فشل التحميل من الخادم (HTTP $statusCode).")
                }

                val totalBytes = conn.contentLengthLong
                var downloadedBytes = 0L
                var lastEmitAt = 0L
                var lastPercent = -1

                BufferedInputStream(conn.inputStream, 32 * 1024).use { input ->
                    FileOutputStream(tempFile).use { output ->
                        val buffer = ByteArray(32 * 1024)
                        while (true) {
                            if (cancelRequested.get()) {
                                tempFile.delete()
                                emitProgress(
                                    dispatchJsEvent = dispatchJsEvent,
                                    state = "cancelled",
                                    percent = 0,
                                    downloadedBytes = downloadedBytes,
                                    totalBytes = totalBytes,
                                    version = safeVersion,
                                    fileName = safeFileName,
                                    message = "تم إلغاء تحميل التحديث."
                                )
                                return@Thread
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloadedBytes += read

                            val now = System.currentTimeMillis()
                            val percent = if (totalBytes > 0L) {
                                ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 100)
                            } else {
                                -1
                            }
                            if (now - lastEmitAt >= 180L || (percent >= 0 && percent != lastPercent && (percent == 100 || percent - lastPercent >= 2))) {
                                lastEmitAt = now
                                lastPercent = percent
                                emitProgress(
                                    dispatchJsEvent = dispatchJsEvent,
                                    state = "downloading",
                                    percent = if (percent >= 0) percent else 0,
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

                if (downloadedBytes < MIN_VALID_APK_BYTES) {
                    tempFile.delete()
                    throw IllegalStateException("الملف المحمّل غير مكتمل أو غير صالح للتثبيت.")
                }

                if (targetFile.exists()) {
                    targetFile.delete()
                }
                if (!tempFile.renameTo(targetFile)) {
                    tempFile.copyTo(targetFile, overwrite = true)
                    tempFile.delete()
                }

                lastDownloadedApkPath = targetFile.absolutePath
                lastDownloadedVersion = safeVersion

                emitProgress(
                    dispatchJsEvent = dispatchJsEvent,
                    state = "downloaded",
                    percent = 100,
                    downloadedBytes = downloadedBytes,
                    totalBytes = if (totalBytes > 0L) totalBytes else downloadedBytes,
                    version = safeVersion,
                    fileName = safeFileName,
                    message = "اكتمل التحميل، جاري فتح المثبّت..."
                )

                launchApkInstallerOnUi(activity, targetFile, safeVersion, safeFileName, dispatchJsEvent)
            } catch (e: Exception) {
                try {
                    tempFile?.delete()
                } catch (_: Exception) {
                }
                emitProgress(
                    dispatchJsEvent = dispatchJsEvent,
                    state = "error",
                    percent = 0,
                    downloadedBytes = 0L,
                    totalBytes = -1L,
                    version = safeVersion,
                    fileName = safeFileName,
                    message = e.message ?: "تعذر تحميل التحديث. تحقق من الاتصال وحاول مرة أخرى."
                )
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {
                }
                isDownloading.set(false)
            }
        }, "umedt-apk-updater").start()

        return JSONObject().apply {
            put("ok", true)
            put("started", true)
            put("fileName", safeFileName)
            put("version", safeVersion)
        }.toString()
    }

    fun installPendingApk(
        activity: Activity,
        dispatchJsEvent: (String, String) -> Unit
    ): String {
        val path = lastDownloadedApkPath
        if (path.isNullOrBlank()) {
            return JSONObject().apply {
                put("ok", false)
                put("error", "لا يوجد ملف تحديث محمّل جاهز للتثبيت.")
            }.toString()
        }
        val file = File(path)
        if (!file.exists() || file.length() < MIN_VALID_APK_BYTES) {
            lastDownloadedApkPath = null
            return JSONObject().apply {
                put("ok", false)
                put("error", "ملف التحديث لم يعد موجوداً. أعد التحميل.")
            }.toString()
        }
        val version = lastDownloadedVersion ?: "latest"
        launchApkInstallerOnUi(activity, file, version, file.name, dispatchJsEvent)
        return JSONObject().apply {
            put("ok", true)
            put("fileName", file.name)
        }.toString()
    }

    fun cancelDownload(): String {
        if (!isDownloading.get()) {
            return JSONObject().apply {
                put("ok", true)
                put("wasRunning", false)
            }.toString()
        }
        cancelRequested.set(true)
        return JSONObject().apply {
            put("ok", true)
            put("wasRunning", true)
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

    private fun openFollowingRedirects(initialUrl: String): HttpURLConnection {
        var currentUrl = initialUrl
        for (hop in 0..MAX_REDIRECTS) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                requestMethod = "GET"
                setRequestProperty("Accept", "application/octet-stream, */*")
                setRequestProperty("User-Agent", "UMEDT-Android-Updater/2.8")
            }
            val code = conn.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val location = conn.getHeaderField("Location")
                conn.disconnect()
                if (location.isNullOrBlank()) {
                    throw IllegalStateException("رابط إعادة التوجيه غير صالح.")
                }
                currentUrl = URL(URL(currentUrl), location).toString()
            } else {
                return conn
            }
        }
        throw IllegalStateException("تجاوز التحميل الحد الأقصى لإعادة التوجيه.")
    }

    private fun sanitizeApkFileName(rawName: String?, version: String): String {
        val base = rawName?.trim().takeUnless { it.isNullOrEmpty() } ?: "UMEDT-$version-release.apk"
        val cleaned = base.replace(Regex("[^A-Za-z0-9._-]"), "_")
        return if (cleaned.endsWith(".apk", ignoreCase = true)) cleaned else "$cleaned.apk"
    }

    private fun cleanupOldApks(dir: File, keepFileName: String) {
        try {
            dir.listFiles()?.forEach { f ->
                if (f.isFile && f.name != keepFileName) {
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
