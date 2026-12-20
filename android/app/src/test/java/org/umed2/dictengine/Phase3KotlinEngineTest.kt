package org.umed2.dictengine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.engine.MedicalMorphologyAffixes
import org.umed2.dictengine.engine.MedicalMorphologyEngine
import org.umed2.dictengine.engine.NativePharmacologyLinker

class Phase3KotlinEngineTest {

    @Test
    fun builtinMedicalAffixes_containsFullCatalog() {
        assertTrue(MedicalMorphologyAffixes.BUILTIN.size >= 200)
        assertTrue(MedicalMorphologyAffixes.BUILTIN.any { it.cleanKey == "peri" && it.type == "prefix" })
        assertTrue(MedicalMorphologyAffixes.BUILTIN.any { it.cleanKey == "cardi" && it.type == "root" })
        assertTrue(MedicalMorphologyAffixes.BUILTIN.any { it.cleanKey == "itis" && it.type == "suffix" })
    }

    @Test
    fun decomposeMedicalWord_analyzesCompoundTermsAccurately() {
        val peri = MedicalMorphologyEngine.decomposeMedicalWord("pericarditis")
        assertEquals("peri-", peri.prefix?.affix)
        assertEquals("cardi/o", peri.root?.affix)
        assertEquals("-itis", peri.suffix?.affix)
        assertEquals("High (Rule-Matched)", peri.confidence)

        val gastro = MedicalMorphologyEngine.decomposeMedicalWord("gastroenteritis")
        assertTrue(gastro.roots.size >= 2)
        assertEquals("-itis", gastro.suffix?.affix)
        assertTrue(gastro.synthesizedAr.contains("التهاب"))
    }

    @Test
    fun inflectionCandidates_andInlineBilingualPairs_workCorrectly() {
        val cands = MedicalMorphologyEngine.buildEnglishInflectionCandidates("antibodies")
        assertTrue(cands.contains("antibody"))

        val pairs = MedicalMorphologyEngine.extractInlineBilingualPairsFromText(
            "Small bowel (الأمعاء الدقيقة) absorbs nutrients."
        )
        assertEquals("الأمعاء الدقيقة", pairs["small bowel"])
    }

    @Test
    fun pharmacologyTokenNormalization_andWholePhraseMatch_workCorrectly() {
        val norm = NativePharmacologyLinker.normalizeToken("Beta-Blockers (Cardio)")
        assertEquals("beta blockers cardio", norm)
        assertTrue(NativePharmacologyLinker.hasWholePhraseMatch(" acute beta blockers therapy ", "beta blockers"))
        assertNotNull(MedicalMorphologyEngine.decomposeMedicalWord("hepatomegaly").suffix)
    }
}
