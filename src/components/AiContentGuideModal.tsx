import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  X,
  Copy,
  Check,
  Sparkles,
  BookOpen,
  Languages,
  Download,
  Layers,
  Upload,
  FileText,
  FileJson,
  FileArchive,
  Network,
  SlidersHorizontal,
  Image as ImageIcon,
  Volume2,
  Link2,
  Table2,
  Stethoscope,
  HelpCircle,
  GitBranch
} from 'lucide-react';
import { loadMedicalBlocks, loadMedicalSubjects } from '../services/learningHierarchyService';
import { buildMindMapGenerationPrompt } from '../services/mindMapImportService';
import { STORAGE_KEYS } from '../services/storageService';
import type { MindMapStyle } from '../types/mindMap';
import type { TopicArticle } from '../types/lexicon';
import {
  MobileSafeInput,
  MobileSafeNumericInput,
  MobileSafeTextarea,
  normalizeNumericDigits
} from './MobileSafeInput';
import { loadDraft, saveDraft } from '../utils/draftStorage';

interface AiContentGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: GeneratorMode;
  showToast?: (msg: string, type?: string) => void;
  onOpenPasteModal?: (targetType?: 'terms' | 'topics') => void;
  onOpenUploadModal?: (targetType?: 'terms' | 'topics') => void;
}

type GeneratorMode = 'topic' | 'terms' | 'mindmap' | 'questions';
type TermsOutputFormat = 'text' | 'json' | 'zip';
type TopicOutputFormat = 'text' | 'json' | 'zip';
type QuestionsOutputFormat = 'text' | 'json' | 'zip';
type QuestionsDifficultyMode = 'mixed' | 'easy' | 'medium' | 'hard';

const slugify = (value: string): string =>
  value.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'topic';

function readSavedTopicsLightweight(): TopicArticle[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.TOPICS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TopicArticle[]) : [];
  } catch {
    return [];
  }
}

export const AiContentGuideModal: React.FC<AiContentGuideModalProps> = ({
  isOpen,
  onClose,
  initialMode,
  showToast,
  onOpenPasteModal,
  onOpenUploadModal
}) => {
  const initialGuideDraft = useMemo(
    () =>
      loadDraft('ai_content_guide_v1', {
        mode: 'topic' as GeneratorMode,
        selectedBlockId: '',
        selectedSubjectId: '',
        topicTitleEn: '',
        topicTitleAr: '',
        topicLevel: 'Intermediate medical student',
        topicDepth: 'Comprehensive',
        topicOutputFormat: 'json' as TopicOutputFormat,
        includeImages: false,
        includeAudio: false,
        includeDiagrams: true,
        includeLinks: false,
        includeTables: true,
        includeClinicalNotes: true,
        includeQuestions: true,
        questionCountText: '10',
        extraInstructions: '',
        termDomain: 'General medical and academic English',
        termCount: '',
        termsOutputFormat: 'text' as TermsOutputFormat,
        includeTermPhonetics: true,
        includeTermExamples: true,
        includeTermSynonyms: false,
        includeArabicTranslation: false,
        mindMapTopic: '',
        mindMapNodeCount: '',
        mindMapStyle: 'hierarchical' as MindMapStyle,
        mindMapOutputFormat: 'text' as 'text' | 'file',
        questionTopicId: '',
        questionsOutputFormat: 'json' as QuestionsOutputFormat,
        questionsDifficulty: 'mixed' as QuestionsDifficultyMode,
        includeSingleChoice: true,
        includeMultipleChoice: false,
        includeTrueFalse: false,
        includeClinicalVignettes: true
      }),
    []
  );

  const [mode, setMode] = useState<GeneratorMode>(initialMode || initialGuideDraft.mode);
  useEffect(() => {
    if (isOpen && initialMode) {
      setMode(initialMode);
    }
  }, [isOpen, initialMode]);
  const [selectedBlockId, setSelectedBlockId] = useState(initialGuideDraft.selectedBlockId);
  const [selectedSubjectId, setSelectedSubjectId] = useState(initialGuideDraft.selectedSubjectId);
  const [topicTitleEn, setTopicTitleEn] = useState(initialGuideDraft.topicTitleEn);
  const [topicTitleAr, setTopicTitleAr] = useState(initialGuideDraft.topicTitleAr);
  const [topicLevel, setTopicLevel] = useState(initialGuideDraft.topicLevel);
  const [topicDepth, setTopicDepth] = useState(initialGuideDraft.topicDepth);
  const [topicOutputFormat, setTopicOutputFormat] = useState<TopicOutputFormat>(
    initialGuideDraft.topicOutputFormat || 'json'
  );
  const [includeImages, setIncludeImages] = useState(Boolean(initialGuideDraft.includeImages));
  const [includeAudio, setIncludeAudio] = useState(Boolean(initialGuideDraft.includeAudio));
  const [includeDiagrams, setIncludeDiagrams] = useState(initialGuideDraft.includeDiagrams);
  const [includeLinks, setIncludeLinks] = useState(Boolean(initialGuideDraft.includeLinks));
  const [includeTables, setIncludeTables] = useState(initialGuideDraft.includeTables);
  const [includeClinicalNotes, setIncludeClinicalNotes] = useState(initialGuideDraft.includeClinicalNotes);
  const [includeQuestions, setIncludeQuestions] = useState(initialGuideDraft.includeQuestions);
  const [questionCountText, setQuestionCountText] = useState(initialGuideDraft.questionCountText);
  const [extraInstructions, setExtraInstructions] = useState(initialGuideDraft.extraInstructions);
  const [termDomain, setTermDomain] = useState(initialGuideDraft.termDomain);
  const [termCount, setTermCount] = useState(initialGuideDraft.termCount);
  const [termsOutputFormat, setTermsOutputFormat] = useState<TermsOutputFormat>(initialGuideDraft.termsOutputFormat);
  const [includeTermPhonetics, setIncludeTermPhonetics] = useState(
    initialGuideDraft.includeTermPhonetics !== false
  );
  const [includeTermExamples, setIncludeTermExamples] = useState(
    initialGuideDraft.includeTermExamples !== false
  );
  const [includeTermSynonyms, setIncludeTermSynonyms] = useState(
    Boolean(initialGuideDraft.includeTermSynonyms)
  );
  const [includeArabicTranslation, setIncludeArabicTranslation] = useState(initialGuideDraft.includeArabicTranslation);
  const [mindMapTopic, setMindMapTopic] = useState(initialGuideDraft.mindMapTopic);
  const [mindMapNodeCount, setMindMapNodeCount] = useState(initialGuideDraft.mindMapNodeCount);
  const [mindMapStyle, setMindMapStyle] = useState<MindMapStyle>(initialGuideDraft.mindMapStyle);
  const [mindMapOutputFormat, setMindMapOutputFormat] = useState<'text' | 'file'>(initialGuideDraft.mindMapOutputFormat);
  const [questionTopicId, setQuestionTopicId] = useState(initialGuideDraft.questionTopicId);
  const [questionsOutputFormat, setQuestionsOutputFormat] = useState<QuestionsOutputFormat>(
    initialGuideDraft.questionsOutputFormat || 'json'
  );
  const [questionsDifficulty, setQuestionsDifficulty] = useState<QuestionsDifficultyMode>(
    initialGuideDraft.questionsDifficulty || 'mixed'
  );
  const [includeSingleChoice, setIncludeSingleChoice] = useState(
    initialGuideDraft.includeSingleChoice !== false
  );
  const [includeMultipleChoice, setIncludeMultipleChoice] = useState(
    Boolean(initialGuideDraft.includeMultipleChoice)
  );
  const [includeTrueFalse, setIncludeTrueFalse] = useState(
    Boolean(initialGuideDraft.includeTrueFalse)
  );
  const [includeClinicalVignettes, setIncludeClinicalVignettes] = useState(
    initialGuideDraft.includeClinicalVignettes !== false
  );
  const [activeOptionsPopup, setActiveOptionsPopup] = useState<null | 'topic' | 'terms' | 'questions'>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    saveDraft('ai_content_guide_v1', {
      mode,
      selectedBlockId,
      selectedSubjectId,
      topicTitleEn,
      topicTitleAr,
      topicLevel,
      topicDepth,
      topicOutputFormat,
      includeImages,
      includeAudio,
      includeDiagrams,
      includeLinks,
      includeTables,
      includeClinicalNotes,
      includeQuestions,
      questionCountText,
      extraInstructions,
      termDomain,
      termCount,
      termsOutputFormat,
      includeTermPhonetics,
      includeTermExamples,
      includeTermSynonyms,
      includeArabicTranslation,
      mindMapTopic,
      mindMapNodeCount,
      mindMapStyle,
      mindMapOutputFormat,
      questionTopicId,
      questionsOutputFormat,
      questionsDifficulty,
      includeSingleChoice,
      includeMultipleChoice,
      includeTrueFalse,
      includeClinicalVignettes
    });
  }, [
    mode,
    selectedBlockId,
    selectedSubjectId,
    topicTitleEn,
    topicTitleAr,
    topicLevel,
    topicDepth,
    topicOutputFormat,
    includeImages,
    includeAudio,
    includeDiagrams,
    includeLinks,
    includeTables,
    includeClinicalNotes,
    includeQuestions,
    questionCountText,
    extraInstructions,
    termDomain,
    termCount,
    termsOutputFormat,
    includeTermPhonetics,
    includeTermExamples,
    includeTermSynonyms,
    includeArabicTranslation,
    mindMapTopic,
    mindMapNodeCount,
    mindMapStyle,
    mindMapOutputFormat,
    questionTopicId,
    questionsOutputFormat,
    questionsDifficulty,
    includeSingleChoice,
    includeMultipleChoice,
    includeTrueFalse,
    includeClinicalVignettes
  ]);

  const parsedQuestionCount = useMemo(() => {
    const cleaned = normalizeNumericDigits(questionCountText).replace(/[^\d]/g, '');
    if (!cleaned) return 0;
    const count = Number(cleaned);
    return Number.isSafeInteger(count) && count >= 1 && count <= 100 ? count : 0;
  }, [questionCountText]);

  const effectiveQuestionCount = useMemo(() => {
    const cleaned = normalizeNumericDigits(questionCountText).replace(/[^\d]/g, '');
    if (!cleaned) return 0;
    const count = Number(cleaned);
    if (!Number.isSafeInteger(count) || count < 1) return 0;
    return Math.min(100, count);
  }, [questionCountText]);

  const parsedTermCount = useMemo(() => {
    const cleaned = normalizeNumericDigits(termCount).replace(/[^\d]/g, '');
    if (!/^\d+$/.test(cleaned)) return 0;
    const count = Number(cleaned);
    return Number.isSafeInteger(count) && count > 0 ? count : 0;
  }, [termCount]);

  const deferredTopicTitleEn = useDeferredValue(topicTitleEn);
  const deferredTopicTitleAr = useDeferredValue(topicTitleAr);
  const deferredExtraInstructions = useDeferredValue(extraInstructions);
  const deferredTermDomain = useDeferredValue(termDomain);

  const blocks = useMemo(() => (isOpen ? loadMedicalBlocks() : []), [isOpen]);
  const subjects = useMemo(() => (isOpen ? loadMedicalSubjects() : []), [isOpen]);
  const savedTopics = useMemo(() => (isOpen ? readSavedTopicsLightweight() : []), [isOpen]);
  const selectedBlock = blocks.find((item) => item.id === selectedBlockId);
  const availableSubjects = subjects.filter((item) => item.blockId === selectedBlockId);
  const selectedSubject = availableSubjects.find((item) => item.id === selectedSubjectId);
  const availableTopicsForSubject = useMemo(() => {
    if (!selectedBlockId || !selectedSubjectId) return [];
    return savedTopics.filter(
      (tp) => tp.blockId === selectedBlockId && tp.subjectId === selectedSubjectId
    );
  }, [savedTopics, selectedBlockId, selectedSubjectId]);

  const hierarchyReady = Boolean(
    selectedBlock &&
      selectedSubject &&
      topicTitleEn.trim() &&
      (!includeQuestions || effectiveQuestionCount >= 1)
  );

  const activeTopicFeaturesList = useMemo(() => {
    const list: string[] = [];
    if (includeImages) list.push('صور');
    if (includeAudio) list.push('أصوات');
    if (includeDiagrams) list.push('رسوم SVG');
    if (includeLinks) list.push('روابط ومراجع');
    if (includeTables) list.push('جداول');
    if (includeClinicalNotes) list.push('ملاحظات سريرية');
    if (includeQuestions) list.push(`أسئلة (${effectiveQuestionCount || 10})`);
    if (includeArabicTranslation) list.push('شرح عربي مختصر للضرورة فقط');
    return list;
  }, [
    includeImages,
    includeAudio,
    includeDiagrams,
    includeLinks,
    includeTables,
    includeClinicalNotes,
    includeQuestions,
    effectiveQuestionCount,
    includeArabicTranslation
  ]);

  const topicId = 'tp-' + slugify(selectedSubjectId || selectedBlockId || 'topic') + '-' + slugify(deferredTopicTitleEn);

  const topicPrompt = useMemo(() => {
    if (!selectedBlock || !selectedSubject) return '';
    const requestedFeatures = [
      'Use clear, precise academic English as the PRIMARY language throughout ALL headings, explanations, mechanisms, clinical correlations, tables, questions, and answer options.',
      includeArabicTranslation
        ? 'Arabic is strictly for ESSENTIAL concise explanation only (optional topic `titleAr`, concise `textAr` ONLY on key `clinical_note` or core summary `paragraph` blocks, and concise `explanationAr` on questions). Do NOT translate section headings, table headers/rows, block titles, question stems, or MCQ options into Arabic.'
        : 'English only. Omit ALL Arabic fields (`titleAr`, `headingAr`, `textAr`, `captionAr`, `questionAr`, option `textAr`, `explanationAr`) and write zero Arabic text.',
      'Organize the article into logical sections with concise headings and coherent progression.',
      'Include learning objectives, key concepts, mechanisms, clinical correlations, and a concise high-yield summary.',
      includeTables ? 'Include clinically useful English comparison tables with explicit `tableHeaders` and complete `tableRows`.' : '',
      includeDiagrams ? 'Include meaningful inline SVG diagrams or flowcharts using block type "diagram" with valid, self-contained responsive `diagramSvg` (no external scripts or broken URLs).' : '',
      includeImages ? 'Include structured "image" content blocks where visual anatomy, histology, imaging, or clinical signs reinforce understanding. Use ONLY real verified/user-supplied image URLs in `mediaUrl` plus descriptive English `titleEn` and `captionEn` (for offline bundled diagrams, prefer inline "diagram" SVG blocks instead of local relative paths).' : '',
      includeAudio ? 'Include structured "audio" content blocks for high-yield audio summaries or auscultation explanations using ONLY real verified/user-supplied audio URLs in `mediaUrl`, plus English `titleEn` and `captionEn`.' : '',
      includeLinks ? 'Include a topic-level "links" array and/or "book_reference" / "exam_link" / "video_link" blocks containing only real, verified academic guidelines, textbooks, or user-provided URLs in `externalUrl` (never fabricate broken links).' : '',
      includeClinicalNotes ? 'Include clinical pearls, red flags, common exam traps, and practical notes in `clinical_note` blocks (primary note in English `text`).' : '',
      includeQuestions && effectiveQuestionCount > 0
        ? includeArabicTranslation
          ? 'Add ' + effectiveQuestionCount + ' validated assessment questions using supported UMEDT types (`single_choice`, `multiple_select`, `true_false`). Keep `questionEn`, `options[].textEn`, and `explanationEn` in English, and add ONLY concise `explanationAr` for essential clinical clarification.'
          : 'Add ' + effectiveQuestionCount + ' validated assessment questions using supported UMEDT types (`single_choice`, `multiple_select`, `true_false`). Use English only; omit all Arabic question, option, and explanation fields.'
        : ''
    ].filter(Boolean);

    const sampleContentBlocks: Array<Record<string, unknown>> = [
      {
        id: 'cb-1',
        type: 'paragraph',
        order: 1,
        text: 'English explanation',
        ...(includeArabicTranslation ? { textAr: 'Optional brief Arabic clarification only if essential' } : {})
      }
    ];
    let blockOrder = 2;
    if (includeTables) {
      sampleContentBlocks.push({
        id: `cb-${blockOrder}`,
        type: 'table',
        order: blockOrder++,
        titleEn: 'Comparison',
        tableHeaders: ['Feature', 'Finding'],
        tableRows: [['Example', 'Example finding']]
      });
    }
    if (includeClinicalNotes) {
      sampleContentBlocks.push({
        id: `cb-${blockOrder}`,
        type: 'clinical_note',
        order: blockOrder++,
        titleEn: 'Clinical Pearl',
        text: 'English clinical note',
        ...(includeArabicTranslation ? { textAr: 'Optional concise Arabic clinical takeaway' } : {})
      });
    }
    if (includeDiagrams) {
      sampleContentBlocks.push({
        id: `cb-${blockOrder}`,
        type: 'diagram',
        order: blockOrder++,
        titleEn: 'Mechanism Flowchart',
        diagramSvg: '<svg viewBox="0 0 420 160" xmlns="http://www.w3.org/2000/svg">...</svg>'
      });
    }
    if (includeImages) {
      sampleContentBlocks.push({
        id: `cb-${blockOrder}`,
        type: 'image',
        order: blockOrder++,
        titleEn: 'Clinical Illustration',
        mediaUrl: 'https://verified-source.example/figure.png',
        captionEn: 'Concise English figure legend and key visual landmarks'
      });
    }
    if (includeAudio) {
      sampleContentBlocks.push({
        id: `cb-${blockOrder}`,
        type: 'audio',
        order: blockOrder++,
        titleEn: 'High-Yield Audio Recap',
        mediaUrl: 'https://verified-source.example/recap.mp3',
        captionEn: 'Concise English audio summary transcript or auscultation notes'
      });
    }
    if (includeLinks) {
      sampleContentBlocks.push({
        id: `cb-${blockOrder}`,
        type: 'book_reference',
        order: blockOrder++,
        titleEn: 'Recommended Guideline / Reference',
        externalUrl: 'https://verified-guideline.example/reference',
        text: 'Verified textbook chapter or clinical guideline reference'
      });
    }

    const topic: Record<string, unknown> = {
      id: topicId,
      blockId: selectedBlock.id,
      subjectId: selectedSubject.id,
      titleEn: deferredTopicTitleEn.trim(),
      ...(includeArabicTranslation && deferredTopicTitleAr.trim()
        ? { titleAr: deferredTopicTitleAr.trim() }
        : {}),
      category: 'Medical',
      ...(includeLinks
        ? {
            links: [
              {
                id: 'lnk-1',
                title: 'Primary Clinical Guideline',
                url: 'https://verified-guideline.example/topic',
                description: 'Verified official reference resource'
              }
            ]
          }
        : {}),
      sections: [
        {
          id: 'sec-1',
          headingEn: 'Section title',
          contentBlocks: sampleContentBlocks
        }
      ]
    };

    const questions = includeQuestions
      ? [
          {
            id: 'q-' + slugify(topicId) + '-1',
            type: 'single_choice',
            blockId: selectedBlock.id,
            subjectId: selectedSubject.id,
            topicId,
            difficulty: 'medium',
            questionEn: 'Clinical vignette and question?',
            options: [
              { key: 'A', textEn: 'Option A' },
              { key: 'B', textEn: 'Option B' }
            ],
            correctOptionKeys: ['A'],
            explanationEn: 'Why A is correct and B is incorrect.',
            ...(includeArabicTranslation ? { explanationAr: 'Optional concise Arabic summary of the clinical takeaway' } : {}),
            linkedTermIds: []
          }
        ]
      : [];

    const outputFormatContract =
      topicOutputFormat === 'zip'
        ? [
            'OUTPUT FORMAT — ZIP ARCHIVE FOR UMEDT:',
            '- Create a downloadable UTF-8 archive named umedt-topic-' + slugify(deferredTopicTitleEn) + '.zip containing topics.json at the archive root (include inline SVG in "diagram" blocks rather than unlinked binary image files). If archive creation is unavailable in your environment, output the exact raw valid topics.json object with no Markdown fences.'
          ]
        : topicOutputFormat === 'json'
        ? [
            'OUTPUT FORMAT — DOWNLOADABLE JSON FILE FOR UMEDT:',
            '- Produce one downloadable UTF-8 JSON file named umedt-topic-' + slugify(deferredTopicTitleEn) + '.json containing a single valid JSON object. If file creation is unavailable, output the exact raw JSON object with no Markdown fences, preface, commentary, or trailing text.'
          ]
        : [
            'OUTPUT FORMAT — DIRECT PASTEABLE JSON TEXT FOR UMEDT:',
            '- Return exactly one raw, valid JSON object ready for direct copy-and-paste into UMEDT. No Markdown fences (no ```json), preface, commentary, or trailing text.'
          ];

    return [
      'You are a medical educator and UMEDT content engineer. Generate one clinically accurate, well-structured learning topic.',
      '',
      'EXISTING LOCAL HIERARCHY — USE THESE RECORDS EXACTLY:',
      JSON.stringify(
        {
          block: { id: selectedBlock.id, code: selectedBlock.code, titleEn: selectedBlock.titleEn },
          subject: { id: selectedSubject.id, blockId: selectedSubject.blockId, code: selectedSubject.code, titleEn: selectedSubject.titleEn }
        },
        null,
        2
      ),
      '',
      'TOPIC REQUEST:',
      JSON.stringify(
        {
          titleEn: deferredTopicTitleEn.trim(),
          level: topicLevel,
          depth: topicDepth,
          outputFormat: topicOutputFormat
        },
        null,
        2
      ),
      '',
      ...outputFormatContract,
      '',
      'CONTENT REQUIREMENTS:',
      ...requestedFeatures.map((item) => '- ' + item),
      deferredExtraInstructions.trim() ? '- Additional instructions: ' + deferredExtraInstructions.trim() : '',
      '',
      'STRICT UMEDT IMPORT CONTRACT:',
      '- Return exactly one valid JSON object. No Markdown fences, preface, commentary, or trailing text.',
      '- The JSON root must contain "topics" and may contain "questions". Do not include "blocks" or "subjects" arrays.',
      '- Use the exact existing blockId and subjectId above. Never create, rename, infer, or modify a Block or Subject.',
      '- Every topic must include id, blockId, subjectId, titleEn, category, and sections[]. titleAr is optional.',
      '- Every section must include id, headingEn, and contentBlocks[].',
      '- Use only supported content block types: heading, paragraph, table, clinical_note, diagram, image, pdf_viewer, book_reference, exam_link, audio, video, video_link, attachment, question.',
      '- Put all primary content in English fields such as text, titleEn, headingEn, captionEn, questionEn, and explanationEn.',
      ...(includeArabicTranslation
        ? ['- Arabic is strictly for ESSENTIAL concise explanation only (optional topic titleAr, brief textAr in key clinical notes/summaries, and concise explanationAr on questions). Keep headings, tables, question stems, and options strictly in English.']
        : ['- Omit all Arabic fields, including titleAr, headingAr, textAr, captionAr, questionAr, option textAr, and explanationAr. Do not add Arabic prose anywhere in the generated topic.']),
      '- If the user supplies a lecture PDF, text, images, audio, or references, use them as the primary source and preserve the teaching sequence. Do not invent fake media URLs, books, citations, files, or checksums; only include real verified resources or user-supplied assets.',
      '- Every question must use a supported type (`single_choice`, `multiple_select`, `true_false`), valid options, and `correctOptionKeys`. Include English `explanationEn`; concise `explanationAr` is optional only when requested.',
      '- Do not include dictionary terms in this topic package. UMEDT automatically links the global dictionary to topic text after import.',
      '- Preserve the exact selected hierarchy IDs.',
      '',
      'EXPECTED JSON SHAPE (illustrative fields; replace placeholders with complete content):',
      JSON.stringify({ topics: [topic], ...(includeQuestions ? { questions } : {}) }, null, 2)
    ]
      .filter(Boolean)
      .join('\n');
  }, [
    selectedBlock,
    selectedSubject,
    deferredTopicTitleEn,
    deferredTopicTitleAr,
    topicLevel,
    topicDepth,
    topicOutputFormat,
    includeImages,
    includeAudio,
    includeDiagrams,
    includeLinks,
    includeTables,
    includeClinicalNotes,
    includeQuestions,
    effectiveQuestionCount,
    deferredExtraInstructions,
    topicId,
    includeArabicTranslation
  ]);

  const termsPrompt = useMemo(() => {
    if (parsedTermCount <= 0 || !deferredTermDomain.trim()) return '';
    const sharedHeader = [
      'You are a medical and academic lexicographer preparing import-ready UMEDT unified vocabulary records.',
      '',
      'Generate exactly ' + parsedTermCount + ' unique English terms for this domain: ' + deferredTermDomain.trim(),
      '',
      includeArabicTranslation
        ? 'English is primary. Include concise Arabic ONLY for the short translation and essential definitionAr. Keep term, definitionEn, phonetic, and exampleEn in English. Omit exampleAr.'
        : 'English only. Omit translation, definitionAr, and all other Arabic fields.',
      '',
      'UNIFIED VOCABULARY MODEL:',
      '- Every record belongs to exactly one vocabulary category: Medical, General, Academic, or Scientific.',
      '- Use category for that exact category and also set vocabCategory to the same value for explicit compatibility with UMEDT vocabulary learning.',
      '- Do not use AI or Programming as vocabulary categories.',
      '- pos must be noun, verb, adjective, or phrase. A phrase may contain no more than two English words.'
    ];
    const sharedRules = [
      'QUALITY AND DEDUPLICATION RULES:',
      '- Do not repeat a term within the output. Normalize case, whitespace, hyphens, and apostrophes when checking duplicates.',
      '- Each term must be one English word or at most two English words. Never use a sentence as a term.',
      '- Include accurate IPA pronunciation in phonetic for EVERY term. Use standard IPA, not an English respelling; never guess uncertain pronunciations.',
      '- Include a concise, accurate English definitionEn for EVERY term.',
      '- Include one natural English clinical or academic exampleEn sentence for EVERY term.',
      '- Include a brief Arabic translation (2–4 words) when Arabic is enabled.',
      '- Include concise Arabic definitionAr only when it adds essential clarification; otherwise use an empty string.',
      '- Do not include blockId, subjectId, topicId, linkedBlockIds, linkedSubjectIds, linkedTopicIds, specialty, collection-specific hierarchy fields, or generated IDs.',
      '- Do not generate blocks, subjects, topics, sentences, questions, or any other record type.',
      includeTermSynonyms
        ? '- Include verified synonyms in relations.synonyms only when genuinely established; otherwise use an empty array.'
        : '- Omit relations and do not fabricate synonyms.',
      '- Use established terminology and precise context-specific definitions. Avoid circular definitions, placeholders, and fabricated IPA.'
    ];
    if (termsOutputFormat === 'text') {
      const columns = includeArabicTranslation
        ? [
            'TERM || term || translation || phonetic || pos || category || definitionAr || definitionEn || exampleEn',
            '- Exact field order: term, translation, phonetic (IPA), pos, category, definitionAr, definitionEn, exampleEn.',
            '- category and vocabCategory must use only Medical, General, Academic, or Scientific.',
            '- translation: brief Arabic meaning (2–4 words).',
            '- definitionAr: concise Arabic clarification; leave empty when unnecessary.',
            '- definitionEn: concise and accurate English definition.',
            '- exampleEn: one natural English clinical or academic sentence; never translate it.',
            'TERM || Myocardial infarction || احتشاء عضلة القلب || /ˌmaɪ.oʊˈkɑːr.di.əl ɪnˈfɑːrk.ʃən/ || phrase || Medical || موت جزء من عضلة القلب بسبب نقص التروية. || Irreversible injury and necrosis of cardiac muscle caused by prolonged ischemia. || Early reperfusion reduces myocardial damage after an acute infarction.'
          ]
        : [
            'TERM || term || phonetic || pos || category || definitionEn || exampleEn',
            '- Exact field order: term, phonetic (IPA), pos, category, definitionEn, exampleEn.',
            '- Do not include Arabic columns.',
            '- category and vocabCategory must use only Medical, General, Academic, or Scientific.',
            '- definitionEn: concise, accurate English definition.',
            '- exampleEn: one natural English clinical or academic sentence.',
            'TERM || Myocardial infarction || /ˌmaɪ.oʊˈkɑːr.di.əl ɪnˈfɑːrk.ʃən/ || phrase || Medical || Irreversible injury and necrosis of cardiac muscle caused by prolonged ischemia. || Early reperfusion reduces myocardial damage after an acute infarction.'
          ];
      return [
        ...sharedHeader,
        '',
        'OUTPUT FORMAT — DIRECT PIPE-DELIMITED TEXT LINES FOR UMEDT:',
        '- Return only plain text lines, one term per line. No Markdown fences, headers, numbering, or commentary.',
        '- Every line must start with TERM || and use exactly the column order shown below.',
        '- Use the exact column count shown. Do not insert extra pipe characters inside a field.',
        ...columns,
        '',
        ...sharedRules
      ].join('\\n');
    }
    const record: Record<string, unknown> = {
      term: 'Myocardial infarction',
      translation: includeArabicTranslation ? 'احتشاء عضلة القلب' : '',
      phonetic: '/ˌmaɪ.oʊˈkɑːr.di.əl ɪnˈfɑːrk.ʃən/',
      pos: 'phrase',
      category: 'Medical',
      vocabCategory: 'Medical',
      definitionAr: includeArabicTranslation ? 'تلف وموت غير عكوس في عضلة القلب بسبب نقص التروية.' : '',
      definitionEn: 'Irreversible injury and necrosis of cardiac muscle caused by prolonged ischemia.',
      exampleEn: 'Early reperfusion reduces myocardial damage after an acute infarction.',
      ...(includeTermSynonyms ? { relations: { synonyms: ['Heart attack'], broader: [], related: [] } } : {})
    };
    const jsonRecordExample = JSON.stringify({ terms: [record] }, null, 2);
    return [
      ...sharedHeader,
      '',
      termsOutputFormat === 'zip'
        ? 'OUTPUT FORMAT — ZIP ARCHIVE FOR UMEDT:'
        : 'OUTPUT FORMAT — JSON FILE FOR UMEDT:',
      termsOutputFormat === 'zip'
        ? '- Create a UTF-8 archive named umedt-terms.zip containing terms.json. If file creation is unavailable, return the exact valid JSON content.'
        : '- Return exactly one valid UTF-8 JSON object with a single terms array, ready to save as umedt-terms.json.',
      '- Do not include Markdown fences, preface, commentary, or trailing text.',
      '- Every term object must include term, translation, phonetic, pos, category, vocabCategory, definitionAr, definitionEn, and exampleEn. Use empty Arabic strings when Arabic is disabled.',
      '- Do not include IDs or hierarchy/linkage fields; UMEDT creates and manages identity and topic links during import.',
      '',
      ...sharedRules,
      '',
      'EXPECTED terms.json STRUCTURE:',
      jsonRecordExample
    ].join('\\n');
  }, [
    parsedTermCount,
    deferredTermDomain,
    termsOutputFormat,
    includeTermPhonetics,
    includeTermExamples,
    includeTermSynonyms,
    includeArabicTranslation
  ]);

  const mindMapPrompt = useMemo(() => {
    if (!mindMapTopic.trim()) return '';
    const parsedNodeCount = normalizeNumericDigits(mindMapNodeCount).replace(/[^\d]/g, '');
    return buildMindMapGenerationPrompt({
      topic: mindMapTopic.trim(),
      ...(parsedNodeCount && Number.isSafeInteger(Number(parsedNodeCount)) ? { nodeCount: Number(parsedNodeCount) } : {}),
      style: mindMapStyle,
      outputFormat: mindMapOutputFormat,
      includeArabicTranslation
    });
  }, [mindMapTopic, mindMapNodeCount, mindMapStyle, mindMapOutputFormat, includeArabicTranslation]);

  const activeQuestionTypes = useMemo(() => {
    const types: string[] = [];
    if (includeSingleChoice) types.push('single_choice');
    if (includeMultipleChoice) types.push('multiple_select');
    if (includeTrueFalse) types.push('true_false');
    if (types.length === 0) types.push('single_choice');
    return types;
  }, [includeSingleChoice, includeMultipleChoice, includeTrueFalse]);

  const questionsPrompt = useMemo(() => {
    if (!selectedBlock || !selectedSubject || !questionTopicId.trim() || !topicTitleEn.trim() || effectiveQuestionCount < 1) return '';
    const primaryType = activeQuestionTypes[0] || 'single_choice';
    const sampleDifficulty = questionsDifficulty === 'mixed' ? 'medium' : questionsDifficulty;
    const sampleOptions =
      primaryType === 'true_false'
        ? [
            { key: 'T', textEn: 'True' },
            { key: 'F', textEn: 'False' }
          ]
        : [
            { key: 'A', textEn: 'Option A' },
            { key: 'B', textEn: 'Option B' },
            { key: 'C', textEn: 'Option C' },
            { key: 'D', textEn: 'Option D' }
          ];
    const sampleCorrectKeys =
      primaryType === 'true_false'
        ? ['T']
        : primaryType === 'multiple_select'
          ? ['A', 'C']
          : ['A'];
    const question = {
      id: 'q-' + slugify(questionTopicId) + '-1',
      type: primaryType,
      blockId: selectedBlock.id,
      subjectId: selectedSubject.id,
      topicId: questionTopicId.trim(),
      difficulty: sampleDifficulty,
      questionEn: 'Clinical vignette and question?',
      options: sampleOptions,
      correctOptionKeys: sampleCorrectKeys,
      explanationEn: 'Explain why the correct option is correct and why each distractor is incorrect.',
      ...(includeArabicTranslation ? { explanationAr: 'Optional concise Arabic clinical takeaway explanation' } : {}),
      linkedTermIds: []
    };

    const outputContract =
      questionsOutputFormat === 'zip'
        ? '- Create a downloadable UTF-8 archive named umedt-questions-' + slugify(questionTopicId) + '.zip containing questions.json. If file creation is unavailable, output the exact raw JSON object.'
        : questionsOutputFormat === 'json'
        ? '- Return one valid UTF-8 JSON file/object ready to save as umedt-questions-' + slugify(questionTopicId) + '.json with a single "questions" array.'
        : '- Return exactly one raw, valid JSON object with a single "questions" array ready for direct paste. No Markdown fences, preface, commentary, or trailing text.';

    return [
      'You are a medical assessment specialist generating validated UMEDT question records.',
      '',
      'EXISTING LOCAL HIERARCHY — USE THESE IDS EXACTLY:',
      JSON.stringify(
        {
          block: { id: selectedBlock.id, code: selectedBlock.code, titleEn: selectedBlock.titleEn },
          subject: { id: selectedSubject.id, blockId: selectedSubject.blockId, code: selectedSubject.code, titleEn: selectedSubject.titleEn },
          existingTopic: { id: questionTopicId.trim(), titleEn: topicTitleEn.trim() }
        },
        null,
        2
      ),
      '',
      'QUESTION REQUEST:',
      '- Generate exactly ' + effectiveQuestionCount + ' original, clinically accurate assessment questions.',
      '- Topic focus: ' + topicTitleEn.trim() + '.',
      '- Allowed question types (EXACT UMEDT enum values): ' + activeQuestionTypes.join(', ') + '.',
      ...(includeMultipleChoice ? ['- For `multiple_select` items, include all valid matching option keys in `correctOptionKeys` (e.g., ["A", "C"]).'] : []),
      ...(includeTrueFalse ? ['- For `true_false` items, use options `[{"key":"T","textEn":"True"},{"key":"F","textEn":"False"}]` and set `correctOptionKeys` to `["T"]` or `["F"]`.'] : []),
      '- Difficulty distribution: ' + (questionsDifficulty === 'mixed' ? 'balanced mix of easy, medium, and hard' : 'all questions set to "' + questionsDifficulty + '" difficulty') + '.',
      includeClinicalVignettes
        ? '- Frame items as realistic clinical vignettes testing diagnosis, pathophysiology, and management.'
        : '- Focus on direct high-yield conceptual and factual recall.',
      '- Each question must have plausible options, valid correctOptionKeys, and a detailed English explanation addressing every distractor.',
      includeArabicTranslation
        ? '- English MUST be used for ALL question stems (`questionEn`), options (`options[].textEn`), and primary `explanationEn`. Add Arabic ONLY as a brief essential takeaway in `explanationAr` (omit `questionAr` and option `textAr`).'
        : '- English only. Omit `questionAr`, option `textAr`, and `explanationAr` fields.',
      '',
      'STRICT UMEDT QUESTION IMPORT CONTRACT:',
      outputContract,
      '- No Markdown fences, preface, commentary, or trailing text.',
      '- Use the exact blockId, subjectId, and existing topicId above. Never create or modify blocks, subjects, or topics.',
      '- Each question must use the supported fields and shape shown below: id, type, blockId, subjectId, topicId, difficulty, questionEn, options, correctOptionKeys, explanationEn, linkedTermIds; `explanationAr` is optional only when requested.',
      '- Every option must have a unique key and non-empty textEn. correctOptionKeys must contain valid existing option key(s).',
      '- Do not include dictionary terms or any unrelated record type.',
      '',
      'EXPECTED JSON SHAPE (illustrative; replace placeholders with complete questions):',
      JSON.stringify({ questions: [question] }, null, 2)
    ].join('\n');
  }, [
    selectedBlock,
    selectedSubject,
    questionTopicId,
    topicTitleEn,
    effectiveQuestionCount,
    activeQuestionTypes,
    questionsDifficulty,
    includeClinicalVignettes,
    questionsOutputFormat,
    includeArabicTranslation
  ]);

  const generatedPrompt =
    mode === 'topic'
      ? topicPrompt
      : mode === 'terms'
      ? termsPrompt
      : mode === 'mindmap'
      ? mindMapPrompt
      : questionsPrompt;
  const promptReady =
    mode === 'topic'
      ? hierarchyReady
      : mode === 'terms'
      ? termDomain.trim().length > 0 && parsedTermCount > 0
      : mode === 'mindmap'
      ? mindMapTopic.trim().length > 0
      : Boolean(
          selectedBlock &&
            selectedSubject &&
            questionTopicId.trim() &&
            topicTitleEn.trim() &&
            effectiveQuestionCount > 0
        );

  const copyPrompt = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(generatedPrompt);
      } else {
        const element = document.createElement('textarea');
        element.value = generatedPrompt;
        document.body.appendChild(element);
        element.select();
        document.execCommand('copy');
        document.body.removeChild(element);
      }
      setCopied(true);
      showToast?.('تم نسخ البرومبت', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast?.('تعذر نسخ البرومبت تلقائياً', 'error');
    }
  };

  const downloadPrompt = () => {
    const blob = new Blob([generatedPrompt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download =
      mode === 'topic'
        ? 'UMEDT_Topic_Prompt_' + topicOutputFormat.toUpperCase() + '_' + slugify(topicTitleEn) + '.txt'
        : mode === 'terms'
        ? 'UMEDT_Global_Terms_Prompt_' + termsOutputFormat.toUpperCase() + '.txt'
        : mode === 'mindmap'
        ? 'UMEDT_Mind_Map_Prompt_' + slugify(mindMapTopic) + '.txt'
        : 'UMEDT_Questions_Prompt_' + questionsOutputFormat.toUpperCase() + '_' + slugify(questionTopicId) + '.txt';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    showToast?.('تم تنزيل ملف البرومبت', 'success');
  };

  const hasTypedContent = Boolean(
    topicTitleEn.trim() ||
      topicTitleAr.trim() ||
      extraInstructions.trim() ||
      mindMapTopic.trim()
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onClick={() => {
        if (activeOptionsPopup) {
          setActiveOptionsPopup(null);
          return;
        }
        if (!hasTypedContent) onClose();
      }}
    >
      <section
        className="relative w-full max-w-3xl max-h-[92dvh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-extrabold text-slate-900 dark:text-white">مركز توليد محتوى UMEDT</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="p-3 sm:p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setMode('topic')}
              className={
                'rounded-xl px-3 py-3 text-sm font-extrabold flex items-center justify-center gap-2 ' +
                (mode === 'topic'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300')
              }
            >
              <BookOpen className="w-4 h-4" /> توليد موضوع
            </button>
            <button
              type="button"
              onClick={() => setMode('terms')}
              className={
                'rounded-xl px-3 py-3 text-sm font-extrabold flex items-center justify-center gap-2 ' +
                (mode === 'terms'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300')
              }
            >
              <Languages className="w-4 h-4" /> توليد مصطلحات
            </button>
            <button
              type="button"
              onClick={() => setMode('mindmap')}
              className={
                'rounded-xl px-3 py-3 text-sm font-extrabold flex items-center justify-center gap-2 ' +
                (mode === 'mindmap'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300')
              }
            >
              <Network className="w-4 h-4" /> خريطة ذهنية
            </button>
            <button
              type="button"
              onClick={() => setMode('questions')}
              className={
                'rounded-xl px-3 py-3 text-sm font-extrabold flex items-center justify-center gap-2 ' +
                (mode === 'questions'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300')
              }
            >
              <FileText className="w-4 h-4" /> أسئلة
            </button>
          </div>

          {mode === 'topic' ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-600" />
                  <h3 className="text-sm font-extrabold">الموقع التعليمي المحلي</h3>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold">البلوك</span>
                    <select
                      value={selectedBlockId}
                      onChange={(event) => {
                        setSelectedBlockId(event.target.value);
                        setSelectedSubjectId('');
                      }}
                      className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                    >
                      <option value="">اختر بلوكاً محفوظاً</option>
                      {blocks.map((block) => (
                        <option key={block.id} value={block.id}>
                          {block.code} — {block.titleAr || block.titleEn}
                          {block.titleEn && block.titleAr && block.titleEn !== block.titleAr
                            ? ` (${block.titleEn})`
                            : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold">المادة</span>
                    <select
                      value={selectedSubjectId}
                      onChange={(event) => setSelectedSubjectId(event.target.value)}
                      disabled={!selectedBlockId}
                      className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm disabled:opacity-50"
                    >
                      <option value="">اختر مادة تابعة للبلوك</option>
                      {availableSubjects.map((subject) => (
                        <option key={subject.id} value={subject.id}>
                          {subject.code} — {subject.titleAr || subject.titleEn}
                          {subject.titleEn && subject.titleAr && subject.titleEn !== subject.titleAr
                            ? ` (${subject.titleEn})`
                            : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {blocks.length === 0 ? (
                  <p className="text-xs text-amber-600">لا توجد بلوكات محلية. أنشئ البلوك والمادة أولاً.</p>
                ) : null}
                {selectedBlockId && availableSubjects.length === 0 ? (
                  <p className="text-xs text-amber-600">لا توجد مادة تابعة لهذا البلوك. أضف المادة محلياً أولاً.</p>
                ) : null}
                {selectedSubject ? (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    سيُستخدم المعرّفان المحليان: {selectedBlock?.id} / {selectedSubject.id}
                  </p>
                ) : null}
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
                <h3 className="text-sm font-extrabold">بيانات الموضوع وصيغة الإخراج</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold">عنوان الموضوع بالإنجليزية *</span>
                    <MobileSafeInput
                      value={topicTitleEn}
                      onValueChange={setTopicTitleEn}
                      placeholder="e.g. Acute Coronary Syndrome"
                      className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left focus:outline-none focus:border-emerald-500"
                      dir="ltr"
                    />
                  </label>
                  {includeArabicTranslation ? (
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold">عنوان الموضوع بالعربية (اختياري)</span>
                      <MobileSafeInput
                        value={topicTitleAr}
                        onValueChange={setTopicTitleAr}
                        placeholder="المتلازمة التاجية الحادة"
                        className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-right focus:outline-none focus:border-emerald-500"
                        dir="auto"
                      />
                    </label>
                  ) : null}
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold">المستوى العلمي</span>
                    <select
                      value={topicLevel}
                      onChange={(event) => setTopicLevel(event.target.value)}
                      className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                    >
                      <option>Basic medical student</option>
                      <option>Intermediate medical student</option>
                      <option>Advanced medical student</option>
                      <option>Clinical / Internship level</option>
                    </select>
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold">عمق الشرح</span>
                    <select
                      value={topicDepth}
                      onChange={(event) => setTopicDepth(event.target.value)}
                      className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                    >
                      <option>Concise</option>
                      <option>Comprehensive</option>
                      <option>Detailed</option>
                    </select>
                  </label>
                </div>

                {/* Topic Output Data Format Selector */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      صيغة بيانات الموضوع المطلوبة
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      نص مباشر أو ملف (.json / .zip)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      {
                        id: 'text' as TopicOutputFormat,
                        label: 'نص JSON (للصق المباشر)',
                        sub: 'لصق مباشر داخل التطبيق',
                        icon: FileText
                      },
                      {
                        id: 'json' as TopicOutputFormat,
                        label: 'ملف JSON (.json)',
                        sub: 'ملف موضوع منظم للرفع',
                        icon: FileJson
                      },
                      {
                        id: 'zip' as TopicOutputFormat,
                        label: 'ملف ZIP (.zip)',
                        sub: 'حزمة topics.json + الوسائط',
                        icon: FileArchive
                      }
                    ].map((opt) => {
                      const IconComp = opt.icon;
                      const active = topicOutputFormat === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTopicOutputFormat(opt.id)}
                          className={
                            'rounded-xl border p-2.5 text-right transition-all flex items-start gap-2.5 ' +
                            (active
                              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 shadow-xs'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-emerald-500/40')
                          }
                        >
                          <span
                            className={
                              'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ' +
                              (active
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300')
                            }
                          >
                            <IconComp className="w-4 h-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-extrabold">{opt.label}</span>
                            <span className="block text-[10px] opacity-80 mt-0.5 leading-snug">{opt.sub}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Popup Trigger for Topic Content & Media Options */}
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        محتوى الموضوع والوسائط المضمنة
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        صور، أصوات، رسوم SVG، روابط ومراجع، جداول، ملاحظات وأسئلة
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveOptionsPopup('topic')}
                      className="min-h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-2 shrink-0 shadow-xs"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                      خيارات المحتوى والوسائط ({activeTopicFeaturesList.length})
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeTopicFeaturesList.length > 0 ? (
                      activeTopicFeaturesList.map((tag) => (
                        <span
                          key={tag}
                          className="text-[11px] font-bold rounded-lg bg-white dark:bg-slate-900 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 px-2 py-0.5"
                        >
                          {tag}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-slate-500">نص أكاديمي فقط بدون عناصر إضافية</span>
                    )}
                  </div>
                </div>

                <label className="space-y-1 block">
                  <span className="text-xs font-bold">تعليمات إضافية (اختياري)</span>
                  <MobileSafeTextarea
                    rows={3}
                    value={extraInstructions}
                    onValueChange={setExtraInstructions}
                    placeholder="مثلاً: اتبع ترتيب المحاضرة المرفقة، وركّز على نقاط الامتحان..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm focus:outline-none focus:border-emerald-500"
                    dir="auto"
                  />
                </label>
              </div>
            </div>
          ) : mode === 'terms' ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-extrabold">قاموس المصطلحات العام</h3>
                <button
                  type="button"
                  onClick={() => setActiveOptionsPopup('terms')}
                  className="min-h-9 px-3 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs font-extrabold flex items-center gap-1.5"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  خيارات الحقول الإضافية
                </button>
              </div>
              <label className="space-y-1 block">
                <span className="text-xs font-bold">مجال المصطلحات</span>
                <MobileSafeInput
                  value={termDomain}
                  onValueChange={setTermDomain}
                  className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm focus:outline-none focus:border-emerald-500"
                  dir="auto"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs font-bold">عدد المصطلحات</span>
                <MobileSafeNumericInput
                  value={termCount}
                  onRawChange={setTermCount}
                  min={1}
                  placeholder="أدخل العدد المطلوب"
                  className="w-44 min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-left focus:outline-none focus:border-emerald-500"
                />
              </label>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    صيغة توليد المصطلحات المطلوبة
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    نصوص مباشرة أو ملف (.json / .zip)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'text' as TermsOutputFormat,
                      label: 'نصوص (للصق المباشر)',
                      sub: 'أسطر TERM || جاهزة للنسخ واللصق',
                      icon: FileText
                    },
                    {
                      id: 'json' as TermsOutputFormat,
                      label: 'ملف JSON (.json)',
                      sub: 'ملف بيانات منظم للاستيراد',
                      icon: FileJson
                    },
                    {
                      id: 'zip' as TermsOutputFormat,
                      label: 'ملف ZIP (.zip)',
                      sub: 'أرشيف مضغوط يحتوي terms.json',
                      icon: FileArchive
                    }
                  ].map((opt) => {
                    const IconComp = opt.icon;
                    const active = termsOutputFormat === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTermsOutputFormat(opt.id)}
                        className={
                          'rounded-xl border p-2.5 text-right transition-all flex items-start gap-2.5 ' +
                          (active
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 shadow-xs'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-emerald-500/40')
                        }
                      >
                        <span
                          className={
                            'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ' +
                            (active
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300')
                          }
                        >
                          <IconComp className="w-4 h-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-extrabold">{opt.label}</span>
                          <span className="block text-[10px] opacity-80 mt-0.5 leading-snug">{opt.sub}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : mode === 'mindmap' ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
              <h3 className="text-sm font-extrabold">إعداد الخريطة الذهنية</h3>
              <label className="space-y-1 block">
                <span className="text-xs font-bold">عنوان / موضوع الخريطة *</span>
                <MobileSafeInput
                  value={mindMapTopic}
                  onValueChange={setMindMapTopic}
                  placeholder="e.g. Cardiovascular Pathology"
                  className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left"
                  dir="ltr"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">عدد العقد (اختياري)</span>
                  <MobileSafeNumericInput
                    value={mindMapNodeCount}
                    onRawChange={setMindMapNodeCount}
                    min={3}
                    max={80}
                    placeholder="تلقائي"
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">نمط الخريطة</span>
                  <select
                    value={mindMapStyle}
                    onChange={(event) => setMindMapStyle(event.target.value as MindMapStyle)}
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                  >
                    <option value="hierarchical">هرمي</option>
                    <option value="radial">شعاعي</option>
                    <option value="medical_flow">مسار سريري</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">صيغة الإخراج</span>
                  <select
                    value={mindMapOutputFormat}
                    onChange={(event) => setMindMapOutputFormat(event.target.value as 'text' | 'file')}
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                  >
                    <option value="text">نص JSON</option>
                    <option value="file">ملف JSON</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold self-end min-h-11">
                  <input
                    type="checkbox"
                    checked={includeArabicTranslation}
                    onChange={(event) => setIncludeArabicTranslation(event.target.checked)}
                  />
                  تضمين عناوين فرعية عربية للعقد
                </label>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-extrabold">توليد أسئلة لموضوع محفوظ</h3>
                <button
                  type="button"
                  onClick={() => setActiveOptionsPopup('questions')}
                  className="min-h-9 px-3 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs font-extrabold flex items-center gap-1.5"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  خيارات الصعوبة والأنواع
                </button>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">البلوك الموجود *</span>
                  <select
                    value={selectedBlockId}
                    onChange={(event) => {
                      setSelectedBlockId(event.target.value);
                      setSelectedSubjectId('');
                    }}
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                  >
                    <option value="">اختر بلوكاً محفوظاً</option>
                    {blocks.map((block) => (
                      <option key={block.id} value={block.id}>
                        {block.code} — {block.titleAr || block.titleEn}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">المادة الموجودة *</span>
                  <select
                    value={selectedSubjectId}
                    onChange={(event) => setSelectedSubjectId(event.target.value)}
                    disabled={!selectedBlockId}
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm disabled:opacity-50"
                  >
                    <option value="">اختر مادة تابعة للبلوك</option>
                    {availableSubjects.map((subject) => (
                      <option key={subject.id} value={subject.id}>
                        {subject.code} — {subject.titleAr || subject.titleEn}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {availableTopicsForSubject.length > 0 ? (
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">اختر من المواضيع المحفوظة (يملأ المعرّف والعنوان تلقائياً)</span>
                  <select
                    value={availableTopicsForSubject.some((tp) => tp.id === questionTopicId) ? questionTopicId : ''}
                    onChange={(event) => {
                      const picked = availableTopicsForSubject.find((tp) => tp.id === event.target.value);
                      if (picked) {
                        setQuestionTopicId(picked.id);
                        setTopicTitleEn(picked.titleEn || picked.titleAr || '');
                      }
                    }}
                    className="w-full min-h-11 rounded-xl border border-emerald-500/40 bg-emerald-500/5 dark:bg-slate-950 px-3 text-sm"
                  >
                    <option value="">— اختر موضوعاً محفوظاً —</option>
                    {availableTopicsForSubject.map((tp) => (
                      <option key={tp.id} value={tp.id}>
                        {tp.titleEn} ({tp.id})
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">معرّف الموضوع الموجود (topicId) *</span>
                  <MobileSafeInput
                    value={questionTopicId}
                    onValueChange={setQuestionTopicId}
                    placeholder="Paste or pick existing topic ID"
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left"
                    dir="ltr"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">عنوان الموضوع لنطاق الأسئلة *</span>
                  <MobileSafeInput
                    value={topicTitleEn}
                    onValueChange={setTopicTitleEn}
                    placeholder="e.g. Acute Coronary Syndrome"
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left"
                    dir="ltr"
                  />
                </label>
              </div>

              <div className="space-y-2 pt-1">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  صيغة بيانات الأسئلة المطلوبة
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'text' as QuestionsOutputFormat, label: 'نص JSON (للصق)', icon: FileText },
                    { id: 'json' as QuestionsOutputFormat, label: 'ملف JSON (.json)', icon: FileJson },
                    { id: 'zip' as QuestionsOutputFormat, label: 'ملف ZIP (.zip)', icon: FileArchive }
                  ].map((opt) => {
                    const IconComp = opt.icon;
                    const active = questionsOutputFormat === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setQuestionsOutputFormat(opt.id)}
                        className={
                          'rounded-xl border p-2.5 text-right transition-all flex items-center gap-2 ' +
                          (active
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-700 dark:text-slate-300')
                        }
                      >
                        <IconComp className="w-4 h-4 shrink-0" />
                        <span className="text-xs font-extrabold">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">عدد الأسئلة (1–100)</span>
                  <MobileSafeNumericInput
                    value={questionCountText}
                    onRawChange={setQuestionCountText}
                    min={1}
                    max={100}
                    placeholder="10"
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                  />
                </label>
                <div className="flex items-end">
                  <div className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold flex items-center justify-between bg-slate-50 dark:bg-slate-950">
                    <span>المستوى:</span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {questionsDifficulty === 'mixed'
                        ? 'متدرج'
                        : questionsDifficulty === 'easy'
                        ? 'سهل'
                        : questionsDifficulty === 'medium'
                        ? 'متوسط'
                        : 'صعب'}
                    </span>
                  </div>
                </div>
              </div>
              {selectedBlock && selectedSubject ? (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                  سيتم استخدام المعرّفين: {selectedBlock.id} / {selectedSubject.id}
                </p>
              ) : null}
            </div>
          )}

          <section className="rounded-2xl bg-slate-950 text-slate-100 p-3 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="text-sm font-extrabold">
                  {mode === 'topic'
                    ? 'البرومبت النهائي للموضوع'
                    : mode === 'terms'
                    ? 'البرومبت النهائي للمصطلحات'
                    : mode === 'mindmap'
                    ? 'البرومبت الرسمي للخريطة الذهنية'
                    : 'البرومبت النهائي للأسئلة'}
                </div>
                <p className="text-[11px] text-slate-400">
                  جاهز للنسخ إلى ChatGPT أو Gemini أو أي نموذج آخر
                </p>
              </div>
              <span className="text-[10px] rounded-full bg-emerald-500/15 text-emerald-300 px-2.5 py-1">
                {mode === 'topic'
                  ? `TOPIC ${topicOutputFormat.toUpperCase()}`
                  : mode === 'terms'
                  ? termsOutputFormat === 'text'
                    ? 'TERMS TEXT'
                    : termsOutputFormat === 'zip'
                    ? 'TERMS ZIP'
                    : 'GLOBAL TERMS JSON'
                  : mode === 'mindmap'
                  ? 'OFFICIAL MIND MAP JSON'
                  : `QUESTIONS ${questionsOutputFormat.toUpperCase()}`}
              </span>
            </div>
            <pre
              dir={promptReady ? 'ltr' : 'rtl'}
              className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-900 p-3 text-[11px] leading-relaxed text-emerald-100"
            >
              {promptReady
                ? generatedPrompt
                : mode === 'topic'
                ? 'أكمل اختيار البلوك والمادة وعنوان الموضوع لعرض البرومبت النهائي.'
                : mode === 'terms'
                ? 'أدخل مجال المصطلحات وعدد المصطلحات المطلوب لعرض البرومبت النهائي.'
                : mode === 'mindmap'
                ? 'أدخل عنوان الخريطة لعرض البرومبت الرسمي.'
                : 'اختر البلوك والمادة، ثم اختر أو أدخل topicId وعنوان الموضوع وعدد الأسئلة.'}
            </pre>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!promptReady}
                onClick={() => void copyPrompt()}
                className="min-h-10 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white disabled:opacity-40 flex items-center gap-2"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'تم النسخ' : 'نسخ البرومبت'}
              </button>
              <button
                type="button"
                disabled={!promptReady}
                onClick={downloadPrompt}
                className="min-h-10 rounded-xl bg-slate-800 px-4 text-xs font-extrabold text-white disabled:opacity-40 flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                تنزيل TXT
              </button>
            </div>
          </section>

          {mode !== 'mindmap' && (onOpenPasteModal || onOpenUploadModal) && (
            <div className="rounded-xl bg-sky-500/5 border border-sky-500/20 p-2.5 flex flex-wrap items-center justify-end gap-2">
              <div className="flex gap-2">
                {onOpenPasteModal ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPasteModal(mode === 'terms' ? 'terms' : 'topics');
                    }}
                    className="min-h-9 px-3 rounded-lg bg-sky-600 text-white text-xs font-bold"
                  >
                    لصق النص
                  </button>
                ) : null}
              {onOpenUploadModal ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenUploadModal(mode === 'terms' ? 'terms' : 'topics');
                  }}
                  className="min-h-9 px-3 rounded-lg bg-slate-800 text-white text-xs font-bold flex items-center gap-1"
                >
                  <Upload className="w-3.5 h-3.5" />
                  رفع ملف (.json / .zip)
                </button>
              ) : null}
              </div>
            </div>
          )}
        </div>

        {/* Popup Sheet / Modal for Rich Content & Media Options */}
        {activeOptionsPopup ? (
          <div
            className="absolute inset-0 z-20 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4"
            onClick={() => setActiveOptionsPopup(null)}
          >
            <div
              className="w-full max-w-lg max-h-[82dvh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-emerald-600" />
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {activeOptionsPopup === 'topic'
                      ? 'خيارات محتوى الموضوع والوسائط'
                      : activeOptionsPopup === 'terms'
                      ? 'خيارات حقول المصطلحات'
                      : 'خيارات صعوبة وأنواع الأسئلة'}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveOptionsPopup(null)}
                  aria-label="إغلاق القائمة"
                  className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 overflow-y-auto space-y-3">
                {activeOptionsPopup === 'topic' ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[
                        { label: 'صور توضيحية (image)', value: includeImages, set: setIncludeImages, icon: ImageIcon },
                        { label: 'مقاطع صوتية (audio)', value: includeAudio, set: setIncludeAudio, icon: Volume2 },
                        { label: 'رسوم ومخططات SVG', value: includeDiagrams, set: setIncludeDiagrams, icon: GitBranch },
                        { label: 'روابط ومراجع خارجية', value: includeLinks, set: setIncludeLinks, icon: Link2 },
                        { label: 'جداول مقارنة', value: includeTables, set: setIncludeTables, icon: Table2 },
                        { label: 'ملاحظات سريرية', value: includeClinicalNotes, set: setIncludeClinicalNotes, icon: Stethoscope },
                        { label: 'أسئلة MCQ تقييمية', value: includeQuestions, set: setIncludeQuestions, icon: HelpCircle }
                      ].map((item) => {
                        const IconComp = item.icon;
                        return (
                          <label
                            key={item.label}
                            className={
                              'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs font-bold cursor-pointer transition-colors ' +
                              (item.value
                                ? 'border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300')
                            }
                          >
                            <input
                              type="checkbox"
                              checked={item.value}
                              onChange={(event) => item.set(event.target.checked)}
                            />
                            <IconComp className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            <span>{item.label}</span>
                          </label>
                        );
                      })}
                    </div>

                    {includeQuestions ? (
                      <div className="flex flex-wrap items-center gap-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 p-3">
                        <label className="flex items-center gap-2 text-xs font-bold">
                          <span>عدد الأسئلة (1 - 100)</span>
                          <MobileSafeNumericInput
                            value={questionCountText}
                            onRawChange={setQuestionCountText}
                            min={1}
                            max={100}
                            fallbackOnBlur={10}
                            placeholder="10"
                            className="w-20 min-h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-sm font-mono font-bold text-center focus:outline-none focus:border-emerald-500"
                          />
                        </label>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {[5, 10, 20, 30].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setQuestionCountText(String(preset))}
                              className={`min-h-8 px-2.5 rounded-lg text-[11px] font-extrabold font-mono border transition-colors ${
                                effectiveQuestionCount === preset
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        {questionCountText.trim() !== '' && parsedQuestionCount === 0 ? (
                          <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                            الحد المسموح من 1 إلى 100 سؤال
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <label className="flex min-h-11 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold dark:border-slate-700 dark:bg-slate-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeArabicTranslation}
                        onChange={(event) => setIncludeArabicTranslation(event.target.checked)}
                      />
                      إضافة شرح عربي مختصر للضرورة فقط (تبقى المصطلحات والأسئلة بالإنجليزية)
                    </label>
                  </>
                ) : activeOptionsPopup === 'terms' ? (
                  <div className="space-y-2">
                    {[
                      { label: 'النطق الصوتي (IPA)', value: includeTermPhonetics, set: setIncludeTermPhonetics },
                      { label: 'أمثلة سريرية / جمل تطبيقية', value: includeTermExamples, set: setIncludeTermExamples },
                      { label: 'مترادفات طبية (Synonyms)', value: includeTermSynonyms, set: setIncludeTermSynonyms },
                      { label: 'شرح عربي مختصر للضرورة فقط (دون ترجمة الأمثلة)', value: includeArabicTranslation, set: setIncludeArabicTranslation }
                    ].map((opt) => (
                      <label
                        key={opt.label}
                        className="flex min-h-11 items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-bold cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={opt.value}
                          onChange={(event) => opt.set(event.target.checked)}
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold">مستوى الصعوبة</span>
                      <select
                        value={questionsDifficulty}
                        onChange={(event) =>
                          setQuestionsDifficulty(event.target.value as QuestionsDifficultyMode)
                        }
                        className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                      >
                        <option value="mixed">متدرج (سهل + متوسط + صعب)</option>
                        <option value="easy">سهل (Easy)</option>
                        <option value="medium">متوسط (Medium)</option>
                        <option value="hard">صعب / امتحاني (Hard)</option>
                      </select>
                    </label>
                    <div className="space-y-2">
                      <span className="text-xs font-bold block">أنواع الأسئلة</span>
                      {[
                        { label: 'اختيار واحد صحيح (Single Choice)', value: includeSingleChoice, set: setIncludeSingleChoice },
                        { label: 'اختيارات متعددة (Multiple Select)', value: includeMultipleChoice, set: setIncludeMultipleChoice },
                        { label: 'صح أو خطأ (True / False)', value: includeTrueFalse, set: setIncludeTrueFalse },
                        { label: 'صياغة حالات سريرية (Clinical Vignettes)', value: includeClinicalVignettes, set: setIncludeClinicalVignettes },
                        { label: 'شرح عربي مختصر للإجابة الصحيحة فقط', value: includeArabicTranslation, set: setIncludeArabicTranslation }
                      ].map((opt) => (
                        <label
                          key={opt.label}
                          className="flex min-h-10 items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-bold cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={opt.value}
                            onChange={(event) => opt.set(event.target.checked)}
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveOptionsPopup(null)}
                  className="min-h-10 px-5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold"
                >
                  تطبيق وإغلاق
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
};
