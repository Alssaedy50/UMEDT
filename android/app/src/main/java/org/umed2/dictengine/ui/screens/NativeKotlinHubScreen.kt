package org.umed2.dictengine.ui.screens

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject
import org.umed2.dictengine.engine.MedicalMorphologyAffixes
import org.umed2.dictengine.engine.NativeOfflineDictionaryEngine
import org.umed2.dictengine.storage.NativeUmedtDatabase
import org.umed2.dictengine.ui.theme.UmedtCyan500
import org.umed2.dictengine.ui.theme.UmedtEmerald400
import org.umed2.dictengine.ui.theme.UmedtEmerald500
import org.umed2.dictengine.ui.theme.UmedtSlate400
import org.umed2.dictengine.ui.theme.UmedtSlate800
import org.umed2.dictengine.ui.theme.UmedtSlate900
import org.umed2.dictengine.ui.theme.UmedtSlate950

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun NativeKotlinHubScreen(
    packageName: String,
    offlineEngine: NativeOfflineDictionaryEngine,
    nativeDatabase: NativeUmedtDatabase,
    onOpenDictionary: () -> Unit,
    onOpenDrugs: () -> Unit,
    onOpenTopics: () -> Unit,
    onOpenStudy: () -> Unit,
    onOpenLibrary: () -> Unit,
    onClose: () -> Unit
) {
    val dbStats = remember {
        try {
            JSONObject(nativeDatabase.getStatsJson())
        } catch (_: Exception) {
            JSONObject()
        }
    }
    val dictStats = remember {
        try {
            JSONObject(offlineEngine.getStatsJson())
        } catch (_: Exception) {
            JSONObject()
        }
    }
    val capabilities = remember {
        listOf(
            "Jetpack Compose UI",
            "Offline Dictionary (189K)",
            "Medical Morphology (220 Affixes)",
            "Drugs & Monograph",
            "Topics & Blocks Reader",
            "Flashcards & Quiz Center",
            "Mind Maps & Library",
            "Cloud Sync & Telegram Status",
            "Native SQLite Storage",
            "Android Keystore Crypto"
        )
    }

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = UmedtSlate950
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
                            text = "مركز المحرك الأصلي · Kotlin",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.ExtraBold,
                            color = UmedtEmerald400
                        )
                        Text(
                            text = "المرحلة الرابعة · Jetpack Compose نشط",
                            style = MaterialTheme.typography.bodySmall,
                            color = UmedtSlate400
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

                Spacer(modifier = Modifier.height(14.dp))

                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, UmedtEmerald500.copy(alpha = 0.45f), RoundedCornerShape(16.dp)),
                    colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Column(modifier = Modifier.padding(14.dp)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.CheckCircle,
                                contentDescription = null,
                                tint = UmedtEmerald500
                            )
                            Text(
                                text = "حالة التحويل التدريجي إلى Kotlin",
                                fontWeight = FontWeight.Bold,
                                fontSize = 15.sp,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = "معرف التطبيق: $packageName",
                            color = UmedtSlate400,
                            fontSize = 12.sp
                        )
                        Text(
                            text = "المرحلة الحالية: المرحلة 4e (Jetpack Compose + محركات Kotlin الكاملة)",
                            color = UmedtCyan500,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = "اللواحق الطبية المدمجة: ${MedicalMorphologyAffixes.BUILTIN.size} سابقة وجذر ولاحقة",
                            color = UmedtSlate400,
                            fontSize = 12.sp
                        )
                        Text(
                            text = "سجلات قاعدة SQLite الأصلية: ${dbStats.optInt("kvCount", 0)} عنصر · ${dbStats.optInt("packagesCount", 0)} حزمة",
                            color = UmedtSlate400,
                            fontSize = 12.sp
                        )
                        Text(
                            text = "شرائح القاموس المخبأة بالذاكرة: ${dictStats.optInt("cachedShards", 0)}",
                            color = UmedtSlate400,
                            fontSize = 12.sp
                        )
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, UmedtSlate800, RoundedCornerShape(16.dp)),
                    colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Column(modifier = Modifier.padding(14.dp)) {
                        Text(
                            text = "القدرات الأصلية المفعّلة بلغة Kotlin",
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            capabilities.forEach { cap ->
                                AssistChip(
                                    onClick = {},
                                    label = { Text(cap, fontSize = 11.sp) }
                                )
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(16.dp))

                Button(
                    onClick = onOpenDictionary,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = UmedtEmerald500)
                ) {
                    Icon(
                        imageVector = Icons.Filled.Search,
                        contentDescription = null
                    )
                    Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                    Text(
                        text = "فتح القاموس والتحليل الصرفي الأصلي (Compose)",
                        fontWeight = FontWeight.Bold
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                Button(
                    onClick = onOpenDrugs,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = UmedtCyan500)
                ) {
                    Text(
                        text = "فتح قاموس الأدوية وملف الدواء (Compose)",
                        fontWeight = FontWeight.Bold
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                Button(
                    onClick = onOpenTopics,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = UmedtEmerald400)
                ) {
                    Text(
                        text = "فتح مركز المواضيع وقارئ البلوكات (Compose)",
                        fontWeight = FontWeight.Bold
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                Button(
                    onClick = onOpenStudy,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = UmedtCyan500)
                ) {
                    Text(
                        text = "فتح البطاقات التعليمية ومركز الاختبارات (Compose)",
                        fontWeight = FontWeight.Bold
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                Button(
                    onClick = onOpenLibrary,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = UmedtEmerald500)
                ) {
                    Text(
                        text = "فتح الخرائط الذهنية والمكتبة والمزامنة (Compose)",
                        fontWeight = FontWeight.Bold
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                OutlinedButton(
                    onClick = onClose,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp)
                ) {
                    Text(
                        text = "العودة إلى واجهة التطبيق الكاملة",
                        color = MaterialTheme.colorScheme.onBackground
                    )
                }
            }
        }
    }
}
