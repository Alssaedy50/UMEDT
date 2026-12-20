package org.umed2.dictengine.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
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
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.umed2.dictengine.engine.MedicalMorphologyEngine
import org.umed2.dictengine.engine.NativeStudyQuizRepository
import org.umed2.dictengine.engine.NativeStudyQuizSnapshot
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

private val QuizRed400 = Color(0xFFF87171)

@Composable
fun NativeStudyQuizScreen(
    nativeDatabase: NativeUmedtDatabase,
    onSpeak: (String) -> Unit,
    onOpenHub: () -> Unit,
    onClose: () -> Unit
) {
    var snapshot by remember { mutableStateOf(NativeStudyQuizSnapshot(emptyList(), emptyList(), emptyList())) }
    var activeTab by remember { mutableStateOf("flashcards") }

    LaunchedEffect(Unit) {
        snapshot = withContext(Dispatchers.Default) {
            NativeStudyQuizRepository.loadSnapshot(nativeDatabase)
        }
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
                            text = "البطاقات والاختبارات · Compose",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.ExtraBold,
                            color = UmedtEmerald400
                        )
                        Text(
                            text = "${snapshot.terms.size} بطاقة · ${snapshot.questions.size} سؤال · ${snapshot.attempts.size} محاولة",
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

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    FilterChip(
                        selected = activeTab == "flashcards",
                        onClick = { activeTab = "flashcards" },
                        modifier = Modifier.weight(1f),
                        label = { Text("البطاقات التعليمية (${snapshot.terms.size})", fontSize = 12.sp) }
                    )
                    FilterChip(
                        selected = activeTab == "quiz",
                        onClick = { activeTab = "quiz" },
                        modifier = Modifier.weight(1f),
                        label = { Text("مركز الاختبارات (${snapshot.questions.size})", fontSize = 12.sp) }
                    )
                }

                Spacer(modifier = Modifier.height(10.dp))

                if (activeTab == "flashcards") {
                    FlashcardsPane(snapshot = snapshot, onSpeak = onSpeak)
                } else {
                    QuizCenterPane(snapshot = snapshot)
                }
            }
        }
    }
}

@Composable
private fun FlashcardsPane(
    snapshot: NativeStudyQuizSnapshot,
    onSpeak: (String) -> Unit
) {
    var mode by remember { mutableStateOf("all") }
    var cardIndex by remember { mutableIntStateOf(0) }
    var revealed by remember { mutableStateOf(false) }
    var knownCount by remember { mutableIntStateOf(0) }
    var reviewCount by remember { mutableIntStateOf(0) }

    val cards = remember(snapshot.terms, mode) {
        NativeStudyQuizRepository.filterFlashcards(snapshot.terms, mode)
    }
    val safeIndex = if (cards.isEmpty()) 0 else cardIndex.coerceIn(0, cards.lastIndex)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            listOf("all" to "الكل", "favorites" to "المفضلة", "unmastered" to "قيد التعلم").forEach { (k, label) ->
                FilterChip(
                    selected = mode == k,
                    onClick = {
                        mode = k
                        cardIndex = 0
                        revealed = false
                    },
                    label = { Text(label, fontSize = 12.sp) }
                )
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        if (cards.isEmpty()) {
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, UmedtSlate800, RoundedCornerShape(16.dp)),
                colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(18.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("لا توجد مصطلحات في هذا التصنيف حالياً.", color = UmedtAmber400, fontWeight = FontWeight.Bold)
                    Spacer(modifier = Modifier.height(6.dp))
                    Text("أضف مصطلحات إلى قاموسك الشخصي في التطبيق لتظهر هنا كبطاقات مراجعة.", color = UmedtSlate400, fontSize = 12.sp)
                }
            }
            return
        }

        val current = cards[safeIndex]
        val progress = (safeIndex + 1).toFloat() / cards.size.toFloat()

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text("البطاقة ${safeIndex + 1} من ${cards.size}", color = UmedtSlate400, fontSize = 12.sp)
            Text("متقن: $knownCount · للمراجعة: $reviewCount", color = UmedtCyan500, fontSize = 12.sp)
        }
        Spacer(modifier = Modifier.height(6.dp))
        LinearProgressIndicator(
            progress = { progress },
            modifier = Modifier.fillMaxWidth(),
            color = UmedtEmerald500,
            trackColor = UmedtSlate800
        )

        Spacer(modifier = Modifier.height(14.dp))

        Card(
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, UmedtEmerald500.copy(alpha = 0.45f), RoundedCornerShape(18.dp))
                .clickable { revealed = !revealed },
            colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
            shape = RoundedCornerShape(18.dp)
        ) {
            Column(modifier = Modifier.padding(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = current.category.ifEmpty { current.system.ifEmpty { "مصطلح طبي" } },
                        color = UmedtCyan500,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold
                    )
                    IconButton(onClick = { onSpeak(current.term) }) {
                        Icon(Icons.Filled.PlayArrow, contentDescription = "نطق", tint = UmedtCyan500)
                    }
                }
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = current.term,
                    color = MaterialTheme.colorScheme.onSurface,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 22.sp
                )
                if (current.pronunciation.isNotEmpty()) {
                    Text(text = current.pronunciation, color = UmedtSlate400, fontSize = 12.sp)
                }

                Spacer(modifier = Modifier.height(14.dp))

                if (!revealed) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(UmedtSlate800, RoundedCornerShape(12.dp))
                            .padding(12.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("اضغط على البطاقة لإظهار الترجمة والتحليل الصرفي", color = UmedtEmerald400, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                } else {
                    if (current.arabic.isNotEmpty()) {
                        Text(
                            text = current.arabic,
                            color = UmedtEmerald400,
                            fontWeight = FontWeight.Bold,
                            fontSize = 18.sp
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                    }
                    if (current.definitionAr.isNotEmpty()) {
                        Text(text = current.definitionAr, color = MaterialTheme.colorScheme.onSurface, fontSize = 13.sp, lineHeight = 19.sp)
                        Spacer(modifier = Modifier.height(4.dp))
                    }
                    if (current.definitionEn.isNotEmpty()) {
                        Text(text = current.definitionEn, color = UmedtSlate400, fontSize = 12.sp, lineHeight = 18.sp)
                    }

                    val morph = remember(current.term) {
                        val firstToken = current.term.split(Regex("[\\s\\-/]+")).firstOrNull()?.replace(Regex("[^a-zA-Z]"), "") ?: ""
                        if (firstToken.length >= 6) MedicalMorphologyEngine.decomposeMedicalWord(firstToken) else null
                    }
                    if (morph != null && ((if (morph.prefix != null) 1 else 0) + morph.roots.size + (if (morph.suffix != null) 1 else 0)) >= 2) {
                        Spacer(modifier = Modifier.height(8.dp))
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(UmedtSlate950, RoundedCornerShape(10.dp))
                                .padding(10.dp)
                        ) {
                            Text(
                                text = "التحليل الصرفي: ${morph.synthesizedAr}",
                                color = UmedtCyan500,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(14.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Button(
                onClick = {
                    knownCount += 1
                    revealed = false
                    cardIndex = if (safeIndex + 1 < cards.size) safeIndex + 1 else 0
                },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = UmedtEmerald500)
            ) {
                Text("أعرفه", fontWeight = FontWeight.Bold)
            }
            OutlinedButton(
                onClick = {
                    reviewCount += 1
                    revealed = false
                    cardIndex = if (safeIndex + 1 < cards.size) safeIndex + 1 else 0
                },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text("أحتاج مراجعة", color = UmedtAmber400)
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                onClick = {
                    revealed = false
                    cardIndex = if (safeIndex > 0) safeIndex - 1 else cards.lastIndex
                },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text("السابق", color = MaterialTheme.colorScheme.onBackground)
            }
            OutlinedButton(
                onClick = {
                    revealed = false
                    cardIndex = if (safeIndex + 1 < cards.size) safeIndex + 1 else 0
                },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text("التالي", color = MaterialTheme.colorScheme.onBackground)
            }
        }
    }
}

@Composable
private fun QuizCenterPane(snapshot: NativeStudyQuizSnapshot) {
    var difficulty by remember { mutableStateOf("all") }
    var qIndex by remember { mutableIntStateOf(0) }
    var selectedKeys by remember { mutableStateOf<Set<String>>(emptySet()) }
    var textAnswer by remember { mutableStateOf("") }
    var submitted by remember { mutableStateOf(false) }
    var isCurrentCorrect by remember { mutableStateOf(false) }
    var correctTotal by remember { mutableIntStateOf(0) }
    var answeredTotal by remember { mutableIntStateOf(0) }
    var finished by remember { mutableStateOf(false) }

    val questions = remember(snapshot.questions, difficulty) {
        NativeStudyQuizRepository.filterQuestions(snapshot.questions, difficulty)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            listOf("all" to "الكل", "easy" to "سهل", "medium" to "متوسط", "hard" to "صعب").forEach { (k, label) ->
                FilterChip(
                    selected = difficulty == k,
                    onClick = {
                        difficulty = k
                        qIndex = 0
                        selectedKeys = emptySet()
                        textAnswer = ""
                        submitted = false
                        correctTotal = 0
                        answeredTotal = 0
                        finished = false
                    },
                    label = { Text(label, fontSize = 12.sp) }
                )
            }
        }

        if (snapshot.attempts.isNotEmpty()) {
            Spacer(modifier = Modifier.height(6.dp))
            val avg = snapshot.attempts.map { it.scorePercent }.average().toInt()
            Text(
                text = "المحاولات السابقة: ${snapshot.attempts.size} · متوسط الدرجة: $avg%",
                color = UmedtCyan500,
                fontSize = 12.sp
            )
        }

        Spacer(modifier = Modifier.height(10.dp))

        if (questions.isEmpty()) {
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, UmedtSlate800, RoundedCornerShape(16.dp)),
                colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(18.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("لا توجد أسئلة اختبار في هذا المستوى حالياً.", color = UmedtAmber400, fontWeight = FontWeight.Bold)
                    Spacer(modifier = Modifier.height(6.dp))
                    Text("أضف أو استورد أسئلة في مركز الاختبارات بالتطبيق وستظهر هنا تلقائياً.", color = UmedtSlate400, fontSize = 12.sp)
                }
            }
            return
        }

        if (finished) {
            val pct = if (answeredTotal > 0) (correctTotal * 100) / answeredTotal else 0
            Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, UmedtEmerald500.copy(alpha = 0.5f), RoundedCornerShape(16.dp)),
                colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(18.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(Icons.Filled.CheckCircle, contentDescription = null, tint = UmedtEmerald500)
                    Spacer(modifier = Modifier.height(8.dp))
                    Text("اكتمل الاختبار!", fontWeight = FontWeight.ExtraBold, fontSize = 18.sp, color = UmedtEmerald400)
                    Spacer(modifier = Modifier.height(4.dp))
                    Text("النتيجة: $correctTotal من $answeredTotal ($pct%)", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                    Spacer(modifier = Modifier.height(14.dp))
                    Button(
                        onClick = {
                            qIndex = 0
                            selectedKeys = emptySet()
                            textAnswer = ""
                            submitted = false
                            correctTotal = 0
                            answeredTotal = 0
                            finished = false
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = UmedtEmerald500)
                    ) {
                        Icon(Icons.Filled.Refresh, contentDescription = null)
                        Text(" إعادة المحاولة", fontWeight = FontWeight.Bold)
                    }
                }
            }
            return
        }

        val currentQ = questions[qIndex.coerceIn(0, questions.lastIndex)]
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text("السؤال ${qIndex + 1} من ${questions.size}", color = UmedtSlate400, fontSize = 12.sp)
            Text("صحيح: $correctTotal / $answeredTotal", color = UmedtEmerald400, fontSize = 12.sp)
        }
        Spacer(modifier = Modifier.height(6.dp))
        LinearProgressIndicator(
            progress = { (qIndex + 1).toFloat() / questions.size.toFloat() },
            modifier = Modifier.fillMaxWidth(),
            color = UmedtCyan500,
            trackColor = UmedtSlate800
        )

        Spacer(modifier = Modifier.height(12.dp))

        Card(
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, UmedtSlate800, RoundedCornerShape(16.dp)),
            colors = CardDefaults.cardColors(containerColor = UmedtSlate900),
            shape = RoundedCornerShape(16.dp)
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
                if (currentQ.questionAr.isNotEmpty()) {
                    Text(currentQ.questionAr, fontWeight = FontWeight.Bold, fontSize = 15.sp, lineHeight = 22.sp)
                    if (currentQ.questionEn.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(currentQ.questionEn, color = UmedtSlate400, fontSize = 13.sp, lineHeight = 19.sp)
                    }
                } else {
                    Text(currentQ.questionEn, fontWeight = FontWeight.Bold, fontSize = 15.sp, lineHeight = 22.sp)
                }

                Spacer(modifier = Modifier.height(12.dp))

                if (currentQ.type == "fill_blank" || currentQ.type == "short_answer") {
                    OutlinedTextField(
                        value = textAnswer,
                        onValueChange = { if (!submitted) textAnswer = it },
                        modifier = Modifier.fillMaxWidth(),
                        placeholder = { Text("اكتب إجابتك هنا...", color = UmedtSlate400, fontSize = 13.sp) },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = UmedtEmerald500,
                            unfocusedBorderColor = UmedtSlate700
                        )
                    )
                } else {
                    val isMulti = currentQ.type == "multiple_select"
                    currentQ.options.forEach { opt ->
                        val isSelected = selectedKeys.contains(opt.key.uppercase())
                        val isCorrectKey = currentQ.correctOptionKeys.contains(opt.key.uppercase())
                        val borderColor = when {
                            submitted && isCorrectKey -> UmedtEmerald500
                            submitted && isSelected && !isCorrectKey -> QuizRed400
                            isSelected -> UmedtCyan500
                            else -> UmedtSlate700
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 8.dp)
                                .background(UmedtSlate950, RoundedCornerShape(12.dp))
                                .border(1.5.dp, borderColor, RoundedCornerShape(12.dp))
                                .clickable(enabled = !submitted) {
                                    val k = opt.key.uppercase()
                                    selectedKeys = if (isMulti) {
                                        if (isSelected) selectedKeys - k else selectedKeys + k
                                    } else {
                                        setOf(k)
                                    }
                                }
                                .padding(12.dp)
                        ) {
                            Column {
                                Text(
                                    text = "${opt.key}. ${opt.textAr.ifEmpty { opt.textEn }}",
                                    color = MaterialTheme.colorScheme.onSurface,
                                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
                                    fontSize = 13.sp
                                )
                                if (opt.textAr.isNotEmpty() && opt.textEn.isNotEmpty() && opt.textAr != opt.textEn) {
                                    Text(text = opt.textEn, color = UmedtSlate400, fontSize = 11.sp)
                                }
                            }
                        }
                    }
                }

                if (submitted) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = if (isCurrentCorrect) "إجابة صحيحة!" else "إجابة غير صحيحة — الإجابة الصحيحة: ${currentQ.correctOptionKeys.ifEmpty { currentQ.acceptableAnswers }.joinToString(", ")}",
                        color = if (isCurrentCorrect) UmedtEmerald400 else QuizRed400,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp
                    )
                    val exp = listOf(currentQ.explanationAr, currentQ.explanationEn).filter { it.isNotEmpty() }.joinToString("\n")
                    if (exp.isNotEmpty()) {
                        Spacer(modifier = Modifier.height(6.dp))
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(UmedtSlate950, RoundedCornerShape(10.dp))
                                .padding(10.dp)
                        ) {
                            Text(text = exp, color = UmedtSlate400, fontSize = 12.sp, lineHeight = 18.sp)
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        if (!submitted) {
            Button(
                onClick = {
                    val ok = NativeStudyQuizRepository.evaluateQuizAnswer(currentQ, selectedKeys, textAnswer)
                    isCurrentCorrect = ok
                    submitted = true
                    answeredTotal += 1
                    if (ok) correctTotal += 1
                },
                enabled = selectedKeys.isNotEmpty() || textAnswer.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = UmedtEmerald500)
            ) {
                Text("تحقق من الإجابة", fontWeight = FontWeight.Bold)
            }
        } else {
            Button(
                onClick = {
                    if (qIndex + 1 < questions.size) {
                        qIndex += 1
                        selectedKeys = emptySet()
                        textAnswer = ""
                        submitted = false
                    } else {
                        finished = true
                    }
                },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = UmedtCyan500)
            ) {
                Text(
                    text = if (qIndex + 1 < questions.size) "السؤال التالي" else "إنهاء وعرض النتيجة",
                    fontWeight = FontWeight.Bold
                )
            }
        }
        Spacer(modifier = Modifier.height(16.dp))
    }
}
