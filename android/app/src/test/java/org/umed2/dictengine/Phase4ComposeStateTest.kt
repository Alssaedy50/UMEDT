package org.umed2.dictengine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.engine.NativeDrugRepository
import org.umed2.dictengine.engine.NativeStudyQuizRepository
import org.umed2.dictengine.engine.NativeTopicsRepository
import org.umed2.dictengine.ui.NativeComposeRouterState
import org.umed2.dictengine.ui.NativeComposeScreen

class Phase4ComposeStateTest {

    @Test
    fun composeRouteResolution_mapsKnownAliases() {
        assertEquals(NativeComposeScreen.DICTIONARY, NativeComposeScreen.fromRoute("dictionary"))
        assertEquals(NativeComposeScreen.DICTIONARY, NativeComposeScreen.fromRoute("morphology"))
        assertEquals(NativeComposeScreen.DRUGS, NativeComposeScreen.fromRoute("drugs"))
        assertEquals(NativeComposeScreen.DRUGS, NativeComposeScreen.fromRoute("pharmacology"))
        assertEquals(NativeComposeScreen.TOPICS, NativeComposeScreen.fromRoute("topics"))
        assertEquals(NativeComposeScreen.TOPICS, NativeComposeScreen.fromRoute("blocks"))
        assertEquals(NativeComposeScreen.STUDY, NativeComposeScreen.fromRoute("study"))
        assertEquals(NativeComposeScreen.STUDY, NativeComposeScreen.fromRoute("quiz"))
        assertEquals(NativeComposeScreen.HUB, NativeComposeScreen.fromRoute("hub"))
        assertEquals(NativeComposeScreen.HUB, NativeComposeScreen.fromRoute("settings"))
        assertEquals(NativeComposeScreen.NONE, NativeComposeScreen.fromRoute("unknown-route"))
        assertEquals(NativeComposeScreen.NONE, NativeComposeScreen.fromRoute(null))
    }

    @Test
    fun composeRouterState_handlesOpenSwitchAndCloseCleanly() {
        val router = NativeComposeRouterState()
        assertFalse(router.isOpen())
        assertFalse(router.close())

        assertTrue(router.open("dictionary"))
        assertTrue(router.isOpen())
        assertEquals(NativeComposeScreen.DICTIONARY, router.currentScreen)

        assertTrue(router.open("drugs"))
        assertEquals(NativeComposeScreen.DRUGS, router.currentScreen)

        assertTrue(router.open("hub"))
        assertEquals(NativeComposeScreen.HUB, router.currentScreen)

        assertFalse(router.open("invalid"))
        assertEquals(NativeComposeScreen.HUB, router.currentScreen)

        assertTrue(router.close())
        assertFalse(router.isOpen())
        assertEquals(NativeComposeScreen.NONE, router.currentScreen)
    }

    @Test
    fun nativeDrugRepository_parsesNormalizesBarcodesAndSearchesAccurately() {
        assertEquals("06281001001012", NativeDrugRepository.normalizeBarcode("(01)06281001001012(17)270101"))
        assertEquals("6281001001012", NativeDrugRepository.normalizeBarcode("٦٢٨١٠٠١٠٠١٠١٢"))

        val sampleJson = """
            [
              {
                "id": "drug-amox",
                "genericName": "Amoxicillin",
                "genericNameAr": "أموكسيسيلين",
                "brandNames": ["Amoxil", "Julmentin"],
                "drugClass": "Aminopenicillin",
                "atcCode": "J01CA04",
                "barcodes": ["06281001001012"],
                "mechanismOfAction": "Inhibits bacterial cell wall synthesis",
                "indications": ["Otitis media", "Community-acquired pneumonia"],
                "dosageAndAdministration": { "adult": "500 mg PO q8h" },
                "favorite": true
              }
            ]
        """.trimIndent()

        val drugs = NativeDrugRepository.parseDrugsJson(sampleJson)
        assertEquals(1, drugs.size)
        assertEquals("Amoxicillin", drugs[0].genericName)
        assertEquals("500 mg PO q8h", drugs[0].dosage.adult)

        assertEquals(1, NativeDrugRepository.searchDrugs(drugs, "أموكسيسيلين", "all", false).size)
        assertEquals(1, NativeDrugRepository.searchDrugs(drugs, "(01)06281001001012(17)270101", "all", false).size)
        assertEquals(1, NativeDrugRepository.searchDrugs(drugs, "", "Aminopenicillin", true).size)
        assertEquals(0, NativeDrugRepository.searchDrugs(drugs, "Metformin", "all", false).size)
    }

    @Test
    fun nativeTopicsRepository_parsesHierarchyFiltersAndFindsContinueReading() {
        val blocksJson = """[{"id":"blk-cardio","code":"CARD","titleEn":"Cardiology","titleAr":"أمراض القلب","order":1}]"""
        val subjectsJson = """[{"id":"sub-arr","code":"ARR","blockId":"blk-cardio","titleEn":"Arrhythmias","titleAr":"اضطرابات النظم","order":1}]"""
        val topicsJson = """
            [
              {
                "id": "top-afib",
                "title": "Atrial Fibrillation",
                "titleEn": "Atrial Fibrillation",
                "titleAr": "الرجفان الأذيني",
                "subtitle": "Irregularly irregular rhythm",
                "category": "Medical",
                "blockId": "blk-cardio",
                "subjectId": "sub-arr",
                "readingTimeMinutes": 8,
                "favorite": true,
                "lastOpenedAt": "2026-12-20T12:00:00Z",
                "sections": [
                  {
                    "id": "s1",
                    "headingAr": "التشخيص",
                    "paragraphs": ["غياب موجات P على تخطيط القلب"],
                    "contentBlocks": [
                      {"id": "b1", "type": "note", "order": 0, "noteSeverity": "high-yield", "textAr": "تقييم CHA2DS2-VASc"}
                    ]
                  }
                ]
              }
            ]
        """.trimIndent()

        val blocks = NativeTopicsRepository.parseBlocksJson(blocksJson)
        val subjects = NativeTopicsRepository.parseSubjectsJson(subjectsJson)
        val topics = NativeTopicsRepository.parseTopicsJson(topicsJson)

        assertEquals(1, blocks.size)
        assertEquals(1, subjects.size)
        assertEquals(1, topics.size)
        assertEquals("الرجفان الأذيني", NativeTopicsRepository.resolveDisplayTitle(topics[0]))
        assertEquals("top-afib", NativeTopicsRepository.findContinueReadingTopic(topics)?.id)

        assertEquals(1, NativeTopicsRepository.searchTopics(topics, blocks, subjects, "CHA2DS2", "blk-cardio", "sub-arr", true).size)
        assertEquals(0, NativeTopicsRepository.searchTopics(topics, blocks, subjects, "Nephrology", "all", "all", false).size)
    }

    @Test
    fun nativeStudyQuizRepository_parsesFlashcardsAndEvaluatesAllQuizTypes() {
        val termsJson = """
            [
              {"id":"t1","term":"Pericarditis","arabic":"التهاب التامور","favorite":true,"mastered":false},
              {"id":"t2","term":"Hypoxia","arabic":"نقص الأكسجة","favorite":false,"mastered":true}
            ]
        """.trimIndent()
        val questionsJson = """
            [
              {
                "id": "q1",
                "type": "single_choice",
                "questionEn": "First-line for uncomplicated UTI?",
                "options": [{"key":"A","textEn":"Nitrofurantoin"},{"key":"B","textEn":"Vancomycin"}],
                "correctOptionKeys": ["A"],
                "explanationEn": "Nitrofurantoin concentrates in urine.",
                "difficulty": "easy"
              },
              {
                "id": "q2",
                "type": "fill_blank",
                "questionEn": "Antidote for acetaminophen overdose?",
                "options": [],
                "correctOptionKeys": [],
                "acceptableAnswers": ["N-acetylcysteine", "NAC"],
                "explanationEn": "Replenishes glutathione.",
                "difficulty": "medium"
              }
            ]
        """.trimIndent()

        val terms = NativeStudyQuizRepository.parseTermsJson(termsJson)
        val questions = NativeStudyQuizRepository.parseQuizQuestionsJson(questionsJson)

        assertEquals(2, terms.size)
        assertEquals(1, NativeStudyQuizRepository.filterFlashcards(terms, "favorites").size)
        assertEquals(1, NativeStudyQuizRepository.filterFlashcards(terms, "unmastered").size)

        assertEquals(2, questions.size)
        assertTrue(NativeStudyQuizRepository.evaluateQuizAnswer(questions[0], setOf("A"), ""))
        assertFalse(NativeStudyQuizRepository.evaluateQuizAnswer(questions[0], setOf("B"), ""))
        assertTrue(NativeStudyQuizRepository.evaluateQuizAnswer(questions[1], emptySet(), "nac"))
        assertFalse(NativeStudyQuizRepository.evaluateQuizAnswer(questions[1], emptySet(), "naloxone"))
    }
}
