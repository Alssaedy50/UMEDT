package org.umed2.dictengine.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.umed2.dictengine.engine.MedicalMorphologyEngine
import org.umed2.dictengine.engine.MorphologicalDecompositionModel
import org.umed2.dictengine.engine.NativeOfflineDictionaryEngine
import org.umed2.dictengine.ui.theme.UmedtAmber400
import org.umed2.dictengine.ui.theme.UmedtCyan500
import org.umed2.dictengine.ui.theme.UmedtEmerald400
import org.umed2.dictengine.ui.theme.UmedtEmerald500
import org.umed2.dictengine.ui.theme.UmedtSlate400
import org.umed2.dictengine.ui.theme.UmedtSlate700
import org.umed2.dictengine.ui.theme.UmedtSlate800
import org.umed2.dictengine.ui.theme.UmedtSlate900
import org.umed2.dictengine.ui.theme.UmedtSlate950

private data class NativeDictRow(
    val id: String,
    val en: String,
    val ar: String,
    val source: String
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun NativeDictionaryQuickScreen(
    offlineEngine: NativeOfflineDictionaryEngine,
    onSpeak: (String) -> Unit,
    onCopy: (String) -> Unit,
    onOpenHub: () -> Unit,
    onClose: () -> Unit
) {
    var query by remember { mutableStateOf("") }
    var scope by remember { mutableStateOf("all") }
    var isSearching by remember { mutableStateOf(false) }
    var results by remember { mutableStateOf<List<NativeDictRow>>(emptyList()) }
    var morphology by remember { mutableStateOf<MorphologicalDecompositionModel?>(null) }

    LaunchedEffect(query, scope) {
        val trimmed = query.trim()
        if (trimmed.length < 2) {
            results = emptyList()
            morphology = null
            isSearching = false
            return@LaunchedEffect
        }
        isSearching = true
        val (foundRows, morphModel) = withContext(Dispatchers.Default) {
            val rawJson = offlineEngine.searchOfflineDictionariesJson(trimmed, scope, 40)
            val parsedRows = ArrayList<NativeDictRow>()
            try {
                val arr = JSONArray(rawJson)
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val en = obj.optString("en", "").trim()
                    val ar = obj.optString("ar", "").trim()
                    if (en.isNotEmpty() || ar.isNotEmpty()) {
                        parsedRows.add(
                            NativeDictRow(
                                id = obj.optString("id", "row-$i"),
                                en = en,
                                ar = ar,
                                source = obj.optString("source", "offline")
                            )
                        )
                    }
                }
            } catch (_: Exception) {
            }

            val firstLatinToken = trimmed
                .split(Regex("[\\s\\-/]+"))
                .map { it.replace(Regex("[^a-zA-Z]"), "") }
                .filter { it.length >= 5 }
                .maxByOrNull { it.length }

            val morph = if (firstLatinToken != null) {
                val candidate = MedicalMorphologyEngine.decomposeMedicalWord(firstLatinToken)
                val partCount = (if (candidate.prefix != null) 1 else 0) +
                    candidate.roots.size +
                    (if (candidate.suffix != null) 1 else 0)
                if (partCount >= 2) candidate else null
            } else {
                null
            }
            parsedRows to morph
        }
        results = foundRows
        morphology = morphModel
        isSearching = false
    }

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = UmedtSlate950
        ) {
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
                            text = "القاموس الأصلي · Kotlin Compose",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.ExtraBold,
                            color = UmedtEmerald400
                        )
                        Text(
                            text = "بحث فوري بدون إنترنت + تحليل صرفي طبي أصلي",
                            style = MaterialTheme.typography.bodySmall,
                            color = UmedtSlate400
                        )
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClick = onOpenHub) {
                            Icon(
                                imageVector = Icons.Filled.Info,
                                contentDescription = "مركز Kotlin",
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
                            text = "ابحث عن مصطلح طبي أو كلمة (مثل pericarditis أو قلب)...",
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
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    val scopes = listOf(
                        "all" to "الكل",
                        "medical" to "القاموس الطبي",
                        "general" to "الإنجليزي العام"
                    )
                    scopes.forEach { (key, label) ->
                        FilterChip(
                            selected = scope == key,
                            onClick = { scope = key },
                            label = { Text(text = label, fontSize = 12.sp) }
                        )
                    }
                }

                Spacer(modifier = Modifier.height(8.dp))

                morphology?.let { morph ->
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 10.dp)
                            .border(1.dp, UmedtCyan500.copy(alpha = 0.45f), RoundedCornerShape(16.dp)),
                        colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                        shape = RoundedCornerShape(16.dp)
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(
                                text = "التحليل الصرفي الفوري · ${morph.word}",
                                color = UmedtCyan500,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = morph.synthesizedAr,
                                color = MaterialTheme.colorScheme.onSurface,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 14.sp
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                morph.prefix?.let { p ->
                                    AssistChip(
                                        onClick = {},
                                        label = { Text("بادئة ${p.affix}: ${p.meaningAr}", fontSize = 11.sp) }
                                    )
                                }
                                morph.roots.forEach { r ->
                                    AssistChip(
                                        onClick = {},
                                        label = { Text("جذر ${r.affix}: ${r.meaningAr}", fontSize = 11.sp) }
                                    )
                                }
                                morph.suffix?.let { s ->
                                    AssistChip(
                                        onClick = {},
                                        label = { Text("لاحقة ${s.affix}: ${s.meaningAr}", fontSize = 11.sp) }
                                    )
                                }
                            }
                        }
                    }
                }

                if (isSearching) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(24.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(28.dp),
                            color = UmedtEmerald500,
                            strokeWidth = 3.dp
                        )
                    }
                } else if (query.trim().length < 2) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f),
                        contentAlignment = Alignment.Center
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                text = "اكتب حرفين على الأقل للبحث الفوري",
                                color = UmedtSlate400,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Medium
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                text = "يدعم البحث في 189 ألف مصطلح طبي وإنجليزي مع التحليل الصرفي الأصلي",
                                color = UmedtSlate400.copy(alpha = 0.8f),
                                fontSize = 12.sp
                            )
                        }
                    }
                } else if (results.isEmpty()) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "لا توجد نتائج مطابقة في القاموس المدمج.",
                            color = UmedtAmber400,
                            fontSize = 14.sp
                        )
                    }
                } else {
                    Text(
                        text = "النتائج (${results.size})",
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
                        items(results, key = { it.id }) { row ->
                            Card(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp)),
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
                                        Text(
                                            text = row.en,
                                            color = MaterialTheme.colorScheme.onSurface,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 15.sp,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        if (row.ar.isNotEmpty()) {
                                            Spacer(modifier = Modifier.height(3.dp))
                                            Text(
                                                text = row.ar,
                                                color = UmedtEmerald400,
                                                fontSize = 14.sp,
                                                maxLines = 3,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        Spacer(modifier = Modifier.height(4.dp))
                                        Box(
                                            modifier = Modifier
                                                .background(UmedtSlate800, RoundedCornerShape(6.dp))
                                                .padding(horizontal = 6.dp, vertical = 2.dp)
                                        ) {
                                            Text(
                                                text = if (row.source == "medical") "القاموس الطبي" else "الإنجليزي العام",
                                                color = UmedtSlate400,
                                                fontSize = 10.sp
                                            )
                                        }
                                    }
                                    Spacer(modifier = Modifier.width(6.dp))
                                    IconButton(onClick = { onSpeak(row.en) }) {
                                        Icon(
                                            imageVector = Icons.Filled.PlayArrow,
                                            contentDescription = "نطق",
                                            tint = UmedtCyan500
                                        )
                                    }
                                    IconButton(onClick = { onCopy("${row.en}\n${row.ar}".trim()) }) {
                                        Icon(
                                            imageVector = Icons.Filled.ContentCopy,
                                            contentDescription = "نسخ",
                                            tint = UmedtSlate400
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
