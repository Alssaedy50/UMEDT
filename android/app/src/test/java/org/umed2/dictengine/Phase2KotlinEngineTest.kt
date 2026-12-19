package org.umed2.dictengine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.engine.TermIdentityEngine
import org.umed2.dictengine.storage.NativeUmedPackageVerifier
import java.nio.charset.StandardCharsets

class Phase2KotlinEngineTest {

    @Test
    fun normalizeMedicalTermKey_matchesCanonicalRules() {
        assertEquals("crohns disease", TermIdentityEngine.normalizeMedicalTermKey("Crohn's Disease"))
        assertEquals("crohns disease", TermIdentityEngine.normalizeMedicalTermKey("Crohn’s   Disease"))
        assertEquals("anti inflammatory", TermIdentityEngine.normalizeMedicalTermKey("Anti-Inflammatory"))
        assertEquals("α blocker", TermIdentityEngine.normalizeMedicalTermKey("α-blocker"))
    }

    @Test
    fun normalizeArabicForSearch_stripsDiacriticsAndUnifiesLetters() {
        val normalized = TermIdentityEngine.normalizeArabicForSearch("التِهَابُ المَعِدَةِ وَالأَمْعَاء")
        assertEquals("التهاب المعده والامعاء", normalized)
    }

    @Test
    fun scoring_prioritizesExactAndPrefixMatches() {
        val exact = TermIdentityEngine.scoreEnglishMatch("anemia", "anemia")
        val prefix = TermIdentityEngine.scoreEnglishMatch("anemia hemolytic", "anemia")
        val contains = TermIdentityEngine.scoreEnglishMatch("aplastic anemia", "anemia")
        assertEquals(1000, exact)
        assertTrue(exact > prefix)
        assertTrue(prefix > contains)
        assertTrue(contains > 0)
    }

    @Test
    fun packageVerifier_rejectsSqliteBinaryMagicHeader() {
        val sqliteHeader = "SQLite format 3\u0000dummy".toByteArray(StandardCharsets.US_ASCII)
        val jsonBytes = "{\"ok\":true}".toByteArray(StandardCharsets.UTF_8)
        assertTrue(NativeUmedPackageVerifier.isSqliteBinary(sqliteHeader))
        assertFalse(NativeUmedPackageVerifier.isSqliteBinary(jsonBytes))
        assertEquals(64, NativeUmedPackageVerifier.computeSha256Hex(jsonBytes).length)
    }
}
