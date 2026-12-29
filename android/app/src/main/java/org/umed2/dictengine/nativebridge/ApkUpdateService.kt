package org.umed2.dictengine.nativebridge

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import org.umed2.dictengine.MainActivity
import java.io.File

/**
 * Foreground Service keeping UMEDT APK update downloads alive when the user
 * exits the app, switches tasks, locks the screen, or swipes the app away.
 */
class ApkUpdateService : Service() {

    companion object {
        const val ACTION_START = "org.umed2.dictengine.action.APK_UPDATE_START"
        const val ACTION_RESUME = "org.umed2.dictengine.action.APK_UPDATE_RESUME"
        const val ACTION_PAUSE = "org.umed2.dictengine.action.APK_UPDATE_PAUSE"
        const val ACTION_CANCEL = "org.umed2.dictengine.action.APK_UPDATE_CANCEL"

        const val EXTRA_URL = "url"
        const val EXTRA_VERSION = "version"
        const val EXTRA_FILE_NAME = "file_name"
        const val EXTRA_INSTALL_PENDING_APK = "org.umed2.dictengine.extra.INSTALL_PENDING_APK"

        const val CHANNEL_PROGRESS = "umedt_apk_update_progress"
        const val CHANNEL_READY = "umedt_apk_update_ready"
        const val NOTIFICATION_ID_PROGRESS = 9201
        const val NOTIFICATION_ID_READY = 9202

        private const val WAKE_LOCK_TAG = "umedt:apk-update-download"
        private const val WAKE_LOCK_TIMEOUT_MS = 20L * 60L * 1000L // 20 minutes max safety timeout

        fun ensureChannels(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

            val progressChannel = NotificationChannel(
                CHANNEL_PROGRESS,
                "تقدم تحميل تحديثات UMEDT",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "إشعار صامت يعرض تقدم تحميل تحديث التطبيق في الخلفية."
                setShowBadge(false)
                enableVibration(false)
                setSound(null, null)
            }
            val readyChannel = NotificationChannel(
                CHANNEL_READY,
                "تحديثات UMEDT الجاهزة للتثبيت",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "تنبيه عند اكتمال تحميل تحديث التطبيق أو الحاجة لإعادة المحاولة."
                setShowBadge(true)
            }
            nm.createNotificationChannel(progressChannel)
            nm.createNotificationChannel(readyChannel)
        }

        fun cancelNotifications(context: Context) {
            try {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
                nm.cancel(NOTIFICATION_ID_PROGRESS)
                nm.cancel(NOTIFICATION_ID_READY)
            } catch (_: Exception) {
            }
        }

        private fun buildServicePendingIntent(
            context: Context,
            requestCode: Int,
            action: String,
            url: String? = null,
            version: String? = null,
            fileName: String? = null
        ): PendingIntent {
            val intent = Intent(context, ApkUpdateService::class.java).apply {
                this.action = action
                if (!url.isNullOrBlank()) putExtra(EXTRA_URL, url)
                if (!version.isNullOrBlank()) putExtra(EXTRA_VERSION, version)
                if (!fileName.isNullOrBlank()) putExtra(EXTRA_FILE_NAME, fileName)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                PendingIntent.getForegroundService(context, requestCode, intent, flags)
            } else {
                PendingIntent.getService(context, requestCode, intent, flags)
            }
        }

        private fun buildOpenAppPendingIntent(
            context: Context,
            requestCode: Int,
            installPending: Boolean
        ): PendingIntent {
            val intent = Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
                if (installPending) {
                    putExtra(EXTRA_INSTALL_PENDING_APK, true)
                }
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
            return PendingIntent.getActivity(context, requestCode, intent, flags)
        }
    }

    private var wakeLock: PowerManager.WakeLock? = null

    @Volatile
    private var lastNotificationMs: Long = 0L

    @Volatile
    private var lastNotificationPercent: Int = -1

    @Volatile
    private var lastNotificationState: String = ""

    @Volatile
    private var latestStartId: Int = 0

    override fun onCreate() {
        super.onCreate()
        ensureChannels(applicationContext)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Intentionally do NOT stop the service when the user swipes the app away from Recents.
        // The foreground download continues cleanly and notifies on completion.
        super.onTaskRemoved(rootIntent)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        latestStartId = startId
        ensureChannels(applicationContext)
        val action = intent?.action ?: ACTION_START

        when (action) {
            ACTION_PAUSE -> {
                val saved = NativeApkUpdater.readSavedRequest(applicationContext)
                val disk = ApkUpdateSupport.resolveDiskStatus(
                    primaryDir = NativeApkUpdater.getUpdatesDir(applicationContext),
                    legacyDir = NativeApkUpdater.getLegacyCacheDir(applicationContext),
                    requestedVersion = saved?.version,
                    requestedFileName = saved?.fileName,
                    isCurrentlyDownloading = NativeApkUpdater.isActiveDownload()
                )
                val pausedPercent = disk.optInt("percent", 0)
                val pausedDownloaded = disk.optLong("downloadedBytes", 0L)
                val pausedTotal = disk.optLong("totalBytes", -1L)
                val pausedVersion = disk.optString("version", "latest")
                val pausedFileName = disk.optString("fileName", "")

                startForegroundCompat(
                    buildDownloadingNotification(
                        version = pausedVersion,
                        percent = pausedPercent,
                        downloadedBytes = pausedDownloaded,
                        totalBytes = pausedTotal,
                        statusText = "جاري إيقاف التحميل مؤقتاً..."
                    )
                )

                NativeApkUpdater.pauseDownload(applicationContext)
                if (!NativeApkUpdater.isActiveDownload()) {
                    if (pausedDownloaded > 0L || disk.optString("state") == "paused") {
                        postNotification(
                            NOTIFICATION_ID_PROGRESS,
                            buildPausedNotification(
                                url = saved?.url.orEmpty(),
                                version = pausedVersion,
                                fileName = pausedFileName,
                                percent = pausedPercent,
                                downloadedBytes = pausedDownloaded,
                                totalBytes = pausedTotal,
                                message = "تم إيقاف التحميل مؤقتاً — يمكنك الاستكمال من نفس النقطة."
                            )
                        )
                        stopForegroundDetach()
                    } else {
                        stopForegroundRemove()
                    }
                    stopSelf(startId)
                }
                return START_NOT_STICKY
            }

            ACTION_CANCEL -> {
                startForegroundCompat(
                    buildDownloadingNotification(
                        version = "latest",
                        percent = 0,
                        downloadedBytes = 0L,
                        totalBytes = -1L,
                        statusText = "جاري إلغاء التحميل..."
                    )
                )
                NativeApkUpdater.cancelDownload(applicationContext)
                if (!NativeApkUpdater.isActiveDownload()) {
                    cancelNotifications(applicationContext)
                    stopForegroundRemove()
                    stopSelf(startId)
                }
                return START_NOT_STICKY
            }

            ACTION_START, ACTION_RESUME -> {
                val saved = NativeApkUpdater.readSavedRequest(applicationContext)
                val url = intent?.getStringExtra(EXTRA_URL)?.trim().takeUnless { it.isNullOrEmpty() }
                    ?: saved?.url?.trim().orEmpty()
                val version = intent?.getStringExtra(EXTRA_VERSION)?.trim().takeUnless { it.isNullOrEmpty() }
                    ?: saved?.version?.trim().takeUnless { it.isNullOrEmpty() }
                    ?: "latest"
                val rawFileName = intent?.getStringExtra(EXTRA_FILE_NAME)?.trim().takeUnless { it.isNullOrEmpty() }
                    ?: saved?.fileName?.trim()
                val fileName = ApkUpdateSupport.sanitizeApkFileName(rawFileName, version)

                val existingDisk = ApkUpdateSupport.resolveDiskStatus(
                    primaryDir = NativeApkUpdater.getUpdatesDir(applicationContext),
                    legacyDir = NativeApkUpdater.getLegacyCacheDir(applicationContext),
                    requestedVersion = version,
                    requestedFileName = fileName,
                    isCurrentlyDownloading = NativeApkUpdater.isActiveDownload()
                )
                val initPct = existingDisk.optInt("percent", 0)
                val initDl = existingDisk.optLong("downloadedBytes", 0L)
                val initTotal = existingDisk.optLong("totalBytes", -1L)

                // Always satisfy startForeground() immediately before returning or spawning work
                // so Android never raises ForegroundServiceDidNotStartInTimeException.
                val initialNotif = buildDownloadingNotification(
                    version = version,
                    percent = initPct,
                    downloadedBytes = initDl,
                    totalBytes = initTotal,
                    statusText = if (initDl > 0L) {
                        "جاري استكمال التحميل من $initPct%..."
                    } else {
                        "جاري تحضير تحميل تحديث UMEDT..."
                    }
                )
                startForegroundCompat(initialNotif)

                // Guard against OS redelivering an intent after the user explicitly paused/cancelled
                val isRedelivery = (flags and START_FLAG_REDELIVERY) != 0
                if (isRedelivery && saved != null && !saved.active) {
                    stopForegroundRemove()
                    stopSelf(startId)
                    return START_NOT_STICKY
                }

                if (!url.startsWith("https://")) {
                    stopForegroundRemove()
                    stopSelf(startId)
                    return START_NOT_STICKY
                }

                // Dismiss stale ready notification when starting/resuming a download
                cancelReadyNotification()

                NativeApkUpdater.saveRequest(applicationContext, url, version, fileName, active = true)

                val started = NativeApkUpdater.tryClaimDownloadSlot()
                if (!started) {
                    // Download already running inside this process; keep existing worker alive
                    return START_REDELIVER_INTENT
                }

                acquireWakeLock()

                Thread({
                    var finalState = "error"
                    var finalApkFile: File? = null
                    var finalVersion = version
                    var finalFileName = fileName
                    var finalPercent = 0
                    var finalDownloaded = 0L
                    var finalTotal = -1L
                    var finalMessage: String? = null

                    try {
                        val outcome = NativeApkUpdater.executeDownloadBlocking(
                            appContext = applicationContext,
                            urlString = url,
                            versionTag = version,
                            fileName = fileName,
                            onProgress = { state, percent, downloaded, total, ver, fName, message ->
                                finalState = state
                                finalVersion = ver
                                finalFileName = fName
                                finalPercent = percent
                                finalDownloaded = downloaded
                                finalTotal = total
                                finalMessage = message

                                if (state == "downloading") {
                                    val now = System.currentTimeMillis()
                                    val stateChanged = lastNotificationState != state
                                    if (ApkUpdateSupport.shouldEmitNotification(
                                            lastEmitMs = lastNotificationMs,
                                            nowMs = now,
                                            lastPercent = lastNotificationPercent,
                                            nextPercent = percent,
                                            stateChanged = stateChanged
                                        )
                                    ) {
                                        lastNotificationMs = now
                                        lastNotificationPercent = percent
                                        lastNotificationState = state
                                        val text = message?.takeIf { it.isNotBlank() }
                                            ?: buildDownloadSubtext(percent, downloaded, total)
                                        postNotification(
                                            NOTIFICATION_ID_PROGRESS,
                                            buildDownloadingNotification(
                                                version = ver,
                                                percent = percent,
                                                downloadedBytes = downloaded,
                                                totalBytes = total,
                                                statusText = text
                                            )
                                        )
                                    }
                                }
                            }
                        )
                        finalState = outcome.state
                        finalApkFile = outcome.apkFile
                        finalVersion = outcome.version
                        finalFileName = outcome.fileName
                        finalPercent = outcome.percent
                        finalDownloaded = outcome.downloadedBytes
                        finalTotal = outcome.totalBytes
                        finalMessage = outcome.message
                    } finally {
                        NativeApkUpdater.releaseDownloadSlot()
                        releaseWakeLock()
                    }

                    // Finalize notifications & foreground state cleanly based on outcome
                    when (finalState) {
                        "downloaded" -> {
                            NativeApkUpdater.saveRequest(applicationContext, url, finalVersion, finalFileName, active = false)
                            stopForegroundRemove()
                            val apk = finalApkFile
                            if (apk != null && apk.exists()) {
                                // Always post a completion notification when backgrounded,
                                // and also as a safe tappable backup if auto-launch is blocked.
                                val openedImmediately = NativeApkUpdater.tryLaunchInstallerIfForeground(
                                    apkFile = apk,
                                    version = finalVersion,
                                    fileName = finalFileName
                                )
                                if (!openedImmediately) {
                                    postNotification(
                                        NOTIFICATION_ID_READY,
                                        buildCompletedNotification(finalVersion, finalTotal)
                                    )
                                }
                            }
                        }

                        "paused" -> {
                            NativeApkUpdater.saveRequest(applicationContext, url, finalVersion, finalFileName, active = false)
                            lastNotificationState = "paused"
                            postNotification(
                                NOTIFICATION_ID_PROGRESS,
                                buildPausedNotification(
                                    url = url,
                                    version = finalVersion,
                                    fileName = finalFileName,
                                    percent = finalPercent,
                                    downloadedBytes = finalDownloaded,
                                    totalBytes = finalTotal,
                                    message = finalMessage ?: "تم إيقاف التحميل مؤقتاً — اضغط استكمال."
                                )
                            )
                            stopForegroundDetach()
                        }

                        "cancelled" -> {
                            NativeApkUpdater.saveRequest(applicationContext, url, finalVersion, finalFileName, active = false)
                            cancelNotifications(applicationContext)
                            stopForegroundRemove()
                        }

                        else -> {
                            NativeApkUpdater.saveRequest(applicationContext, url, finalVersion, finalFileName, active = false)
                            stopForegroundRemove()
                            postNotification(
                                NOTIFICATION_ID_READY,
                                buildErrorNotification(
                                    url = url,
                                    version = finalVersion,
                                    fileName = finalFileName,
                                    message = finalMessage ?: "تعذر إكمال التحميل. اضغط لإعادة المحاولة."
                                )
                            )
                        }
                    }

                    if (!NativeApkUpdater.isActiveDownload()) {
                        stopSelf(latestStartId)
                    }
                }, "umedt-apk-updater-fgs").start()

                return START_REDELIVER_INTENT
            }

            else -> {
                stopSelf(startId)
                return START_NOT_STICKY
            }
        }
    }

    override fun onDestroy() {
        releaseWakeLock()
        super.onDestroy()
    }

    private fun startForegroundCompat(notification: Notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceCompat.startForeground(
                    this,
                    NOTIFICATION_ID_PROGRESS,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            } else {
                startForeground(NOTIFICATION_ID_PROGRESS, notification)
            }
        } catch (_: Exception) {
            // Best-effort: if the system rejects startForeground (e.g., restricted OEM policy),
            // allow the worker thread to keep progressing without crashing the app.
            postNotification(NOTIFICATION_ID_PROGRESS, notification)
        }
    }

    private fun stopForegroundRemove() {
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        } catch (_: Exception) {
        }
    }

    private fun stopForegroundDetach() {
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH)
        } catch (_: Exception) {
        }
    }

    private fun cancelReadyNotification() {
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            nm.cancel(NOTIFICATION_ID_READY)
        } catch (_: Exception) {
        }
    }

    private fun postNotification(id: Int, notification: Notification) {
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            nm.notify(id, notification)
        } catch (_: SecurityException) {
            // Android 13+ POST_NOTIFICATIONS denied: silently skip notification while download continues
        } catch (_: Exception) {
        }
    }

    private fun buildDownloadSubtext(percent: Int, downloadedBytes: Long, totalBytes: Long): String {
        return when {
            totalBytes > 0L && downloadedBytes > 0L ->
                "$percent% • ${ApkUpdateSupport.formatBytesCompact(downloadedBytes)} / ${ApkUpdateSupport.formatBytesCompact(totalBytes)}"
            downloadedBytes > 0L ->
                "تم تحميل ${ApkUpdateSupport.formatBytesCompact(downloadedBytes)}..."
            else ->
                "جاري الاتصال بخادم التحديث..."
        }
    }

    private fun buildDownloadingNotification(
        version: String,
        percent: Int,
        downloadedBytes: Long,
        totalBytes: Long,
        statusText: String
    ): Notification {
        val openApp = buildOpenAppPendingIntent(applicationContext, 9210, installPending = false)
        val pauseIntent = buildServicePendingIntent(applicationContext, 9211, ACTION_PAUSE)
        val cancelIntent = buildServicePendingIntent(applicationContext, 9212, ACTION_CANCEL)

        val indeterminate = totalBytes <= 0L && downloadedBytes <= 0L
        val title = if (version != "latest" && version.isNotBlank()) {
            "جاري تحميل تحديث UMEDT ($version)"
        } else {
            "جاري تحميل تحديث UMEDT"
        }

        return NotificationCompat.Builder(this, CHANNEL_PROGRESS)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(title)
            .setContentText(statusText)
            .setContentIntent(openApp)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setProgress(100, percent.coerceIn(0, 100), indeterminate)
            .addAction(0, "إيقاف مؤقت", pauseIntent)
            .addAction(0, "إلغاء", cancelIntent)
            .build()
    }

    private fun buildPausedNotification(
        url: String,
        version: String,
        fileName: String,
        percent: Int,
        downloadedBytes: Long,
        totalBytes: Long,
        message: String
    ): Notification {
        val openApp = buildOpenAppPendingIntent(applicationContext, 9213, installPending = false)
        val resumeIntent = buildServicePendingIntent(
            applicationContext,
            9214,
            ACTION_RESUME,
            url = url,
            version = version,
            fileName = fileName
        )
        val cancelIntent = buildServicePendingIntent(applicationContext, 9215, ACTION_CANCEL)

        val title = if (version != "latest" && version.isNotBlank()) {
            "توقف تحميل تحديث UMEDT ($version) — $percent%"
        } else {
            "توقف تحميل تحديث UMEDT — $percent%"
        }
        val text = if (totalBytes > 0L && downloadedBytes > 0L) {
            "${ApkUpdateSupport.formatBytesCompact(downloadedBytes)} / ${ApkUpdateSupport.formatBytesCompact(totalBytes)} — $message"
        } else {
            message
        }

        return NotificationCompat.Builder(this, CHANNEL_PROGRESS)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(openApp)
            .setOngoing(false)
            .setAutoCancel(false)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setProgress(100, percent.coerceIn(0, 100), false)
            .addAction(0, "استكمال", resumeIntent)
            .addAction(0, "إلغاء", cancelIntent)
            .build()
    }

    private fun buildCompletedNotification(version: String, totalBytes: Long): Notification {
        val installIntent = buildOpenAppPendingIntent(applicationContext, 9216, installPending = true)
        val title = if (version != "latest" && version.isNotBlank()) {
            "اكتمل تحميل تحديث UMEDT ($version)"
        } else {
            "اكتمل تحميل تحديث UMEDT"
        }
        val sizeSuffix = if (totalBytes > 0L) " (${ApkUpdateSupport.formatBytesCompact(totalBytes)})" else ""

        return NotificationCompat.Builder(this, CHANNEL_READY)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle(title)
            .setContentText("اضغط هنا لتثبيت الإصدار الجديد$sizeSuffix.")
            .setContentIntent(installIntent)
            .setAutoCancel(true)
            .setOngoing(false)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .build()
    }

    private fun buildErrorNotification(
        url: String,
        version: String,
        fileName: String,
        message: String
    ): Notification {
        val openApp = buildOpenAppPendingIntent(applicationContext, 9217, installPending = false)
        val retryIntent = buildServicePendingIntent(
            applicationContext,
            9218,
            ACTION_RESUME,
            url = url,
            version = version,
            fileName = fileName
        )

        return NotificationCompat.Builder(this, CHANNEL_READY)
            .setSmallIcon(android.R.drawable.stat_notify_error)
            .setContentTitle("تعذر إكمال تحميل تحديث UMEDT")
            .setContentText(message)
            .setContentIntent(openApp)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .addAction(0, "إعادة المحاولة", retryIntent)
            .build()
    }

    private fun acquireWakeLock() {
        try {
            if (wakeLock?.isHeld == true) return
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, WAKE_LOCK_TAG).apply {
                setReferenceCounted(false)
                acquire(WAKE_LOCK_TIMEOUT_MS)
            }
        } catch (_: Exception) {
        }
    }

    private fun releaseWakeLock() {
        try {
            wakeLock?.let {
                if (it.isHeld) it.release()
            }
            wakeLock = null
        } catch (_: Exception) {
        }
    }
}
