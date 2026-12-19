package org.umed2.dictengine.storage

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.zip.ZipInputStream

/**
 * Native Kotlin UMED package (.zip / .umedpack / .json) inspector and SHA-256 verifier.
 * Enforces SQLite binary rejection, zip-slip path traversal protection, entry size limits,
 * and schema_version == 2 manifest validation.
 */
object NativeUmedPackageVerifier {

    private const val EXPECTED_SCHEMA_VERSION = 2
    private const val MAX_ZIP_ENTRIES = 512
    private const val MAX_MANIFEST_BYTES = 2 * 1024 * 1024
    private val SQLITE_MAGIC = "SQLite format 3\u0000".toByteArray(StandardCharsets.US_ASCII)

    fun computeSha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) {
            sb.append(String.format("%02x", b))
        }
        return sb.toString()
    }

    fun computeSha256HexFromBase64(base64Payload: String?): String {
        val res = JSONObject()
        try {
            if (base64Payload.isNullOrEmpty()) {
                res.put("ok", false)
                res.put("error", "Empty payload")
                return res.toString()
            }
            val clean = stripDataUrlPrefix(base64Payload)
            val bytes = Base64.decode(clean, Base64.DEFAULT)
            res.put("ok", true)
            res.put("sha256Hex", computeSha256Hex(bytes))
            res.put("sizeBytes", bytes.size)
        } catch (e: Exception) {
            res.put("ok", false)
            res.put("error", e.message ?: "SHA-256 computation failed")
        }
        return res.toString()
    }

    fun isSqliteBinary(bytes: ByteArray): Boolean {
        if (bytes.size < SQLITE_MAGIC.size) return false
        for (i in SQLITE_MAGIC.indices) {
            if (bytes[i] != SQLITE_MAGIC[i]) return false
        }
        return true
    }

    fun inspectUmedPackageBase64(base64Payload: String?): String {
        val res = JSONObject()
        val errors = JSONArray()
        val entryNames = JSONArray()
        try {
            if (base64Payload.isNullOrBlank()) {
                errors.put("Package payload is empty.")
                res.put("ok", false)
                res.put("valid", false)
                res.put("errors", errors)
                return res.toString()
            }

            val clean = stripDataUrlPrefix(base64Payload)
            val bytes = Base64.decode(clean, Base64.DEFAULT)
            val sha256Hex = computeSha256Hex(bytes)
            res.put("sha256Hex", sha256Hex)
            res.put("sizeBytes", bytes.size)

            if (isSqliteBinary(bytes)) {
                errors.put("SQLite binary payloads are rejected by UMEDT security policy.")
                res.put("ok", true)
                res.put("valid", false)
                res.put("isSqliteRejected", true)
                res.put("errors", errors)
                return res.toString()
            }
            res.put("isSqliteRejected", false)

            val isZip = bytes.size >= 4 &&
                bytes[0] == 0x50.toByte() &&
                bytes[1] == 0x4B.toByte() &&
                (bytes[2] == 0x03.toByte() || bytes[2] == 0x05.toByte() || bytes[2] == 0x07.toByte())

            var manifestObj: JSONObject? = null
            if (isZip) {
                res.put("format", "zip")
                ZipInputStream(ByteArrayInputStream(bytes)).use { zis ->
                    var count = 0
                    while (true) {
                        val entry = zis.nextEntry ?: break
                        count += 1
                        if (count > MAX_ZIP_ENTRIES) {
                            errors.put("ZIP archive exceeds maximum allowed entries ($MAX_ZIP_ENTRIES).")
                            break
                        }
                        val name = entry.name ?: ""
                        if (name.contains("..") || name.startsWith("/") || name.startsWith("\\")) {
                            errors.put("Unsafe ZIP path traversal entry rejected: $name")
                            break
                        }
                        entryNames.put(name)
                        if (!entry.isDirectory && (name == "manifest.json" || name.endsWith("/manifest.json"))) {
                            val out = ByteArrayOutputStream()
                            val buf = ByteArray(8192)
                            var total = 0
                            while (true) {
                                val r = zis.read(buf)
                                if (r == -1) break
                                total += r
                                if (total > MAX_MANIFEST_BYTES) {
                                    errors.put("manifest.json exceeds maximum allowed size.")
                                    break
                                }
                                out.write(buf, 0, r)
                            }
                            if (errors.length() == 0) {
                                manifestObj = JSONObject(out.toString("UTF-8"))
                            }
                        }
                        zis.closeEntry()
                    }
                }
            } else {
                res.put("format", "json")
                val parsed = JSONObject(String(bytes, StandardCharsets.UTF_8))
                manifestObj = parsed.optJSONObject("manifest") ?: parsed
            }

            val manifest = manifestObj
            if (manifest == null) {
                errors.put("manifest.json is missing or unreadable.")
            } else {
                val schemaVersion = manifest.optInt("schema_version", manifest.optInt("schemaVersion", -1))
                if (schemaVersion != -1 && schemaVersion != EXPECTED_SCHEMA_VERSION) {
                    errors.put("Incompatible schema_version=$schemaVersion (expected $EXPECTED_SCHEMA_VERSION).")
                }
                res.put("manifest", manifest)
            }

            res.put("entryNames", entryNames)
            res.put("errors", errors)
            res.put("ok", true)
            res.put("valid", errors.length() == 0)
        } catch (e: Exception) {
            errors.put(e.message ?: "Package inspection failed")
            res.put("ok", false)
            res.put("valid", false)
            res.put("errors", errors)
        }
        return res.toString()
    }

    private fun stripDataUrlPrefix(raw: String): String {
        val commaIdx = raw.indexOf(',')
        return if (raw.startsWith("data:") && commaIdx != -1) {
            raw.substring(commaIdx + 1)
        } else {
            raw
        }
    }
}
