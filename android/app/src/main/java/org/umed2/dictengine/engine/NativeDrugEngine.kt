package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Native Kotlin Drugs & Barcode Engine.
 * Mirrors drugStorageService.ts 1:1 (barcode normalization, exact GTIN-13/GTIN-14 lookup,
 * and 12-tier offline clinical drug search) directly in Android ART behind the existing UI.
 */
object NativeDrugEngine {

    private val DIACRITICS_REGEX = Regex("[\\u064B-\\u065F\\u0670]")
    private val MULTI_SPACE_REGEX = Regex("\\s+")
    private val GS1_PAREN_REGEX = Regex("\\(01\\)(\\d{8,14})")
    private val GS1_RAW_REGEX = Regex("^(?:\\][A-Za-z]\\d)?01(\\d{14})(?:17|10|21)")
    private val STRIP_SEPARATORS_REGEX = Regex("[\\s\\-_]+")
    private val DIGITS_12_13_REGEX = Regex("^\\d{12,13}$")
    private val GTIN14_LEADING_ZERO_REGEX = Regex("^0\\d{13}$")
    private val GTIN14_DOUBLE_ZERO_REGEX = Regex("^00\\d{12}$")

    fun normalizeDrugToken(value: String?): String {
        if (value.isNullOrBlank()) return ""
        return value
            .trim()
            .lowercase(Locale.ROOT)
            .replace(DIACRITICS_REGEX, "")
            .replace(MULTI_SPACE_REGEX, " ")
    }

    /**
     * Normalizes a scanned or typed barcode:
     * - Converts Arabic-Indic and Eastern Arabic digits to ASCII digits.
     * - Extracts GTIN from GS1 AI (01) or raw GS1 DataMatrix strings.
     * - Strips whitespace, hyphens, underscores and uppercases.
     */
    fun normalizeBarcode(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        val sb = StringBuilder(raw.length)
        for (ch in raw.trim()) {
            when (ch) {
                in '\u0660'..'\u0669' -> sb.append((ch.code - 0x0660).digitToChar())
                in '\u06F0'..'\u06F9' -> sb.append((ch.code - 0x06F0).digitToChar())
                else -> sb.append(ch)
            }
        }
        var text = sb.toString()
        val gs1Paren = GS1_PAREN_REGEX.find(text)
        if (gs1Paren != null) {
            text = gs1Paren.groupValues[1]
        } else {
            val gs1Raw = GS1_RAW_REGEX.find(text)
            if (gs1Raw != null) {
                text = gs1Raw.groupValues[1]
            }
        }
        return text.replace(STRIP_SEPARATORS_REGEX, "").uppercase(Locale.ROOT)
    }

    /**
     * Exact local barcode lookup supporting GTIN-13 <-> GTIN-14 leading-zero equivalence.
     * Returns JSON: {"matched": Boolean, "normalizedBarcode": String, "drugIds": [String]}
     */
    fun lookupDrugIdsByBarcode(drugsJson: String?, rawBarcode: String?): String {
        val normalized = normalizeBarcode(rawBarcode)
        val out = JSONObject()
        out.put("normalizedBarcode", normalized)
        val matchedIds = JSONArray()

        if (normalized.length < 4 || drugsJson.isNullOrBlank()) {
            out.put("matched", false)
            out.put("drugIds", matchedIds)
            return out.toString()
        }

        val exactVariants = HashSet<String>()
        exactVariants.add(normalized)
        when {
            DIGITS_12_13_REGEX.matches(normalized) -> exactVariants.add(normalized.padStart(14, '0'))
            GTIN14_LEADING_ZERO_REGEX.matches(normalized) -> exactVariants.add(normalized.substring(1))
            GTIN14_DOUBLE_ZERO_REGEX.matches(normalized) -> exactVariants.add(normalized.substring(2))
        }

        try {
            val arr = JSONArray(drugsJson)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id", "").trim()
                if (id.isEmpty()) continue
                val barcodes = obj.optJSONArray("barcodes") ?: continue
                var isMatch = false
                for (b in 0 until barcodes.length()) {
                    val normBc = normalizeBarcode(barcodes.optString(b, ""))
                    if (normBc.isEmpty()) continue
                    if (normBc in exactVariants) {
                        isMatch = true
                        break
                    }
                    if (DIGITS_12_13_REGEX.matches(normBc) && normBc.padStart(14, '0') in exactVariants) {
                        isMatch = true
                        break
                    }
                }
                if (isMatch) {
                    matchedIds.put(id)
                }
            }
        } catch (_: Exception) {
        }

        out.put("matched", matchedIds.length() > 0)
        out.put("drugIds", matchedIds)
        return out.toString()
    }

    /**
     * Pure offline 12-tier clinical drug search matching drugStorageService.searchDrugs 1:1.
     * Returns JSON array of matching drug IDs sorted by score descending, then genericName ascending.
     */
    fun searchDrugIds(
        drugsJson: String?,
        query: String?,
        drugClass: String?,
        favoritesOnly: Boolean
    ): String {
        if (drugsJson.isNullOrBlank()) return "[]"
        val q = normalizeDrugToken(query)
        val barcodeQ = normalizeBarcode(query)
        val classFilter = (drugClass ?: "").trim()

        data class ScoredDrug(val id: String, val genericName: String, val score: Int)
        val scored = ArrayList<ScoredDrug>()

        try {
            val arr = JSONArray(drugsJson)
            for (i in 0 until arr.length()) {
                val drug = arr.optJSONObject(i) ?: continue
                val id = drug.optString("id", "").trim()
                if (id.isEmpty()) continue
                val favorite = drug.optBoolean("favorite", false)
                if (favoritesOnly && !favorite) continue

                val classifications = drug.optJSONObject("classifications")
                if (classFilter.isNotEmpty() && classFilter != "All") {
                    val allClasses = collectAllRawClasses(drug, classifications)
                    if (classFilter !in allClasses) continue
                }

                val genericName = drug.optString("genericName", "")
                if (q.isEmpty()) {
                    scored.add(ScoredDrug(id, genericName, if (favorite) 2 else 1))
                    continue
                }

                val genericNorm = normalizeDrugToken(genericName)
                val genericArNorm = normalizeDrugToken(drug.optString("genericNameAr", ""))
                val classNorm = normalizeDrugToken(drug.optString("drugClass", ""))
                val classArNorm = normalizeDrugToken(drug.optString("drugClassAr", ""))
                val catNorm = normalizeDrugToken(drug.optString("therapeuticCategory", ""))
                val atcObj = drug.optJSONObject("atcClassification")
                val atcNorm = normalizeDrugToken(
                    drug.optString("atcCode", "").ifEmpty { atcObj?.optString("code", "").orEmpty() }
                )

                val brandNorms = normalizedArray(drug.optJSONArray("brandNames"))
                val barcodesNorm = barcodeArray(drug.optJSONArray("barcodes"))

                var score = 0
                if (barcodeQ.isNotEmpty() && barcodeQ in barcodesNorm) {
                    score = 120
                } else if (genericNorm == q || genericArNorm == q) {
                    score = 110
                } else if (brandNorms.any { it == q }) {
                    score = 105
                } else if (genericNorm.startsWith(q) || genericArNorm.startsWith(q)) {
                    score = 95
                } else if (brandNorms.any { it.startsWith(q) }) {
                    score = 90
                } else if (genericNorm.contains(q) || genericArNorm.contains(q)) {
                    score = 80
                } else if (brandNorms.any { it.contains(q) }) {
                    score = 75
                } else if (atcNorm.isNotEmpty() && atcNorm == q) {
                    score = 70
                } else {
                    val multiClassNorms = collectNormalizedMultiClasses(classifications)
                    val atcLevelNorms = collectNormalizedAtcLevels(atcObj)
                    if (
                        classNorm.contains(q) ||
                        classArNorm.contains(q) ||
                        catNorm.contains(q) ||
                        multiClassNorms.any { it.contains(q) } ||
                        atcLevelNorms.any { it.contains(q) }
                    ) {
                        score = 60
                    } else {
                        val indicationNorms = normalizedArray(drug.optJSONArray("indications")) +
                            normalizedArray(drug.optJSONArray("indicationsAr"))
                        if (indicationNorms.any { it.contains(q) }) {
                            score = 50
                        } else {
                            val strengthNorms = normalizedArray(drug.optJSONArray("strengths"))
                            val formNorms = normalizedArray(drug.optJSONArray("dosageForms"))
                            val mfgNorms = normalizedArray(drug.optJSONArray("manufacturers"))
                            if (
                                strengthNorms.any { it.contains(q) } ||
                                formNorms.any { it.contains(q) } ||
                                mfgNorms.any { it.contains(q) }
                            ) {
                                score = 40
                            } else {
                                val mechNorm = normalizeDrugToken(drug.optString("mechanismOfAction", ""))
                                val propertyNorms = collectNormalizedProperties(drug.optJSONObject("drugProperties"))
                                if (mechNorm.contains(q) || propertyNorms.any { it.contains(q) }) {
                                    score = 30
                                }
                            }
                        }
                    }
                }

                if (score > 0) {
                    scored.add(ScoredDrug(id, genericName, score))
                }
            }
        } catch (_: Exception) {
            return "[]"
        }

        scored.sortWith(compareByDescending<ScoredDrug> { it.score }.thenBy { it.genericName.lowercase(Locale.ROOT) })
        val result = JSONArray()
        for (item in scored) {
            result.put(item.id)
        }
        return result.toString()
    }

    private fun collectAllRawClasses(drug: JSONObject, classifications: JSONObject?): Set<String> {
        val set = HashSet<String>()
        drug.optString("drugClass", "").takeIf { it.isNotEmpty() }?.let { set.add(it) }
        drug.optString("therapeuticCategory", "").takeIf { it.isNotEmpty() }?.let { set.add(it) }
        if (classifications != null) {
            addRawArray(classifications.optJSONArray("therapeuticClasses"), set)
            addRawArray(classifications.optJSONArray("pharmacologicalClasses"), set)
            addRawArray(classifications.optJSONArray("chemicalClasses"), set)
            val hierarchies = classifications.optJSONArray("hierarchies")
            if (hierarchies != null) {
                for (i in 0 until hierarchies.length()) {
                    val h = hierarchies.optJSONObject(i) ?: continue
                    addRawArray(h.optJSONArray("levels"), set)
                }
            }
        }
        return set
    }

    private fun collectNormalizedMultiClasses(classifications: JSONObject?): List<String> {
        if (classifications == null) return emptyList()
        val list = ArrayList<String>()
        list.addAll(normalizedArray(classifications.optJSONArray("therapeuticClasses")))
        list.addAll(normalizedArray(classifications.optJSONArray("pharmacologicalClasses")))
        list.addAll(normalizedArray(classifications.optJSONArray("chemicalClasses")))
        val hierarchies = classifications.optJSONArray("hierarchies")
        if (hierarchies != null) {
            for (i in 0 until hierarchies.length()) {
                val h = hierarchies.optJSONObject(i) ?: continue
                list.addAll(normalizedArray(h.optJSONArray("levels")))
                list.addAll(normalizedArray(h.optJSONArray("levelsAr")))
            }
        }
        return list
    }

    private fun collectNormalizedAtcLevels(atcObj: JSONObject?): List<String> {
        if (atcObj == null) return emptyList()
        val keys = listOf(
            "level1Anatomical",
            "level2Therapeutic",
            "level3Pharmacological",
            "level4Chemical",
            "level5Substance"
        )
        val list = ArrayList<String>(10)
        for (k in keys) {
            val lvl = atcObj.optJSONObject(k) ?: continue
            val code = normalizeDrugToken(lvl.optString("code", ""))
            val name = normalizeDrugToken(lvl.optString("name", ""))
            if (code.isNotEmpty()) list.add(code)
            if (name.isNotEmpty()) list.add(name)
        }
        return list
    }

    private fun collectNormalizedProperties(props: JSONObject?): List<String> {
        if (props == null) return emptyList()
        val list = ArrayList<String>()
        val clinical = props.optJSONObject("clinical")
        if (clinical != null) {
            list.addAll(normalizedArray(clinical.optJSONArray("targetReceptors")))
            list.addAll(normalizedArray(clinical.optJSONArray("spectrumOfActivity")))
        }
        val pk = props.optJSONObject("pharmacokinetic")
        if (pk != null) {
            list.addAll(normalizedArray(pk.optJSONArray("cypSubstrates")))
            list.addAll(normalizedArray(pk.optJSONArray("cypInhibitors")))
            list.addAll(normalizedArray(pk.optJSONArray("cypInducers")))
        }
        val safety = props.optJSONObject("safety")
        val preg = normalizeDrugToken(safety?.optString("pregnancyCategory", ""))
        if (preg.isNotEmpty()) list.add(preg)
        return list
    }

    private fun addRawArray(arr: JSONArray?, target: MutableSet<String>) {
        if (arr == null) return
        for (i in 0 until arr.length()) {
            val v = arr.optString(i, "")
            if (v.isNotEmpty()) target.add(v)
        }
    }

    private fun normalizedArray(arr: JSONArray?): List<String> {
        if (arr == null) return emptyList()
        val list = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val v = normalizeDrugToken(arr.optString(i, ""))
            if (v.isNotEmpty()) list.add(v)
        }
        return list
    }

    private fun barcodeArray(arr: JSONArray?): List<String> {
        if (arr == null) return emptyList()
        val list = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val v = normalizeBarcode(arr.optString(i, ""))
            if (v.isNotEmpty()) list.add(v)
        }
        return list
    }
}
