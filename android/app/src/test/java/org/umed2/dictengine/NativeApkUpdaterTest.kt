package org.umed2.dictengine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.nativebridge.ApkUpdateSupport
import org.umed2.dictengine.nativebridge.DownloadHttpDecision
import org.umed2.dictengine.nativebridge.UpdateDiskMeta
import java.io.File
import kotlin.io.path.createTempDirectory

class NativeApkUpdaterTest {

    @Test
    fun sanitizeApkFileName_cleansUnsafeCharsAndEnsuresExtension() {
        assertEquals("UMEDT-v2.8.73-release.apk", ApkUpdateSupport.sanitizeApkFileName(null, "v2.8.73"))
        assertEquals("UMEDT_v2.8.73_test.apk", ApkUpdateSupport.sanitizeApkFileName("UMEDT v2.8.73/test", "v2.8.73"))
        assertEquals("custom_build.apk", ApkUpdateSupport.sanitizeApkFileName("custom_build.apk", "v2.8.73"))
    }

    @Test
    fun parseTotalFromContentRange_handlesValidAndUnknownValues() {
        assertEquals(52_428_800L, ApkUpdateSupport.parseTotalFromContentRange("bytes 1024-52428799/52428800"))
        assertEquals(-1L, ApkUpdateSupport.parseTotalFromContentRange("bytes 0-100/*"))
        assertEquals(-1L, ApkUpdateSupport.parseTotalFromContentRange(null))
        assertEquals(-1L, ApkUpdateSupport.parseTotalFromContentRange("invalid"))
    }

    @Test
    fun resolveHttpDecision_supportsResumeRestart416AndErrors() {
        assertEquals(DownloadHttpDecision.RESUME_APPEND, ApkUpdateSupport.resolveHttpDecision(206, 1000L, 500L))
        assertEquals(DownloadHttpDecision.RESTART_FULL, ApkUpdateSupport.resolveHttpDecision(200, 1000L, 500L))
        assertEquals(
            DownloadHttpDecision.COMPLETE_FROM_416,
            ApkUpdateSupport.resolveHttpDecision(416, 200_000L, 200_000L)
        )
        assertEquals(
            DownloadHttpDecision.RESET_AND_RETRY,
            ApkUpdateSupport.resolveHttpDecision(416, 200_000L, 50_000L)
        )
        assertEquals(DownloadHttpDecision.FAIL, ApkUpdateSupport.resolveHttpDecision(404, 200_000L, 0L))
    }

    @Test
    fun retryBackoff_andNotificationThrottling_behaveSafely() {
        assertEquals(1_500L, ApkUpdateSupport.computeRetryBackoffMs(1))
        assertEquals(3_000L, ApkUpdateSupport.computeRetryBackoffMs(2))
        assertEquals(6_000L, ApkUpdateSupport.computeRetryBackoffMs(3))
        assertEquals(12_000L, ApkUpdateSupport.computeRetryBackoffMs(4))
        assertEquals(20_000L, ApkUpdateSupport.computeRetryBackoffMs(5))
        assertEquals(20_000L, ApkUpdateSupport.computeRetryBackoffMs(9))

        assertTrue(ApkUpdateSupport.shouldEmitNotification(1000L, 1100L, 10, 10, stateChanged = true))
        assertFalse(ApkUpdateSupport.shouldEmitNotification(1000L, 1100L, 10, 11, stateChanged = false))
        assertTrue(ApkUpdateSupport.shouldEmitNotification(1000L, 1100L, 10, 12, stateChanged = false))
        assertTrue(ApkUpdateSupport.shouldEmitNotification(1000L, 1650L, 10, 10, stateChanged = false))
        assertTrue(ApkUpdateSupport.shouldEmitNotification(1000L, 1050L, 99, 100, stateChanged = false))
    }

    @Test
    fun diskStatus_recoversActivePausedCompletedAndLegacyFiles() {
        val primary = createTempDirectory("umedt-upd-primary").toFile()
        val legacy = createTempDirectory("umedt-upd-legacy").toFile()
        try {
            val fileName = "UMEDT-v2.8.73-release.apk"
            val partFile = File(primary, "$fileName.part")
            val metaFile = File(primary, "$fileName.meta.json")
            partFile.writeBytes(ByteArray(250_000))
            ApkUpdateSupport.writeUpdateMetaAtomic(
                metaFile,
                UpdateDiskMeta(
                    url = "https://github.com/Alssaedy50/UMEDT/releases/download/v2.8.73/$fileName",
                    version = "v2.8.73",
                    fileName = fileName,
                    totalBytes = 1_000_000L,
                    downloadedBytes = 250_000L,
                    state = "downloading",
                    userPaused = false,
                    updatedAt = 123456L
                )
            )

            // Read back atomic meta
            val meta = ApkUpdateSupport.readUpdateMeta(metaFile)
            assertNotNull(meta)
            assertEquals("v2.8.73", meta?.version)
            assertTrue(ApkUpdateSupport.shouldAcceptResumeMeta(meta, meta!!.url, "v2.8.73"))
            assertFalse(ApkUpdateSupport.shouldAcceptResumeMeta(meta, meta.url, "v2.8.74"))

            // When download thread is active -> "downloading", auto-discovered with blank args
            val activeJson = ApkUpdateSupport.resolveDiskStatus(primary, legacy, null, null, isCurrentlyDownloading = true)
            assertEquals("downloading", activeJson.getString("state"))
            assertEquals(25, activeJson.getInt("percent"))
            assertEquals("v2.8.73", activeJson.getString("version"))

            // When thread stopped -> "paused" with exact saved percent
            val pausedJson = ApkUpdateSupport.resolveDiskStatus(primary, legacy, "v2.8.73", fileName, isCurrentlyDownloading = false)
            assertEquals("paused", pausedJson.getString("state"))
            assertEquals(25, pausedJson.getInt("percent"))

            // Legacy completed APK is still found if primary has none
            partFile.delete()
            metaFile.delete()
            val legacyApk = File(legacy, "UMEDT-v2.8.74-release.apk")
            legacyApk.writeBytes(ByteArray(150_000))
            val completedJson = ApkUpdateSupport.resolveDiskStatus(primary, legacy, null, null, isCurrentlyDownloading = false)
            assertEquals("downloaded", completedJson.getString("state"))
            assertEquals(100, completedJson.getInt("percent"))
            assertEquals("v2.8.74", completedJson.getString("version"))
        } finally {
            primary.deleteRecursively()
            legacy.deleteRecursively()
        }
    }
}
