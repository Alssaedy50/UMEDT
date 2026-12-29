import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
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
  questionScope?: 'all' | 'theoretical' | 'practical_slides';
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
  questionScope = 'all',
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
        includeImages: true,
        includeAudio: false,
        includeDiagrams: false,
        includeLinks: false,
        includeTables: true,
        includeClinicalNotes: true,
        includeQuestions: true,
        questionCountText: '10',
        extraInstructions: '',
        termDomain: 'Clinical Medicine & Pathophysiology',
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
        includeMatching: false,
        includeFillBlank: false,
        includeShortAnswer: false,
        includeSlideSpotters: false,
        slideSpotterStyle: 'spotter' as 'spotter' | 'mcq' | 'mixed',
        slideQuestionFocus: 'both' as 'both' | 'identify' | 'conceptual',
        questionLanguageMode: 'en_ar_exp' as 'en_only' | 'en_ar_exp' | 'bilingual',
        questionSourceMode: 'general' as 'general' | 'attached_only',
        useStandaloneBank: false,
        standaloneBankName: '',
        extraQuestionNotes: '',
        includeClinicalVignettes: true
      }),
    []
  );

  const [mode, setMode] = useState<GeneratorMode>(initialMode || initialGuideDraft.mode);
  useEffect(() => {
    if (!isOpen) return;
    if (initialMode) {
      setMode(initialMode);
    }
    if (questionScope === 'theoretical') {
      setIncludeSlideSpotters(false);
    } else if (questionScope === 'practical_slides') {
      setIncludeSlideSpotters(true);
      setIncludeSingleChoice(false);
      setIncludeMultipleChoice(false);
      setIncludeTrueFalse(false);
      setIncludeMatching(false);
      setIncludeFillBlank(false);
      setIncludeShortAnswer(false);
    }
  }, [isOpen, initialMode, questionScope]);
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
  const [includeTermPhonetics] = useState(
    initialGuideDraft.includeTermPhonetics !== false
  );
  const [includeTermExamples] = useState(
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
  const [includeMatching, setIncludeMatching] = useState(
    Boolean(initialGuideDraft.includeMatching)
  );
  const [includeFillBlank, setIncludeFillBlank] = useState(
    Boolean(initialGuideDraft.includeFillBlank)
  );
  const [includeShortAnswer, setIncludeShortAnswer] = useState(
    Boolean(initialGuideDraft.includeShortAnswer)
  );
  const [includeSlideSpotters, setIncludeSlideSpotters] = useState(
    Boolean(initialGuideDraft.includeSlideSpotters)
  );
  const [slideSpotterStyle, setSlideSpotterStyle] = useState<'spotter' | 'mcq' | 'mixed'>(
    (initialGuideDraft.slideSpotterStyle as 'spotter' | 'mcq' | 'mixed') || 'spotter'
  );
  const [slideQuestionFocus, setSlideQuestionFocus] = useState<'both' | 'identify' | 'conceptual'>(
    (initialGuideDraft.slideQuestionFocus as 'both' | 'identify' | 'conceptual') || 'both'
  );
  const [questionLanguageMode, setQuestionLanguageMode] = useState<'en_only' | 'en_ar_exp' | 'bilingual'>(
    (initialGuideDraft.questionLanguageMode as 'en_only' | 'en_ar_exp' | 'bilingual') ||
      (initialGuideDraft.includeArabicTranslation ? 'en_ar_exp' : 'en_only')
  );
  const [questionSourceMode, setQuestionSourceMode] = useState<'general' | 'attached_only'>(
    (initialGuideDraft.questionSourceMode as 'general' | 'attached_only') || 'general'
  );
  const [useStandaloneBank, setUseStandaloneBank] = useState(
    Boolean(initialGuideDraft.useStandaloneBank)
  );
  const [standaloneBankName, setStandaloneBankName] = useState<string>(
    typeof initialGuideDraft.standaloneBankName === 'string' ? initialGuideDraft.standaloneBankName : ''
  );

  const applyExamPreset = useCallback((preset: 'clinical_sba' | 'practical_ospe' | 'full_university') => {
    if (preset === 'clinical_sba') {
      setIncludeSingleChoice(true);
      setIncludeMultipleChoice(true);
      setIncludeTrueFalse(false);
      setIncludeMatching(false);
      setIncludeFillBlank(false);
      setIncludeShortAnswer(false);
      setIncludeSlideSpotters(false);
      setIncludeClinicalVignettes(true);
    } else if (preset === 'practical_ospe') {
      setIncludeSingleChoice(false);
      setIncludeMultipleChoice(false);
      setIncludeTrueFalse(false);
      setIncludeMatching(false);
      setIncludeFillBlank(false);
      setIncludeShortAnswer(true);
      setIncludeSlideSpotters(true);
      setSlideSpotterStyle('mixed');
      setSlideQuestionFocus('both');
      setIncludeClinicalVignettes(false);
    } else {
      setIncludeSingleChoice(true);
      setIncludeMultipleChoice(true);
      setIncludeTrueFalse(true);
      setIncludeMatching(true);
      setIncludeFillBlank(true);
      setIncludeShortAnswer(true);
      setIncludeSlideSpotters(true);
      setSlideSpotterStyle('mixed');
      setSlideQuestionFocus('both');
      setIncludeClinicalVignettes(true);
    }
  }, []);
  const [extraQuestionNotes, setExtraQuestionNotes] = useState<string>(
    typeof initialGuideDraft.extraQuestionNotes === 'string' ? initialGuideDraft.extraQuestionNotes : ''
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
      includeMatching,
      includeFillBlank,
      includeShortAnswer,
      includeSlideSpotters,
      slideSpotterStyle,
      slideQuestionFocus,
      questionLanguageMode,
      questionSourceMode,
      useStandaloneBank,
      standaloneBankName,
    extraQuestionNotes,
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
    includeMatching,
    includeFillBlank,
    includeShortAnswer,
    includeSlideSpotters,
    slideSpotterStyle,
    slideQuestionFocus,
    questionLanguageMode,
    questionSourceMode,
    useStandaloneBank,
    standaloneBankName,
    extraQuestionNotes,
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
    if (includeImages) list.push('Images');
    if (includeAudio) list.push('Audio');
    if (includeDiagrams) list.push('SVG Diagrams');
    if (includeLinks) list.push('Links & References');
    if (includeTables) list.push('Tables');
    if (includeClinicalNotes) list.push('Clinical Notes');
    if (includeQuestions) list.push(`Questions (${effectiveQuestionCount || 10})`);
    list.push('Bilingual Core Content');
    if (includeArabicTranslation) list.push('Arabic Question Explanations');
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

  const activeQuestionTypes = useMemo(() => {
    const types: string[] = [];
    if (includeSingleChoice) types.push('single_choice');
    if (includeMultipleChoice) types.push('multiple_select');
    if (includeTrueFalse) types.push('true_false');
    if (includeMatching) types.push('matching');
    if (includeFillBlank) types.push('fill_blank');
    if (includeShortAnswer) types.push('short_answer');
    if (includeSlideSpotters) types.push('image_based');
    if (types.length === 0) types.push('single_choice');
    return types;
  }, [
    includeSingleChoice,
    includeMultipleChoice,
    includeTrueFalse,
    includeMatching,
    includeFillBlank,
    includeShortAnswer,
    includeSlideSpotters
  ]);

  const buildQuestionTypeRules = useCallback((): string[] => {
    const rules: string[] = [];
    if (includeMultipleChoice) {
      rules.push(
        '- For `multiple_select` items, include all valid matching option keys in `correctOptionKeys` (e.g., ["A", "C"]).'
      );
    }
    if (includeTrueFalse) {
      rules.push(
        '- For `true_false` items, use options `[{"key":"T","textEn":"True"},{"key":"F","textEn":"False"}]` and set `correctOptionKeys` to `["T"]` or `["F"]`.'
      );
    }
    if (includeMatching) {
      rules.push(
        '- For `matching` (EMQ / Column Matching) items, set `options: []`, `correctOptionKeys: []`, and populate `matchingPairs` with 3 to 6 accurate pairs: `[{"id":"p1","leftEn":"Prompt / Finding","rightEn":"Matched Diagnosis / Structure"}]`.'
      );
    }
    if (includeFillBlank) {
      rules.push(
        '- For `fill_blank` items, include `_____` in `questionEn`, set `options: []`, `correctOptionKeys: []`, and list all valid exact answers and synonyms in `acceptableAnswers`.'
      );
    }
    if (includeShortAnswer) {
      rules.push(
        '- For `short_answer` items (written / guess-and-reveal recall), set `options: []`, `correctOptionKeys: []`, and populate `acceptableAnswers` with the concise target answer plus accepted synonyms (e.g., ["Myocardial infarction", "MI"]).'
      );
    }
    if (includeSlideSpotters) {
      const styleInstruction =
        slideSpotterStyle === 'mcq'
          ? 'Include 4 plausible `options` (A-D) and `correctOptionKeys` for each slide question.'
          : slideSpotterStyle === 'mixed'
            ? 'Mix Practical Spotter items (`options: []`, `correctOptionKeys: []`, with `acceptableAnswers` for written or guess-and-reveal self-grading) and Slide MCQ items (with `options` and `correctOptionKeys`).'
            : 'Format each slide as a Practical Spotter: set `options: []`, `correctOptionKeys: []`, and put the exact target diagnosis/structure + accepted synonyms in `acceptableAnswers` so UMEDT runs it in Write OR Guess-and-Reveal mode.';
      const focusInstruction =
        slideQuestionFocus === 'identify'
          ? 'ALL `image_based` questions MUST be direct identification spotters (`"slideQuestionKind": "identify"`): specify exact target mask IDs in `"targetMaskIds": ["m1", "m2"]` (matching mask order `#1`, `#2`, etc.) and mark those masks with `"isTarget": true`.'
          : slideQuestionFocus === 'conceptual'
            ? 'ALL `image_based` questions MUST be applied/conceptual slide questions (`"slideQuestionKind": "conceptual"`) testing function, pathology, clinical correlation, or underlying anatomy shown on the specimen.'
            : 'Include a clear mix of BOTH direct identification spotters (`"slideQuestionKind": "identify"` with `"targetMaskIds": ["m1", "m2"]` and `"isTarget": true` on target masks) AND applied/conceptual slide questions (`"slideQuestionKind": "conceptual"`). ALWAYS set `"slideQuestionKind"` explicitly on every `image_based` item.';
      rules.push(
        '- For `image_based` Practical Slides / Spotters: attach a SINGLE HIGH-RESOLUTION, crisp, uncropped, original-aspect-ratio medical image (minimum 1200px+ on the longer edge when available; never blurry thumbnails and DO NOT permanently paint black rectangles onto the image pixels) via a verified image URL or bundled full-resolution ZIP path (e.g., `"imageUrl": "images/slide-01.jpg"` preserved at original dimensions). To hide arrow text labels interactively with <5% error, include `"occlusionMasks": [{ "id": "m1", "box_2d": [240, 120, 300, 310], "label": "Structure Name", "labelAr": "الاسم بالعربي", "angle": 0, "isTarget": true }]` using Gemini native 0-1000 `[ymin, xmin, ymax, xmax]` coordinates (or 0-100 `x,y,w,h` percentages) tightly hugging ONLY the printed text ink with minimal margin while NEVER covering arrow tips or extra tissue. NEVER merge two separate labels into one wide box or place masks on blank tissue. CRITICAL ALIGNMENT RULE: Cover EVERY single printed label on the slide from first letter to last letter (never leave partial words like "Br...ery" or "Artery" exposed), and ensure every mask number mentioned in the question/answer (e.g. #3, #4) matches the EXACT 1-based index in occlusionMasks AND is listed in both `targetMaskIds` and `isTarget: true`. ' +
          focusInstruction +
          ' CRITICAL NAMING RULE FOR TARGET MASKS: Refer to masked labels strictly by their numeric mask index (`#1`, `#2`, etc.) — NEVER label masks as "A" or "B" inside MCQ options (A-D) to avoid A/B collision! Example option text: `"#1: Mitral valve; #2: Pulmonary veins"`. ' +
          styleInstruction
      );
    }
    if (questionSourceMode === 'attached_only') {
      rules.push(
        '- STRICT SOURCE-GROUNDED MODE (MANDATORY): Base ALL questions, options, answers, and explanations EXCLUSIVELY on the attached file(s), lecture PDF, notes, or slide images provided by the user. Do NOT invent facts or questions outside the supplied material.'
      );
    }
    if (extraQuestionNotes.trim()) {
      rules.push(
        '- Additional User Instructions for Questions (MANDATORY): ' +
          extraQuestionNotes.trim()
      );
    }
    return rules;
  }, [
    includeMultipleChoice,
    includeTrueFalse,
    includeMatching,
    includeFillBlank,
    includeShortAnswer,
    includeSlideSpotters,
    slideSpotterStyle,
    slideQuestionFocus,
    questionSourceMode,
    extraQuestionNotes
  ]);

  const topicPrompt = useMemo(() => {
    if (!selectedBlock || !selectedSubject) return '';
    const requestedFeatures = [
      'Use clear, precise academic English as the PRIMARY language throughout ALL headings, explanations, mechanisms, clinical correlations, tables, questions, and answer options.',
      'Bilingual core content is mandatory: provide titleAr, headingAr for every section, and concise textAr alongside every core paragraph and clinical_note. English remains primary; keep tables, diagrams, question stems, and options in English.',
      'Organize the article into logical sections with concise headings and coherent progression.',
      'Include learning objectives, key concepts, mechanisms, clinical correlations, and a concise high-yield summary.',
      includeTables ? 'Include clinically useful English comparison tables with explicit `tableHeaders` and complete `tableRows`.' : '',
      includeImages
        ? 'Include high-resolution real medical, anatomical, histological, radiological, or clinical images using block type "image" (with descriptive English `titleEn` and `captionEn`). Source images from EITHER: (1) real, verified high-resolution direct image URLs from trusted sources (such as Wikimedia Commons, OpenStax, Radiopaedia, or NIH/NCBI) placed in `mediaUrl`, OR (2) high-resolution image files (.png, .jpg, .webp) uploaded by the user or generated by the AI and bundled inside the ZIP archive under `images/` (referenced as `"mediaUrl": "images/figure-1.png"`). Do NOT substitute inline SVG drawings when real high-resolution images are requested.'
        : '',
      includeDiagrams
        ? 'If requested, include clean inline SVG flowcharts only where a real image is not suitable, using block type "diagram" with self-contained `diagramSvg`.'
        : 'Do NOT generate inline SVG (`diagramSvg`) or "diagram" blocks; use real high-resolution images (`type: "image"`) instead.',
      includeAudio ? 'Include structured "audio" content blocks for high-yield audio summaries or auscultation explanations using ONLY real verified/user-supplied audio URLs in `mediaUrl`, plus English `titleEn` and `captionEn`.' : '',
      includeLinks ? 'Include a topic-level "links" array and/or "book_reference" / "exam_link" / "video_link" blocks containing only real, verified academic guidelines, textbooks, or user-provided URLs in `externalUrl` (never fabricate broken links).' : '',
      includeClinicalNotes ? 'Include clinical pearls, red flags, common exam traps, and practical notes in `clinical_note` blocks (primary note in English `text`).' : '',
      includeQuestions && effectiveQuestionCount > 0
        ? (includeArabicTranslation
            ? 'Add ' +
              effectiveQuestionCount +
              ' validated assessment questions using these exact UMEDT types: ' +
              activeQuestionTypes.map((qt) => '`' + qt + '`').join(', ') +
              '. Keep `questionEn`, `options[].textEn`, and `explanationEn` in English, and add ONLY concise `explanationAr` for essential clinical clarification.'
            : 'Add ' +
              effectiveQuestionCount +
              ' validated assessment questions using these exact UMEDT types: ' +
              activeQuestionTypes.map((qt) => '`' + qt + '`').join(', ') +
              '. Use English only; omit all Arabic question, option, and explanation fields.') +
          (buildQuestionTypeRules().length > 0 ? '\n' + buildQuestionTypeRules().join('\n') : '')
        : ''
    ].filter(Boolean);

    const sampleContentBlocks: Array<Record<string, unknown>> = [
      {
        id: 'cb-1',
        type: 'paragraph',
        order: 1,
        text: 'English explanation',
        textAr: 'شرح عربي موجز يوضح الفكرة الأساسية دون ترجمة حرفية مطوّلة.'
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
        textAr: 'خلاصة سريرية عربية موجزة توضح أهمية المعلومة.'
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
        titleEn: 'High-Resolution Clinical / Anatomical Image',
        mediaUrl:
          topicOutputFormat === 'zip'
            ? 'images/figure-1.png'
            : 'https://upload.wikimedia.org/wikipedia/commons/example-high-res-figure.jpg',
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
      titleAr: deferredTopicTitleAr.trim() || 'عنوان الموضوع باللغة العربية',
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
          headingAr: 'عنوان القسم باللغة العربية',
          contentBlocks: sampleContentBlocks
        }
      ]
    };

    const sampleTopicQuestions: Array<Record<string, unknown>> = [];
    if (includeQuestions) {
      const hasChoiceType = includeSingleChoice || includeMultipleChoice || includeTrueFalse;
      if (hasChoiceType || (!includeShortAnswer && !includeSlideSpotters)) {
        const choiceType = includeSingleChoice
          ? 'single_choice'
          : includeMultipleChoice
            ? 'multiple_select'
            : 'true_false';
        sampleTopicQuestions.push({
          id: 'q-' + slugify(topicId) + '-1',
          type: choiceType,
          blockId: selectedBlock.id,
          subjectId: selectedSubject.id,
          topicId,
          difficulty: 'medium',
          questionEn: 'Clinical vignette and question?',
          options:
            choiceType === 'true_false'
              ? [
                  { key: 'T', textEn: 'True' },
                  { key: 'F', textEn: 'False' }
                ]
              : [
                  { key: 'A', textEn: 'Option A' },
                  { key: 'B', textEn: 'Option B' }
                ],
          correctOptionKeys: choiceType === 'true_false' ? ['T'] : ['A'],
          explanationEn: 'Why the correct answer is right and distractors are wrong.',
          ...(includeArabicTranslation ? { explanationAr: 'Optional concise Arabic summary of the clinical takeaway' } : {}),
          linkedTermIds: []
        });
      }
      if (includeShortAnswer) {
        sampleTopicQuestions.push({
          id: 'q-' + slugify(topicId) + '-' + (sampleTopicQuestions.length + 1),
          type: 'short_answer',
          blockId: selectedBlock.id,
          subjectId: selectedSubject.id,
          topicId,
          difficulty: 'medium',
          questionEn: 'Name the hallmark histological finding shown in this condition.',
          options: [],
          correctOptionKeys: [],
          acceptableAnswers: ['Primary target answer', 'Accepted synonym'],
          explanationEn: 'Concise explanation of the target answer and diagnostic significance.',
          ...(includeArabicTranslation ? { explanationAr: 'شرح عربي موجز للإجابة' } : {}),
          linkedTermIds: []
        });
      }
      if (includeSlideSpotters) {
        sampleTopicQuestions.push({
          id: 'q-' + slugify(topicId) + '-' + (sampleTopicQuestions.length + 1),
          type: 'image_based',
          blockId: selectedBlock.id,
          subjectId: selectedSubject.id,
          topicId,
          difficulty: 'medium',
          imageUrl: topicOutputFormat === 'zip' ? 'images/slide-01.jpg' : 'https://verified-medical-image-url.jpg',
          imageCaption: 'H&E stain / clinical slide showing key diagnostic feature',
          questionEn: 'Identify the pathology / structure highlighted in this slide.',
          ...(slideSpotterStyle === 'mcq'
            ? {
                options: [
                  { key: 'A', textEn: 'Option A' },
                  { key: 'B', textEn: 'Option B' },
                  { key: 'C', textEn: 'Option C' },
                  { key: 'D', textEn: 'Option D' }
                ],
                correctOptionKeys: ['A']
              }
            : {
                options: [],
                correctOptionKeys: [],
                acceptableAnswers: ['Primary slide diagnosis', 'Accepted synonym']
              }),
          explanationEn: 'Key visual features on this slide that confirm the diagnosis.',
          ...(includeArabicTranslation ? { explanationAr: 'أهم العلامات البصرية في السلايد لتأكيد التشخيص' } : {}),
          linkedTermIds: []
        });
      }
    }
    const questions = sampleTopicQuestions;

    const outputFormatContract =
      topicOutputFormat === 'zip'
        ? [
            'OUTPUT FORMAT — ZIP ARCHIVE FOR UMEDT:',
            '- Create a standard downloadable ZIP archive named umedt-topic-' + slugify(deferredTopicTitleEn) + '.zip containing `topics.json` at the archive root AND all high-resolution images (.png, .jpg, .webp) or user-provided/AI-generated visual files inside an `images/` folder (referenced in JSON as `"mediaUrl": "images/filename.png"`). UMEDT automatically unpacks standard compressed ZIP archives and saves all bundled images offline. You may also mix bundled ZIP images with real verified direct online image URLs. If archive creation is unavailable in your environment, output the exact raw valid topics.json object with verified direct online image URLs and no Markdown fences.'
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
      '- Every topic must include id, blockId, subjectId, titleEn, titleAr, category, and at least one section.',
      '- Every section must include id, headingEn, headingAr, and contentBlocks.',
      '- Every section must contain at least one core paragraph or clinical_note block with non-empty English text and a meaningful Arabic textAr translation.',
      '- Keep English as the primary learning language. Arabic is a concise comprehension aid, not a replacement for English terminology.',
      '- Use only supported content block types: heading, paragraph, table, clinical_note, diagram, image, pdf_viewer, book_reference, exam_link, audio, video, video_link, attachment, question.',
      '- Put primary content in English fields such as text, titleEn, headingEn, captionEn, questionEn, and explanationEn.',
      '- Provide titleAr and headingAr in natural Arabic. Provide textAr for every core paragraph and clinical_note; do not use placeholders or copy English into Arabic fields.',
      '- Keep tables, diagrams, question stems, and answer options in English. Arabic question explanations remain controlled by the optional Arabic question setting.',
      '- If the user supplies a lecture PDF, text, images, audio, or references, use them as the primary source and preserve the teaching sequence. Do not invent fake media URLs, books, citations, files, or checksums; only include real verified resources or user-supplied assets.',
      '- Every question must use one of the selected UMEDT types (' + activeQuestionTypes.map((qt) => '`' + qt + '`').join(', ') + '). Choice questions require valid `options` and `correctOptionKeys`; `short_answer` and optionless `image_based` Practical Spotters use `acceptableAnswers` (and `imageUrl` + `imageCaption` for slides). Include English `explanationEn`; include concise `explanationAr` only when the optional Arabic question setting is enabled.',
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
    includeArabicTranslation,
    activeQuestionTypes,
    buildQuestionTypeRules,
    includeSingleChoice,
    includeMultipleChoice,
    includeTrueFalse,
    includeShortAnswer,
    includeSlideSpotters,
    slideSpotterStyle
  ]);

  const termsPrompt = useMemo(() => {
    if (parsedTermCount <= 0 || !deferredTermDomain.trim()) return '';
    const sharedHeader = [
      'You are a medical lexicographer preparing lean, import-ready UMEDT medical terminology records.',
      '',
      'Generate exactly ' + parsedTermCount + ' unique English MEDICAL terms for this domain: ' + deferredTermDomain.trim(),
      '',
      'MEDICAL-ONLY MODEL — STRICT:',
      '- Every record MUST be a Medical term with category "Medical".',
      '- Do NOT generate general everyday English words (UMEDT already includes 56,813 general English words offline).',
      '- Every medical term MUST include: the English term, accurate Arabic translation, category "Medical", a concise English clinical explanation (definitionEn), AND a concise Arabic clinical explanation (definitionAr).',
      '- NEVER include phonetic/IPA transcription, morphology breakdowns, or example sentences (UMEDT provides audio TTS, automatic compound-term morphology, and automatic topic examples).'
    ];
    const sharedRules = [
      'QUALITY & DEDUPLICATION:',
      '- Do not repeat a term within the output. Normalize case, whitespace, and hyphens when checking duplicates.',
      '- Each term must be a concise established clinical/medical word or compound phrase (up to 12 words). Never use a full sentence as a term.',
      '- Keep Arabic translations natural, medically accurate, concise, and free of dictionary symbols or numbering.',
      '- Do not include blockId, subjectId, topicId, linkedBlockIds, linkedSubjectIds, linkedTopicIds, phonetic, exampleEn, specialty, or topic linkage fields.',
      '- Do not generate blocks, subjects, topics, sentences, questions, or any other record type.',
      includeTermSynonyms
        ? '- Include verified synonyms in relations.synonyms only when genuinely established.'
        : '- Omit relations and do not fabricate synonyms.'
    ];
    if (termsOutputFormat === 'text') {
      return [
        ...sharedHeader,
        '',
        'OUTPUT FORMAT — UMEDT SLIM MEDICAL HIGH-DENSITY TEXT:',
        '- Return only plain text, one record per line. No Markdown fences, headings, numbering, or commentary.',
        '- Medical term (5 columns): TERM || term || translation || Medical || definitionEn',
        'TERM || Myocardial infarction || احتشاء عضلة القلب || Medical || Irreversible injury and necrosis of cardiac muscle caused by prolonged ischemia.',
        'TERM || Pulmonary embolism || الانصمام الرئوي || Medical || Obstruction of a pulmonary artery or its branches by a thrombus, most commonly originating from deep veins of the lower extremities.',
        '',
        ...sharedRules
      ].join('\n');
    }
    const sampleMedical = {
      term: 'Myocardial infarction',
      translation: 'احتشاء عضلة القلب',
      category: 'Medical',
      vocabCategory: 'Medical',
      definitionEn: 'Irreversible injury and necrosis of cardiac muscle caused by prolonged ischemia.',
      definitionAr: 'تلف غير عكوس ونخر في عضلة القلب ناتج عن نقص التروية التاجية لفترة طويلة.',
      ...(includeTermSynonyms ? { relations: { synonyms: ['Heart attack'], broader: [], related: [] } } : {})
    };
    return [
      ...sharedHeader,
      '',
      termsOutputFormat === 'zip'
        ? 'OUTPUT FORMAT — ZIP ARCHIVE FOR UMEDT:'
        : 'OUTPUT FORMAT — JSON FOR UMEDT:',
      termsOutputFormat === 'zip'
        ? '- Create a UTF-8 ZIP archive named umedt-terms.zip containing terms.json at the archive root. If ZIP creation is unavailable, return the exact valid JSON object instead.'
        : '- If file creation is supported, generate and provide a downloadable UTF-8 file named umedt-terms.json containing one valid JSON object with a single terms array. If file creation is unavailable, return ONLY the exact valid UTF-8 JSON object directly.',
      '- Do not include Markdown fences, preface, commentary, or trailing text.',
      '- Omit phonetic, examples, IDs, and hierarchy fields.',
      '',
      ...sharedRules,
      '',
      'EXPECTED terms.json STRUCTURE:',
      JSON.stringify({ terms: [sampleMedical] }, null, 2)
    ].join('\n');
  }, [
    parsedTermCount,
    deferredTermDomain,
    termsOutputFormat,
    includeTermSynonyms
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



  const questionsPrompt = useMemo(() => {
    const isStandalone = useStandaloneBank;
    const scopeTitle = isStandalone ? standaloneBankName.trim() : topicTitleEn.trim();
    if (effectiveQuestionCount < 1) return '';
    if (isStandalone) {
      if (!scopeTitle) return '';
    } else if (!selectedBlock || !selectedSubject || !questionTopicId.trim() || !scopeTitle) {
      return '';
    }

    const scopeSlug = slugify(isStandalone ? scopeTitle : questionTopicId) || 'bank';
    const hierarchyFields: Record<string, unknown> = isStandalone
      ? { sourceLabel: scopeTitle }
      : {
          blockId: selectedBlock!.id,
          subjectId: selectedSubject!.id,
          topicId: questionTopicId.trim()
        };
    const isBilingual = questionLanguageMode === 'bilingual';
    const wantArExp = questionLanguageMode === 'en_ar_exp' || questionLanguageMode === 'bilingual';
    const sampleDifficulty = questionsDifficulty === 'mixed' ? 'medium' : questionsDifficulty;
    const sampleQuestions: Array<Record<string, unknown>> = [];
    const hasChoiceType = includeSingleChoice || includeMultipleChoice || includeTrueFalse;

    if (
      hasChoiceType ||
      (!includeMatching && !includeFillBlank && !includeShortAnswer && !includeSlideSpotters)
    ) {
      const choiceType = includeSingleChoice
        ? 'single_choice'
        : includeMultipleChoice
          ? 'multiple_select'
          : 'true_false';
      sampleQuestions.push({
        id: 'q-' + scopeSlug + '-1',
        type: choiceType,
        ...hierarchyFields,
        difficulty: sampleDifficulty,
        questionEn: 'Clinical vignette and question?',
        ...(isBilingual ? { questionAr: 'ترجمة عربية دقيقة للسؤال؟' } : {}),
        options:
          choiceType === 'true_false'
            ? [
                { key: 'T', textEn: 'True', ...(isBilingual ? { textAr: 'صحيح' } : {}) },
                { key: 'F', textEn: 'False', ...(isBilingual ? { textAr: 'خطأ' } : {}) }
              ]
            : [
                { key: 'A', textEn: 'Option A', ...(isBilingual ? { textAr: 'الخيار أ' } : {}) },
                { key: 'B', textEn: 'Option B', ...(isBilingual ? { textAr: 'الخيار ب' } : {}) },
                { key: 'C', textEn: 'Option C', ...(isBilingual ? { textAr: 'الخيار ج' } : {}) },
                { key: 'D', textEn: 'Option D', ...(isBilingual ? { textAr: 'الخيار د' } : {}) }
              ],
        correctOptionKeys:
          choiceType === 'true_false'
            ? ['T']
            : choiceType === 'multiple_select'
              ? ['A', 'C']
              : ['A'],
        explanationEn: 'Explain why the correct option is correct and why each distractor is incorrect.',
        ...(wantArExp ? { explanationAr: 'شرح عربي موجز يوضح سبب صحة الإجابة' } : {}),
        linkedTermIds: []
      });
    }
    if (includeMatching) {
      sampleQuestions.push({
        id: 'q-' + scopeSlug + '-' + (sampleQuestions.length + 1),
        type: 'matching',
        ...hierarchyFields,
        difficulty: sampleDifficulty,
        questionEn: 'Match each clinical finding on the left with the most likely structure or diagnosis on the right.',
        ...(isBilingual ? { questionAr: 'طابق كل علامة في العمود الأيسر بما يناسبها في العمود الأيمن.' } : {}),
        options: [],
        correctOptionKeys: [],
        matchingPairs: [
          { id: 'p1', leftEn: 'Finding 1', rightEn: 'Structure / Diagnosis 1' },
          { id: 'p2', leftEn: 'Finding 2', rightEn: 'Structure / Diagnosis 2' },
          { id: 'p3', leftEn: 'Finding 3', rightEn: 'Structure / Diagnosis 3' }
        ],
        explanationEn: 'Briefly explain each matched pair.',
        ...(wantArExp ? { explanationAr: 'شرح موجز لكل مطابقة' } : {}),
        linkedTermIds: []
      });
    }
    if (includeFillBlank) {
      sampleQuestions.push({
        id: 'q-' + scopeSlug + '-' + (sampleQuestions.length + 1),
        type: 'fill_blank',
        ...hierarchyFields,
        difficulty: sampleDifficulty,
        questionEn: 'The anterior interventricular sulcus externally overlies the _____.',
        ...(isBilingual ? { questionAr: 'يقع الأخدود بين البطينين الأمامي خارجياً فوق _____.' } : {}),
        options: [],
        correctOptionKeys: [],
        acceptableAnswers: ['Interventricular septum', 'IVS'],
        explanationEn: 'Concise explanation of the missing term.',
        ...(wantArExp ? { explanationAr: 'شرح موجز للمصطلح المطلوب' } : {}),
        linkedTermIds: []
      });
    }
    if (includeShortAnswer) {
      sampleQuestions.push({
        id: 'q-' + scopeSlug + '-' + (sampleQuestions.length + 1),
        type: 'short_answer',
        ...hierarchyFields,
        difficulty: sampleDifficulty,
        questionEn: 'Identify the primary mechanism or diagnostic term.',
        ...(isBilingual ? { questionAr: 'اذكر الآلية الأساسية أو المصطلح التشخيصي.' } : {}),
        options: [],
        correctOptionKeys: [],
        acceptableAnswers: ['Primary answer', 'Accepted synonym'],
        explanationEn: 'Concise high-yield explanation of the correct answer.',
        ...(wantArExp ? { explanationAr: 'شرح عربي موجز للإجابة' } : {}),
        linkedTermIds: []
      });
    }
    if (includeSlideSpotters) {
      const sampleKind = slideQuestionFocus === 'conceptual' ? 'conceptual' : 'identify';
      sampleQuestions.push({
        id: 'q-' + scopeSlug + '-' + (sampleQuestions.length + 1),
        type: 'image_based',
        slideQuestionKind: sampleKind,
        ...hierarchyFields,
        difficulty: sampleDifficulty,
        imageUrl: questionsOutputFormat === 'zip' ? 'images/slide-01.jpg' : 'https://verified-medical-image-url.jpg',
        imageCaption: 'High-resolution anatomical / histological slide',
        occlusionMasks: [
          { id: 'm1', box_2d: [220, 140, 270, 320], label: 'Mitral valve', labelAr: 'الصمام التاجي', angle: 0, ...(sampleKind === 'identify' ? { isTarget: true } : {}) },
          { id: 'm2', box_2d: [380, 620, 430, 810], label: 'Pulmonary veins', labelAr: 'الأوردة الرئوية', angle: 0, ...(sampleKind === 'identify' ? { isTarget: true } : {}) }
        ],
        ...(sampleKind === 'identify' ? { targetMaskIds: ['m1', 'm2'] } : {}),
        questionEn:
          sampleKind === 'identify'
            ? 'Identify the two anatomical structures covered by #1 and #2 on this slide.'
            : 'Which internal structure or clinical condition corresponds to the region shown on this slide?',
        ...(isBilingual
          ? {
              questionAr:
                sampleKind === 'identify'
                  ? 'حدد التركيبين التشريحيين المغطّيين بالرقمين #1 و#2 في هذه الصورة.'
                  : 'ما التركيب الداخلي أو الحالة السريرية المرتبطة بالمنطقة الظاهرة في هذه العينة؟'
            }
          : {}),
        ...(slideSpotterStyle === 'mcq'
          ? {
              options: [
                { key: 'A', textEn: sampleKind === 'identify' ? '#1: Mitral valve; #2: Pulmonary veins' : 'Correct clinical answer' },
                { key: 'B', textEn: sampleKind === 'identify' ? '#1: Tricuspid valve; #2: Pulmonary arteries' : 'Plausible distractor B' },
                { key: 'C', textEn: sampleKind === 'identify' ? '#1: Aortic valve; #2: Coronary sinus' : 'Plausible distractor C' },
                { key: 'D', textEn: sampleKind === 'identify' ? '#1: Mitral valve; #2: Superior vena cava' : 'Plausible distractor D' }
              ],
              correctOptionKeys: ['A']
            }
          : {
              options: [],
              correctOptionKeys: [],
              acceptableAnswers: ['Mitral valve', 'Pulmonary veins']
            }),
        explanationEn: 'Describe the hallmark visual clues on the slide that confirm the answer.',
        ...(wantArExp ? { explanationAr: 'أهم العلامات البصرية والطبية في السلايد' } : {}),
        linkedTermIds: []
      });
    }

    const outputContract =
      questionsOutputFormat === 'zip'
        ? '- Create a downloadable UTF-8 archive named umedt-questions-' + scopeSlug + '.zip containing questions.json (plus an `images/` folder for any slides). If file creation is unavailable, output the exact raw JSON object.'
        : questionsOutputFormat === 'json'
        ? '- Return one valid UTF-8 JSON file/object ready to save as umedt-questions-' + scopeSlug + '.json with a top-level "questions" array' + (isStandalone ? ' and `"bankTitle": "' + scopeTitle + '"`.' : '.')
        : '- Return exactly one raw, valid JSON object with a single "questions" array ready for direct paste. No Markdown fences, preface, commentary, or trailing text.';

    const languageRule =
      questionLanguageMode === 'bilingual'
        ? '- BILINGUAL MODE: Provide clear academic English (`questionEn`, `options[].textEn`, `explanationEn`) AND accurate Arabic translations (`questionAr`, `options[].textAr`, `explanationAr`) for every question.'
        : questionLanguageMode === 'en_ar_exp'
          ? '- English MUST be used for ALL question stems (`questionEn`), options (`options[].textEn`), and primary `explanationEn`. Add Arabic ONLY as a brief essential clinical takeaway in `explanationAr` (omit `questionAr` and option `textAr`).'
          : '- English only. Omit `questionAr`, option `textAr`, and `explanationAr` fields.';

    const hierarchyBlock = isStandalone
      ? [
          'STANDALONE QUESTION BANK MODE (NOT LINKED TO A PRE-EXISTING TOPIC):',
          JSON.stringify({ bankTitle: scopeTitle, sourceLabel: scopeTitle }, null, 2),
          '- Do NOT invent blockId, subjectId, or topicId; set `"sourceLabel": "' + scopeTitle + '"` on each question and include `"bankTitle": "' + scopeTitle + '"` at the top level.'
        ].join('\n')
      : [
          'EXISTING LOCAL HIERARCHY — USE THESE IDS EXACTLY:',
          JSON.stringify(
            {
              block: { id: selectedBlock!.id, code: selectedBlock!.code, titleEn: selectedBlock!.titleEn },
              subject: { id: selectedSubject!.id, blockId: selectedSubject!.blockId, code: selectedSubject!.code, titleEn: selectedSubject!.titleEn },
              existingTopic: { id: questionTopicId.trim(), titleEn: scopeTitle }
            },
            null,
            2
          ),
          '- Use the exact blockId, subjectId, and existing topicId above. Never create or modify blocks, subjects, or topics.'
        ].join('\n');

    return [
      'You are a medical assessment specialist generating validated UMEDT question records.',
      '',
      hierarchyBlock,
      '',
      'QUESTION REQUEST:',
      '- Generate exactly ' + effectiveQuestionCount + ' original, clinically accurate assessment questions.',
      '- Scope / Title: ' + scopeTitle + '.',
      '- Allowed question types (EXACT UMEDT enum values): ' + activeQuestionTypes.join(', ') + '.',
      ...buildQuestionTypeRules(),
      '- Difficulty distribution: ' + (questionsDifficulty === 'mixed' ? 'balanced mix of easy, medium, and hard' : 'all questions set to "' + questionsDifficulty + '" difficulty') + '.',
      includeClinicalVignettes
        ? '- Frame choice/written items as realistic clinical vignettes testing diagnosis, pathophysiology, and management.'
        : '- Focus on direct high-yield conceptual, anatomical, and factual recall.',
      '- Choice-based questions (`single_choice`, `multiple_select`, `true_false`, and MCQ-style `image_based`) MUST include plausible options with unique keys and valid `correctOptionKeys`. Non-choice types (`matching`, `fill_blank`, `short_answer`, and Spotter `image_based`) MUST use `options: []`, `correctOptionKeys: []` with `matchingPairs` or `acceptableAnswers`.',
      '- Every question MUST include a clear `explanationEn` addressing why the correct answer is right and key distractors are wrong.',
      languageRule,
      '',
      'STRICT UMEDT QUESTION IMPORT CONTRACT:',
      outputContract,
      '- No Markdown fences, preface, commentary, or trailing text.',
      '- Do not include dictionary terms or any unrelated record type.',
      '',
      'EXPECTED JSON SHAPE (illustrative; replace placeholders with complete questions):',
      JSON.stringify(
        isStandalone ? { bankTitle: scopeTitle, questions: sampleQuestions } : { questions: sampleQuestions },
        null,
        2
      )
    ].join('\n');
  }, [
    useStandaloneBank,
    standaloneBankName,
    selectedBlock,
    selectedSubject,
    questionTopicId,
    topicTitleEn,
    effectiveQuestionCount,
    activeQuestionTypes,
    questionsDifficulty,
    includeClinicalVignettes,
    questionsOutputFormat,
    questionLanguageMode,
    buildQuestionTypeRules,
    includeSingleChoice,
    includeMultipleChoice,
    includeTrueFalse,
    includeMatching,
    includeFillBlank,
    includeShortAnswer,
    includeSlideSpotters,
    slideSpotterStyle,
    slideQuestionFocus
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
      : useStandaloneBank
      ? Boolean(standaloneBankName.trim() && effectiveQuestionCount > 0)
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
      showToast?.('Prompt copied', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast?.('Could not copy prompt automatically', 'error');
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
        : 'UMEDT_Questions_Prompt_' + questionsOutputFormat.toUpperCase() + '_' + slugify(useStandaloneBank ? standaloneBankName : questionTopicId) + '.txt';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    showToast?.('Prompt file downloaded', 'success');
  };

  const hasTypedContent = Boolean(
    topicTitleEn.trim() ||
      topicTitleAr.trim() ||
      extraInstructions.trim() ||
      mindMapTopic.trim() ||
      standaloneBankName.trim() ||
      extraQuestionNotes.trim()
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
              <h2 className="font-extrabold text-slate-900 dark:text-white">UMEDT Content Generator</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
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
              <BookOpen className="w-4 h-4" /> Topic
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
              <Languages className="w-4 h-4" /> Terms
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
              <Network className="w-4 h-4" /> Mind Map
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
              <FileText className="w-4 h-4" /> Questions
            </button>
          </div>

          {mode === 'topic' ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-600" />
                  <h3 className="text-sm font-extrabold">Local Curriculum Location</h3>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold">Block</span>
                    <select
                      dir="auto"
                      value={selectedBlockId}
                      onChange={(event) => {
                        setSelectedBlockId(event.target.value);
                        setSelectedSubjectId('');
                      }}
                      className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                    >
                      <option value="">Select a saved block</option>
                      {blocks.map((block) => (
                        <option key={block.id} value={block.id}>
                          {block.code} — {block.titleEn || block.titleAr}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold">Subject</span>
                    <select
                      dir="auto"
                      value={selectedSubjectId}
                      onChange={(event) => setSelectedSubjectId(event.target.value)}
                      disabled={!selectedBlockId}
                      className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm disabled:opacity-50"
                    >
                      <option value="">Select a subject in this block</option>
                      {availableSubjects.map((subject) => (
                        <option key={subject.id} value={subject.id}>
                          {subject.code} — {subject.titleEn || subject.titleAr}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {blocks.length === 0 ? (
                  <p className="text-xs text-amber-600">No local blocks found. Create a block and subject first.</p>
                ) : null}
                {selectedBlockId && availableSubjects.length === 0 ? (
                  <p className="text-xs text-amber-600">No subjects found in this block. Add a subject locally first.</p>
                ) : null}
                {selectedSubject ? (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    Local IDs used: {selectedBlock?.id} / {selectedSubject.id}
                  </p>
                ) : null}
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
                <h3 className="text-sm font-extrabold">Topic Details & Output Format</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold">Topic Title (English) *</span>
                    <MobileSafeInput
                      value={topicTitleEn}
                      onValueChange={setTopicTitleEn}
                      placeholder="e.g. Acute Coronary Syndrome"
                      className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left focus:outline-none focus:border-emerald-500"
                      dir="auto"
                    />
                  </label>
                  {includeArabicTranslation ? (
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold">Topic Title (Arabic, Optional)</span>
                      <MobileSafeInput
                        value={topicTitleAr}
                        onValueChange={setTopicTitleAr}
                        placeholder="Optional Arabic title..."
                        className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm focus:outline-none focus:border-emerald-500"
                        dir="auto"
                      />
                    </label>
                  ) : null}
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold">Academic Level</span>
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
                    <span className="text-xs font-bold">Explanation Depth</span>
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
                      Topic Data Output Format
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Direct text or file (.json / .zip)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      {
                        id: 'text' as TopicOutputFormat,
                        label: 'JSON Text (Direct Paste)',
                        sub: 'Paste directly into the app',
                        icon: FileText
                      },
                      {
                        id: 'json' as TopicOutputFormat,
                        label: 'JSON File (.json)',
                        sub: 'Structured topic file for upload',
                        icon: FileJson
                      },
                      {
                        id: 'zip' as TopicOutputFormat,
                        label: 'ZIP Archive (.zip)',
                        sub: 'topics.json package + media',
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
                            'rounded-xl border p-2.5 text-left transition-all flex items-start gap-2.5 ' +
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
                        Topic Content & Embedded Media
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Images, audio, SVG diagrams, links & references, tables, clinical notes, and questions
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveOptionsPopup('topic')}
                      className="min-h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-2 shrink-0 shadow-xs"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                      Content & Media Options ({activeTopicFeaturesList.length})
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
                      <span className="text-[11px] text-slate-500">Academic text only without extra elements</span>
                    )}
                  </div>
                </div>

                <label className="space-y-1 block">
                  <span className="text-xs font-bold">Additional Instructions (Optional)</span>
                  <MobileSafeTextarea
                    rows={3}
                    value={extraInstructions}
                    onValueChange={setExtraInstructions}
                    placeholder="e.g., Follow the attached lecture sequence and emphasize high-yield exam points..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm focus:outline-none focus:border-emerald-500"
                    dir="auto"
                  />
                </label>
              </div>
            </div>
          ) : mode === 'terms' ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-extrabold">Global Vocabulary Dictionary</h3>
                <button
                  type="button"
                  onClick={() => setActiveOptionsPopup('terms')}
                  className="min-h-9 px-3 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs font-extrabold flex items-center gap-1.5"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Extra Field Options
                </button>
              </div>
              <label className="space-y-1 block">
                <span className="text-xs font-bold">Terminology Domain</span>
                <MobileSafeInput
                  value={termDomain}
                  onValueChange={setTermDomain}
                  className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm focus:outline-none focus:border-emerald-500"
                  dir="auto"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs font-bold">Number of Terms</span>
                <MobileSafeNumericInput
                  value={termCount}
                  onRawChange={setTermCount}
                  min={1}
                  placeholder="Enter desired count"
                  className="w-44 min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-left focus:outline-none focus:border-emerald-500"
                />
              </label>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Terms Output Format
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Direct text or file (.json / .zip)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'text' as TermsOutputFormat,
                      label: 'Text Lines (Direct Paste)',
                      sub: 'TERM || lines ready to copy and paste',
                      icon: FileText
                    },
                    {
                      id: 'json' as TermsOutputFormat,
                      label: 'JSON File (.json)',
                      sub: 'Structured data file for import',
                      icon: FileJson
                    },
                    {
                      id: 'zip' as TermsOutputFormat,
                      label: 'ZIP Archive (.zip)',
                      sub: 'Compressed archive with terms.json',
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
                          'rounded-xl border p-2.5 text-left transition-all flex items-start gap-2.5 ' +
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
              <h3 className="text-sm font-extrabold">Mind Map Setup</h3>
              <label className="space-y-1 block">
                <span className="text-xs font-bold">Mind Map Title / Topic *</span>
                <MobileSafeInput
                  value={mindMapTopic}
                  onValueChange={setMindMapTopic}
                  placeholder="e.g. Cardiovascular Pathology"
                  className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left"
                  dir="auto"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">Node Count (Optional)</span>
                  <MobileSafeNumericInput
                    value={mindMapNodeCount}
                    onRawChange={setMindMapNodeCount}
                    min={3}
                    max={80}
                    placeholder="Auto"
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">Map Style</span>
                  <select
                    value={mindMapStyle}
                    onChange={(event) => setMindMapStyle(event.target.value as MindMapStyle)}
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                  >
                    <option value="hierarchical">Hierarchical</option>
                    <option value="radial">Radial</option>
                    <option value="medical_flow">Clinical Flow</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">Output Format</span>
                  <select
                    value={mindMapOutputFormat}
                    onChange={(event) => setMindMapOutputFormat(event.target.value as 'text' | 'file')}
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                  >
                    <option value="text">JSON Text</option>
                    <option value="file">JSON File</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold self-end min-h-11">
                  <input
                    type="checkbox"
                    checked={includeArabicTranslation}
                    onChange={(event) => setIncludeArabicTranslation(event.target.checked)}
                  />
                  Include Arabic node subtitles
                </label>
              </div>
            </div>
          ) : (
            <div dir="ltr" className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3 text-left">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {useStandaloneBank ? 'Standalone Question Bank' : 'Questions for Saved Topic'}
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveOptionsPopup('questions')}
                  className="min-h-9 px-3 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs font-extrabold flex items-center gap-1.5"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Difficulty & Types ({activeQuestionTypes.length})</span>
                </button>
              </div>

              {/* 1. Bank Scope Toggle FIRST */}
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 block">
                  Question Bank Scope
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setUseStandaloneBank(false)}
                    className={`min-h-9 px-2.5 py-1.5 rounded-xl text-xs font-extrabold border transition-colors ${
                      !useStandaloneBank
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Linked to Topic
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseStandaloneBank(true)}
                    className={`min-h-9 px-2.5 py-1.5 rounded-xl text-xs font-extrabold border transition-colors ${
                      useStandaloneBank
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Standalone Bank
                  </button>
                </div>

                {useStandaloneBank && (
                  <label className="space-y-1 block pt-1">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Standalone Bank Title <span className="text-rose-500">*</span>
                    </span>
                    <MobileSafeInput
                      value={standaloneBankName}
                      onValueChange={setStandaloneBankName}
                      placeholder="e.g. Anatomy Lab Pre-Exam — Practical Spotters"
                      className="w-full min-h-11 rounded-xl border border-emerald-500/40 bg-white dark:bg-slate-900 px-3 text-sm"
                      dir="auto"
                    />
                  </label>
                )}
              </div>

              {/* 2. Hierarchy Fields (ONLY shown in Linked-to-Topic mode) */}
              {!useStandaloneBank && (
                <>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold">
                        Existing Block <span className="text-rose-500">*</span>
                      </span>
                      <select
                        dir="auto"
                        value={selectedBlockId}
                        onChange={(event) => {
                          setSelectedBlockId(event.target.value);
                          setSelectedSubjectId('');
                        }}
                        className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                      >
                        <option value="">Select a saved block</option>
                        {blocks.map((block) => (
                          <option key={block.id} value={block.id}>
                            {block.code} — {block.titleEn || block.titleAr}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold">
                        Existing Subject <span className="text-rose-500">*</span>
                      </span>
                      <select
                        dir="auto"
                        value={selectedSubjectId}
                        onChange={(event) => setSelectedSubjectId(event.target.value)}
                        disabled={!selectedBlockId}
                        className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm disabled:opacity-50"
                      >
                        <option value="">Select a subject in this block</option>
                        {availableSubjects.map((subject) => (
                          <option key={subject.id} value={subject.id}>
                            {subject.code} — {subject.titleEn || subject.titleAr}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {availableTopicsForSubject.length > 0 ? (
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold">Pick from saved topics (auto-fills ID and title)</span>
                      <select
                        dir="auto"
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
                        <option value="">— Select a saved topic —</option>
                        {availableTopicsForSubject.map((tp) => (
                          <option key={tp.id} value={tp.id}>
                            {tp.titleEn || tp.titleAr} ({tp.id})
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}

                  <div className="grid sm:grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold">
                        Existing Topic ID (topicId) <span className="text-rose-500">*</span>
                      </span>
                      <MobileSafeInput
                        value={questionTopicId}
                        onValueChange={setQuestionTopicId}
                        placeholder="Paste or pick existing topic ID"
                        className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left"
                        dir="ltr"
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold">
                        Topic Title for Question Scope <span className="text-rose-500">*</span>
                      </span>
                      <MobileSafeInput
                        value={topicTitleEn}
                        onValueChange={setTopicTitleEn}
                        placeholder="e.g. Acute Coronary Syndrome"
                        className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left"
                        dir="auto"
                      />
                    </label>
                  </div>
                </>
              )}

              {/* 3. Live Active Settings Summary Strip (tap to customize) */}
              <button
                type="button"
                onClick={() => setActiveOptionsPopup('questions')}
                className="w-full text-left rounded-xl bg-slate-50/80 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 px-2.5 py-2 flex flex-wrap items-center gap-1.5 hover:border-emerald-500/50 transition-colors"
              >
                {activeQuestionTypes.map((qt) => (
                  <span
                    key={qt}
                    className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25"
                  >
                    {qt === 'single_choice'
                      ? 'MCQ'
                      : qt === 'multiple_select'
                      ? 'Multi-Select'
                      : qt === 'true_false'
                      ? 'True/False'
                      : qt === 'matching'
                      ? 'Matching'
                      : qt === 'fill_blank'
                      ? 'Fill Blank'
                      : qt === 'short_answer'
                      ? 'Short Answer'
                      : 'Slide Spotters'}
                  </span>
                ))}
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {questionLanguageMode === 'bilingual'
                    ? 'Bilingual'
                    : questionLanguageMode === 'en_ar_exp'
                    ? 'EN + AR Exp'
                    : 'EN Only'}
                </span>
                {questionSourceMode === 'attached_only' && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                    Attached Files Only
                  </span>
                )}
              </button>

              {/* 4. Compact 3-Column Output Format Selector */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  Output Format
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'text' as QuestionsOutputFormat, label: 'JSON Text', icon: FileText },
                    { id: 'json' as QuestionsOutputFormat, label: 'JSON File', icon: FileJson },
                    { id: 'zip' as QuestionsOutputFormat, label: 'ZIP (.zip)', icon: FileArchive }
                  ].map((opt) => {
                    const IconComp = opt.icon;
                    const active = questionsOutputFormat === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setQuestionsOutputFormat(opt.id)}
                        className={
                          'rounded-xl border px-2 py-2.5 text-center transition-all flex flex-col sm:flex-row items-center justify-center gap-1.5 ' +
                          (active
                            ? 'border-emerald-500 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-700 dark:text-slate-300')
                        }
                      >
                        <IconComp className="w-4 h-4 shrink-0" />
                        <span className="text-[11px] font-extrabold leading-tight">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 5. Question Count + Interactive Difficulty Button */}
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">Question Count (1–100)</span>
                  <MobileSafeNumericInput
                    value={questionCountText}
                    onRawChange={setQuestionCountText}
                    min={1}
                    max={100}
                    placeholder="10"
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                  />
                </label>
                <div className="space-y-1 flex flex-col justify-end">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-400">Difficulty</span>
                  <button
                    type="button"
                    onClick={() => setActiveOptionsPopup('questions')}
                    className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-500/60 px-3 py-2 text-xs font-bold flex items-center justify-between bg-slate-50 dark:bg-slate-950 transition-colors"
                  >
                    <span className="text-emerald-600 dark:text-emerald-400 font-extrabold">
                      {questionsDifficulty === 'mixed'
                        ? 'Mixed'
                        : questionsDifficulty === 'easy'
                        ? 'Easy'
                        : questionsDifficulty === 'medium'
                        ? 'Medium'
                        : 'Hard'}
                    </span>
                    <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </div>
              </div>

              {!useStandaloneBank && selectedBlock && selectedSubject ? (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-mono">
                  IDs used: {selectedBlock.id} / {selectedSubject.id}
                </p>
              ) : null}
            </div>
          )}

          <section dir="ltr" className="rounded-2xl bg-slate-950 text-slate-100 p-3 sm:p-4 space-y-3 text-left">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="text-sm font-extrabold">
                  {mode === 'topic'
                    ? 'Final Topic Prompt'
                    : mode === 'terms'
                    ? 'Final Terms Prompt'
                    : mode === 'mindmap'
                    ? 'Official Mind Map Prompt'
                    : 'Final Questions Prompt'}
                </div>
                <p className="text-[11px] text-slate-400">
                  Ready to copy into ChatGPT, Gemini, or any other AI model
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
              dir="ltr"
              className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-900 p-3 text-[11px] leading-relaxed text-emerald-100"
            >
              {promptReady
                ? generatedPrompt
                : mode === 'topic'
                ? 'Select a block, subject, and enter a topic title to generate the final prompt.'
                : mode === 'terms'
                ? 'Enter the terminology domain and desired count to generate the final prompt.'
                : mode === 'mindmap'
                ? 'Enter a mind map title to generate the official prompt.'
                : useStandaloneBank
                ? 'Enter a standalone bank title and question count (1–100) to generate the final prompt.'
                : 'Select a block and subject, then pick or enter a topicId, topic title, and question count.'}
            </pre>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!promptReady}
                onClick={() => void copyPrompt()}
                className="min-h-10 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white disabled:opacity-40 flex items-center gap-2"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied' : 'Copy Prompt'}
              </button>
              <button
                type="button"
                disabled={!promptReady}
                onClick={downloadPrompt}
                className="min-h-10 rounded-xl bg-slate-800 px-4 text-xs font-extrabold text-white disabled:opacity-40 flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Download TXT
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
                    Paste Text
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
                  Upload File (.json / .zip)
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
                      ? 'Topic Content & Media Options'
                      : activeOptionsPopup === 'terms'
                      ? 'Term Field Options'
                      : questionScope === 'practical_slides'
                      ? 'Practical Slides Prompt Options'
                      : questionScope === 'theoretical'
                      ? 'Theory Exam Prompt Options'
                      : 'Question Difficulty & Types'}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveOptionsPopup(null)}
                  aria-label="Close options"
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
                        { label: 'High-Res Images (URL / ZIP)', value: includeImages, set: setIncludeImages, icon: ImageIcon },
                        { label: 'Audio Clips (audio)', value: includeAudio, set: setIncludeAudio, icon: Volume2 },
                        { label: 'SVG Diagrams (Optional)', value: includeDiagrams, set: setIncludeDiagrams, icon: GitBranch },
                        { label: 'External Links & References', value: includeLinks, set: setIncludeLinks, icon: Link2 },
                        { label: 'Comparison Tables', value: includeTables, set: setIncludeTables, icon: Table2 },
                        { label: 'Clinical Notes', value: includeClinicalNotes, set: setIncludeClinicalNotes, icon: Stethoscope },
                        { label: 'Assessment & Slide Questions', value: includeQuestions, set: setIncludeQuestions, icon: HelpCircle }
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
                          <span>Question Count (1 - 100)</span>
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
                            Allowed range is 1 to 100 questions
                          </span>
                        ) : null}
                        <div className="w-full pt-2 mt-1 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
                          <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 block">
                            أنواع الأسئلة المدمجة في برومبت الموضوع (Question Types):
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 pb-1">
                            <span className="text-[10px] font-extrabold text-slate-500 dark:text-slate-400">قوالب سريعة:</span>
                            <button type="button" onClick={() => applyExamPreset('clinical_sba')} className="px-2 py-1 rounded-lg text-[10px] font-extrabold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500">نظري سريري</button>
                            <button type="button" onClick={() => applyExamPreset('practical_ospe')} className="px-2 py-1 rounded-lg text-[10px] font-extrabold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500">عملي وسلايدات</button>
                            <button type="button" onClick={() => applyExamPreset('full_university')} className="px-2 py-1 rounded-lg text-[10px] font-extrabold border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">شامل (كل الأنواع الـ 7)</button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {[
                              { label: 'Single Choice (MCQ)', value: includeSingleChoice, set: setIncludeSingleChoice },
                              { label: 'Multiple Select (متعدد الإجابات)', value: includeMultipleChoice, set: setIncludeMultipleChoice },
                              { label: 'True / False (صح / خطأ)', value: includeTrueFalse, set: setIncludeTrueFalse },
                              { label: 'Matching / توصيل (EMQ)', value: includeMatching, set: setIncludeMatching },
                              { label: 'Fill in the Blank / أكمل الفراغ', value: includeFillBlank, set: setIncludeFillBlank },
                              { label: 'Short Answer / كتابة وتوقّع', value: includeShortAnswer, set: setIncludeShortAnswer },
                              { label: 'Practical Slides / سلايدات وصور', value: includeSlideSpotters, set: setIncludeSlideSpotters }
                            ].map((opt) => (
                              <label
                                key={opt.label}
                                className={
                                  'flex min-h-9 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold cursor-pointer transition-colors ' +
                                  (opt.value
                                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300')
                                }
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
                          {includeSlideSpotters && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                نمط السلايدات:
                              </span>
                              {(
                                [
                                  { id: 'spotter', label: 'كتابة / توقّع وإظهار (Spotter)' },
                                  { id: 'mcq', label: 'خيارات متعددة (MCQ)' },
                                  { id: 'mixed', label: 'مختلط' }
                                ] as const
                              ).map((st) => (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() => setSlideSpotterStyle(st.id)}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-colors ${
                                    slideSpotterStyle === st.id
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {st.label}
                                </button>
                              ))}
                            </div>
                          )}
                          <div className="pt-2 space-y-1">
                            <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
                              ملاحظات إضافية لتوليد الأسئلة (اختياري)
                            </label>
                            <textarea
                              dir="auto"
                              rows={2}
                              value={extraQuestionNotes}
                              onChange={(e) => setExtraQuestionNotes(e.target.value)}
                              placeholder="مثال: ركّز على شرائح الأنسجة المرضية للقلب بدقة عالية مع تشخيص تفريقي..."
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                            />
                          </div>
                        </div>
                      </div>
                    ) : null}

                    <label className="flex min-h-11 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold dark:border-slate-700 dark:bg-slate-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeArabicTranslation}
                        onChange={(event) => setIncludeArabicTranslation(event.target.checked)}
                      />
                      Include brief Arabic explanations for assessment questions
                    </label>
                  </>
                ) : activeOptionsPopup === 'terms' ? (
                  <div className="space-y-2">
                    <label className="flex min-h-11 items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeTermSynonyms}
                        onChange={(event) => setIncludeTermSynonyms(event.target.checked)}
                      />
                      <span>Include verified medical synonyms when available</span>
                    </label>
                    <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-[11px] leading-relaxed text-emerald-700 dark:text-emerald-300">
                      English term + Arabic translation and definition are always required. IPA, English definition, and English example are also required.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold">Difficulty Level</span>
                      <select
                        value={questionsDifficulty}
                        onChange={(event) =>
                          setQuestionsDifficulty(event.target.value as QuestionsDifficultyMode)
                        }
                        className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                      >
                        <option value="mixed">Mixed (Easy + Medium + Hard)</option>
                        <option value="easy">Easy</option>
                        <option value="medium">Medium</option>
                        <option value="hard">Hard / Exam-level</option>
                      </select>
                    </label>
                    <div className="space-y-2.5">
                      {questionScope !== 'practical_slides' && (
                        <>
                          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                            <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 block">
                              Exam Presets
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              <button type="button" onClick={() => applyExamPreset('clinical_sba')} className="px-2.5 py-1 rounded-lg text-[11px] font-extrabold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500">Clinical SBA</button>
                              {questionScope === 'all' && (
                                <button type="button" onClick={() => applyExamPreset('practical_ospe')} className="px-2.5 py-1 rounded-lg text-[11px] font-extrabold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500">Practical OSPE</button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  applyExamPreset('full_university');
                                  if (questionScope === 'theoretical') setIncludeSlideSpotters(false);
                                }}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-extrabold border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              >
                                {questionScope === 'theoretical' ? 'All 6 Theory Types' : 'Full Exam (All 7)'}
                              </button>
                            </div>
                          </div>

                          <span className="text-xs font-bold block">
                            {questionScope === 'theoretical' ? 'Theory Question Types' : 'Question Types'}
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {[
                              { label: 'Single Choice (MCQ)', value: includeSingleChoice, set: setIncludeSingleChoice },
                              { label: 'Multiple Select', value: includeMultipleChoice, set: setIncludeMultipleChoice },
                              { label: 'True / False', value: includeTrueFalse, set: setIncludeTrueFalse },
                              { label: 'Matching (EMQ)', value: includeMatching, set: setIncludeMatching },
                              { label: 'Fill in the Blank', value: includeFillBlank, set: setIncludeFillBlank },
                              { label: 'Short Answer', value: includeShortAnswer, set: setIncludeShortAnswer },
                              ...(questionScope === 'all'
                                ? [{ label: 'Practical Slides (OSPE)', value: includeSlideSpotters, set: setIncludeSlideSpotters }]
                                : []),
                              { label: 'Clinical Vignettes', value: includeClinicalVignettes, set: setIncludeClinicalVignettes }
                            ].map((opt) => (
                              <label
                                key={opt.label}
                                className={`flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-bold cursor-pointer transition-colors ${
                                  opt.value
                                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950'
                                }`}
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
                        </>
                      )}

                      {(questionScope === 'practical_slides' || (questionScope === 'all' && includeSlideSpotters)) && (
                        <div className="p-2.5 rounded-xl bg-emerald-500/8 border border-emerald-500/25 space-y-2">
                          <div className="space-y-1">
                            <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 block">
                              Slide Answer Style
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(
                                [
                                  { id: 'spotter', label: 'Spotter (Type & Reveal)' },
                                  { id: 'mcq', label: 'MCQ' },
                                  { id: 'mixed', label: 'Mixed' }
                                ] as const
                              ).map((st) => (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() => setSlideSpotterStyle(st.id)}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-colors ${
                                    slideSpotterStyle === st.id
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {st.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="space-y-1 pt-1 border-t border-emerald-500/20">
                            <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 block">
                              Slide Question Focus
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(
                                [
                                  { id: 'identify', label: 'Direct ID (#1, #2)' },
                                  { id: 'conceptual', label: 'Applied / Conceptual' },
                                  { id: 'both', label: 'Mixed (ID + Applied)' }
                                ] as const
                              ).map((fc) => (
                                <button
                                  key={fc.id}
                                  type="button"
                                  onClick={() => setSlideQuestionFocus(fc.id)}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-colors ${
                                    slideQuestionFocus === fc.id
                                      ? 'bg-amber-500 text-slate-950 border-amber-500'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {fc.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                          <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 block">
                            Source Mode
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                { id: 'general', label: 'General Medical' },
                                { id: 'attached_only', label: 'Attached Files Only' }
                              ] as const
                            ).map((sm) => (
                              <button
                                key={sm.id}
                                type="button"
                                onClick={() => setQuestionSourceMode(sm.id)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-colors ${
                                  questionSourceMode === sm.id
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {sm.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                          <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 block">
                            Language
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                { id: 'en_only', label: 'English Only' },
                                { id: 'en_ar_exp', label: 'EN + Brief AR Exp' },
                                { id: 'bilingual', label: 'Bilingual' }
                              ] as const
                            ).map((lm) => (
                              <button
                                key={lm.id}
                                type="button"
                                onClick={() => {
                                  setQuestionLanguageMode(lm.id);
                                  setIncludeArabicTranslation(lm.id !== 'en_only');
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-colors ${
                                  questionLanguageMode === lm.id
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {lm.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="pt-1 space-y-1">
                        <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
                          Extra Notes (Optional)
                        </label>
                        <textarea
                          dir="auto"
                          rows={2}
                          value={extraQuestionNotes}
                          onChange={(e) => setExtraQuestionNotes(e.target.value)}
                          placeholder="مثال: ركّز على شرائح الأنسجة المرضية للقلب بدقة عالية مع تشخيص تفريقي..."
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                        />
                      </div>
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
                  Apply & Close
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
};
