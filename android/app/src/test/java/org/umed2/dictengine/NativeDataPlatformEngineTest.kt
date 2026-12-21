package org.umed2.dictengine

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.engine.NativeDataPlatformEngine
import java.util.Base64

class NativeDataPlatformEngineTest {

    @Test
    fun compareSemverAndDataVersions_handlesPrefixesAndCalVer() {
        assertEquals(1, NativeDataPlatformEngine.compareSemver("v2.8.30", "2.8.29"))
        assertEquals(0, NativeDataPlatformEngine.compareSemver("2.8.30-beta", "v2.8.30"))
        assertEquals(-1, NativeDataPlatformEngine.compareSemver("2.7.9", "2.8.0"))
        assertEquals(1, NativeDataPlatformEngine.compareDataVersions("2026.11.0-umd", "2026.10.0-umd"))
        assertEquals(0, NativeDataPlatformEngine.compareDataVersions("2026.10.0-umd", "v2026.10.0-umd"))
    }

    @Test
    fun checkManifestCompatibility_detectsSchemaAndMinAppMismatch() {
        val okManifest = JSONObject()
            .put("schemaVersion", 2)
            .put("minAppVersion", "2.8.0")
            .toString()
        assertTrue(
            JSONObject(NativeDataPlatformEngine.checkManifestCompatibilityJson(okManifest, "2.8.30", 2))
                .getBoolean("compatible")
        )

        val badSchema = JSONObject().put("schemaVersion", 3).toString()
        val badSchemaRes = JSONObject(NativeDataPlatformEngine.checkManifestCompatibilityJson(badSchema, "2.8.30", 2))
        assertFalse(badSchemaRes.getBoolean("compatible"))
        assertTrue(badSchemaRes.getString("reason").contains("Schema version mismatch"))

        val newerApp = JSONObject().put("schemaVersion", 2).put("minAppVersion", "3.0.0").toString()
        val newerAppRes = JSONObject(NativeDataPlatformEngine.checkManifestCompatibilityJson(newerApp, "2.8.30", 2))
        assertFalse(newerAppRes.getBoolean("compatible"))
        assertTrue(newerAppRes.getString("reason").contains("outdated"))
    }

    @Test
    fun validateSafeZipEntryPath_blocksZipSlipAndExecutables() {
        assertTrue(
            JSONObject(NativeDataPlatformEngine.validateSafeZipEntryPathJson("data/terms/part1.json", 6))
                .getBoolean("safe")
        )

        val traversal = JSONObject(NativeDataPlatformEngine.validateSafeZipEntryPathJson("../evil.json", 6))
        assertFalse(traversal.getBoolean("safe"))
        assertEquals("ZIP_SLIP_TRAVERSAL", traversal.getString("violationCode"))

        val executable = JSONObject(NativeDataPlatformEngine.validateSafeZipEntryPathJson("bin/payload.apk", 6))
        assertFalse(executable.getBoolean("safe"))
        assertEquals("DANGEROUS_FILE_TYPE", executable.getString("violationCode"))
    }

    @Test
    fun normalizePemAndManifestUrl_formatsCleanly() {
        val pem = NativeDataPlatformEngine.normalizePemString("MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE", "PUBLIC KEY")
        assertTrue(pem.startsWith("-----BEGIN PUBLIC KEY-----\n"))
        assertTrue(pem.endsWith("\n-----END PUBLIC KEY-----"))

        assertEquals(
            "https://raw.githubusercontent.com/Alssaedy50/UMEDT-DATA/main/data/releases/stable/manifest.json",
            NativeDataPlatformEngine.normalizeManifestUrl("https://github.com/Alssaedy50/UMEDT-DATA/releases")
        )
        assertEquals(
            "https://raw.githubusercontent.com/Alssaedy50/UMEDT-DATA/main/data/releases/stable/manifest.json",
            NativeDataPlatformEngine.normalizeManifestUrl(
                "https://raw.githubusercontent.com/Alssaedy50/UMEDT-DATA/main/data/releases/stable/umedt-pack.zip"
            )
        )
    }

    @Test
    fun computeSha256HexFromBase64_matchesStandardVector() {
        val b64 = Base64.getEncoder().encodeToString("UMEDT".toByteArray(Charsets.UTF_8))
        val hash = NativeDataPlatformEngine.computeSha256HexFromBase64(b64)
        assertEquals(64, hash.length)
        assertEquals(
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            NativeDataPlatformEngine.computeSha256HexFromBase64("")
        )
    }
}
