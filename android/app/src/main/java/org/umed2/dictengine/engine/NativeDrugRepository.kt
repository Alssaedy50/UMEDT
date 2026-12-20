package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import org.umed2.dictengine.storage.NativeUmedtDatabase
import java.util.Locale

data class NativeDrugInteraction(
    val interactingDrug: String,
    val severity: String,
    val mechanism: String,
    val clinicalEffect: String,
    val management: String
)

data class NativeDrugPharmacokinetics(
    val absorption: String,
    val distribution: String,
    val metabolism: String,
    val elimination: String,
    val halfLife: String,
    val bioavailability: String,
    val onsetOfAction: String,
    val durationOfAction: String,
    val proteinBinding: String,
    val summary: String,
    val summaryAr: String
)

data class NativeDrugDosage(
    val adult: String,
    val pediatric: String,
    val renalAdjustment: String,
    val hepaticAdjustment: String,
    val maxDailyDose: String,
    val administrationNotes: String,
    val notesAr: String
)

data class NativeDrugAdverseEffects(
    val common: List<String>,
    val serious: List<String>,
    val rare: List<String>,
    val summary: String,
    val summaryAr: String
)

data class NativeDrugSpecialPopulations(
    val pregnancy: String,
    val lactation: String,
    val pediatric: String,
    val geriatric: String,
    val renalImpairment: String,
    val hepaticImpairment: String
)

data class NativeDrugSafety(
    val pregnancyCategory: String,
    val lactationSafety: String,
    val highAlertMedication: Boolean,
    val lookAlikeSoundAlike: Boolean,
    val beersCriteriaFlag: Boolean,
    val controlledSubstanceSchedule: String,
    val qtProlongationRisk: String,
    val teratogenicRisk: Boolean
)

data class NativeDrugItem(
    val id: String,
    val genericName: String,
    val genericNameAr: String,
    val brandNames: List<String>,
    val drugClass: String,
    val drugClassAr: String,
    val therapeuticCategory: String,
    val atcCode: String,
    val strengths: List<String>,
    val dosageForms: List<String>,
    val routesOfAdministration: List<String>,
    val manufacturers: List<String>,
    val barcodes: List<String>,
    val overview: String,
    val overviewAr: String,
    val pharmacodynamics: String,
    val pharmacodynamicsAr: String,
    val mechanismOfAction: String,
    val mechanismOfActionAr: String,
    val pharmacokinetics: NativeDrugPharmacokinetics,
    val indications: List<String>,
    val indicationsAr: List<String>,
    val clinicalUsesNotes: String,
    val dosage: NativeDrugDosage,
    val contraindications: List<String>,
    val contraindicationsAr: List<String>,
    val precautions: List<String>,
    val warnings: List<String>,
    val boxedWarning: String,
    val adverseEffects: NativeDrugAdverseEffects,
    val interactions: List<NativeDrugInteraction>,
    val specialPopulations: NativeDrugSpecialPopulations,
    val safety: NativeDrugSafety,
    val prescriptionStatus: String,
    val whoEssentialMedicine: Boolean,
    val toxicityAndOverdose: String,
    val antidote: String,
    val monitoringParameters: List<String>,
    val dataSource: String,
    val verificationStatus: String,
    val lastReviewDate: String,
    val relatedTopicIds: List<String>,
    val favorite: Boolean,
    val personalNotes: String
)

object NativeDrugRepository {

    const val DRUGS_STORAGE_KEY = "umedt_drugs_database_v1"

    private val DIACRITICS_REGEX = Regex("[\\u064B-\\u065F\\u0670]")
    private val GS1_PAREN_REGEX = Regex("\\(01\\)(\\d{8,14})")
    private val GS1_RAW_REGEX = Regex("^(?:\\][A-Za-z]\\d)?01(\\d{14})(?:17|10|21)")
    private val BARCODE_STRIP_REGEX = Regex("[\\s\\-_]+")

    fun normalizeToken(value: String?): String {
        if (value.isNullOrBlank()) return ""
        return value
            .trim()
            .lowercase(Locale.ROOT)
            .replace(DIACRITICS_REGEX, "")
            .replace(Regex("\\s+"), " ")
    }

    fun normalizeBarcode(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        val sb = StringBuilder(raw.length)
        for (ch in raw.trim()) {
            when (ch) {
                in '\u0660'..'\u0669' -> sb.append(('0'.code + (ch.code - 0x0660)).toChar())
                in '\u06F0'..'\u06F9' -> sb.append(('0'.code + (ch.code - 0x06F0)).toChar())
                else -> sb.append(ch)
            }
        }
        var text = sb.toString()
        val parenMatch = GS1_PAREN_REGEX.find(text)
        if (parenMatch != null) {
            text = parenMatch.groupValues[1]
        } else {
            val rawMatch = GS1_RAW_REGEX.find(text)
            if (rawMatch != null) {
                text = rawMatch.groupValues[1]
            }
        }
        return text.replace(BARCODE_STRIP_REGEX, "").uppercase(Locale.ROOT)
    }

    private fun JSONObject?.str(key: String): String =
        this?.optString(key, "")?.trim() ?: ""

    private fun JSONObject?.strList(key: String): List<String> {
        val arr = this?.optJSONArray(key) ?: return emptyList()
        val out = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val v = arr.optString(i, "").trim()
            if (v.isNotEmpty()) out.add(v)
        }
        return out
    }

    fun parseDrugsJson(rawJson: String?): List<NativeDrugItem> {
        if (rawJson.isNullOrBlank()) return emptyList()
        val out = ArrayList<NativeDrugItem>()
        try {
            val arr = JSONArray(rawJson)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val genericName = obj.str("genericName")
                val id = obj.str("id").ifEmpty { "drug-$i" }
                if (genericName.isEmpty()) continue

                val pkObj = obj.optJSONObject("pharmacokinetics")
                val pk = NativeDrugPharmacokinetics(
                    absorption = pkObj.str("absorption"),
                    distribution = pkObj.str("distribution"),
                    metabolism = pkObj.str("metabolism"),
                    elimination = pkObj.str("elimination"),
                    halfLife = pkObj.str("halfLife"),
                    bioavailability = pkObj.str("bioavailability"),
                    onsetOfAction = pkObj.str("onsetOfAction"),
                    durationOfAction = pkObj.str("durationOfAction"),
                    proteinBinding = pkObj.str("proteinBinding"),
                    summary = pkObj.str("summary"),
                    summaryAr = pkObj.str("summaryAr")
                )

                val doseObj = obj.optJSONObject("dosageAndAdministration")
                val dosage = NativeDrugDosage(
                    adult = doseObj.str("adult"),
                    pediatric = doseObj.str("pediatric"),
                    renalAdjustment = doseObj.str("renalAdjustment"),
                    hepaticAdjustment = doseObj.str("hepaticAdjustment"),
                    maxDailyDose = doseObj.str("maxDailyDose"),
                    administrationNotes = doseObj.str("administrationNotes"),
                    notesAr = doseObj.str("notesAr")
                )

                val advObj = obj.optJSONObject("adverseEffects")
                val adverse = NativeDrugAdverseEffects(
                    common = advObj.strList("common"),
                    serious = advObj.strList("serious"),
                    rare = advObj.strList("rare"),
                    summary = advObj.str("summary"),
                    summaryAr = advObj.str("summaryAr")
                )

                val spObj = obj.optJSONObject("specialPopulations")
                val special = NativeDrugSpecialPopulations(
                    pregnancy = spObj.str("pregnancy"),
                    lactation = spObj.str("lactation"),
                    pediatric = spObj.str("pediatric"),
                    geriatric = spObj.str("geriatric"),
                    renalImpairment = spObj.str("renalImpairment"),
                    hepaticImpairment = spObj.str("hepaticImpairment")
                )

                val propsObj = obj.optJSONObject("drugProperties")
                val safetyObj = propsObj?.optJSONObject("safety")
                val clinicalObj = propsObj?.optJSONObject("clinical")
                val safety = NativeDrugSafety(
                    pregnancyCategory = safetyObj.str("pregnancyCategory"),
                    lactationSafety = safetyObj.str("lactationSafety"),
                    highAlertMedication = safetyObj?.optBoolean("highAlertMedication", false) ?: false,
                    lookAlikeSoundAlike = safetyObj?.optBoolean("lookAlikeSoundAlike", false) ?: false,
                    beersCriteriaFlag = safetyObj?.optBoolean("beersCriteriaFlag", false) ?: false,
                    controlledSubstanceSchedule = safetyObj.str("controlledSubstanceSchedule"),
                    qtProlongationRisk = safetyObj.str("qtProlongationRisk"),
                    teratogenicRisk = safetyObj?.optBoolean("teratogenicRisk", false) ?: false
                )

                val interArr = obj.optJSONArray("drugInteractions")
                val interactions = ArrayList<NativeDrugInteraction>()
                if (interArr != null) {
                    for (j in 0 until interArr.length()) {
                        val io = interArr.optJSONObject(j) ?: continue
                        val name = io.str("interactingDrug")
                        if (name.isEmpty()) continue
                        interactions.add(
                            NativeDrugInteraction(
                                interactingDrug = name,
                                severity = io.str("severity").ifEmpty { "unknown" },
                                mechanism = io.str("mechanism"),
                                clinicalEffect = io.str("clinicalEffect"),
                                management = io.str("management")
                            )
                        )
                    }
                }

                out.add(
                    NativeDrugItem(
                        id = id,
                        genericName = genericName,
                        genericNameAr = obj.str("genericNameAr"),
                        brandNames = obj.strList("brandNames"),
                        drugClass = obj.str("drugClass"),
                        drugClassAr = obj.str("drugClassAr"),
                        therapeuticCategory = obj.str("therapeuticCategory"),
                        atcCode = obj.str("atcCode"),
                        strengths = obj.strList("strengths"),
                        dosageForms = obj.strList("dosageForms"),
                        routesOfAdministration = obj.strList("routesOfAdministration"),
                        manufacturers = obj.strList("manufacturers"),
                        barcodes = obj.strList("barcodes"),
                        overview = obj.str("overview"),
                        overviewAr = obj.str("overviewAr"),
                        pharmacodynamics = obj.str("pharmacodynamics"),
                        pharmacodynamicsAr = obj.str("pharmacodynamicsAr"),
                        mechanismOfAction = obj.str("mechanismOfAction"),
                        mechanismOfActionAr = obj.str("mechanismOfActionAr"),
                        pharmacokinetics = pk,
                        indications = obj.strList("indications"),
                        indicationsAr = obj.strList("indicationsAr"),
                        clinicalUsesNotes = obj.str("clinicalUsesNotes"),
                        dosage = dosage,
                        contraindications = obj.strList("contraindications"),
                        contraindicationsAr = obj.strList("contraindicationsAr"),
                        precautions = obj.strList("precautions"),
                        warnings = obj.strList("warnings"),
                        boxedWarning = obj.str("boxedWarning"),
                        adverseEffects = adverse,
                        interactions = interactions,
                        specialPopulations = special,
                        safety = safety,
                        prescriptionStatus = clinicalObj.str("prescriptionStatus"),
                        whoEssentialMedicine = clinicalObj?.optBoolean("whoEssentialMedicine", false) ?: false,
                        toxicityAndOverdose = obj.str("toxicityAndOverdose"),
                        antidote = obj.str("antidote"),
                        monitoringParameters = obj.strList("monitoringParameters"),
                        dataSource = obj.str("dataSource"),
                        verificationStatus = obj.str("verificationStatus"),
                        lastReviewDate = obj.str("lastReviewDate"),
                        relatedTopicIds = obj.strList("relatedTopicIds"),
                        favorite = obj.optBoolean("favorite", false),
                        personalNotes = obj.str("personalNotes")
                    )
                )
            }
        } catch (_: Exception) {
        }
        return out
    }

    fun loadDrugs(database: NativeUmedtDatabase): List<NativeDrugItem> {
        val raw = database.getItem(DRUGS_STORAGE_KEY)
        return parseDrugsJson(raw)
    }

    fun searchDrugs(
        drugs: List<NativeDrugItem>,
        query: String?,
        classFilter: String?,
        favoritesOnly: Boolean
    ): List<NativeDrugItem> {
        val qNorm = normalizeToken(query)
        val barcodeNorm = normalizeBarcode(query)
        val hasBarcodeCandidate = barcodeNorm.length >= 6 && barcodeNorm.all { it.isDigit() }
        val classNorm = normalizeToken(classFilter)

        return drugs.filter { drug ->
            if (favoritesOnly && !drug.favorite) return@filter false
            if (classNorm.isNotEmpty() && classNorm != "all") {
                if (normalizeToken(drug.drugClass) != classNorm) return@filter false
            }
            if (qNorm.isEmpty()) return@filter true

            if (hasBarcodeCandidate && drug.barcodes.any { normalizeBarcode(it) == barcodeNorm }) {
                return@filter true
            }

            normalizeToken(drug.genericName).contains(qNorm) ||
                normalizeToken(drug.genericNameAr).contains(qNorm) ||
                normalizeToken(drug.drugClass).contains(qNorm) ||
                normalizeToken(drug.drugClassAr).contains(qNorm) ||
                normalizeToken(drug.therapeuticCategory).contains(qNorm) ||
                normalizeToken(drug.atcCode).contains(qNorm) ||
                drug.brandNames.any { normalizeToken(it).contains(qNorm) } ||
                drug.indications.any { normalizeToken(it).contains(qNorm) } ||
                drug.indicationsAr.any { normalizeToken(it).contains(qNorm) } ||
                normalizeToken(drug.mechanismOfAction).contains(qNorm) ||
                normalizeToken(drug.mechanismOfActionAr).contains(qNorm)
        }
    }

    fun formatDrugSummaryForClipboard(drug: NativeDrugItem): String {
        val sb = StringBuilder()
        sb.append(drug.genericName)
        if (drug.genericNameAr.isNotEmpty()) sb.append(" — ").append(drug.genericNameAr)
        sb.append('\n')
        if (drug.drugClass.isNotEmpty()) sb.append("Class: ").append(drug.drugClass).append('\n')
        if (drug.atcCode.isNotEmpty()) sb.append("ATC: ").append(drug.atcCode).append('\n')
        if (drug.mechanismOfAction.isNotEmpty()) sb.append("MOA: ").append(drug.mechanismOfAction).append('\n')
        if (drug.indications.isNotEmpty()) sb.append("Indications: ").append(drug.indications.joinToString(", ")).append('\n')
        if (drug.dosage.adult.isNotEmpty()) sb.append("Adult Dose: ").append(drug.dosage.adult).append('\n')
        if (drug.contraindications.isNotEmpty()) sb.append("Contraindications: ").append(drug.contraindications.joinToString(", ")).append('\n')
        return sb.toString().trim()
    }
}
