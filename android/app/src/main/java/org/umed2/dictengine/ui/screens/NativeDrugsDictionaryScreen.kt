package org.umed2.dictengine.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.umed2.dictengine.engine.NativeDrugItem
import org.umed2.dictengine.engine.NativeDrugRepository
import org.umed2.dictengine.storage.NativeUmedtDatabase
import org.umed2.dictengine.ui.theme.UmedtAmber400
import org.umed2.dictengine.ui.theme.UmedtCyan500
import org.umed2.dictengine.ui.theme.UmedtEmerald400
import org.umed2.dictengine.ui.theme.UmedtEmerald500
import org.umed2.dictengine.ui.theme.UmedtSlate400
import org.umed2.dictengine.ui.theme.UmedtSlate700
import org.umed2.dictengine.ui.theme.UmedtSlate800
import org.umed2.dictengine.ui.theme.UmedtSlate900
import org.umed2.dictengine.ui.theme.UmedtSlate950

private val UmedtRed400 = Color(0xFFF87171)
private val UmedtRed950 = Color(0xFF450A0A)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun NativeDrugsDictionaryScreen(
    nativeDatabase: NativeUmedtDatabase,
    onSpeak: (String) -> Unit,
    onCopy: (String) -> Unit,
    onOpenHub: () -> Unit,
    onClose: () -> Unit
) {
    var allDrugs by remember { mutableStateOf<List<NativeDrugItem>>(emptyList()) }
    var query by remember { mutableStateOf("") }
    var selectedClass by remember { mutableStateOf("all") }
    var favoritesOnly by remember { mutableStateOf(false) }
    var selectedDrug by remember { mutableStateOf<NativeDrugItem?>(null) }

    LaunchedEffect(Unit) {
        allDrugs = withContext(Dispatchers.Default) {
            NativeDrugRepository.loadDrugs(nativeDatabase)
        }
    }

    val topClasses = remember(allDrugs) {
        allDrugs
            .map { it.drugClass.trim() }
            .filter { it.isNotEmpty() }
            .groupingBy { it }
            .eachCount()
            .entries
            .sortedByDescending { it.value }
            .take(10)
            .map { it.key }
    }

    val filteredDrugs = remember(allDrugs, query, selectedClass, favoritesOnly) {
        NativeDrugRepository.searchDrugs(allDrugs, query, selectedClass, favoritesOnly)
    }

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = UmedtSlate950
        ) {
            val activeDrug = selectedDrug
            if (activeDrug != null) {
                NativeDrugProfileDetail(
                    drug = activeDrug,
                    onSpeak = onSpeak,
                    onCopy = onCopy,
                    onBack = { selectedDrug = null }
                )
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 16.dp, vertical = 12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "قاموس الأدوية الأصلي · Compose",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.ExtraBold,
                                color = UmedtEmerald400
                            )
                            Text(
                                text = "إجمالي الأدوية المتاحة محلياً: ${allDrugs.size} دواء",
                                style = MaterialTheme.typography.bodySmall,
                                color = UmedtSlate400
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconButton(onClick = onOpenHub) {
                                Icon(
                                    imageVector = Icons.Filled.Info,
                                    contentDescription = "مركز المحرك",
                                    tint = UmedtCyan500
                                )
                            }
                            IconButton(onClick = onClose) {
                                Icon(
                                    imageVector = Icons.Filled.Close,
                                    contentDescription = "إغلاق",
                                    tint = MaterialTheme.colorScheme.onBackground
                                )
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        modifier = Modifier.fillMaxWidth(),
                        placeholder = {
                            Text(
                                text = "ابحث بالاسم العلمي، التجاري، الفئة، الاستطباب أو الباركود...",
                                color = UmedtSlate400,
                                fontSize = 13.sp
                            )
                        },
                        leadingIcon = {
                            Icon(
                                imageVector = Icons.Filled.Search,
                                contentDescription = null,
                                tint = UmedtEmerald500
                            )
                        },
                        trailingIcon = {
                            if (query.isNotEmpty()) {
                                IconButton(onClick = { query = "" }) {
                                    Icon(
                                        imageVector = Icons.Filled.Close,
                                        contentDescription = "مسح",
                                        tint = UmedtSlate400
                                    )
                                }
                            }
                        },
                        singleLine = true,
                        shape = RoundedCornerShape(16.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = UmedtEmerald500,
                            unfocusedBorderColor = UmedtSlate700,
                            focusedContainerColor = UmedtSlate900,
                            unfocusedContainerColor = UmedtSlate900
                        )
                    )

                    Spacer(modifier = Modifier.height(8.dp))

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        FilterChip(
                            selected = selectedClass == "all" && !favoritesOnly,
                            onClick = {
                                selectedClass = "all"
                                favoritesOnly = false
                            },
                            label = { Text("الكل (${allDrugs.size})", fontSize = 12.sp) }
                        )
                        FilterChip(
                            selected = favoritesOnly,
                            onClick = { favoritesOnly = !favoritesOnly },
                            label = { Text("المفضلة", fontSize = 12.sp) }
                        )
                        topClasses.forEach { cls ->
                            FilterChip(
                                selected = selectedClass == cls,
                                onClick = { selectedClass = if (selectedClass == cls) "all" else cls },
                                label = { Text(cls, fontSize = 12.sp) }
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))

                    if (allDrugs.isEmpty()) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier.padding(16.dp)
                            ) {
                                Text(
                                    text = "لم تُحفظ أدوية في قاعدة SQLite المحلية بعد.",
                                    color = UmedtAmber400,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = "افتح قسم الأدوية في التطبيق أو استورد حزمة أدوية لتتم مزامنتها تلقائياً هنا.",
                                    color = UmedtSlate400,
                                    fontSize = 12.sp
                                )
                            }
                        }
                    } else if (filteredDrugs.isEmpty()) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "لا توجد أدوية مطابقة لبحثك.",
                                color = UmedtAmber400,
                                fontSize = 14.sp
                            )
                        }
                    } else {
                        Text(
                            text = "النتائج (${filteredDrugs.size})",
                            color = UmedtSlate400,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(bottom = 6.dp)
                        )
                        LazyColumn(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                            contentPadding = PaddingValues(bottom = 20.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            items(filteredDrugs, key = { it.id }) { drug ->
                                Card(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp))
                                        .clickable { selectedDrug = drug },
                                    colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                                    shape = RoundedCornerShape(14.dp)
                                ) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(12.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                Text(
                                                    text = drug.genericName,
                                                    color = MaterialTheme.colorScheme.onSurface,
                                                    fontWeight = FontWeight.Bold,
                                                    fontSize = 15.sp,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                                if (drug.favorite) {
                                                    Icon(
                                                        imageVector = Icons.Filled.Star,
                                                        contentDescription = "مفضل",
                                                        tint = UmedtAmber400
                                                    )
                                                }
                                            }
                                            if (drug.genericNameAr.isNotEmpty()) {
                                                Text(
                                                    text = drug.genericNameAr,
                                                    color = UmedtEmerald400,
                                                    fontSize = 13.sp,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }
                                            Spacer(modifier = Modifier.height(4.dp))
                                            FlowRow(
                                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                verticalArrangement = Arrangement.spacedBy(4.dp)
                                            ) {
                                                if (drug.drugClass.isNotEmpty()) {
                                                    DrugMiniBadge(drug.drugClass, UmedtSlate800, UmedtCyan500)
                                                }
                                                if (drug.atcCode.isNotEmpty()) {
                                                    DrugMiniBadge("ATC: ${drug.atcCode}", UmedtSlate800, UmedtSlate400)
                                                }
                                                if (drug.boxedWarning.isNotEmpty() || drug.safety.highAlertMedication) {
                                                    DrugMiniBadge("تحذير هام", UmedtRed950, UmedtRed400)
                                                }
                                            }
                                            if (drug.brandNames.isNotEmpty()) {
                                                Spacer(modifier = Modifier.height(4.dp))
                                                Text(
                                                    text = "تجاري: ${drug.brandNames.take(3).joinToString(" · ")}",
                                                    color = UmedtSlate400,
                                                    fontSize = 11.sp,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }
                                        }
                                        Spacer(modifier = Modifier.width(6.dp))
                                        IconButton(onClick = { onSpeak(drug.genericName) }) {
                                            Icon(
                                                imageVector = Icons.Filled.PlayArrow,
                                                contentDescription = "نطق",
                                                tint = UmedtCyan500
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DrugMiniBadge(text: String, bg: Color, fg: Color) {
    Box(
        modifier = Modifier
            .background(bg, RoundedCornerShape(6.dp))
            .padding(horizontal = 6.dp, vertical = 2.dp)
    ) {
        Text(text = text, color = fg, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NativeDrugProfileDetail(
    drug: NativeDrugItem,
    onSpeak: (String) -> Unit,
    onCopy: (String) -> Unit,
    onBack: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 14.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = drug.genericName,
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.ExtraBold,
                    color = UmedtEmerald400
                )
                if (drug.genericNameAr.isNotEmpty()) {
                    Text(
                        text = drug.genericNameAr,
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                }
            }
            Row {
                IconButton(onClick = { onSpeak(drug.genericName) }) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = "نطق", tint = UmedtCyan500)
                }
                IconButton(onClick = { onCopy(NativeDrugRepository.formatDrugSummaryForClipboard(drug)) }) {
                    Icon(Icons.Filled.ContentCopy, contentDescription = "نسخ", tint = UmedtSlate400)
                }
                IconButton(onClick = onBack) {
                    Icon(Icons.Filled.Close, contentDescription = "رجوع", tint = MaterialTheme.colorScheme.onBackground)
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            if (drug.drugClass.isNotEmpty()) {
                AssistChip(onClick = {}, label = { Text(drug.drugClass, fontSize = 11.sp) })
            }
            if (drug.drugClassAr.isNotEmpty()) {
                AssistChip(onClick = {}, label = { Text(drug.drugClassAr, fontSize = 11.sp) })
            }
            if (drug.atcCode.isNotEmpty()) {
                AssistChip(onClick = {}, label = { Text("ATC ${drug.atcCode}", fontSize = 11.sp) })
            }
            if (drug.prescriptionStatus.isNotEmpty()) {
                AssistChip(onClick = {}, label = { Text(drug.prescriptionStatus, fontSize = 11.sp) })
            }
            if (drug.whoEssentialMedicine) {
                AssistChip(onClick = {}, label = { Text("WHO Essential", fontSize = 11.sp) })
            }
        }

        if (drug.boxedWarning.isNotEmpty()) {
            Spacer(modifier = Modifier.height(10.dp))
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, UmedtRed400.copy(alpha = 0.6f), RoundedCornerShape(14.dp)),
                colors = CardDefaults.cardColors(containerColor = UmedtRed950),
                shape = RoundedCornerShape(14.dp)
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Icon(Icons.Filled.Warning, contentDescription = null, tint = UmedtRed400)
                        Text("تحذير الصندوق الأسود (Boxed Warning)", color = UmedtRed400, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    }
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(drug.boxedWarning, color = Color.White, fontSize = 12.sp)
                }
            }
        }

        val idLines = buildList {
            if (drug.brandNames.isNotEmpty()) add("الأسماء التجارية: ${drug.brandNames.joinToString("، ")}")
            if (drug.therapeuticCategory.isNotEmpty()) add("الفئة العلاجية: ${drug.therapeuticCategory}")
            if (drug.strengths.isNotEmpty()) add("التراكيز: ${drug.strengths.joinToString("، ")}")
            if (drug.dosageForms.isNotEmpty()) add("الأشكال الصيدلانية: ${drug.dosageForms.joinToString("، ")}")
            if (drug.routesOfAdministration.isNotEmpty()) add("طرق الإعطاء: ${drug.routesOfAdministration.joinToString("، ")}")
            if (drug.manufacturers.isNotEmpty()) add("الشركات المصنعة: ${drug.manufacturers.joinToString("، ")}")
            if (drug.barcodes.isNotEmpty()) add("الباركود (GTIN/EAN): ${drug.barcodes.joinToString("، ")}")
        }
        DrugSectionCard("الهوية والمستحضرات", idLines)

        val overviewLines = buildList {
            if (drug.overviewAr.isNotEmpty()) add(drug.overviewAr)
            if (drug.overview.isNotEmpty()) add(drug.overview)
            if (drug.clinicalUsesNotes.isNotEmpty()) add("ملاحظات سريرية: ${drug.clinicalUsesNotes}")
        }
        DrugSectionCard("نظرة عامة", overviewLines)

        val moaLines = buildList {
            if (drug.mechanismOfActionAr.isNotEmpty()) add(drug.mechanismOfActionAr)
            if (drug.mechanismOfAction.isNotEmpty()) add(drug.mechanismOfAction)
            if (drug.pharmacodynamicsAr.isNotEmpty()) add("الديناميكا الدوائية: ${drug.pharmacodynamicsAr}")
            if (drug.pharmacodynamics.isNotEmpty()) add("Pharmacodynamics: ${drug.pharmacodynamics}")
        }
        DrugSectionCard("آلية العمل والديناميكا الدوائية", moaLines)

        val pk = drug.pharmacokinetics
        val pkLines = buildList {
            if (pk.summaryAr.isNotEmpty()) add(pk.summaryAr)
            if (pk.summary.isNotEmpty()) add(pk.summary)
            if (pk.absorption.isNotEmpty()) add("الامتصاص: ${pk.absorption}")
            if (pk.bioavailability.isNotEmpty()) add("التوافر الحيوي: ${pk.bioavailability}")
            if (pk.distribution.isNotEmpty()) add("التوزيع: ${pk.distribution}")
            if (pk.proteinBinding.isNotEmpty()) add("الارتباط بالبروتين: ${pk.proteinBinding}")
            if (pk.metabolism.isNotEmpty()) add("الأيض: ${pk.metabolism}")
            if (pk.elimination.isNotEmpty()) add("الإطراح: ${pk.elimination}")
            if (pk.halfLife.isNotEmpty()) add("عمر النصف: ${pk.halfLife}")
            if (pk.onsetOfAction.isNotEmpty()) add("بداية المفعول: ${pk.onsetOfAction}")
            if (pk.durationOfAction.isNotEmpty()) add("مدة المفعول: ${pk.durationOfAction}")
        }
        DrugSectionCard("الحرائك الدوائية (ADME)", pkLines)

        val indLines = buildList {
            drug.indicationsAr.forEach { add("• $it") }
            drug.indications.forEach { add("• $it") }
        }
        DrugSectionCard("الاستطبابات (Indications)", indLines)

        val d = drug.dosage
        val doseLines = buildList {
            if (d.adult.isNotEmpty()) add("البالغون: ${d.adult}")
            if (d.pediatric.isNotEmpty()) add("الأطفال: ${d.pediatric}")
            if (d.maxDailyDose.isNotEmpty()) add("الجرعة القصوى اليومية: ${d.maxDailyDose}")
            if (d.renalAdjustment.isNotEmpty()) add("تعديل القصور الكلوي: ${d.renalAdjustment}")
            if (d.hepaticAdjustment.isNotEmpty()) add("تعديل القصور الكبدي: ${d.hepaticAdjustment}")
            if (d.administrationNotes.isNotEmpty()) add("إرشادات الإعطاء: ${d.administrationNotes}")
            if (d.notesAr.isNotEmpty()) add("ملاحظات: ${d.notesAr}")
        }
        DrugSectionCard("الجرعات وطريقة الإعطاء", doseLines)

        val contraLines = buildList {
            drug.contraindicationsAr.forEach { add("• $it") }
            drug.contraindications.forEach { add("• $it") }
            drug.precautions.forEach { add("احتياط: $it") }
            drug.warnings.forEach { add("تحذير: $it") }
        }
        DrugSectionCard("موانع الاستعمال والاحتياطات", contraLines)

        val adv = drug.adverseEffects
        val advLines = buildList {
            if (adv.summaryAr.isNotEmpty()) add(adv.summaryAr)
            if (adv.summary.isNotEmpty()) add(adv.summary)
            if (adv.common.isNotEmpty()) add("شائعة: ${adv.common.joinToString("، ")}")
            if (adv.serious.isNotEmpty()) add("خطيرة: ${adv.serious.joinToString("، ")}")
            if (adv.rare.isNotEmpty()) add("نادرة: ${adv.rare.joinToString("، ")}")
        }
        DrugSectionCard("الآثار الجانبية", advLines)

        if (drug.interactions.isNotEmpty()) {
            val interLines = drug.interactions.map { it ->
                val head = "${it.interactingDrug} [${it.severity}]"
                val detail = listOf(it.clinicalEffect, it.management).filter { s -> s.isNotEmpty() }.joinToString(" — ")
                if (detail.isNotEmpty()) "$head: $detail" else head
            }
            DrugSectionCard("التداخلات الدوائية (${drug.interactions.size})", interLines)
        }

        val sp = drug.specialPopulations
        val s = drug.safety
        val popLines = buildList {
            if (sp.pregnancy.isNotEmpty()) add("الحمل: ${sp.pregnancy}")
            if (s.pregnancyCategory.isNotEmpty()) add("تصنيف الحمل: ${s.pregnancyCategory}")
            if (sp.lactation.isNotEmpty()) add("الرضاعة: ${sp.lactation}")
            if (s.lactationSafety.isNotEmpty()) add("أمان الرضاعة: ${s.lactationSafety}")
            if (sp.pediatric.isNotEmpty()) add("الأطفال: ${sp.pediatric}")
            if (sp.geriatric.isNotEmpty()) add("كبار السن: ${sp.geriatric}")
            if (sp.renalImpairment.isNotEmpty()) add("القصور الكلوي: ${sp.renalImpairment}")
            if (sp.hepaticImpairment.isNotEmpty()) add("القصور الكبدي: ${sp.hepaticImpairment}")
            if (s.qtProlongationRisk.isNotEmpty() && s.qtProlongationRisk != "none") add("خطر إطالة QT: ${s.qtProlongationRisk}")
            if (s.controlledSubstanceSchedule.isNotEmpty()) add("جدول المواد المراقبة: ${s.controlledSubstanceSchedule}")
        }
        DrugSectionCard("الفئات الخاصة والسلامة", popLines)

        val toxLines = buildList {
            if (drug.toxicityAndOverdose.isNotEmpty()) add("السمية والجرعة الزائدة: ${drug.toxicityAndOverdose}")
            if (drug.antidote.isNotEmpty()) add("الترياق (Antidote): ${drug.antidote}")
            if (drug.monitoringParameters.isNotEmpty()) add("معايير المراقبة: ${drug.monitoringParameters.joinToString("، ")}")
        }
        DrugSectionCard("السمية والترياق والمراقبة", toxLines)

        val metaLines = buildList {
            if (drug.personalNotes.isNotEmpty()) add("ملاحظاتك الشخصية: ${drug.personalNotes}")
            if (drug.relatedTopicIds.isNotEmpty()) add("المواضيع المرتبطة: ${drug.relatedTopicIds.size}")
            if (drug.dataSource.isNotEmpty()) add("المصدر: ${drug.dataSource}")
            if (drug.lastReviewDate.isNotEmpty()) add("آخر مراجعة: ${drug.lastReviewDate}")
        }
        DrugSectionCard("ملاحظات ومصدر البيانات", metaLines)

        Spacer(modifier = Modifier.height(14.dp))
        OutlinedButton(
            onClick = onBack,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(14.dp)
        ) {
            Text("العودة إلى قائمة الأدوية", color = MaterialTheme.colorScheme.onBackground)
        }
        Spacer(modifier = Modifier.height(16.dp))
    }
}

@Composable
private fun DrugSectionCard(title: String, lines: List<String>) {
    if (lines.isEmpty()) return
    Spacer(modifier = Modifier.height(10.dp))
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp)),
        colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
        shape = RoundedCornerShape(14.dp)
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Text(
                text = title,
                color = UmedtCyan500,
                fontWeight = FontWeight.Bold,
                fontSize = 13.sp
            )
            Spacer(modifier = Modifier.height(6.dp))
            lines.forEach { line ->
                Text(
                    text = line,
                    color = MaterialTheme.colorScheme.onSurface,
                    fontSize = 12.sp,
                    lineHeight = 18.sp,
                    modifier = Modifier.padding(bottom = 3.dp)
                )
            }
        }
    }
}
