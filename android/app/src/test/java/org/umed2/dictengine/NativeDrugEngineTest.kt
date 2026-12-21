package org.umed2.dictengine

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.engine.NativeDrugEngine

class NativeDrugEngineTest {

    private val sampleDrugsJson = """
        [
          {
            "id": "drug-amox",
            "genericName": "Amoxicillin",
            "genericNameAr": "أموكسيسيلين",
            "brandNames": ["Amoxil", "Julmentin"],
            "drugClass": "Aminopenicillin",
            "atcCode": "J01CA04",
            "barcodes": ["6281001001012"],
            "indications": ["Otitis media", "Community-acquired pneumonia"],
            "mechanismOfAction": "Inhibits bacterial cell wall synthesis",
            "favorite": true
          },
          {
            "id": "drug-metformin",
            "genericName": "Metformin",
            "genericNameAr": "ميتفورمين",
            "brandNames": ["Glucophage"],
            "drugClass": "Biguanide",
            "atcCode": "A10BA02",
            "barcodes": ["00123456789012"],
            "indications": ["Type 2 diabetes mellitus"],
            "mechanismOfAction": "Decreases hepatic gluconeogenesis",
            "favorite": false
          }
        ]
    """.trimIndent()

    @Test
    fun normalizeBarcode_handlesArabicDigitsAndGs1Formats() {
        assertEquals("6281001001012", NativeDrugEngine.normalizeBarcode("٦٢٨١٠٠١٠٠١٠١٢"))
        assertEquals("06281001001012", NativeDrugEngine.normalizeBarcode("(01)06281001001012(17)270101"))
        assertEquals("06281001001012", NativeDrugEngine.normalizeBarcode("]d2010628100100101217270101"))
    }

    @Test
    fun lookupDrugIdsByBarcode_matchesGtin13AndGtin14Equivalence() {
        val res1 = JSONObject(NativeDrugEngine.lookupDrugIdsByBarcode(sampleDrugsJson, "(01)06281001001012(17)270101"))
        assertTrue(res1.getBoolean("matched"))
        assertEquals("drug-amox", res1.getJSONArray("drugIds").getString(0))

        val res2 = JSONObject(NativeDrugEngine.lookupDrugIdsByBarcode(sampleDrugsJson, "123456789012"))
        assertTrue(res2.getBoolean("matched"))
        assertEquals("drug-metformin", res2.getJSONArray("drugIds").getString(0))

        val resMiss = JSONObject(NativeDrugEngine.lookupDrugIdsByBarcode(sampleDrugsJson, "9999999999999"))
        assertFalse(resMiss.getBoolean("matched"))
    }

    @Test
    fun searchDrugIds_matchesAcrossAllTiersAndFilters() {
        val byArabic = JSONArray(NativeDrugEngine.searchDrugIds(sampleDrugsJson, "أموكسيسيلين", "All", false))
        assertEquals(1, byArabic.length())
        assertEquals("drug-amox", byArabic.getString(0))

        val byBrand = JSONArray(NativeDrugEngine.searchDrugIds(sampleDrugsJson, "Glucophage", "All", false))
        assertEquals(1, byBrand.length())
        assertEquals("drug-metformin", byBrand.getString(0))

        val byClassAndFav = JSONArray(NativeDrugEngine.searchDrugIds(sampleDrugsJson, "", "Aminopenicillin", true))
        assertEquals(1, byClassAndFav.length())
        assertEquals("drug-amox", byClassAndFav.getString(0))

        val byAtc = JSONArray(NativeDrugEngine.searchDrugIds(sampleDrugsJson, "A10BA02", "All", false))
        assertEquals(1, byAtc.length())
        assertEquals("drug-metformin", byAtc.getString(0))
    }
}
