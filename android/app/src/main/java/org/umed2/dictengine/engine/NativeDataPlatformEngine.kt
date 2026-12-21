package org.umed2.dictengine.engine

import org.json.JSONObject
import java.security.MessageDigest
import java.util.Locale
import kotlin.math.max

/**
 * Native Kotlin Data Platform Security, Versioning & Integrity Engine.
 *
 * Provides 1:1 parity with core versioning, manifest compatibility, Zip Slip / dangerous
 * extension guarding, PEM normalization, manifest URL normalization, and SHA-256 hashing
 * in src/services/dataPlatformService.ts behind the exact existing UMEDT UI.
 */
object NativeDataPlatformEngine {

    private val LEADING_V_REGEX = Regex("^v", RegexOption.IGNORE_CASE)
    private val SEMVER_SPLIT_REGEX = Regex("[+-]")
    private val WINDOWS_DRIVE_REGEX = Regex("^[a-zA-Z]:")
    private val PURE_BASE64_REGEX = Regex("^[A-Za-z0-9+/=_-]+$")
    private val GITHUB_REPO_REGEX = Regex(
        "^https?://github\\.com/([^/]+)/([^/]+?)(\\.git)?(/.*)?$",
        RegexOption.IGNORE_CASE
    )
    private val ZIP_RELEASE_REGEX = Regex(
        "^(https?://raw\\.githubusercontent\\.com/[^/]+/[^/]+/[^/]+/data/releases/(stable|beta)/)[^/?#]+\\.zip(?:[?#].*)?$",
        RegexOption.IGNORE_CASE
    )

    private val DANGEROUS_ARCHIVE_EXTENSIONS = listOf(
        ".exe", ".dll", ".so", ".dylib", ".sh", ".bash", ".bat", ".cmd",
        ".ps1", ".vbs", ".js", ".mjs", ".cjs", ".wasm", ".php", ".py",
        ".rb", ".pl", ".jar", ".apk", ".dex", ".html", ".htm", ".scr", ".com"
    )

    fun compareSemver(a: String?, b: String?): Int {
        val cleanA = (a ?: "")
            .replace(LEADING_V_REGEX, "")
            .split(SEMVER_SPLIT_REGEX)[0]
            .split('.')
            .map { it.toIntOrNull() ?: 0 }
        val cleanB = (b ?: "")
            .replace(LEADING_V_REGEX, "")
            .split(SEMVER_SPLIT_REGEX)[0]
            .split('.')
            .map { it.toIntOrNull() ?: 0 }

        val len = max(max(cleanA.size, cleanB.size), 3)
        for (i in 0 until len) {
            val va = if (i < cleanA.size) cleanA[i] else 0
            val vb = if (i < cleanB.size) cleanB[i] else 0
            if (va > vb) return 1
            if (va < vb) return -1
        }
        return 0
    }

    fun compareDataVersions(a: String?, b: String?): Int {
        val normA = (a ?: "").trim().replace(LEADING_V_REGEX, "")
        val normB = (b ?: "").trim().replace(LEADING_V_REGEX, "")
        if (normA == normB) return 0
        val sem = compareSemver(normA, normB)
        if (sem != 0) return sem
        return normA.compareTo(normB).coerceIn(-1, 1)
    }

    fun checkManifestCompatibilityJson(
        manifestJson: String?,
        appVersion: String?,
        dbSchemaVersion: Int
    ): String {
        val currentAppVersion = (appVersion ?: "").trim()
        if (manifestJson.isNullOrBlank()) {
            return JSONObject().put("compatible", true).toString()
        }
        return try {
            val manifest = JSONObject(manifestJson)
            if (manifest.has("schemaVersion") && !manifest.isNull("schemaVersion")) {
                val rawSchema = manifest.opt("schemaVersion")
                if (rawSchema is Number) {
                    val reqSchema = rawSchema.toInt()
                    if (reqSchema != dbSchemaVersion) {
                        return JSONObject()
                            .put("compatible", false)
                            .put(
                                "reason",
                                "Schema version mismatch: package requires Schema v$reqSchema while the app runs Schema v$dbSchemaVersion."
                            )
                            .toString()
                    }
                }
            }
            if (manifest.has("minAppVersion") && !manifest.isNull("minAppVersion")) {
                val minApp = manifest.optString("minAppVersion", "").trim()
                if (minApp.isNotEmpty() && compareSemver(currentAppVersion, minApp) < 0) {
                    return JSONObject()
                        .put("compatible", false)
                        .put(
                            "reason",
                            "App version is outdated: package requires at least app v$minApp (current v$currentAppVersion)."
                        )
                        .toString()
                }
            }
            JSONObject().put("compatible", true).toString()
        } catch (_: Exception) {
            JSONObject().put("compatible", true).toString()
        }
    }

    fun validateSafeZipEntryPathJson(rawFileName: String?, maxPathDepth: Int): String {
        val name = rawFileName ?: ""
        if (name.isEmpty() || name.indexOf('\u0000') >= 0) {
            return JSONObject()
                .put("safe", false)
                .put("violationCode", "ZIP_SLIP_TRAVERSAL")
                .put("reason", "Blocked suspicious archive entry containing invalid characters (Null Byte).")
                .toString()
        }

        if (name.startsWith("/") ||
            name.startsWith("\\") ||
            name.contains("\\") ||
            WINDOWS_DRIVE_REGEX.containsMatchIn(name)
        ) {
            return JSONObject()
                .put("safe", false)
                .put("violationCode", "ZIP_SLIP_TRAVERSAL")
                .put("reason", "Zip Slip Protection: rejected absolute or unsafe path '$name' inside ZIP archive.")
                .toString()
        }

        val segments = name.split('/').filter { it.isNotEmpty() }
        if (segments.any { it == ".." || it == "." || it.contains("..") }) {
            return JSONObject()
                .put("safe", false)
                .put("violationCode", "ZIP_SLIP_TRAVERSAL")
                .put("reason", "Zip Slip Protection: path traversal attempt ('../') detected in entry '$name'.")
                .toString()
        }

        if (segments.size > maxPathDepth) {
            return JSONObject()
                .put("safe", false)
                .put("violationCode", "ZIP_SLIP_TRAVERSAL")
                .put(
                    "reason",
                    "Rejected entry '$name': folder nesting depth (${segments.size}) exceeds allowed security limit ($maxPathDepth)."
                )
                .toString()
        }

        val lower = name.lowercase(Locale.ROOT).trim()
        for (ext in DANGEROUS_ARCHIVE_EXTENSIONS) {
            if (lower.endsWith(ext)) {
                return JSONObject()
                    .put("safe", false)
                    .put("violationCode", "DANGEROUS_FILE_TYPE")
                    .put(
                        "reason",
                        "Security Guard: blocked potentially malicious executable or script ('$name') inside data archive."
                    )
                    .toString()
            }
        }

        return JSONObject().put("safe", true).toString()
    }

    private fun formatPemBlock(base64Str: String, label: String): String {
        val clean = base64Str.replace(Regex("\\s+"), "")
        val lines = ArrayList<String>()
        var i = 0
        while (i < clean.length) {
            val end = (i + 64).coerceAtMost(clean.length)
            lines.add(clean.substring(i, end))
            i += 64
        }
        return "-----BEGIN $label-----\n${lines.joinToString("\n")}\n-----END $label-----"
    }

    fun normalizePemString(rawPem: String?, preferredLabel: String?): String {
        val cleaned = (rawPem ?: "").replace("\\n", "\n").trim()
        if (cleaned.isEmpty()) return ""
        if (cleaned.contains("-----BEGIN") && cleaned.contains("-----END")) {
            return cleaned
        }
        val pure = cleaned.replace(Regex("\\s+"), "")
        if (PURE_BASE64_REGEX.matches(pure)) {
            if (!preferredLabel.isNullOrBlank()) {
                return formatPemBlock(pure, preferredLabel.trim())
            }
            val isPrivate = pure.startsWith("MIGHAgE") ||
                pure.startsWith("MIGTAgE") ||
                pure.startsWith("MIIEvgIB") ||
                pure.startsWith("MIIBPAIBA")
            val label = if (isPrivate) "PRIVATE KEY" else "PUBLIC KEY"
            return formatPemBlock(pure, label)
        }
        return cleaned
    }

    fun normalizeManifestUrl(inputUrl: String?): String {
        var url = (inputUrl ?: "").trim()
        if (url.isEmpty()) return ""

        val githubMatch = GITHUB_REPO_REGEX.matchEntire(url)
        if (githubMatch != null) {
            val owner = githubMatch.groupValues[1]
            val repo = githubMatch.groupValues[2]
            val subpath = githubMatch.groupValues[4]
            if (subpath.isEmpty() ||
                subpath == "/" ||
                subpath.startsWith("/releases") ||
                subpath.startsWith("/actions") ||
                subpath.startsWith("/tree")
            ) {
                return "https://raw.githubusercontent.com/$owner/$repo/main/data/releases/stable/manifest.json"
            }
            if (subpath.contains("/blob/")) {
                url = url
                    .replace("https://github.com/", "https://raw.githubusercontent.com/")
                    .replace("/blob/", "/")
            }
        }

        val zipMatch = ZIP_RELEASE_REGEX.matchEntire(url)
        if (zipMatch != null) {
            return "${zipMatch.groupValues[1]}manifest.json"
        }

        return url
    }

    private fun decodeBase64Bytes(input: String): ByteArray {
        val clean = input.replace(Regex("\\s+"), "")
        if (clean.isEmpty()) return ByteArray(0)
        val table = IntArray(128) { -1 }
        val alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
        for (i in alphabet.indices) table[alphabet[i].code] = i
        table['-'.code] = 62
        table['_'.code] = 63
        val out = java.io.ByteArrayOutputStream((clean.length * 3) / 4)
        var buf = 0
        var bits = 0
        for (ch in clean) {
            if (ch == '=') break
            val code = ch.code
            val v = if (code < 128) table[code] else -1
            if (v < 0) throw IllegalArgumentException("Invalid Base64 char")
            buf = (buf shl 6) or v
            bits += 6
            if (bits >= 8) {
                bits -= 8
                out.write((buf ushr bits) and 0xFF)
            }
        }
        return out.toByteArray()
    }

    fun computeSha256HexFromBase64(base64Payload: String?): String {
        if (base64Payload == null) return ""
        return try {
            val bytes = decodeBase64Bytes(base64Payload)
            val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
            val sb = StringBuilder(digest.size * 2)
            for (b in digest) {
                sb.append(String.format(Locale.ROOT, "%02x", b))
            }
            sb.toString()
        } catch (_: Exception) {
            ""
        }
    }
}
