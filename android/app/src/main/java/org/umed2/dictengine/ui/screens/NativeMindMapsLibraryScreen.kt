package org.umed2.dictengine.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.umed2.dictengine.engine.NativeAcademicBook
import org.umed2.dictengine.engine.NativeAcademicExam
import org.umed2.dictengine.engine.NativeCloudSyncSummary
import org.umed2.dictengine.engine.NativeMindMapDocument
import org.umed2.dictengine.engine.NativeMindMapOutlineItem
import org.umed2.dictengine.engine.NativeMindMapsLibraryRepository
import org.umed2.dictengine.engine.NativeTelegramBackupStatus
import org.umed2.dictengine.storage.NativeUmedtDatabase
import org.umed2.dictengine.ui.theme.UmedtAmber400
import org.umed2.dictengine.ui.theme.UmedtCyan500
import org.umed2.dictengine.ui.theme.UmedtEmerald400
import org.umed2.dictengine.ui.theme.UmedtEmerald500
import org.umed2.dictengine.ui.theme.UmedtRose400
import org.umed2.dictengine.ui.theme.UmedtSlate400
import org.umed2.dictengine.ui.theme.UmedtSlate800
import org.umed2.dictengine.ui.theme.UmedtSlate900
import org.umed2.dictengine.ui.theme.UmedtSlate950

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun NativeMindMapsLibraryScreen(
    nativeDatabase: NativeUmedtDatabase,
    onSpeak: (String) -> Unit,
    onCopy: (String) -> Unit,
    onOpenHub: () -> Unit,
    onClose: () -> Unit
) {
    val allMindMaps = remember { NativeMindMapsLibraryRepository.loadMindMaps(nativeDatabase) }
    val allBooks = remember { NativeMindMapsLibraryRepository.loadBooks(nativeDatabase) }
    val allExams = remember { NativeMindMapsLibraryRepository.loadExams(nativeDatabase) }
    val cloudSync = remember { NativeMindMapsLibraryRepository.loadCloudSyncSummary(nativeDatabase) }
    val telegramStatus = remember { NativeMindMapsLibraryRepository.loadTelegramBackupStatus(nativeDatabase) }

    var selectedTab by remember { mutableIntStateOf(0) }
    var selectedMindMap by remember { mutableStateOf<NativeMindMapDocument?>(null) }

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = UmedtSlate950
        ) {
            if (selectedMindMap != null) {
                MindMapInteractiveExplorer(
                    doc = selectedMindMap!!,
                    onBack = { selectedMindMap = null },
                    onSpeak = onSpeak,
                    onCopy = onCopy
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
                                text = "الخرائط الذهنية والمكتبة والمزامنة",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.ExtraBold,
                                color = UmedtEmerald400,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "Kotlin + Jetpack Compose · Phase 4e",
                                style = MaterialTheme.typography.bodySmall,
                                color = UmedtSlate400
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            OutlinedButton(
                                onClick = onOpenHub,
                                shape = RoundedCornerShape(10.dp)
                            ) {
                                Text("المركز", fontSize = 11.sp)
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

                    Spacer(modifier = Modifier.height(8.dp))

                    TabRow(
                        selectedTabIndex = selectedTab,
                        containerColor = UmedtSlate900,
                        contentColor = UmedtEmerald400
                    ) {
                        Tab(
                            selected = selectedTab == 0,
                            onClick = { selectedTab = 0 },
                            text = { Text("الخرائط (${allMindMaps.size})", fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                        )
                        Tab(
                            selected = selectedTab == 1,
                            onClick = { selectedTab = 1 },
                            text = { Text("المكتبة (${allBooks.size + allExams.size})", fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                        )
                        Tab(
                            selected = selectedTab == 2,
                            onClick = { selectedTab = 2 },
                            text = { Text("المزامنة والنسخ", fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                        )
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    when (selectedTab) {
                        0 -> MindMapsListTab(
                            maps = allMindMaps,
                            onSelectMap = { selectedMindMap = it }
                        )
                        1 -> AcademicLibraryTab(
                            books = allBooks,
                            exams = allExams
                        )
                        else -> CloudSyncAndTelegramTab(
                            cloudSync = cloudSync,
                            telegram = telegramStatus,
                            onCloseToWebView = onClose
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MindMapsListTab(
    maps: List<NativeMindMapDocument>,
    onSelectMap: (NativeMindMapDocument) -> Unit
) {
    var query by remember { mutableStateOf("") }
    val filtered = remember(maps, query) {
        NativeMindMapsLibraryRepository.searchMindMaps(maps, query)
    }

    Column(modifier = Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            modifier = Modifier.fillMaxWidth(),
            placeholder = { Text("ابحث في الخرائط الذهنية أو العقد...", fontSize = 13.sp) },
            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
            singleLine = true,
            shape = RoundedCornerShape(14.dp)
        )
        Spacer(modifier = Modifier.height(10.dp))

        if (filtered.isEmpty()) {
            EmptyStateCard(
                title = "لا توجد خرائط ذهنية محفوظة بعد",
                subtitle = "يمكنك إنشاء أو استيراد خرائط ذهنية من واجهة التطبيق الكاملة وستظهر هنا فورًا للمتصفح الأصلي السريع."
            )
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                items(filtered, key = { it.id }) { doc ->
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp))
                            .clickable { onSelectMap(doc) },
                        colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = doc.title,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 15.sp,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    modifier = Modifier.weight(1f)
                                )
                                Text(
                                    text = styleBadgeLabel(doc.style),
                                    fontSize = 11.sp,
                                    color = UmedtCyan500,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                            if (doc.subtitle.isNotEmpty()) {
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = doc.subtitle,
                                    fontSize = 12.sp,
                                    color = UmedtSlate400,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                AssistChip(onClick = { onSelectMap(doc) }, label = { Text("${doc.nodes.size} عقدة", fontSize = 11.sp) })
                                if (doc.edges.isNotEmpty()) {
                                    AssistChip(onClick = { onSelectMap(doc) }, label = { Text("${doc.edges.size} رابط", fontSize = 11.sp) })
                                }
                                doc.tags.take(3).forEach { tag ->
                                    AssistChip(onClick = { onSelectMap(doc) }, label = { Text("#$tag", fontSize = 11.sp) })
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
private fun MindMapInteractiveExplorer(
    doc: NativeMindMapDocument,
    onBack: () -> Unit,
    onSpeak: (String) -> Unit,
    onCopy: (String) -> Unit
) {
    var collapsedIds by remember(doc.id) { mutableStateOf(setOf<String>()) }
    var selectedNodeId by remember(doc.id) { mutableStateOf<String?>(doc.rootNodeId) }

    val outline = remember(doc, collapsedIds) {
        NativeMindMapsLibraryRepository.buildMindMapTreeOutline(doc, collapsedIds)
    }
    val selectedNode = remember(doc, selectedNodeId) {
        doc.nodes.firstOrNull { it.id == selectedNodeId }
    }
    val nodeLabelById = remember(doc) { doc.nodes.associate { it.id to it.label } }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onBack) {
                Icon(
                    imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                    contentDescription = "رجوع",
                    tint = MaterialTheme.colorScheme.onBackground
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = doc.title,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 15.sp,
                    color = UmedtEmerald400,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = "${doc.nodes.size} عقدة · ${doc.edges.size} رابط · ${styleBadgeLabel(doc.style)}",
                    fontSize = 11.sp,
                    color = UmedtSlate400
                )
            }
        }

        if (selectedNode != null) {
            Spacer(modifier = Modifier.height(8.dp))
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, roleColor(selectedNode.role).copy(alpha = 0.6f), RoundedCornerShape(14.dp)),
                colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                shape = RoundedCornerShape(14.dp)
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = selectedNode.label,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp,
                            color = MaterialTheme.colorScheme.onSurface,
                            modifier = Modifier.weight(1f)
                        )
                        Text(
                            text = roleLabelAr(selectedNode.role),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = roleColor(selectedNode.role)
                        )
                    }
                    if (selectedNode.sublabel.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(text = selectedNode.sublabel, fontSize = 12.sp, color = UmedtCyan500)
                    }
                    if (selectedNode.note.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(text = selectedNode.note, fontSize = 12.sp, color = UmedtSlate400)
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { onSpeak(selectedNode.label) },
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Text("نطق", fontSize = 11.sp)
                        }
                        OutlinedButton(
                            onClick = {
                                val text = buildString {
                                    append(selectedNode.label)
                                    if (selectedNode.sublabel.isNotEmpty()) append(" — ${selectedNode.sublabel}")
                                    if (selectedNode.note.isNotEmpty()) append("\n${selectedNode.note}")
                                }
                                onCopy(text)
                            },
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Text("نسخ", fontSize = 11.sp)
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        LazyColumn(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.weight(1f)
        ) {
            items(outline, key = { it.node.id }) { item ->
                MindMapOutlineRow(
                    item = item,
                    isSelected = item.node.id == selectedNodeId,
                    isCollapsed = item.node.id in collapsedIds,
                    onSelect = { selectedNodeId = item.node.id },
                    onToggleCollapse = {
                        collapsedIds = if (item.node.id in collapsedIds) {
                            collapsedIds - item.node.id
                        } else {
                            collapsedIds + item.node.id
                        }
                    }
                )
            }

            if (doc.edges.isNotEmpty()) {
                item {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "الروابط التفاعلية (${doc.edges.size})",
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                        color = UmedtCyan500
                    )
                }
                items(doc.edges, key = { it.id }) { edge ->
                    val srcLabel = nodeLabelById[edge.sourceId] ?: edge.sourceId
                    val tgtLabel = nodeLabelById[edge.targetId] ?: edge.targetId
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Column(modifier = Modifier.padding(10.dp)) {
                            Text(
                                text = "$srcLabel  ←  $tgtLabel",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                            if (edge.label.isNotEmpty()) {
                                Text(
                                    text = edge.label,
                                    fontSize = 11.sp,
                                    color = UmedtAmber400
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MindMapOutlineRow(
    item: NativeMindMapOutlineItem,
    isSelected: Boolean,
    isCollapsed: Boolean,
    onSelect: () -> Unit,
    onToggleCollapse: () -> Unit
) {
    val indent = (item.depth.coerceAtMost(5) * 14).dp
    val accent = roleColor(item.node.role)
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = indent)
            .border(
                width = if (isSelected) 1.5.dp else 1.dp,
                color = if (isSelected) accent else UmedtSlate800,
                shape = RoundedCornerShape(12.dp)
            )
            .clickable { onSelect() },
        colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
        shape = RoundedCornerShape(12.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(accent)
            )
            Spacer(modifier = Modifier.width(10.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = item.node.label,
                    fontWeight = if (item.depth == 0) FontWeight.ExtraBold else FontWeight.SemiBold,
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurface
                )
                if (item.node.sublabel.isNotEmpty()) {
                    Text(
                        text = item.node.sublabel,
                        fontSize = 11.sp,
                        color = UmedtSlate400,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            if (item.childCount > 0) {
                OutlinedButton(
                    onClick = onToggleCollapse,
                    shape = RoundedCornerShape(8.dp)
                ) {
                    Text(
                        text = if (isCollapsed) "+${item.childCount}" else "طي",
                        fontSize = 11.sp
                    )
                }
            }
        }
    }
}

@Composable
private fun AcademicLibraryTab(
    books: List<NativeAcademicBook>,
    exams: List<NativeAcademicExam>
) {
    var query by remember { mutableStateOf("") }
    var favoritesOnly by remember { mutableStateOf(false) }

    val filteredBooks = remember(books, query, favoritesOnly) {
        NativeMindMapsLibraryRepository.searchBooks(books, query, favoritesOnly)
    }

    Column(modifier = Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            modifier = Modifier.fillMaxWidth(),
            placeholder = { Text("ابحث في الكتب والمراجع الأكاديمية...", fontSize = 13.sp) },
            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
            singleLine = true,
            shape = RoundedCornerShape(14.dp)
        )
        Spacer(modifier = Modifier.height(6.dp))
        FilterChip(
            selected = favoritesOnly,
            onClick = { favoritesOnly = !favoritesOnly },
            label = { Text("الكتب المفضلة فقط", fontSize = 12.sp) }
        )
        Spacer(modifier = Modifier.height(8.dp))

        if (filteredBooks.isEmpty() && exams.isEmpty()) {
            EmptyStateCard(
                title = "المكتبة الأكاديمية فارغة حاليًا",
                subtitle = "قم بتنزيل الكتب أو حزم الاختبارات من المكتبة السحابية في واجهة التطبيق الكاملة وستتزامن تلقائيًا هنا."
            )
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                if (filteredBooks.isNotEmpty()) {
                    item {
                        Text(
                            text = "الكتب والمراجع (${filteredBooks.size})",
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp,
                            color = UmedtEmerald400
                        )
                    }
                    items(filteredBooks, key = { it.id }) { book ->
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp)),
                            colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                            shape = RoundedCornerShape(14.dp)
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = book.titleAr.ifEmpty { book.titleEn },
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 14.sp,
                                        color = MaterialTheme.colorScheme.onSurface,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Text(
                                        text = book.fileFormat.uppercase(),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = UmedtCyan500
                                    )
                                }
                                if (book.titleEn.isNotEmpty() && book.titleAr.isNotEmpty()) {
                                    Text(text = book.titleEn, fontSize = 12.sp, color = UmedtSlate400)
                                }
                                val meta = buildList {
                                    if (book.authors.isNotEmpty()) add(book.authors.joinToString("، "))
                                    if (book.edition.isNotEmpty()) add("طبعة ${book.edition}")
                                    if (book.year > 0) add(book.year.toString())
                                    if (book.pageCount > 0) add("${book.pageCount} صفحة")
                                }.joinToString(" · ")
                                if (meta.isNotEmpty()) {
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(text = meta, fontSize = 11.sp, color = UmedtSlate400)
                                }
                                if (book.readingProgressPercent > 0) {
                                    Spacer(modifier = Modifier.height(8.dp))
                                    LinearProgressIndicator(
                                        progress = { book.readingProgressPercent / 100f },
                                        modifier = Modifier.fillMaxWidth(),
                                        color = UmedtEmerald500
                                    )
                                    Text(
                                        text = "التقدم في القراءة: ${book.readingProgressPercent}%",
                                        fontSize = 11.sp,
                                        color = UmedtEmerald400
                                    )
                                }
                            }
                        }
                    }
                }

                if (exams.isNotEmpty()) {
                    item {
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = "حزم الاختبارات الأكاديمية (${exams.size})",
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp,
                            color = UmedtCyan500
                        )
                    }
                    items(exams, key = { it.id }) { exam ->
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp)),
                            colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                            shape = RoundedCornerShape(14.dp)
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Text(
                                    text = exam.titleAr.ifEmpty { exam.titleEn },
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(
                                    text = "${exam.questionCount} سؤال · درجة النجاح ${exam.passingPercent}% · ${if (exam.durationMinutes > 0) "${exam.durationMinutes} دقيقة" else "وقت مفتوح"}",
                                    fontSize = 12.sp,
                                    color = UmedtSlate400
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CloudSyncAndTelegramTab(
    cloudSync: NativeCloudSyncSummary,
    telegram: NativeTelegramBackupStatus,
    onCloseToWebView: () -> Unit
) {
    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        item {
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, UmedtCyan500.copy(alpha = 0.45f), RoundedCornerShape(16.dp)),
                colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text(
                        text = "حالة المزامنة السحابية (Cloud Library Sync)",
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                        color = UmedtCyan500
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "آخر مزامنة: ${cloudSync.lastSyncedAt.ifEmpty { "لم تتم مزامنة بعد" }}",
                        fontSize = 12.sp,
                        color = UmedtSlate400
                    )
                    Text(
                        text = "بانتظار الرفع: ${cloudSync.pendingCount} · متزامن: ${cloudSync.syncedCount} · فشل: ${cloudSync.failedCount}",
                        fontSize = 12.sp,
                        color = if (cloudSync.failedCount > 0) UmedtRose400 else UmedtEmerald400,
                        fontWeight = FontWeight.SemiBold
                    )
                    if (cloudSync.queue.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(8.dp))
                        cloudSync.queue.take(5).forEach { entry ->
                            Text(
                                text = "• [${entry.entityType}] ${entry.title} (${entry.status})",
                                fontSize = 11.sp,
                                color = UmedtSlate400,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }

        item {
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, UmedtEmerald500.copy(alpha = 0.45f), RoundedCornerShape(16.dp)),
                colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "النسخ الاحتياطي عبر تيليجرام",
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp,
                            color = UmedtEmerald400
                        )
                        Text(
                            text = if (telegram.enabled) "مفعّل" else "غير مفعّل",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (telegram.enabled) UmedtEmerald400 else UmedtAmber400
                        )
                    }
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "رمز البوت: ${if (telegram.hasBotToken) "محفوظ ومشفّر محليًا" else "غير مضاف"}",
                        fontSize = 12.sp,
                        color = UmedtSlate400
                    )
                    if (telegram.chatIdMasked.isNotEmpty()) {
                        Text(
                            text = "معرّف القناة/المحادثة: ${telegram.chatIdMasked}",
                            fontSize = 12.sp,
                            color = UmedtSlate400
                        )
                    }
                    Text(
                        text = "الجدولة: ${telegram.schedule} · الصيغة: ${telegram.backupFileFormat.uppercase()}",
                        fontSize = 12.sp,
                        color = UmedtSlate400
                    )
                    Text(
                        text = "آخر نسخة: ${telegram.lastBackupAt.ifEmpty { "لا توجد نسخة بعد" }}",
                        fontSize = 12.sp,
                        color = UmedtSlate400
                    )
                    if (telegram.lastBackupFileName.isNotEmpty()) {
                        Text(
                            text = "ملف النسخة: ${telegram.lastBackupFileName}",
                            fontSize = 11.sp,
                            color = UmedtCyan500
                        )
                    }
                    if (telegram.termsCount > 0 || telegram.topicsCount > 0 || telegram.drugsCount > 0 || telegram.mindMapsCount > 0) {
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "محتوى آخر نسخة: ${telegram.termsCount} مصطلح · ${telegram.topicsCount} موضوع · ${telegram.drugsCount} دواء · ${telegram.mindMapsCount} خريطة",
                            fontSize = 11.sp,
                            color = UmedtEmerald400
                        )
                    }
                }
            }
        }

        item {
            Button(
                onClick = onCloseToWebView,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = UmedtEmerald500)
            ) {
                Text(
                    text = "إدارة المزامنة أو تشغيل نسخة فورية في الواجهة الكاملة",
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp
                )
            }
        }
    }
}

@Composable
private fun EmptyStateCard(title: String, subtitle: String) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp)),
        colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
        shape = RoundedCornerShape(14.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(text = title, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurface)
            Spacer(modifier = Modifier.height(6.dp))
            Text(text = subtitle, fontSize = 12.sp, color = UmedtSlate400)
        }
    }
}

private fun styleBadgeLabel(style: String): String = when (style) {
    "hierarchical" -> "شجري"
    "medical_flow" -> "مسار سريري"
    else -> "شعاعي"
}

private fun roleLabelAr(role: String): String = when (role) {
    "root" -> "الجذر الرئيسي"
    "mechanism" -> "الآلية"
    "diagnosis" -> "التشخيص"
    "treatment" -> "العلاج"
    "warning" -> "تحذير مهم"
    else -> "مفهوم"
}

private fun roleColor(role: String): Color = when (role) {
    "root" -> UmedtEmerald400
    "mechanism" -> UmedtCyan500
    "diagnosis" -> UmedtAmber400
    "treatment" -> UmedtEmerald500
    "warning" -> UmedtRose400
    else -> UmedtSlate400
}
