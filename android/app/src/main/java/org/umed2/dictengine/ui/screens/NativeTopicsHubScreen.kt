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
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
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
import org.umed2.dictengine.engine.NativeMedicalBlock
import org.umed2.dictengine.engine.NativeMedicalSubject
import org.umed2.dictengine.engine.NativeTopicArticle
import org.umed2.dictengine.engine.NativeTopicContentBlock
import org.umed2.dictengine.engine.NativeTopicsRepository
import org.umed2.dictengine.engine.NativeTopicsSnapshot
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

private val UmedtViolet400 = Color(0xFFA78BFA)
private val UmedtRed400 = Color(0xFFF87171)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun NativeTopicsHubScreen(
    nativeDatabase: NativeUmedtDatabase,
    onSpeak: (String) -> Unit,
    onCopy: (String) -> Unit,
    onOpenHub: () -> Unit,
    onClose: () -> Unit
) {
    var snapshot by remember { mutableStateOf(NativeTopicsSnapshot(emptyList(), emptyList(), emptyList())) }
    var query by remember { mutableStateOf("") }
    var selectedBlockId by remember { mutableStateOf("all") }
    var selectedSubjectId by remember { mutableStateOf("all") }
    var favoritesOnly by remember { mutableStateOf(false) }
    var activeTopic by remember { mutableStateOf<NativeTopicArticle?>(null) }

    LaunchedEffect(Unit) {
        snapshot = withContext(Dispatchers.Default) {
            NativeTopicsRepository.loadSnapshot(nativeDatabase)
        }
    }

    val blockById = remember(snapshot.blocks) { snapshot.blocks.associateBy { it.id } }
    val subjectById = remember(snapshot.subjects) { snapshot.subjects.associateBy { it.id } }
    val continueTopic = remember(snapshot.topics) {
        NativeTopicsRepository.findContinueReadingTopic(snapshot.topics)
    }
    val visibleSubjects = remember(snapshot.subjects, selectedBlockId) {
        if (selectedBlockId == "all") {
            snapshot.subjects.filter { it.isStandalone || it.blockId.isEmpty() }
        } else {
            snapshot.subjects.filter { it.blockId == selectedBlockId }
        }
    }
    val filteredTopics = remember(snapshot, query, selectedBlockId, selectedSubjectId, favoritesOnly) {
        NativeTopicsRepository.searchTopics(
            topics = snapshot.topics,
            blocks = snapshot.blocks,
            subjects = snapshot.subjects,
            query = query,
            blockIdFilter = selectedBlockId,
            subjectIdFilter = selectedSubjectId,
            favoritesOnly = favoritesOnly
        )
    }

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = UmedtSlate950
        ) {
            val opened = activeTopic
            if (opened != null) {
                NativeTopicArticleReader(
                    topic = opened,
                    block = blockById[opened.blockId],
                    subject = subjectById[opened.subjectId],
                    onSpeak = onSpeak,
                    onCopy = onCopy,
                    onBack = { activeTopic = null }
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
                                text = "مركز المواضيع الأصلي · Compose",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.ExtraBold,
                                color = UmedtEmerald400
                            )
                            Text(
                                text = "${snapshot.topics.size} موضوع · ${snapshot.blocks.size} بلوك · ${snapshot.subjects.size} مادة",
                                style = MaterialTheme.typography.bodySmall,
                                color = UmedtSlate400
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconButton(onClick = onOpenHub) {
                                Icon(Icons.Filled.Info, contentDescription = "مركز المحرك", tint = UmedtCyan500)
                            }
                            IconButton(onClick = onClose) {
                                Icon(Icons.Filled.Close, contentDescription = "إغلاق", tint = MaterialTheme.colorScheme.onBackground)
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    if (continueTopic != null && query.isBlank()) {
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 10.dp)
                                .border(1.dp, UmedtEmerald500.copy(alpha = 0.45f), RoundedCornerShape(14.dp))
                                .clickable { activeTopic = continueTopic },
                            colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                            shape = RoundedCornerShape(14.dp)
                        ) {
                            Column(modifier = Modifier.padding(12.dp)) {
                                Text(
                                    text = "متابعة القراءة",
                                    color = UmedtEmerald400,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 11.sp
                                )
                                Spacer(modifier = Modifier.height(3.dp))
                                Text(
                                    text = NativeTopicsRepository.resolveDisplayTitle(continueTopic),
                                    color = MaterialTheme.colorScheme.onSurface,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }

                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        modifier = Modifier.fillMaxWidth(),
                        placeholder = {
                            Text(
                                text = "ابحث في عناوين المواضيع والبلوكات والمحتوى الطبي...",
                                color = UmedtSlate400,
                                fontSize = 13.sp
                            )
                        },
                        leadingIcon = {
                            Icon(Icons.Filled.Search, contentDescription = null, tint = UmedtEmerald500)
                        },
                        trailingIcon = {
                            if (query.isNotEmpty()) {
                                IconButton(onClick = { query = "" }) {
                                    Icon(Icons.Filled.Close, contentDescription = "مسح", tint = UmedtSlate400)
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
                            selected = selectedBlockId == "all" && !favoritesOnly,
                            onClick = {
                                selectedBlockId = "all"
                                selectedSubjectId = "all"
                                favoritesOnly = false
                            },
                            label = { Text("الكل (${snapshot.topics.size})", fontSize = 12.sp) }
                        )
                        FilterChip(
                            selected = favoritesOnly,
                            onClick = { favoritesOnly = !favoritesOnly },
                            label = { Text("المفضلة", fontSize = 12.sp) }
                        )
                        snapshot.blocks.forEach { blk ->
                            val label = blk.titleAr.ifEmpty { blk.titleEn.ifEmpty { blk.code } }
                            FilterChip(
                                selected = selectedBlockId == blk.id,
                                onClick = {
                                    selectedBlockId = if (selectedBlockId == blk.id) "all" else blk.id
                                    selectedSubjectId = "all"
                                },
                                label = { Text(label, fontSize = 12.sp) }
                            )
                        }
                    }

                    if (visibleSubjects.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(4.dp))
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            FilterChip(
                                selected = selectedSubjectId == "all",
                                onClick = { selectedSubjectId = "all" },
                                label = { Text("كل المواد", fontSize = 11.sp) }
                            )
                            visibleSubjects.forEach { sub ->
                                val label = sub.titleAr.ifEmpty { sub.titleEn.ifEmpty { sub.code } }
                                FilterChip(
                                    selected = selectedSubjectId == sub.id,
                                    onClick = {
                                        selectedSubjectId = if (selectedSubjectId == sub.id) "all" else sub.id
                                    },
                                    label = { Text(label, fontSize = 11.sp) }
                                )
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))

                    if (snapshot.topics.isEmpty()) {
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
                                    text = "لا توجد مواضيع محفوظة محلياً بعد.",
                                    color = UmedtAmber400,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = "أضف أو استورد مواضيع طبية في التطبيق وستظهر هنا تلقائياً بالقارئ الأصلي.",
                                    color = UmedtSlate400,
                                    fontSize = 12.sp
                                )
                            }
                        }
                    } else if (filteredTopics.isEmpty()) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                            contentAlignment = Alignment.Center
                        ) {
                            Text("لا توجد مواضيع مطابقة للبحث أو التصفية.", color = UmedtAmber400, fontSize = 14.sp)
                        }
                    } else {
                        Text(
                            text = "المواضيع (${filteredTopics.size})",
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
                            items(filteredTopics, key = { it.id }) { topic ->
                                val block = blockById[topic.blockId]
                                val subject = subjectById[topic.subjectId]
                                Card(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp))
                                        .clickable { activeTopic = topic },
                                    colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                                    shape = RoundedCornerShape(14.dp)
                                ) {
                                    Column(modifier = Modifier.padding(12.dp)) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            Text(
                                                text = NativeTopicsRepository.resolveDisplayTitle(topic),
                                                color = MaterialTheme.colorScheme.onSurface,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 15.sp,
                                                maxLines = 2,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f)
                                            )
                                            if (topic.favorite) {
                                                Icon(Icons.Filled.Star, contentDescription = "مفضل", tint = UmedtAmber400)
                                            }
                                        }
                                        if (topic.titleEn.isNotEmpty() && topic.titleEn != NativeTopicsRepository.resolveDisplayTitle(topic)) {
                                            Text(
                                                text = topic.titleEn,
                                                color = UmedtCyan500,
                                                fontSize = 12.sp,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        if (topic.subtitle.isNotEmpty()) {
                                            Spacer(modifier = Modifier.height(3.dp))
                                            Text(
                                                text = topic.subtitle,
                                                color = UmedtSlate400,
                                                fontSize = 12.sp,
                                                maxLines = 2,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        Spacer(modifier = Modifier.height(6.dp))
                                        FlowRow(
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            verticalArrangement = Arrangement.spacedBy(4.dp)
                                        ) {
                                            if (block != null) {
                                                TopicBadge(block.titleAr.ifEmpty { block.titleEn }, UmedtSlate800, UmedtEmerald400)
                                            }
                                            if (subject != null) {
                                                TopicBadge(subject.titleAr.ifEmpty { subject.titleEn }, UmedtSlate800, UmedtViolet400)
                                            }
                                            TopicBadge("${topic.readingTimeMinutes} د", UmedtSlate800, UmedtSlate400)
                                            TopicBadge("${topic.sections.size} قسم", UmedtSlate800, UmedtSlate400)
                                            if (topic.relatedDrugIds.isNotEmpty()) {
                                                TopicBadge("${topic.relatedDrugIds.size} دواء مرتبط", UmedtSlate800, UmedtCyan500)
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
}

@Composable
private fun TopicBadge(text: String, bg: Color, fg: Color) {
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
private fun NativeTopicArticleReader(
    topic: NativeTopicArticle,
    block: NativeMedicalBlock?,
    subject: NativeMedicalSubject?,
    onSpeak: (String) -> Unit,
    onCopy: (String) -> Unit,
    onBack: () -> Unit
) {
    val displayTitle = NativeTopicsRepository.resolveDisplayTitle(topic)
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
                    text = displayTitle,
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.ExtraBold,
                    color = UmedtEmerald400
                )
                if (topic.titleEn.isNotEmpty() && topic.titleEn != displayTitle) {
                    Text(text = topic.titleEn, color = UmedtCyan500, fontSize = 13.sp)
                }
            }
            Row {
                IconButton(onClick = { onSpeak(topic.titleEn.ifEmpty { displayTitle }) }) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = "نطق", tint = UmedtCyan500)
                }
                IconButton(onClick = { onCopy(NativeTopicsRepository.formatTopicForClipboard(topic)) }) {
                    Icon(Icons.Filled.ContentCopy, contentDescription = "نسخ", tint = UmedtSlate400)
                }
                IconButton(onClick = onBack) {
                    Icon(Icons.Filled.Close, contentDescription = "رجوع", tint = MaterialTheme.colorScheme.onBackground)
                }
            }
        }

        if (topic.subtitle.isNotEmpty()) {
            Spacer(modifier = Modifier.height(6.dp))
            Text(text = topic.subtitle, color = UmedtSlate400, fontSize = 13.sp, lineHeight = 19.sp)
        }

        Spacer(modifier = Modifier.height(8.dp))
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            if (block != null) TopicBadge(block.titleAr.ifEmpty { block.titleEn }, UmedtSlate800, UmedtEmerald400)
            if (subject != null) TopicBadge(subject.titleAr.ifEmpty { subject.titleEn }, UmedtSlate800, UmedtViolet400)
            TopicBadge(topic.category, UmedtSlate800, UmedtSlate400)
            TopicBadge("${topic.readingTimeMinutes} دقيقة قراءة", UmedtSlate800, UmedtSlate400)
            if (topic.author.isNotEmpty()) TopicBadge(topic.author, UmedtSlate800, UmedtSlate400)
        }

        topic.sections.forEach { sec ->
            Spacer(modifier = Modifier.height(12.dp))
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp)),
                colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                shape = RoundedCornerShape(14.dp)
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    val heading = sec.headingAr.ifEmpty { sec.heading.ifEmpty { sec.headingEn } }
                    if (heading.isNotEmpty()) {
                        Text(
                            text = heading,
                            color = UmedtCyan500,
                            fontWeight = FontWeight.Bold,
                            fontSize = 15.sp
                        )
                        if (sec.headingEn.isNotEmpty() && sec.headingEn != heading) {
                            Text(text = sec.headingEn, color = UmedtSlate400, fontSize = 12.sp)
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                    }
                    sec.paragraphs.forEach { para ->
                        Text(
                            text = para,
                            color = MaterialTheme.colorScheme.onSurface,
                            fontSize = 13.sp,
                            lineHeight = 20.sp,
                            modifier = Modifier.padding(bottom = 6.dp)
                        )
                    }
                    sec.contentBlocks.forEach { blk ->
                        RenderContentBlock(blk)
                    }
                }
            }
        }

        if (topic.links.isNotEmpty()) {
            Spacer(modifier = Modifier.height(12.dp))
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp)),
                colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                shape = RoundedCornerShape(14.dp)
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Text("الروابط والمصادر (${topic.links.size})", color = UmedtCyan500, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    Spacer(modifier = Modifier.height(6.dp))
                    topic.links.forEach { lnk ->
                        Text(text = "• ${lnk.title}", color = UmedtEmerald400, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        if (lnk.description.isNotEmpty()) {
                            Text(text = lnk.description, color = UmedtSlate400, fontSize = 11.sp)
                        }
                        Spacer(modifier = Modifier.height(4.dp))
                    }
                }
            }
        }

        if (topic.attachments.isNotEmpty() || topic.imageCount > 0 || topic.relatedDrugIds.isNotEmpty() || topic.relatedTopicIds.isNotEmpty()) {
            Spacer(modifier = Modifier.height(12.dp))
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, UmedtSlate800, RoundedCornerShape(14.dp)),
                colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                shape = RoundedCornerShape(14.dp)
            ) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Text("الملحقات والروابط المعرفية", color = UmedtCyan500, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    Spacer(modifier = Modifier.height(6.dp))
                    if (topic.imageCount > 0) {
                        Text("الصور المرفقة: ${topic.imageCount}", color = UmedtSlate400, fontSize = 12.sp)
                    }
                    if (topic.relatedDrugIds.isNotEmpty()) {
                        Text("الأدوية المرتبطة: ${topic.relatedDrugIds.size}", color = UmedtSlate400, fontSize = 12.sp)
                    }
                    if (topic.relatedTopicIds.isNotEmpty()) {
                        Text("المواضيع المرتبطة: ${topic.relatedTopicIds.size}", color = UmedtSlate400, fontSize = 12.sp)
                    }
                    topic.attachments.forEach { att ->
                        Text(
                            text = "ملف: ${att.fileName} (${att.fileSizeLabel.ifEmpty { att.fileType }})",
                            color = MaterialTheme.colorScheme.onSurface,
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(14.dp))
        OutlinedButton(
            onClick = onBack,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(14.dp)
        ) {
            Text("العودة إلى مركز المواضيع", color = MaterialTheme.colorScheme.onBackground)
        }
        Spacer(modifier = Modifier.height(16.dp))
    }
}

@Composable
private fun RenderContentBlock(blk: NativeTopicContentBlock) {
    val blockTitle = blk.titleAr.ifEmpty { blk.titleEn }
    val bodyText = listOf(blk.textAr, blk.text).filter { it.isNotEmpty() }.distinct().joinToString("\n")
    val severityColor = when (blk.noteSeverity) {
        "warning", "exam-trap" -> UmedtRed400
        "high-yield" -> UmedtAmber400
        "clinical-correlation" -> UmedtEmerald400
        else -> UmedtSlate700
    }

    if (blk.tableHeaders.isNotEmpty() || blk.tableRows.isNotEmpty()) {
        Spacer(modifier = Modifier.height(6.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(UmedtSlate950, RoundedCornerShape(10.dp))
                .border(1.dp, UmedtSlate700, RoundedCornerShape(10.dp))
                .padding(8.dp)
        ) {
            if (blockTitle.isNotEmpty()) {
                Text(blockTitle, color = UmedtEmerald400, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                Spacer(modifier = Modifier.height(4.dp))
            }
            if (blk.tableHeaders.isNotEmpty()) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    blk.tableHeaders.forEach { h ->
                        Text(
                            text = h,
                            color = UmedtCyan500,
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.sp,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
                HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp), color = UmedtSlate800)
            }
            blk.tableRows.forEach { row ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 2.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    row.forEach { cell ->
                        Text(
                            text = cell,
                            color = MaterialTheme.colorScheme.onSurface,
                            fontSize = 11.sp,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
        Spacer(modifier = Modifier.height(6.dp))
        return
    }

    if (blk.noteSeverity.isNotEmpty()) {
        Spacer(modifier = Modifier.height(6.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(UmedtSlate950, RoundedCornerShape(10.dp))
                .border(1.dp, severityColor.copy(alpha = 0.6f), RoundedCornerShape(10.dp))
                .padding(10.dp)
        ) {
            val badgeLabel = when (blk.noteSeverity) {
                "high-yield" -> "نقطة عالية الأهمية (High-Yield)"
                "clinical-correlation" -> "ربط سريري"
                "exam-trap" -> "فخ امتحاني"
                "warning" -> "تنبيه سريري"
                else -> blk.noteSeverity
            }
            Text(text = badgeLabel, color = severityColor, fontWeight = FontWeight.Bold, fontSize = 11.sp)
            if (blockTitle.isNotEmpty()) {
                Text(text = blockTitle, color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.Bold, fontSize = 13.sp)
            }
            if (bodyText.isNotEmpty()) {
                Spacer(modifier = Modifier.height(3.dp))
                Text(text = bodyText, color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp, lineHeight = 18.sp)
            }
        }
        Spacer(modifier = Modifier.height(6.dp))
        return
    }

    if (blockTitle.isNotEmpty()) {
        Text(
            text = blockTitle,
            color = UmedtEmerald400,
            fontWeight = FontWeight.Bold,
            fontSize = 13.sp,
            modifier = Modifier.padding(top = 6.dp, bottom = 2.dp)
        )
    }
    if (bodyText.isNotEmpty()) {
        Text(
            text = bodyText,
            color = MaterialTheme.colorScheme.onSurface,
            fontSize = 13.sp,
            lineHeight = 20.sp,
            modifier = Modifier.padding(bottom = 6.dp)
        )
    }
    if (blk.mediaFileName.isNotEmpty()) {
        Text(
            text = "وسائط مرفقة: ${blk.mediaFileName}",
            color = UmedtSlate400,
            fontSize = 11.sp,
            modifier = Modifier.padding(bottom = 4.dp)
        )
    }
}
