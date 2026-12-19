package org.umed2.dictengine.nativebridge

import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import kotlin.math.min

/**
 * Native Android HTTP bridge for CORS-free GitHub Release/media fetching
 * and chunked multipart/form-data document uploads (e.g., Telegram backups).
 */
object NativeNetworkBridge {

    private const val MAX_FETCH_BYTES = 25 * 1024 * 1024

    fun fetchRemoteUrlBase64(urlString: String?): String {
        val res = JSONObject()
        var conn: HttpURLConnection? = null
        try {
            if (urlString == null || (!urlString.startsWith("https://") && !urlString.startsWith("http://"))) {
                res.put("ok", false)
                res.put("status", 400)
                res.put("error", "رابط غير صالح")
                return res.toString()
            }

            var currentUrl = urlString.trim()
            var statusCode = 0
            var statusMsg = ""
            for (hop in 0 until 6) {
                val url = URL(currentUrl)
                val connection = (url.openConnection() as HttpURLConnection).apply {
                    instanceFollowRedirects = false
                    connectTimeout = 10000
                    readTimeout = 15000
                    setRequestProperty(
                        "User-Agent",
                        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36 UMEDT/2.8.30"
                    )
                    setRequestProperty(
                        "Accept",
                        "image/*, application/pdf, audio/*, video/*, text/plain, application/json, application/octet-stream, */*"
                    )
                }
                conn = connection
                statusCode = connection.responseCode
                statusMsg = connection.responseMessage ?: ""
                if (
                    statusCode == HttpURLConnection.HTTP_MOVED_PERM ||
                    statusCode == HttpURLConnection.HTTP_MOVED_TEMP ||
                    statusCode == HttpURLConnection.HTTP_SEE_OTHER ||
                    statusCode == 307 ||
                    statusCode == 308
                ) {
                    val loc = connection.getHeaderField("Location")
                    connection.disconnect()
                    conn = null
                    if (loc.isNullOrBlank()) {
                        break
                    }
                    currentUrl = URL(url, loc.trim()).toString()
                    continue
                }
                break
            }

            val activeConn = conn
            if (activeConn == null) {
                res.put("ok", false)
                res.put("status", 502)
                res.put("error", "تعذر تتبع رابط التحويل")
                return res.toString()
            }

            val contentLength = activeConn.contentLength
            if (contentLength > MAX_FETCH_BYTES) {
                res.put("ok", false)
                res.put("status", 413)
                res.put("error", "حجم الملف يتجاوز الحد الأقصى المسموح (25 MB)")
                return res.toString()
            }

            val inputStream = if (statusCode >= 400) activeConn.errorStream else activeConn.inputStream
            val buffer = ByteArrayOutputStream()
            if (inputStream != null) {
                inputStream.use { stream ->
                    val chunk = ByteArray(16384)
                    var total = 0
                    while (true) {
                        val read = stream.read(chunk)
                        if (read == -1) break
                        total += read
                        if (total > MAX_FETCH_BYTES) {
                            res.put("ok", false)
                            res.put("status", 413)
                            res.put("error", "حجم الملف يتجاوز الحد الأقصى المسموح (25 MB)")
                            return res.toString()
                        }
                        buffer.write(chunk, 0, read)
                    }
                }
            }

            val payload = buffer.toByteArray()
            val contentType = activeConn.contentType ?: "application/octet-stream"
            res.put("ok", statusCode in 200..299)
            res.put("status", statusCode)
            res.put("statusText", statusMsg)
            res.put("contentType", contentType)
            res.put("base64", Base64.encodeToString(payload, Base64.NO_WRAP))
            return res.toString()
        } catch (e: Exception) {
            try {
                res.put("ok", false)
                res.put("status", 0)
                res.put("error", e.message ?: "تعذر جلب البيانات من الشبكة")
            } catch (_: Exception) {
            }
            return res.toString()
        } finally {
            conn?.disconnect()
        }
    }

    fun uploadMultipartDocument(
        urlString: String?,
        chatId: String?,
        caption: String?,
        filename: String?,
        mimeType: String?,
        base64Payload: String?
    ): String {
        val res = JSONObject()
        var conn: HttpURLConnection? = null
        try {
            if (urlString == null || (!urlString.startsWith("https://") && !urlString.startsWith("http://"))) {
                res.put("ok", false)
                res.put("status", 400)
                res.put("error", "رابط الرفع غير صالح")
                return res.toString()
            }

            val fileBytes = Base64.decode(base64Payload ?: "", Base64.DEFAULT)
            val safeName = NativeFileManager.sanitizeFileName(
                if (!filename.isNullOrBlank()) filename else "backup.json"
            )
            val safeMime = if (!mimeType.isNullOrBlank()) mimeType.trim() else "application/octet-stream"
            val boundary = "----UMEDTBoundary${System.currentTimeMillis()}"
            val crlf = "\r\n"

            val bodyOut = ByteArrayOutputStream()
            if (!chatId.isNullOrBlank()) {
                bodyOut.write("--$boundary$crlf".toByteArray(StandardCharsets.UTF_8))
                bodyOut.write("Content-Disposition: form-data; name=\"chat_id\"$crlf$crlf".toByteArray(StandardCharsets.UTF_8))
                bodyOut.write(chatId.trim().toByteArray(StandardCharsets.UTF_8))
                bodyOut.write(crlf.toByteArray(StandardCharsets.UTF_8))
            }
            if (!caption.isNullOrEmpty()) {
                val trimmedCaption = if (caption.length > 1000) caption.substring(0, 1000) else caption
                bodyOut.write("--$boundary$crlf".toByteArray(StandardCharsets.UTF_8))
                bodyOut.write("Content-Disposition: form-data; name=\"caption\"$crlf$crlf".toByteArray(StandardCharsets.UTF_8))
                bodyOut.write(trimmedCaption.toByteArray(StandardCharsets.UTF_8))
                bodyOut.write(crlf.toByteArray(StandardCharsets.UTF_8))
            }
            bodyOut.write("--$boundary$crlf".toByteArray(StandardCharsets.UTF_8))
            bodyOut.write(
                "Content-Disposition: form-data; name=\"document\"; filename=\"${safeName.replace("\"", "_")}\"$crlf"
                    .toByteArray(StandardCharsets.UTF_8)
            )
            bodyOut.write("Content-Type: $safeMime$crlf$crlf".toByteArray(StandardCharsets.UTF_8))
            bodyOut.write(fileBytes)
            bodyOut.write(crlf.toByteArray(StandardCharsets.UTF_8))
            bodyOut.write("--$boundary--$crlf".toByteArray(StandardCharsets.UTF_8))

            val bodyBytes = bodyOut.toByteArray()

            val url = URL(urlString.trim())
            val connection = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                doInput = true
                useCaches = false
                connectTimeout = 30000
                readTimeout = 60000
                setFixedLengthStreamingMode(bodyBytes.size)
                setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
                setRequestProperty("User-Agent", "UMEDT-Android/2.8.30")
            }
            conn = connection

            connection.outputStream.use { os ->
                var offset = 0
                val chunkSize = 16384
                while (offset < bodyBytes.size) {
                    val len = min(chunkSize, bodyBytes.size - offset)
                    os.write(bodyBytes, offset, len)
                    offset += len
                }
                os.flush()
            }

            val statusCode = connection.responseCode
            val inputStream = if (statusCode >= 400) connection.errorStream else connection.inputStream
            val respBuf = ByteArrayOutputStream()
            if (inputStream != null) {
                inputStream.use { stream ->
                    val chunk = ByteArray(8192)
                    while (true) {
                        val read = stream.read(chunk)
                        if (read == -1) break
                        respBuf.write(chunk, 0, read)
                    }
                }
            }
            val bodyStr = respBuf.toString("UTF-8")
            res.put("ok", statusCode in 200..299)
            res.put("status", statusCode)
            res.put("body", bodyStr)
            return res.toString()
        } catch (e: Exception) {
            try {
                res.put("ok", false)
                res.put("status", 0)
                res.put("error", e.message ?: "تعذر رفع الملف عبر الشبكة الأصلية")
            } catch (_: Exception) {
            }
            return res.toString()
        } finally {
            conn?.disconnect()
        }
    }
}
