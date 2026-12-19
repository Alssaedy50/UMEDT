package org.umed2.dictengine.nativebridge

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToLong

/**
 * Native Android file persistence, Download/UMEDT MediaStore export,
 * FileProvider open/share, and external URL/data intent routing.
 */
object NativeFileManager {

    private val INVALID_FILENAME_REGEX = Regex("[\\\\/:*?\"<>|]")

    fun sanitizeFileName(rawName: String?): String {
        if (rawName.isNullOrBlank()) {
            return "umedt-export-${System.currentTimeMillis()}.json"
        }
        val cleaned = rawName.trim().replace(INVALID_FILENAME_REGEX, "_")
        return cleaned.ifEmpty { "umedt-export.json" }
    }

    fun getAppMirrorUmedtDir(context: Context): File {
        val base = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.filesDir
        val dir = File(base, "UMEDT")
        if (!dir.exists()) {
            dir.mkdirs()
        }
        return dir
    }

    private fun resolveExistingExportFile(context: Context, safeName: String): File {
        val mirrorFile = File(getAppMirrorUmedtDir(context), safeName)
        if (mirrorFile.exists()) {
            return mirrorFile
        }
        @Suppress("DEPRECATION")
        val pubFile = File(
            File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "UMEDT"),
            safeName
        )
        return if (pubFile.exists()) pubFile else mirrorFile
    }

    fun saveBase64FileToDownloads(
        context: Context,
        filename: String?,
        base64Data: String?,
        mimeType: String?
    ): String {
        val result = JSONObject()
        try {
            val safeName = sanitizeFileName(filename)
            val safeMime = if (mimeType.isNullOrBlank()) {
                "application/octet-stream"
            } else {
                mimeType.split(";")[0].trim()
            }

            if (base64Data.isNullOrEmpty()) {
                result.put("ok", false)
                result.put("verified", false)
                result.put("error", "محتوى الملف فارغ")
                return result.toString()
            }

            val commaIdx = base64Data.indexOf(',')
            val bytes: ByteArray? = if (base64Data.startsWith("data:") && commaIdx != -1) {
                val dataHeader = base64Data.substring(5, commaIdx)
                val payloadPart = base64Data.substring(commaIdx + 1)
                if (dataHeader.contains("base64")) {
                    Base64.decode(payloadPart, Base64.DEFAULT)
                } else {
                    Uri.decode(payloadPart).toByteArray(StandardCharsets.UTF_8)
                }
            } else {
                Base64.decode(base64Data, Base64.DEFAULT)
            }

            if (bytes == null || bytes.isEmpty()) {
                result.put("ok", false)
                result.put("verified", false)
                result.put("error", "فشل فك ترميز بيانات الملف")
                return result.toString()
            }

            // 1. Always write a verified local mirror file inside app external files dir for reliable FileProvider open/share
            val mirrorDir = getAppMirrorUmedtDir(context)
            val mirrorFile = File(mirrorDir, safeName)
            FileOutputStream(mirrorFile).use { mirrorFos ->
                mirrorFos.write(bytes)
                mirrorFos.flush()
                mirrorFos.fd.sync()
            }

            val publicDisplayPath = "Download/UMEDT/$safeName"
            var savedUriString = ""
            var verifiedSize = 0L

            // 2. Save into public Phone Storage: Download/UMEDT/<safeName>
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val resolver = context.contentResolver
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
                    put(MediaStore.MediaColumns.MIME_TYPE, safeMime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/UMEDT")
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }

                val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                val itemUri = resolver.insert(collection, values)
                if (itemUri != null) {
                    resolver.openOutputStream(itemUri)?.use { os ->
                        os.write(bytes)
                        os.flush()
                    }
                    val completeValues = ContentValues().apply {
                        put(MediaStore.MediaColumns.IS_PENDING, 0)
                    }
                    resolver.update(itemUri, completeValues, null, null)

                    resolver.openFileDescriptor(itemUri, "r")?.use { pfd ->
                        verifiedSize = pfd.statSize
                    }
                    if (verifiedSize <= 0L) {
                        verifiedSize = bytes.size.toLong()
                    }
                    savedUriString = itemUri.toString()
                }
            } else {
                @Suppress("DEPRECATION")
                val publicDownloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                val umedtPublicDir = File(publicDownloads, "UMEDT")
                if (!umedtPublicDir.exists()) {
                    umedtPublicDir.mkdirs()
                }
                val destFile = File(umedtPublicDir, safeName)
                FileOutputStream(destFile).use { fos ->
                    fos.write(bytes)
                    fos.flush()
                    fos.fd.sync()
                }
                if (destFile.exists() && destFile.length() > 0L) {
                    verifiedSize = destFile.length()
                    MediaScannerConnection.scanFile(
                        context.applicationContext,
                        arrayOf(destFile.absolutePath),
                        arrayOf(safeMime),
                        null
                    )
                    val providerUri = FileProvider.getUriForFile(
                        context.applicationContext,
                        "${context.packageName}.fileprovider",
                        destFile
                    )
                    savedUriString = providerUri.toString()
                }
            }

            // Fallback verification check against mirrorFile if public MediaStore had any restriction
            if (verifiedSize <= 0L && mirrorFile.exists() && mirrorFile.length() == bytes.size.toLong()) {
                verifiedSize = mirrorFile.length()
                val providerUri = FileProvider.getUriForFile(
                    context.applicationContext,
                    "${context.packageName}.fileprovider",
                    mirrorFile
                )
                savedUriString = providerUri.toString()
            }

            val isVerified = verifiedSize > 0L
            result.put("ok", isVerified)
            result.put("verified", isVerified)
            result.put("filename", safeName)
            result.put("savedPath", publicDisplayPath)
            result.put("uri", savedUriString)
            result.put("sizeBytes", verifiedSize)
            if (!isVerified) {
                result.put("error", "لم يتم التأكد من حفظ الملف في الذاكرة")
            }
        } catch (e: Exception) {
            try {
                result.put("ok", false)
                result.put("verified", false)
                result.put("error", e.message ?: "خطأ أثناء حفظ الملف")
            } catch (_: Exception) {
            }
        }
        return result.toString()
    }

    fun openDownloadedFile(context: Context, filename: String?, mimeType: String?): String {
        val res = JSONObject()
        try {
            val safeName = sanitizeFileName(filename)
            val safeMime = if (mimeType.isNullOrBlank()) "*/*" else mimeType.split(";")[0].trim()
            val mirrorFile = resolveExistingExportFile(context, safeName)

            if (!mirrorFile.exists()) {
                res.put("ok", false)
                res.put("error", "الملف غير موجود في Download/UMEDT")
                return res.toString()
            }

            val contentUri = FileProvider.getUriForFile(
                context.applicationContext,
                "${context.packageName}.fileprovider",
                mirrorFile
            )

            val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(contentUri, safeMime)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            val chooser = Intent.createChooser(viewIntent, "فتح الملف: $safeName").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(chooser)
            res.put("ok", true)
        } catch (e: Exception) {
            try {
                res.put("ok", false)
                res.put("error", e.message ?: "تعذر فتح الملف")
            } catch (_: Exception) {
            }
        }
        return res.toString()
    }

    fun shareDownloadedFile(
        context: Context,
        filename: String?,
        mimeType: String?,
        title: String?
    ): String {
        val res = JSONObject()
        try {
            val safeName = sanitizeFileName(filename)
            val safeMime = if (mimeType.isNullOrBlank()) {
                "application/octet-stream"
            } else {
                mimeType.split(";")[0].trim()
            }
            val mirrorFile = resolveExistingExportFile(context, safeName)

            if (!mirrorFile.exists()) {
                res.put("ok", false)
                res.put("error", "الملف غير موجود للمشاركة")
                return res.toString()
            }

            val contentUri = FileProvider.getUriForFile(
                context.applicationContext,
                "${context.packageName}.fileprovider",
                mirrorFile
            )

            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = safeMime
                putExtra(Intent.EXTRA_STREAM, contentUri)
                putExtra(Intent.EXTRA_SUBJECT, if (!title.isNullOrEmpty()) title else safeName)
                putExtra(Intent.EXTRA_TEXT, "ملف مستخرج من تطبيق UMEDT: $safeName (Download/UMEDT/$safeName)")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }

            val chooser = Intent.createChooser(shareIntent, "مشاركة الملف: $safeName").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(chooser)
            res.put("ok", true)
        } catch (e: Exception) {
            try {
                res.put("ok", false)
                res.put("error", e.message ?: "تعذر مشاركة الملف")
            } catch (_: Exception) {
            }
        }
        return res.toString()
    }

    fun listDownloadedFiles(context: Context): String {
        val arr = JSONArray()
        try {
            val files = getAppMirrorUmedtDir(context).listFiles() ?: return arr.toString()
            for (f in files) {
                if (f.isFile && f.length() > 0L) {
                    val item = JSONObject().apply {
                        put("filename", f.name)
                        put("savedPath", "Download/UMEDT/${f.name}")
                        put("sizeBytes", f.length())
                        put("sizeKB", max(1L, (f.length() / 1024.0).roundToLong()))
                        put("timestamp", f.lastModified())
                    }
                    arr.put(item)
                }
            }
        } catch (_: Exception) {
        }
        return arr.toString()
    }

    fun openExternalUrl(context: Context, urlString: String?, mimeType: String?): String {
        val res = JSONObject()
        try {
            if (urlString.isNullOrBlank()) {
                res.put("ok", false)
                res.put("error", "الرابط فارغ")
                return res.toString()
            }
            val trimmedUrl = urlString.trim()
            val lowerUrl = trimmedUrl.lowercase(Locale.ROOT)
            val isWebUrl = lowerUrl.startsWith("http://") || lowerUrl.startsWith("https://")

            if (isWebUrl) {
                val uri = Uri.parse(trimmedUrl)
                val viewIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                val chooser = Intent.createChooser(viewIntent, "فتح الرابط في المتصفح").apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(chooser)
                res.put("ok", true)
                return res.toString()
            }

            if (lowerUrl.startsWith("data:")) {
                val commaIdx = trimmedUrl.indexOf(',')
                val dataHeader = if (commaIdx != -1) trimmedUrl.substring(5, commaIdx) else ""
                val detectedMime = when {
                    dataHeader.contains(";") -> dataHeader.substring(0, dataHeader.indexOf(';')).trim()
                    dataHeader.isNotEmpty() -> dataHeader.trim()
                    else -> "application/octet-stream"
                }
                val targetMime = if (!mimeType.isNullOrEmpty() && mimeType.contains("/") && !mimeType.contains(" ")) {
                    mimeType.split(";")[0].trim()
                } else {
                    detectedMime
                }
                val ext = when {
                    targetMime.contains("svg") -> ".svg"
                    targetMime.contains("png") -> ".png"
                    targetMime.contains("jpeg") -> ".jpg"
                    targetMime.contains("pdf") -> ".pdf"
                    targetMime.contains("json") -> ".json"
                    targetMime.contains("text/plain") -> ".txt"
                    else -> ".bin"
                }
                val tempName = "umedt-external-${System.currentTimeMillis()}$ext"
                val saveResRaw = saveBase64FileToDownloads(context, tempName, trimmedUrl, targetMime)
                val saveObj = JSONObject(saveResRaw)
                if (saveObj.optBoolean("ok", false)) {
                    return openDownloadedFile(context, tempName, targetMime)
                }
                res.put("ok", false)
                res.put("error", saveObj.optString("error", "تعذر فتح البيانات خارجياً"))
                return res.toString()
            }

            val uri = Uri.parse(trimmedUrl)
            val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                if (!mimeType.isNullOrBlank() && mimeType.contains("/") && !mimeType.contains(" ")) {
                    setDataAndType(uri, mimeType.split(";")[0].trim())
                } else {
                    data = uri
                }
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(viewIntent, "فتح في تطبيق خارجي").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(chooser)
            res.put("ok", true)
        } catch (e: Exception) {
            try {
                res.put("ok", false)
                res.put("error", e.message ?: "تعذر فتح الرابط خارجياً")
            } catch (_: Exception) {
            }
        }
        return res.toString()
    }
}
