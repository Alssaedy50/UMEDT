package org.umed2.dictengine.nativebridge

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

data class SavedUpdateRequest(
    val url: String,
    val version: String,
    val fileName: String,
    val active: Boolean
)

data class DownloadOutcome(
    val state: String,
    val apkFile: File?,
    val percent: Int,
    val downloadedBytes: Long,
    val totalBytes: Long,
    val version: String,
    val fileName: String,
    val message: String?
)

object NativeApkUpdater {

    private const val CONNECT_TIMEOUT_MS = 25_000
    private const val READ_TIMEOUT_MS = 35_000
    private const val MAX_REDIRECTS = 6

    private const val PREFS_NAME = "umedt_apk_updater"
    private const val KEY_URL = "last_url"
    private const val KEY_VERSION = "last_version"
    private const val KEY_FILE_NAME = "last_file_name"
    private const val KEY_ACTIVE = "download_active"

    private const val STOP_NONE = 0
    private const val STOP_PAUSE = 1
    private const val STOP_CANCEL = 2

    const val REQ_POST_NOTIFICATIONS_CODE = 7103

    private val isDownloading = AtomicBoolean(false)
    private val stopMode = AtomicInteger(STOP_NONE)

    @Volatile
    private var lastDownloadedApkPath: String? = null

    @Volatile
    private var lastDownloadedVersion: String? = null

    @Volatile
    private var currentSnapshot: JSONObject? = null

    @Volatile
    private var jsEventSink: ((String, String) -> Unit)? = null

    @Volatile
    private var foregroundInstallSink: ((File, String, String) -> Unit)? = null

    @Volatile
    private var appInForeground: Boolean = false

    fun attachHost(
        isForeground: Boolean,
        eventSink: (String, String) -> Unit,
        installSink: (File, String, String) -> Unit
    ) {
        jsEventSink = eventSink
        foregroundInstallSink = installSink
        appInForeground = isForeground
    }

    fun detachHost(eventSink: (String, String) -> Unit) {
        if (jsEventSink === eventSink) {
            jsEventSink = null
            foregroundInstallSink = null
            appInForeground = false
        }
    }

    fun setAppInForeground(inForeground: Boolean) {
        appInForeground = inForeground
    }

    fun isActiveDownload(): Boolean = isDownloading.get()

    internal fun tryClaimDownloadSlot(): Boolean {
        val claimed = isDownloading.compareAndSet(false, true)
        if (claimed) {
            stopMode.set(STOP_NONE)
        }
        return claimed
    }

    internal fun releaseDownloadSlot() {
        isDownloading.set(false)
    }

    fun getUpdatesDir(context: Context): File = File(context.applicationContext.filesDir, "updates").apply {
        if (!exists()) mkdirs()
    }

    fun getLegacyCacheDir(context: Context): File = File(context.applicationContext.cacheDir, "updates")

    fun saveRequest(context: Context, url: String, version: String, fileName: String, active: Boolean) {
        try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putString(KEY_URL, url)
                .putString(KEY_VERSION, version)
                .putString(KEY_FILE_NAME, fileName)
                .putBoolean(KEY_ACTIVE, active)
                .apply()
        } catch (_: Exception) {
        }
    }

    fun readSavedRequest(context: Context): SavedUpdateRequest? {
        return try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val url = prefs.getString(KEY_URL, null)?.trim().orEmpty()
            if (url.isEmpty()) return null
            val version = prefs.getString(KEY_VERSION, "latest")?.trim().takeUnless { it.isNullOrEmpty() } ?: "latest"
            val fileName = prefs.getString(KEY_FILE_NAME, null)?.trim().takeUnless { it.isNullOrEmpty() }
                ?: ApkUpdateSupport.sanitizeApkFileName(null, version)
            SavedUpdateRequest(
                url = url,
                version = version,
                fileName = fileName,
                active = prefs.getBoolean(KEY_ACTIVE, false)
            )
        } catch (_: Exception) {
            null
        }
    }

    fun emitCurrentSnapshot(context: Context) {
        val sink = jsEventSink ?: return
        val status = getDownloadStatus(context, null, null)
        try {
            val obj = JSONObject(status)
            if (obj.optString("state", "idle") != "idle") {
                sink("umed-apk-update-progress", obj.toString())
            }
        } catch (_: Exception) {
        }
    }

    fun getDownloadStatus(
        context: Context,
        versionTag: String?,
        fileName: String?
    ): String {
        val cleanVersion = versionTag?.trim().orEmpty()
        val snap = currentSnapshot
        if (snap != null) {
            val snapState = snap.optString("state", "idle")
            val snapVersion = snap.optString("version", "")
            val matchesVersion = cleanVersion.isEmpty() || snapVersion.isEmpty() || snapVersion == cleanVersion
            if (matchesVersion && (isDownloading.get() || snapState in setOf("installing", "permission_required", "downloaded", "error"))) {
                // Re-verify downloaded APK still exists on disk before trusting cached snapshot
                if (snapState == "downloaded" || snapState == "installing" || snapState == "permission_required") {
                    val existing = ApkUpdateSupport.resolveUpdateFiles(
                        primaryDir = getUpdatesDir(context),
                        legacyDir = getLegacyCacheDir(context),
                        requestedVersion = snapVersion,
                        requestedFileName = snap.optString("fileName", null)
                    )
                    if (existing != null && existing.targetFile.exists() && existing.targetFile.length() >= ApkUpdateSupport.MIN_VALID_APK_BYTES) {
                        return snap.toString()
                    }
                } else {
                    return snap.toString()
                }
            }
        }

        val diskStatus = ApkUpdateSupport.resolveDiskStatus(
            primaryDir = getUpdatesDir(context),
            legacyDir = getLegacyCacheDir(context),
            requestedVersion = versionTag,
            requestedFileName = fileName,
            isCurrentlyDownloading = isDownloading.get()
        )
        if (diskStatus.optString("state") == "downloaded") {
            val resolved = ApkUpdateSupport.resolveUpdateFiles(
                primaryDir = getUpdatesDir(context),
                legacyDir = getLegacyCacheDir(context),
                requestedVersion = diskStatus.optString("version"),
                requestedFileName = diskStatus.optString("fileName")
            )
            if (resolved != null) {
                lastDownloadedApkPath = resolved.targetFile.absolutePath
                lastDownloadedVersion = resolved.safeVersion
            }
        }
        return diskStatus.toString()
    }

    fun startDownloadAndInstall(
        activity: Activity,
        urlString: String?,
        versionTag: String?,
        fileName: String?
    ): String {
        val trimmedUrl = urlString?.trim().orEmpty()
        if (!trimmedUrl.startsWith("https://")) {
            return JSONObject().apply {
                put("ok", false)
                put("error", "رابط التحديث غير صالح (يجب أن يبدأ بـ https://).")
            }.toString()
        }

        val safeVersion = versionTag?.trim().takeUnless { it.isNullOrEmpty() } ?: "latest"
        val safeFileName = ApkUpdateSupport.sanitizeApkFileName(fileName, safeVersion)
        val appContext = activity.applicationContext

        // Request POST_NOTIFICATIONS on Android 13+ so the background progress bar is visible.
        // Never block the download if the user has not granted or denies notification permission.
        requestNotificationPermissionIfNeeded(activity)

        if (isDownloading.get()) {
            emitCurrentSnapshot(appContext)
            return JSONObject().apply {
                put("ok", true)
                put("started", false)
                put("alreadyRunning", true)
                put("fileName", safeFileName)
                put("version", safeVersion)
            }.toString()
        }

        val primaryDir = getUpdatesDir(appContext)
        val legacyDir = getLegacyCacheDir(appContext)
        val resolved = ApkUpdateSupport.resolveUpdateFiles(primaryDir, legacyDir, safeVersion, safeFileName)
        val hasExistingPartial = resolved?.partFile?.let { it.exists() && it.length() > 0L } == true

        saveRequest(appContext, trimmedUrl, safeVersion, safeFileName, active = true)
        ApkUpdateService.ensureChannels(appContext)

        val serviceIntent = Intent(appContext, ApkUpdateService::class.java).apply {
            action = ApkUpdateService.ACTION_START
            putExtra(ApkUpdateService.EXTRA_URL, trimmedUrl)
            putExtra(ApkUpdateService.EXTRA_VERSION, safeVersion)
            putExtra(ApkUpdateService.EXTRA_FILE_NAME, safeFileName)
        }

        try {
            ContextCompat.startForegroundService(appContext, serviceIntent)
        } catch (_: Exception) {
            // Fallback in rare restricted environments where foreground service start is rejected:
            // still execute on a process-level daemon thread backed by applicationContext (no Activity leak).
            if (tryClaimDownloadSlot()) {
                Thread({
                    try {
                        val outcome = executeDownloadBlocking(
                            appContext = appContext,
                            urlString = trimmedUrl,
                            versionTag = safeVersion,
                            fileName = safeFileName,
                            onProgress = { _, _, _, _, _, _, _ -> }
                        )
                        if (outcome.state == "downloaded" && outcome.apkFile != null) {
                            tryLaunchInstallerIfForeground(outcome.apkFile, outcome.version, outcome.fileName)
                        }
                    } finally {
                        releaseDownloadSlot()
                    }
                }, "umedt-apk-updater-fallback").start()
            }
        }

        return JSONObject().apply {
            put("ok", true)
            put("started", true)
            put("resuming", hasExistingPartial)
            put("fileName", safeFileName)
            put("version", safeVersion)
        }.toString()
    }

    private fun requestNotificationPermissionIfNeeded(activity: Activity) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        try {
            val granted = ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                ActivityCompat.requestPermissions(
                    activity,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    REQ_POST_NOTIFICATIONS_CODE
                )
            }
        } catch (_: Exception) {
        }
    }

    internal fun executeDownloadBlocking(
        appContext: Context,
        urlString: String,
        versionTag: String,
        fileName: String,
        onProgress: (
            state: String,
            percent: Int,
            downloadedBytes: Long,
            totalBytes: Long,
            version: String,
            fileName: String,
            message: String?
        ) -> Unit
    ): DownloadOutcome {
        val safeVersion = versionTag.trim().ifEmpty { "latest" }
        val safeFileName = ApkUpdateSupport.sanitizeApkFileName(fileName, safeVersion)
        val updatesDir = getUpdatesDir(appContext)
        val legacyDir = getLegacyCacheDir(appContext)

        // Migrate any existing partial/complete file from legacy cacheDir/updates into persistent filesDir/updates
        migrateLegacyUpdateIfPresent(updatesDir, legacyDir, safeFileName)

        val targetFile = File(updatesDir, safeFileName)
        val partFile = File(updatesDir, "$safeFileName.part")
        val metaFile = File(updatesDir, "$safeFileName.meta.json")

        var existingMeta = ApkUpdateSupport.readUpdateMeta(metaFile)
        var totalBytes = existingMeta?.totalBytes ?: -1L
        var downloadedBytes = if (partFile.exists()) partFile.length() else 0L

        fun notifyAll(state: String, percent: Int, downloaded: Long, total: Long, message: String?) {
            emitProgress(state, percent, downloaded, total, safeVersion, safeFileName, message)
            onProgress(state, percent, downloaded, total, safeVersion, safeFileName, message)
        }

        fun persistMeta(state: String, userPaused: Boolean) {
            ApkUpdateSupport.writeUpdateMetaAtomic(
                metaFile,
                UpdateDiskMeta(
                    url = urlString,
                    version = safeVersion,
                    fileName = safeFileName,
                    totalBytes = totalBytes,
                    downloadedBytes = downloadedBytes,
                    state = state,
                    userPaused = userPaused,
                    updatedAt = System.currentTimeMillis()
                )
            )
        }

        try {
            ApkUpdateSupport.cleanupOtherVersionFiles(updatesDir, keepBaseName = safeFileName)
            ApkUpdateSupport.cleanupOtherVersionFiles(legacyDir, keepBaseName = safeFileName)

            // Already completely downloaded?
            if (targetFile.exists() && targetFile.length() >= ApkUpdateSupport.MIN_VALID_APK_BYTES &&
                (totalBytes <= 0L || targetFile.length() == totalBytes)
            ) {
                lastDownloadedApkPath = targetFile.absolutePath
                lastDownloadedVersion = safeVersion
                downloadedBytes = targetFile.length()
                totalBytes = targetFile.length()
                persistMeta("downloaded", userPaused = false)
                val msg = "الملف محمّل بالفعل، جاري فتح المثبّت..."
                notifyAll("downloaded", 100, downloadedBytes, totalBytes, msg)
                return DownloadOutcome("downloaded", targetFile, 100, downloadedBytes, totalBytes, safeVersion, safeFileName, msg)
            }

            // If metadata URL/version doesn't match the current request, discard stale .part
            if (!ApkUpdateSupport.shouldAcceptResumeMeta(existingMeta, urlString, safeVersion)) {
                partFile.delete()
                metaFile.delete()
                downloadedBytes = 0L
                totalBytes = -1L
                existingMeta = null
            }

            var attempt = 0
            var completed = false

            while (!completed) {
                var conn: HttpURLConnection? = null
                try {
                    downloadedBytes = if (partFile.exists()) partFile.length() else 0L
                    val initialPercent = ApkUpdateSupport.computeDownloadPercent(downloadedBytes, totalBytes)
                    val initialMsg = if (downloadedBytes > 0L) {
                        "جاري استكمال التحميل في الخلفية من $initialPercent%..."
                    } else {
                        "يستمر التحميل في الخلفية حتى عند الخروج من التطبيق."
                    }
                    persistMeta("downloading", userPaused = false)
                    notifyAll("downloading", initialPercent, downloadedBytes, totalBytes, initialMsg)

                    conn = openFollowingRedirects(
                        initialUrl = urlString,
                        rangeStartBytes = if (downloadedBytes > 0L) downloadedBytes else null
                    )
                    val statusCode = conn.responseCode
                    val decision = ApkUpdateSupport.resolveHttpDecision(
                        statusCode = statusCode,
                        totalBytes = totalBytes,
                        downloadedBytes = downloadedBytes
                    )

                    val appendMode: Boolean
                    when (decision) {
                        DownloadHttpDecision.RESUME_APPEND -> {
                            appendMode = true
                            val parsedTotal = ApkUpdateSupport.parseTotalFromContentRange(conn.getHeaderField("Content-Range"))
                            if (parsedTotal > 0L) {
                                totalBytes = parsedTotal
                            } else if (conn.contentLengthLong > 0L) {
                                totalBytes = downloadedBytes + conn.contentLengthLong
                            }
                        }

                        DownloadHttpDecision.RESTART_FULL -> {
                            appendMode = false
                            downloadedBytes = 0L
                            if (conn.contentLengthLong > 0L) {
                                totalBytes = conn.contentLengthLong
                            }
                        }

                        DownloadHttpDecision.COMPLETE_FROM_416 -> {
                            conn.disconnect()
                            conn = null
                            completed = true
                            break
                        }

                        DownloadHttpDecision.RESET_AND_RETRY -> {
                            conn.disconnect()
                            conn = null
                            partFile.delete()
                            downloadedBytes = 0L
                            continue
                        }

                        DownloadHttpDecision.FAIL -> {
                            throw IOException("فشل التحميل من الخادم (HTTP $statusCode).")
                        }
                    }

                    persistMeta("downloading", userPaused = false)

                    var lastEmitAt = 0L
                    var lastPercent = ApkUpdateSupport.computeDownloadPercent(downloadedBytes, totalBytes)
                    var bytesReadThisAttempt = 0L

                    BufferedInputStream(conn.inputStream, 64 * 1024).use { input ->
                        FileOutputStream(partFile, appendMode).use { output ->
                            val buffer = ByteArray(64 * 1024)
                            while (true) {
                                val stop = stopMode.get()
                                if (stop != STOP_NONE) {
                                    output.flush()
                                    if (stop == STOP_CANCEL) {
                                        output.close()
                                        partFile.delete()
                                        metaFile.delete()
                                        val msg = "تم إلغاء التحميل وحذف الملف المؤقت."
                                        notifyAll("cancelled", 0, 0L, totalBytes, msg)
                                        return DownloadOutcome("cancelled", null, 0, 0L, totalBytes, safeVersion, safeFileName, msg)
                                    } else {
                                        val pct = ApkUpdateSupport.computeDownloadPercent(downloadedBytes, totalBytes)
                                        persistMeta("paused", userPaused = true)
                                        val msg = "تم إيقاف التحميل مؤقتاً — يمكنك الاستكمال من نفس النقطة."
                                        notifyAll("paused", pct, downloadedBytes, totalBytes, msg)
                                        return DownloadOutcome("paused", null, pct, downloadedBytes, totalBytes, safeVersion, safeFileName, msg)
                                    }
                                }

                                val read = input.read(buffer)
                                if (read == -1) break
                                output.write(buffer, 0, read)
                                downloadedBytes += read
                                bytesReadThisAttempt += read

                                val now = System.currentTimeMillis()
                                val percent = ApkUpdateSupport.computeDownloadPercent(downloadedBytes, totalBytes)
                                if (now - lastEmitAt >= 180L ||
                                    (percent != lastPercent && (percent == 100 || percent - lastPercent >= 2))
                                ) {
                                    lastEmitAt = now
                                    lastPercent = percent
                                    notifyAll("downloading", percent, downloadedBytes, totalBytes, null)
                                }
                            }
                            output.flush()
                        }
                    }

                    if (bytesReadThisAttempt > 0L) {
                        attempt = 0
                    }
                    if (totalBytes > 0L && downloadedBytes < totalBytes) {
                        throw IOException("انقطع الاتصال قبل اكتمال تحميل الحزمة.")
                    }
                    completed = true
                } catch (ioe: Exception) {
                    downloadedBytes = if (partFile.exists()) partFile.length() else downloadedBytes
                    val stop = stopMode.get()
                    if (stop == STOP_CANCEL) {
                        partFile.delete()
                        metaFile.delete()
                        val msg = "تم إلغاء التحميل."
                        notifyAll("cancelled", 0, 0L, totalBytes, msg)
                        return DownloadOutcome("cancelled", null, 0, 0L, totalBytes, safeVersion, safeFileName, msg)
                    }
                    if (stop == STOP_PAUSE) {
                        val pct = ApkUpdateSupport.computeDownloadPercent(downloadedBytes, totalBytes)
                        persistMeta("paused", userPaused = true)
                        val msg = "تم إيقاف التحميل مؤقتاً — يمكنك الاستكمال من نفس النقطة."
                        notifyAll("paused", pct, downloadedBytes, totalBytes, msg)
                        return DownloadOutcome("paused", null, pct, downloadedBytes, totalBytes, safeVersion, safeFileName, msg)
                    }

                    persistMeta("downloading", userPaused = false)
                    val pct = ApkUpdateSupport.computeDownloadPercent(downloadedBytes, totalBytes)

                    // If device temporarily lost connectivity (e.g., Wi-Fi <-> cellular handoff),
                    // wait up to 90s for network restoration before burning retry attempts.
                    if (!isNetworkConnected(appContext)) {
                        val waitMsg = if (downloadedBytes > 0L) {
                            "بانتظار عودة الإنترنت لاستكمال التحميل ($pct%)..."
                        } else {
                            "بانتظار عودة الإنترنت لبدء التحميل..."
                        }
                        notifyAll("downloading", pct, downloadedBytes, totalBytes, waitMsg)
                        val restored = waitForNetworkOrStop(appContext, ApkUpdateSupport.OFFLINE_WAIT_MAX_MS)
                        val afterWaitStop = stopMode.get()
                        if (afterWaitStop == STOP_CANCEL) {
                            partFile.delete()
                            metaFile.delete()
                            val msg = "تم إلغاء التحميل."
                            notifyAll("cancelled", 0, 0L, totalBytes, msg)
                            return DownloadOutcome("cancelled", null, 0, 0L, totalBytes, safeVersion, safeFileName, msg)
                        }
                        if (afterWaitStop == STOP_PAUSE) {
                            persistMeta("paused", userPaused = true)
                            val msg = "تم إيقاف التحميل مؤقتاً — يمكنك الاستكمال من نفس النقطة."
                            notifyAll("paused", pct, downloadedBytes, totalBytes, msg)
                            return DownloadOutcome("paused", null, pct, downloadedBytes, totalBytes, safeVersion, safeFileName, msg)
                        }
                        if (restored) {
                            continue
                        }
                    }

                    attempt += 1
                    if (attempt <= ApkUpdateSupport.MAX_AUTO_RETRIES) {
                        val delayMs = ApkUpdateSupport.computeRetryBackoffMs(attempt)
                        val retryMsg = "انقطع الاتصال، جاري الاستكمال تلقائياً ($attempt/${ApkUpdateSupport.MAX_AUTO_RETRIES})..."
                        notifyAll("downloading", pct, downloadedBytes, totalBytes, retryMsg)
                        if (sleepInterruptibleByStop(delayMs)) {
                            val postStop = stopMode.get()
                            if (postStop == STOP_CANCEL) {
                                partFile.delete()
                                metaFile.delete()
                                val msg = "تم إلغاء التحميل."
                                notifyAll("cancelled", 0, 0L, totalBytes, msg)
                                return DownloadOutcome("cancelled", null, 0, 0L, totalBytes, safeVersion, safeFileName, msg)
                            }
                            persistMeta("paused", userPaused = true)
                            val msg = "تم إيقاف التحميل مؤقتاً — يمكنك الاستكمال من نفس النقطة."
                            notifyAll("paused", pct, downloadedBytes, totalBytes, msg)
                            return DownloadOutcome("paused", null, pct, downloadedBytes, totalBytes, safeVersion, safeFileName, msg)
                        }
                    } else {
                        return if (downloadedBytes > 0L) {
                            persistMeta("paused", userPaused = false)
                            val msg = "تم حفظ $pct% — يمكنك الاستكمال عند تحسّن الاتصال."
                            notifyAll("paused", pct, downloadedBytes, totalBytes, msg)
                            DownloadOutcome("paused", null, pct, downloadedBytes, totalBytes, safeVersion, safeFileName, msg)
                        } else {
                            persistMeta("error", userPaused = false)
                            val msg = ioe.message ?: "تعذر الاتصال بخادم التحديث. تحقق من الإنترنت وحاول مرة أخرى."
                            notifyAll("error", 0, 0L, totalBytes, msg)
                            DownloadOutcome("error", null, 0, 0L, totalBytes, safeVersion, safeFileName, msg)
                        }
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
            if (finalSize < ApkUpdateSupport.MIN_VALID_APK_BYTES) {
                partFile.delete()
                metaFile.delete()
                val msg = "الملف المحمّل غير مكتمل أو تالف. أعد المحاولة."
                notifyAll("error", 0, 0L, totalBytes, msg)
                return DownloadOutcome("error", null, 0, 0L, totalBytes, safeVersion, safeFileName, msg)
            }

            if (targetFile.exists()) {
                targetFile.delete()
            }
            if (!partFile.renameTo(targetFile)) {
                partFile.copyTo(targetFile, overwrite = true)
                partFile.delete()
            }

            downloadedBytes = targetFile.length()
            totalBytes = targetFile.length()
            persistMeta("downloaded", userPaused = false)
            lastDownloadedApkPath = targetFile.absolutePath
            lastDownloadedVersion = safeVersion

            val msg = if (appInForeground) {
                "اكتمل التحميل، جاري فتح المثبّت..."
            } else {
                "اكتمل تحميل التحديث — اضغط على الإشعار للتثبيت."
            }
            notifyAll("downloaded", 100, downloadedBytes, totalBytes, msg)
            return DownloadOutcome("downloaded", targetFile, 100, downloadedBytes, totalBytes, safeVersion, safeFileName, msg)
        } catch (e: Exception) {
            val pct = ApkUpdateSupport.computeDownloadPercent(downloadedBytes, totalBytes)
            val msg = e.message ?: "تعذر إكمال تحميل التحديث."
            val fallbackState = if (downloadedBytes > 0L) "paused" else "error"
            persistMeta(fallbackState, userPaused = false)
            notifyAll(fallbackState, pct, downloadedBytes, totalBytes, msg)
            return DownloadOutcome(fallbackState, null, pct, downloadedBytes, totalBytes, safeVersion, safeFileName, msg)
        }
    }

    internal fun tryLaunchInstallerIfForeground(apkFile: File, version: String, fileName: String): Boolean {
        if (!appInForeground) return false
        val sink = foregroundInstallSink ?: return false
        return try {
            sink(apkFile, version, fileName)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun pauseDownload(context: Context? = null): String {
        context?.let { ctx ->
            val saved = readSavedRequest(ctx)
            if (saved != null) {
                saveRequest(ctx, saved.url, saved.version, saved.fileName, active = false)
            }
        }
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

    fun cancelDownload(context: Context? = null): String {
        context?.let { ctx ->
            val saved = readSavedRequest(ctx)
            if (saved != null) {
                saveRequest(ctx, saved.url, saved.version, saved.fileName, active = false)
            }
            ApkUpdateService.cancelNotifications(ctx)
        }
        if (isDownloading.get()) {
            stopMode.set(STOP_CANCEL)
            return JSONObject().apply {
                put("ok", true)
                put("wasRunning", true)
            }.toString()
        }
        // Not actively downloading: clean any paused .part / .meta.json files in both persistent & legacy dirs
        try {
            val dirs = listOfNotNull(
                context?.let { getUpdatesDir(it) },
                context?.let { getLegacyCacheDir(it) }
            )
            dirs.forEach { dir ->
                dir.listFiles()?.forEach { f ->
                    if (f.isFile && (f.name.endsWith(".part") || f.name.endsWith(".meta.json"))) {
                        f.delete()
                    }
                }
            }
            currentSnapshot = null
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
        if (file == null || !file.exists() || file.length() < ApkUpdateSupport.MIN_VALID_APK_BYTES) {
            val dirs = listOf(getUpdatesDir(activity), getLegacyCacheDir(activity))
            file = dirs.flatMap { it.listFiles()?.toList().orEmpty() }
                .filter { it.isFile && it.name.endsWith(".apk", ignoreCase = true) && it.length() >= ApkUpdateSupport.MIN_VALID_APK_BYTES }
                .maxByOrNull { it.lastModified() }
        }
        if (file == null || !file.exists()) {
            lastDownloadedApkPath = null
            return JSONObject().apply {
                put("ok", false)
                put("error", "لا يوجد ملف تحديث محمّل جاهز للتثبيت.")
            }.toString()
        }
        lastDownloadedApkPath = file.absolutePath
        val version = lastDownloadedVersion ?: ApkUpdateSupport.inferVersionFromFileName(file.name)
        launchApkInstallerOnUi(activity, file, version, file.name, dispatchJsEvent)
        return JSONObject().apply {
            put("ok", true)
            put("fileName", file.name)
        }.toString()
    }

    fun launchApkInstallerOnUi(
        activity: Activity,
        apkFile: File,
        version: String,
        fileName: String,
        dispatchJsEvent: (String, String) -> Unit
    ) {
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                    !activity.packageManager.canRequestPackageInstalls()
                ) {
                    emitProgress(
                        state = "permission_required",
                        percent = 100,
                        downloadedBytes = apkFile.length(),
                        totalBytes = apkFile.length(),
                        version = version,
                        fileName = fileName,
                        message = "فعّل خيار «السماح من هذا المصدر» ثم ارجع واضغط تثبيت الآن.",
                        explicitSink = dispatchJsEvent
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
                ApkUpdateService.cancelNotifications(activity.applicationContext)
                emitProgress(
                    state = "installing",
                    percent = 100,
                    downloadedBytes = apkFile.length(),
                    totalBytes = apkFile.length(),
                    version = version,
                    fileName = fileName,
                    message = "تم فتح مثبّت الأندرويد لإكمال التحديث.",
                    explicitSink = dispatchJsEvent
                )
            } catch (e: Exception) {
                emitProgress(
                    state = "error",
                    percent = 100,
                    downloadedBytes = apkFile.length(),
                    totalBytes = apkFile.length(),
                    version = version,
                    fileName = fileName,
                    message = e.message ?: "تعذر فتح مثبّت الحزمة على الجهاز.",
                    explicitSink = dispatchJsEvent
                )
            }
        }
    }

    private fun migrateLegacyUpdateIfPresent(primaryDir: File, legacyDir: File, safeFileName: String) {
        try {
            if (!legacyDir.exists() || legacyDir.absolutePath == primaryDir.absolutePath) return
            for (suffix in listOf("", ".part", ".meta.json")) {
                val oldFile = File(legacyDir, "$safeFileName$suffix")
                val newFile = File(primaryDir, "$safeFileName$suffix")
                if (oldFile.exists() && !newFile.exists()) {
                    if (!oldFile.renameTo(newFile)) {
                        oldFile.copyTo(newFile, overwrite = true)
                        oldFile.delete()
                    }
                }
            }
        } catch (_: Exception) {
        }
    }

    private fun isNetworkConnected(context: Context): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val network = cm.activeNetwork ?: return false
                val caps = cm.getNetworkCapabilities(network) ?: return false
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            } else {
                @Suppress("DEPRECATION")
                cm.activeNetworkInfo?.isConnected == true
            }
        } catch (_: Exception) {
            true
        }
    }

    private fun waitForNetworkOrStop(context: Context, maxWaitMs: Long): Boolean {
        val cm = try {
            context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        } catch (_: Exception) {
            null
        } ?: return !sleepInterruptibleByStop(5_000L)

        val latch = CountDownLatch(1)
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                latch.countDown()
            }
        }
        val registered = try {
            val req = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            cm.registerNetworkCallback(req, callback)
            true
        } catch (_: Exception) {
            false
        }

        try {
            val deadline = System.currentTimeMillis() + maxWaitMs
            while (System.currentTimeMillis() < deadline) {
                if (stopMode.get() != STOP_NONE) return false
                if (isNetworkConnected(context)) return true
                try {
                    if (latch.await(1_000L, TimeUnit.MILLISECONDS)) {
                        return true
                    }
                } catch (_: InterruptedException) {
                    return false
                }
            }
            return isNetworkConnected(context)
        } finally {
            if (registered) {
                try {
                    cm.unregisterNetworkCallback(callback)
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun sleepInterruptibleByStop(durationMs: Long): Boolean {
        val endAt = System.currentTimeMillis() + durationMs
        while (System.currentTimeMillis() < endAt) {
            if (stopMode.get() != STOP_NONE) return true
            val chunk = (endAt - System.currentTimeMillis()).coerceIn(1L, 250L)
            try {
                Thread.sleep(chunk)
            } catch (_: InterruptedException) {
                return true
            }
        }
        return stopMode.get() != STOP_NONE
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

    fun checkLatestGithubRelease(ownerRepo: String?): String {
        val repo = ownerRepo?.trim().takeUnless { it.isNullOrBlank() } ?: "Alssaedy50/UMEDT"
        val releasesLatestPage = "https://github.com/$repo/releases/latest"

        // Strategy 1: Follow GitHub HTML /releases/latest redirect (zero 60/hr API rate limit!)
        try {
            val conn = (URL(releasesLatestPage).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 9_000
                readTimeout = 9_000
                requestMethod = "GET"
                setRequestProperty("User-Agent", "UMEDT-Android-Updater/3.5")
                setRequestProperty("Accept", "text/html,application/xhtml+xml")
            }
            val code = conn.responseCode
            val location = conn.getHeaderField("Location")
            conn.disconnect()
            if (code in listOf(301, 302, 303, 307, 308) && !location.isNullOrBlank()) {
                val resolvedUrl = URL(URL(releasesLatestPage), location).toString()
                val tagMarker = "/releases/tag/"
                val idx = resolvedUrl.indexOf(tagMarker)
                if (idx >= 0) {
                    val tag = resolvedUrl.substring(idx + tagMarker.length).substringBefore("?").substringBefore("#").trim()
                    if (tag.isNotBlank()) {
                        val cleanVersion = tag.removePrefix("v").removePrefix("V").substringBefore("-")
                        val apkFileName = "UMEDT-v$cleanVersion-release.apk"
                        val apkUrl = "https://github.com/$repo/releases/download/$tag/$apkFileName"
                        var apkSize = 0L
                        try {
                            val headConn = (URL(apkUrl).openConnection() as HttpURLConnection).apply {
                                instanceFollowRedirects = true
                                connectTimeout = 7_000
                                readTimeout = 7_000
                                requestMethod = "HEAD"
                                setRequestProperty("User-Agent", "UMEDT-Android-Updater/3.5")
                            }
                            if (headConn.responseCode in 200..299) {
                                val cl = headConn.contentLengthLong
                                if (cl > 0L) apkSize = cl
                            }
                            headConn.disconnect()
                        } catch (_: Exception) {
                            // Size probe is optional; apkUrl still valid
                        }
                        return JSONObject().apply {
                            put("ok", true)
                            put("source", "native_redirect")
                            put("tag_name", tag)
                            put("html_url", resolvedUrl)
                            put("apk_url", apkUrl)
                            put("apk_file_name", apkFileName)
                            if (apkSize > 0L) put("apk_size_bytes", apkSize)
                        }.toString()
                    }
                }
            }
        } catch (_: Exception) {
            // Fall through to Strategy 2
        }

        // Strategy 2: Direct native GitHub REST API call (bypasses WebView SW/CORS)
        try {
            val apiUrl = "https://api.github.com/repos/$repo/releases/latest"
            val conn = (URL(apiUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = true
                connectTimeout = 9_000
                readTimeout = 9_000
                requestMethod = "GET"
                setRequestProperty("User-Agent", "UMEDT-Android-Updater/3.5")
                setRequestProperty("Accept", "application/vnd.github+json")
            }
            val code = conn.responseCode
            val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
                ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            conn.disconnect()
            if (code in 200..299 && body.isNotBlank()) {
                val json = JSONObject(body)
                val tag = json.optString("tag_name", "").trim()
                if (tag.isNotBlank()) {
                    val assets = json.optJSONArray("assets")
                    var apkUrl = ""
                    var apkFileName = ""
                    var apkSize = 0L
                    if (assets != null) {
                        for (i in 0 until assets.length()) {
                            val a = assets.optJSONObject(i) ?: continue
                            val name = a.optString("name", "")
                            if (name.endsWith("-release.apk") || (apkUrl.isBlank() && name.endsWith(".apk"))) {
                                apkUrl = a.optString("browser_download_url", "")
                                apkFileName = name
                                apkSize = a.optLong("size", 0L)
                                if (name.endsWith("-release.apk")) break
                            }
                        }
                    }
                    return JSONObject().apply {
                        put("ok", true)
                        put("source", "native_api")
                        put("tag_name", tag)
                        put("html_url", json.optString("html_url", releasesLatestPage))
                        if (apkUrl.isNotBlank()) put("apk_url", apkUrl)
                        if (apkFileName.isNotBlank()) put("apk_file_name", apkFileName)
                        if (apkSize > 0L) put("apk_size_bytes", apkSize)
                    }.toString()
                }
            }
            return JSONObject().apply {
                put("ok", false)
                put("http_status", code)
                put("error", "HTTP $code")
            }.toString()
        } catch (e: Exception) {
            return JSONObject().apply {
                put("ok", false)
                put("error", e.message ?: "Native release check failed")
            }.toString()
        }
    }

    private fun emitProgress(
        state: String,
        percent: Int,
        downloadedBytes: Long,
        totalBytes: Long,
        version: String,
        fileName: String,
        message: String?,
        explicitSink: ((String, String) -> Unit)? = null
    ) {
        val payload = ApkUpdateSupport.buildStatusJson(
            state = state,
            percent = percent,
            downloadedBytes = downloadedBytes,
            totalBytes = totalBytes,
            version = version,
            fileName = fileName,
            message = message
        )
        currentSnapshot = payload
        val sink = explicitSink ?: jsEventSink ?: return
        sink("umed-apk-update-progress", payload.toString())
    }
}
