import React, { useDeferredValue, useMemo, useState } from 'react';
import { X, Copy, Check, Sparkles, BookOpen, Languages, Download, Layers, Upload, FileText, FileJson, FileArchive, Network } from 'lucide-react';
import { loadMedicalBlocks, loadMedicalSubjects } from '../services/learningHierarchyService';
import { buildMindMapGenerationPrompt } from '../services/mindMapImportService';
import type { MindMapStyle } from '../types/mindMap';
import {
  MobileSafeInput,
  MobileSafeNumericInput,
  MobileSafeTextarea,
  normalizeNumericDigits
} from './MobileSafeInput';

interface AiContentGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  showToast?: (msg: string, type?: string) => void;
  onOpenPasteModal?: (targetType?: 'terms' | 'topics') => void;
  onOpenUploadModal?: (targetType?: 'terms' | 'topics') => void;
  onOpenMindMapImport?: () => void;
  onOpenQuestionImport?: () => void;
}

type GeneratorMode = 'topic' | 'terms' | 'mindmap' | 'questions';
type TermsOutputFormat = 'text' | 'json' | 'zip';
type PackageOutputFormat = 'json' | 'zip';
type QuestionOutputFormat = 'json' | 'text';

const slugify = (value: string): string =>
  value.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'topic';

export const AiContentGuideModal: React.FC<AiContentGuideModalProps> = ({
  isOpen,
  onClose,
  showToast,
  onOpenPasteModal,
  onOpenUploadModal,
  onOpenMindMapImport,
  onOpenQuestionImport
}) => {
  const [mode, setMode] = useState<GeneratorMode>('topic');
  const [selectedBlockId, setSelectedBlockId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [topicOutputFormat, setTopicOutputFormat] = useState<PackageOutputFormat>('json');
  const [questionOutputFormat, setQuestionOutputFormat] = useState<QuestionOutputFormat>('json');
  const [topicTitleEn, setTopicTitleEn] = useState('');
  const [topicTitleAr, setTopicTitleAr] = useState('');
  const [topicLevel, setTopicLevel] = useState('Intermediate medical student');
  const [topicDepth, setTopicDepth] = useState('Comprehensive');
  const [includeTables, setIncludeTables] = useState(true);
  const [includeDiagrams, setIncludeDiagrams] = useState(true);
  const [includeClinicalNotes, setIncludeClinicalNotes] = useState(true);
  const [includeQuestions, setIncludeQuestions] = useState(true);
  const [questionCountText, setQuestionCountText] = useState('10');
  const [extraInstructions, setExtraInstructions] = useState('');
  const [termDomain, setTermDomain] = useState('General medical and academic English');
  const [termCount, setTermCount] = useState('');
  const [termsOutputFormat, setTermsOutputFormat] = useState<TermsOutputFormat>('text');
  const [includeArabicTranslation, setIncludeArabicTranslation] = useState(false);
  const [mindMapTopic, setMindMapTopic] = useState('');
  const [mindMapNodeCount, setMindMapNodeCount] = useState('');
  const [mindMapStyle, setMindMapStyle] = useState<MindMapStyle>('hierarchical');
  const [mindMapOutputFormat, setMindMapOutputFormat] = useState<'text' | 'file'>('text');
  const [questionTopicId, setQuestionTopicId] = useState('');
  const [copied, setCopied] = useState(false);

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

  const blocks = useMemo(() => isOpen ? loadMedicalBlocks() : [], [isOpen]);
  const subjects = useMemo(() => isOpen ? loadMedicalSubjects() : [], [isOpen]);
  const selectedBlock = blocks.find((item) => item.id === selectedBlockId);
  const availableSubjects = subjects.filter((item) => item.blockId === selectedBlockId);
  const selectedSubject = availableSubjects.find((item) => item.id === selectedSubjectId);
  const hierarchyReady = Boolean(
    selectedBlock &&
      selectedSubject &&
      topicTitleEn.trim() &&
      (!includeQuestions || effectiveQuestionCount >= 1)
  );

  const topicId = 'tp-' + slugify(selectedSubjectId || selectedBlockId || 'topic') + '-' + slugify(deferredTopicTitleEn);
  const topicPrompt = useMemo(() => {
    if (!selectedBlock || !selectedSubject) return '';
    const requestedFeatures = [
      'Use clear, precise academic English throughout. Explanations, mechanisms, clinical correlations, and summaries must be in English.',
      includeArabicTranslation
        ? 'Add concise Arabic translations only in the corresponding optional Arabic fields. Do not duplicate or expand the English explanations in Arabic.'
        : 'English only. Do not generate Arabic translations, Arabic explanations, or bilingual duplicate fields.',
      'Organize the article into logical sections with concise headings and coherent progression.',
      'Include learning objectives, key concepts, mechanisms, clinical correlations, and a concise high-yield summary.',
      includeTables ? 'Include clinically useful comparison tables with explicit column headers and complete rows.' : '',
      includeDiagrams ? 'Include meaningful inline SVG diagrams or flowcharts. SVG must be valid, self-contained, responsive, and contain no external dependencies.' : '',
      includeClinicalNotes ? 'Include clinical pearls, red flags, common exam traps, and practical notes where relevant. Write all notes in English.' : '',
      includeQuestions && effectiveQuestionCount > 0
        ? includeArabicTranslation
          ? 'Add ' + effectiveQuestionCount + ' validated assessment questions using supported UMEDT types. Include accurate English questions and explanations plus concise Arabic translations.'
          : 'Add ' + effectiveQuestionCount + ' validated assessment questions using supported UMEDT types. Use English only; omit all Arabic question, option, and explanation fields.'
        : ''
    ].filter(Boolean);
    const topic = {
      id: topicId,
      blockId: selectedBlock.id,
      subjectId: selectedSubject.id,
      titleEn: deferredTopicTitleEn.trim(),
      ...(includeArabicTranslation && deferredTopicTitleAr.trim()
        ? { titleAr: deferredTopicTitleAr.trim() }
        : {}),
      category: 'Medical',
      sections: [{
        id: 'sec-1',
        headingEn: 'Section title',
        ...(includeArabicTranslation ? { headingAr: 'Optional Arabic section title' } : {}),
        contentBlocks: [
          { id: 'cb-1', type: 'paragraph', order: 1, text: 'English explanation', ...(includeArabicTranslation ? { textAr: 'Optional concise Arabic translation' } : {}) },
          ...(includeTables ? [{ id: 'cb-2', type: 'table', order: 2, titleEn: 'Comparison', ...(includeArabicTranslation ? { titleAr: 'Optional Arabic table title' } : {}), tableHeaders: ['Feature', 'Finding'], tableRows: [['Example', 'Example finding']] }] : []),
          ...(includeClinicalNotes ? [{ id: 'cb-3', type: 'clinical_note', order: 3, titleEn: 'Clinical Pearl', ...(includeArabicTranslation ? { titleAr: 'Optional Arabic clinical note title' } : {}), text: 'English clinical note', ...(includeArabicTranslation ? { textAr: 'Optional concise Arabic translation' } : {}) }] : []),
          ...(includeDiagrams ? [{ id: 'cb-4', type: 'diagram', order: 4, titleEn: 'Mechanism', ...(includeArabicTranslation ? { titleAr: 'Optional Arabic diagram title' } : {}), diagramSvg: '<svg viewBox="0 0 420 160" xmlns="http://www.w3.org/2000/svg">...</svg>' }] : [])
        ]
      }]
    };
    const questions = includeQuestions ? [{
      id: 'q-' + slugify(topicId) + '-1',
      type: 'single_choice',
      blockId: selectedBlock.id,
      subjectId: selectedSubject.id,
      topicId,
      difficulty: 'medium',
      questionEn: 'Clinical vignette and question?',
      ...(includeArabicTranslation ? { questionAr: 'Optional Arabic translation of the question' } : {}),
      options: [
        { key: 'A', textEn: 'Option A', ...(includeArabicTranslation ? { textAr: 'Optional Arabic translation' } : {}) },
        { key: 'B', textEn: 'Option B', ...(includeArabicTranslation ? { textAr: 'Optional Arabic translation' } : {}) }
      ],
      correctOptionKeys: ['A'],
      explanationEn: 'Why A is correct and B is incorrect.',
      ...(includeArabicTranslation ? { explanationAr: 'Optional concise Arabic explanation' } : {}),
      linkedTermIds: []
    }] : [];
    return [
      'You are a medical educator and UMEDT content engineer. Generate one clinically accurate, well-structured learning topic.',
      '',
      'EXISTING LOCAL HIERARCHY — USE THESE RECORDS EXACTLY:',
      JSON.stringify({
        block: { id: selectedBlock.id, code: selectedBlock.code, titleEn: selectedBlock.titleEn },
        subject: { id: selectedSubject.id, blockId: selectedSubject.blockId, code: selectedSubject.code, titleEn: selectedSubject.titleEn }
      }, null, 2),
      '',
      'TOPIC REQUEST:',
      JSON.stringify({ titleEn: deferredTopicTitleEn.trim(), level: topicLevel, depth: topicDepth }, null, 2),
      '',
      'CONTENT REQUIREMENTS:',
      ...requestedFeatures.map((item) => '- ' + item),
      deferredExtraInstructions.trim() ? '- Additional instructions: ' + deferredExtraInstructions.trim() : '',
      '',
      'STRICT UMEDT IMPORT CONTRACT:',
      topicOutputFormat === 'zip'
        ? '- Create one ZIP archive named umedt-topic-package.zip containing one UTF-8 file named topic-package.json with the exact JSON object described below. If ZIP file creation is unavailable, return the exact valid JSON content only.'
        : '- Return exactly one valid JSON object. No Markdown fences, preface, commentary, or trailing text.',
      '- The JSON root must contain "topics" and may contain "questions". Do not include "blocks" or "subjects" arrays.',
      '- Use the exact existing blockId and subjectId above. Never create, rename, infer, or modify a Block or Subject.',
      '- Every topic must include id, blockId, subjectId, titleEn, category, and sections[]. titleAr is optional.',
      '- Every section must include id, headingEn, and contentBlocks[]. headingAr is optional.',
      '- Use only supported content block types: heading, paragraph, table, clinical_note, diagram, image, pdf_viewer, book_reference, exam_link, audio, video, video_link, attachment, question.',
      '- Put all primary content in English fields such as text, titleEn, headingEn, questionEn, and explanationEn.',
      ...(includeArabicTranslation
        ? ['- Arabic is optional supporting metadata only. Add concise Arabic fields (textAr, titleAr, headingAr, questionAr, textAr for options, explanationAr) only where useful. Never replace the English field.']
        : ['- Omit all Arabic fields, including titleAr, headingAr, textAr, questionAr, option textAr, and explanationAr. Do not add Arabic prose anywhere in the generated topic.']),
      '- If the user supplies a lecture PDF or text, use it as the primary source and preserve its teaching sequence where possible. Do not invent media URLs, books, references, citations, files, or checksums. Only include real, verified resources supplied by the user; otherwise omit them.',
      '- Every question must use a supported type, have valid options and correctOptionKeys. Include English explanations; Arabic fields are optional only when requested.',
      '- Do not include dictionary terms in this topic package. UMEDT automatically links the global dictionary to topic text after import.',
      '- Preserve the exact selected hierarchy IDs.',
      '',
      'EXPECTED JSON SHAPE (illustrative fields; replace placeholders with complete content):',
      JSON.stringify({ topics: [topic], ...(includeQuestions ? { questions } : {}) }, null, 2)
    ].filter(Boolean).join('\n');
  }, [selectedBlock, selectedSubject, deferredTopicTitleEn, deferredTopicTitleAr, topicLevel, topicDepth, includeTables, includeDiagrams, includeClinicalNotes, includeQuestions, effectiveQuestionCount, deferredExtraInstructions, topicId, includeArabicTranslation, topicOutputFormat]);

  const termsPrompt = useMemo(() => {
    if (parsedTermCount <= 0 || !deferredTermDomain.trim()) return '';
    const sharedHeader = [
      'You are a medical and academic lexicographer preparing import-ready UMEDT dictionary records.',
      '',
      'Generate exactly ' + parsedTermCount + ' unique English terms for this domain: ' + deferredTermDomain.trim(),
      '',
      includeArabicTranslation
        ? 'Include concise, accurate Arabic translations and definitions in the optional Arabic fields.'
        : 'English only. Do not generate Arabic translations, Arabic definitions, or bilingual duplicate examples.'
    ];
    const sharedRules = [
      'QUALITY AND DEDUPLICATION RULES:',
      '- Do not repeat a term within the output. Normalize case, whitespace, hyphens, and apostrophes when checking duplicates.',
      '- Each term must be one English word or at most two English words. Never use a sentence as a term.',
      '- Do not include blockId, subjectId, topicId, linkedBlockIds, linkedSubjectIds, linkedTopicIds, specialty, or collection-specific hierarchy fields.',
      '- Do not generate blocks, subjects, topics, sentences, questions, or any other record type.',
      '- Use established terminology, precise context-specific definitions, accurate IPA pronunciation, and natural clinical or academic examples.',
      '- Do not fabricate IPA, use circular definitions, or add placeholder examples.'
    ];
    if (termsOutputFormat === 'text') {
      const columns = includeArabicTranslation
        ? [
            'TERM || term || translation || pos || category || definitionAr || definitionEn || exampleEn || exampleAr',
            '- translation: precise Arabic translation.',
            '- definitionAr: concise and accurate Arabic definition.',
            '- definitionEn: concise and accurate English definition.',
            '- exampleEn: natural English clinical or academic sentence.',
            '- exampleAr: accurate Arabic translation of exampleEn.',
            'TERM || Myocardial infarction || احتشاء عضلة القلب || noun || Medical || Irreversible injury and necrosis of cardiac muscle caused by prolonged ischemia. || Early reperfusion reduces myocardial damage after an acute infarction. || تقلل إعادة التروية المبكرة من تلف عضلة القلب بعد الاحتشاء الحاد.'
          ]
        : [
            'TERM || term || pos || category || definitionEn || exampleEn',
            '- Do not include translation or Arabic columns.',
            '- definitionEn: concise, accurate English definition.',
            '- exampleEn: natural English clinical or academic sentence.',
            'TERM || Myocardial infarction || phrase || Medical || Irreversible injury and necrosis of cardiac muscle caused by prolonged ischemia. || Early reperfusion reduces myocardial damage after an acute infarction.'
          ];
      return [
        ...sharedHeader,
        '',
        'OUTPUT FORMAT — DIRECT PIPE-DELIMITED TEXT LINES FOR UMEDT:',
        '- Return only plain text lines, one term per line. No Markdown fences, headers, numbering, or commentary.',
        '- Every line must start with TERM || and use exactly the column order shown below.',
        '- Use the exact column count shown. Do not insert extra pipe characters inside a field.',
        '- pos: noun, verb, adjective, or phrase.',
        '- category: Medical, Academic, or General.',
        ...columns,
        '',
        ...sharedRules
      ].join('\n');
    }
    const record = {
      id: 'term-myocardial-infarction',
      term: 'Myocardial infarction',
      pronunciation: '/ˌmaɪ.oʊˈkɑːr.di.əl ɪnˈfɑːrk.ʃən/',
      definitionEn: 'Irreversible injury and necrosis of cardiac muscle caused by prolonged ischemia.',
      exampleEn: 'Early reperfusion reduces myocardial damage after an acute infarction.',
      examples: [{ en: 'Early reperfusion reduces myocardial damage after an acute infarction.' }],
      ...(includeArabicTranslation ? {
        translation: 'احتشاء عضلة القلب',
        definitionAr: 'تلف وموت غير عكوس في خلايا عضلة القلب نتيجة نقص التروية لفترة كافية.',
        exampleAr: 'تقلل إعادة التروية المبكرة من تلف عضلة القلب بعد الاحتشاء الحاد.',
        examples: [{ en: 'Early reperfusion reduces myocardial damage after an acute infarction.', ar: 'تقلل إعادة التروية المبكرة من تلف عضلة القلب بعد الاحتشاء الحاد.' }]
      } : {})
    };
    const jsonRecordExample = JSON.stringify({ terms: [record] }, null, 2);
    return [
      ...sharedHeader,
      '',
      termsOutputFormat === 'zip'
        ? 'OUTPUT FORMAT — ZIP ARCHIVE FOR UMEDT:'
        : 'OUTPUT FORMAT — JSON FILE FOR UMEDT:',
      termsOutputFormat === 'zip'
        ? '- Create a downloadable UTF-8 archive named umedt-terms.zip containing one file named terms.json. If file creation is unavailable, return the exact valid terms.json content.'
        : '- Return exactly one valid UTF-8 JSON object with a single "terms" array, ready to save as umedt-terms.json.',
      '- Do not include Markdown fences, preface, commentary, or trailing text.',
      '- Use only the fields shown in the example. The Arabic fields are optional and must be omitted when Arabic translation is disabled.',
      '',
      ...sharedRules,
      '',
      'EXPECTED terms.json STRUCTURE:',
      jsonRecordExample
    ].join('\n');
  }, [parsedTermCount, deferredTermDomain, termsOutputFormat, includeArabicTranslation]);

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
    if (!selectedBlock || !selectedSubject || !questionTopicId.trim() || !topicTitleEn.trim() || effectiveQuestionCount < 1) return '';
    const question = {
      id: 'q-' + slugify(questionTopicId) + '-1',
      type: 'single_choice',
      blockId: selectedBlock.id,
      subjectId: selectedSubject.id,
      topicId: questionTopicId.trim(),
      difficulty: 'medium',
      questionEn: 'Clinical vignette and question?',
      ...(includeArabicTranslation ? { questionAr: 'Optional Arabic translation of the question' } : {}),
      options: [
        { key: 'A', textEn: 'Option A', ...(includeArabicTranslation ? { textAr: 'Optional Arabic translation' } : {}) },
        { key: 'B', textEn: 'Option B', ...(includeArabicTranslation ? { textAr: 'Optional Arabic translation' } : {}) },
        { key: 'C', textEn: 'Option C', ...(includeArabicTranslation ? { textAr: 'Optional Arabic translation' } : {}) },
        { key: 'D', textEn: 'Option D', ...(includeArabicTranslation ? { textAr: 'Optional Arabic translation' } : {}) }
      ],
      correctOptionKeys: ['A'],
      explanationEn: 'Explain why the correct option is correct and why each distractor is incorrect.',
      ...(includeArabicTranslation ? { explanationAr: 'Optional concise Arabic explanation' } : {}),
      linkedTermIds: []
    };
    return [
      'You are a medical assessment specialist generating validated UMEDT question records.',
      '',
      'EXISTING LOCAL HIERARCHY — USE THESE IDS EXACTLY:',
      JSON.stringify({
        block: { id: selectedBlock.id, code: selectedBlock.code, titleEn: selectedBlock.titleEn },
        subject: { id: selectedSubject.id, blockId: selectedSubject.blockId, code: selectedSubject.code, titleEn: selectedSubject.titleEn },
        existingTopic: { id: questionTopicId.trim(), titleEn: topicTitleEn.trim() }
      }, null, 2),
      '',
      'QUESTION REQUEST:',
      '- Generate exactly ' + effectiveQuestionCount + ' original, clinically accurate single-best-answer questions.',
      '- Topic focus: ' + topicTitleEn.trim() + '.',
      '- Include a balanced mix of foundational knowledge, mechanisms, clinical interpretation, and exam-level application.',
      '- Each question must have four plausible options (A-D), exactly one correct option, and a detailed English explanation addressing every distractor.',
      questionOutputFormat === 'text'
        ? '- Plain-text output is English only; do not include Arabic translation fields.'
        : includeArabicTranslation
          ? '- Add concise Arabic translations only in optional questionAr, option textAr, and explanationAr fields. English fields remain complete.'
          : '- English only. Omit questionAr, option textAr, and explanationAr fields.',
      '',
      'STRICT UMEDT QUESTION IMPORT CONTRACT:',
      questionOutputFormat === 'text'
        ? '- Return plain UTF-8 text only, with one question per block separated by a blank line. No Markdown fences, preface, commentary, or trailing text.'
        : '- Return exactly one valid JSON object with a single "questions" array. No Markdown fences, preface, commentary, or trailing text.',
      '- Use the exact blockId, subjectId, and existing topicId above. Never create or modify blocks, subjects, or topics.',
      ...(questionOutputFormat === 'text'
        ? [
            '- Follow the app-supported bulk text grammar exactly: Q1: question, then A) option, B) option, C) option, D) option, Answer: B, Explanation: detailed rationale.',
            '- Use exactly four options A-D and one correct answer. Separate questions with one blank line. Do not add blockId, subjectId, topicId, JSON, or Markdown syntax; the app assigns the selected hierarchy defaults.',
            '',
            'EXPECTED TXT SHAPE (illustrative; replace placeholders with complete questions):',
            'Q1: Clinical vignette and question?\\nA) Option A\\nB) Option B\\nC) Option C\\nD) Option D\\nAnswer: A\\nExplanation: Explain why A is correct and why each distractor is incorrect.'
          ]
        : [
            '- Each question must use the supported fields and shape shown below: id, type, blockId, subjectId, topicId, difficulty, questionEn, options, correctOptionKeys, explanationEn, linkedTermIds; Arabic fields are optional only when requested.',
            '- Use type "single_choice" and difficulty "easy", "medium", or "hard".',
            '- Every option must have a unique key and non-empty textEn. correctOptionKeys must contain exactly one existing option key.',
            '- Do not include dictionary terms or any unrelated record type.',
            '',
            'EXPECTED JSON SHAPE (illustrative; replace placeholders with complete questions):',
            JSON.stringify({ questions: [question] }, null, 2)
          ])
    ].join('\n');
  }, [selectedBlock, selectedSubject, questionTopicId, topicTitleEn, effectiveQuestionCount, includeArabicTranslation, questionOutputFormat]);

  const generatedPrompt = mode === 'topic'
    ? topicPrompt
    : mode === 'terms'
    ? termsPrompt
    : mode === 'mindmap'
    ? mindMapPrompt
    : questionsPrompt;
  const promptReady = mode === 'topic'
    ? hierarchyReady
    : mode === 'terms'
    ? termDomain.trim().length > 0 && parsedTermCount > 0
    : mode === 'mindmap'
    ? mindMapTopic.trim().length > 0
    : Boolean(selectedBlock && selectedSubject && questionTopicId.trim() && topicTitleEn.trim() && effectiveQuestionCount > 0);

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
    anchor.download = mode === 'topic'
      ? 'UMEDT_Topic_Prompt_' + slugify(topicTitleEn) + '_' + topicOutputFormat.toUpperCase() + '.txt'
      : mode === 'terms'
      ? 'UMEDT_Global_Terms_Prompt_' + termsOutputFormat.toUpperCase() + '.txt'
      : mode === 'mindmap'
      ? 'UMEDT_Mind_Map_Prompt_' + slugify(mindMapTopic) + '.txt'
      : 'UMEDT_Questions_Prompt_' + slugify(questionTopicId) + '_' + questionOutputFormat.toUpperCase() + '.txt';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    showToast?.('تم تنزيل ملف البرومبت', 'success');
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
      <section className="w-full max-w-3xl max-h-[92dvh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden" onClick={(event) => event.stopPropagation()}>
        <header className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0"><Sparkles className="w-5 h-5" /></span>
            <div className="min-w-0">
              <h2 className="font-extrabold text-slate-900 dark:text-white">مركز توليد محتوى UMEDT</h2>
              <p className="text-xs text-slate-500">أربعة مسارات مستقلة لتوليد بيانات UMEDT</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"><X className="w-4 h-4" /></button>
        </header>

        <div className="p-3 sm:p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
            <button type="button" onClick={() => setMode('topic')} className={'rounded-xl px-3 py-3 text-sm font-extrabold flex items-center justify-center gap-2 ' + (mode === 'topic' ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm' : 'text-slate-600 dark:text-slate-300')}>
              <BookOpen className="w-4 h-4" /> توليد موضوع
            </button>
            <button type="button" onClick={() => setMode('terms')} className={'rounded-xl px-3 py-3 text-sm font-extrabold flex items-center justify-center gap-2 ' + (mode === 'terms' ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm' : 'text-slate-600 dark:text-slate-300')}>
              <Languages className="w-4 h-4" /> توليد مصطلحات
            </button>
            <button type="button" onClick={() => setMode('mindmap')} className={'rounded-xl px-3 py-3 text-sm font-extrabold flex items-center justify-center gap-2 ' + (mode === 'mindmap' ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm' : 'text-slate-600 dark:text-slate-300')}>
              <Network className="w-4 h-4" /> خريطة ذهنية
            </button>
            <button type="button" onClick={() => setMode('questions')} className={'rounded-xl px-3 py-3 text-sm font-extrabold flex items-center justify-center gap-2 ' + (mode === 'questions' ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-sm' : 'text-slate-600 dark:text-slate-300')}>
              <FileText className="w-4 h-4" /> أسئلة
            </button>
          </div>

          {mode === 'topic' ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
                <div className="flex items-center gap-2"><Layers className="w-4 h-4 text-emerald-600" /><h3 className="text-sm font-extrabold">الموقع التعليمي المحلي</h3></div>
                <p className="text-xs text-slate-500">اختر البلوك والمادة الموجودين مسبقاً في التطبيق. هذه البوابة لا تنشئهما ولا تعدلهما.</p>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs font-bold">البلوك</span>
                    <select value={selectedBlockId} onChange={(event) => { setSelectedBlockId(event.target.value); setSelectedSubjectId(''); }} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm">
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
                    <select value={selectedSubjectId} onChange={(event) => setSelectedSubjectId(event.target.value)} disabled={!selectedBlockId} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm disabled:opacity-50">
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
                {blocks.length === 0 ? <p className="text-xs text-amber-600">لا توجد بلوكات محلية. أنشئ البلوك والمادة من إدارة البلوكات والمواد أولاً.</p> : null}
                {selectedBlockId && availableSubjects.length === 0 ? <p className="text-xs text-amber-600">لا توجد مادة تابعة لهذا البلوك. أضف المادة محلياً أولاً.</p> : null}
                {selectedSubject ? <p className="text-[11px] text-emerald-700 dark:text-emerald-300">سيُستخدم المعرّفان المحليان: {selectedBlock?.id} / {selectedSubject.id}</p> : null}
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
                <h3 className="text-sm font-extrabold">بيانات الموضوع</h3>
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
                  {includeArabicTranslation ? <label className="space-y-1 block">
                    <span className="text-xs font-bold">Arabic topic title (optional)</span>
                    <MobileSafeInput
                      value={topicTitleAr}
                      onValueChange={setTopicTitleAr}
                      placeholder="المتلازمة التاجية الحادة"
                      className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-right focus:outline-none focus:border-emerald-500"
                      dir="auto"
                    />
                  </label> : null}
                  <label className="space-y-1 block"><span className="text-xs font-bold">المستوى العلمي</span><select value={topicLevel} onChange={(event) => setTopicLevel(event.target.value)} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"><option>Basic medical student</option><option>Intermediate medical student</option><option>Advanced medical student</option><option>Clinical / Internship level</option></select></label>
                  <label className="space-y-1 block"><span className="text-xs font-bold">عمق الشرح</span><select value={topicDepth} onChange={(event) => setTopicDepth(event.target.value)} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"><option>Concise</option><option>Comprehensive</option><option>Detailed</option></select></label>
                  <label className="space-y-1 block"><span className="text-xs font-bold">صيغة الإخراج</span><select value={topicOutputFormat} onChange={(event) => setTopicOutputFormat(event.target.value as PackageOutputFormat)} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"><option value="json">JSON مباشر</option><option value="zip">ملف ZIP يحتوي JSON</option></select></label>
                </div>
                <label className="flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold dark:border-slate-700 dark:bg-slate-950">
                  <input type="checkbox" checked={includeArabicTranslation} onChange={(event) => setIncludeArabicTranslation(event.target.checked)} />
                  Include concise Arabic translations (optional; all explanations stay in English)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { label: 'جداول مقارنة', value: includeTables, set: setIncludeTables },
                    { label: 'رسوم SVG', value: includeDiagrams, set: setIncludeDiagrams },
                    { label: 'ملاحظات سريرية', value: includeClinicalNotes, set: setIncludeClinicalNotes },
                    { label: 'أسئلة MCQ', value: includeQuestions, set: setIncludeQuestions }
                  ].map((option) => <label key={option.label} className="flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs font-bold"><input type="checkbox" checked={option.value} onChange={(event) => option.set(event.target.checked)} />{option.label}</label>)}
                </div>
                {includeQuestions ? (
                  <div className="flex flex-wrap items-center gap-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <label className="flex items-center gap-2 text-xs font-bold">
                      <span>عدد الأسئلة (1 - 100)</span>
                      <MobileSafeNumericInput
                        value={questionCountText}
                        onRawChange={setQuestionCountText}
                        min={1}
                        max={100}
                        fallbackOnBlur={10}
                        placeholder="10"
                        className="w-24 min-h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono font-bold text-center focus:outline-none focus:border-emerald-500"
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
              <h3 className="text-sm font-extrabold">قاموس المصطلحات العام</h3>
              <p className="text-xs text-slate-500">هذا المسار مستقل عن أي بلوك أو مادة أو موضوع. ستُستورد المصطلحات إلى القاموس المحلي، ويمكن ربطها تلقائياً بنصوص المواضيع.</p>
              <label className="space-y-1 block">
                <span className="text-xs font-bold">مجال المصطلحات (وصف حر وليس ارتباطاً هرمياً)</span>
                <MobileSafeInput
                  value={termDomain}
                  onValueChange={setTermDomain}
                  className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm focus:outline-none focus:border-emerald-500"
                  dir="auto"
                />
              </label>
              <label className="flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold dark:border-slate-700 dark:bg-slate-950">
                <input type="checkbox" checked={includeArabicTranslation} onChange={(event) => setIncludeArabicTranslation(event.target.checked)} />
                Include Arabic translations (optional)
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
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">صيغة توليد المصطلحات المطلوبة</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">نصوص مباشرة + صيغتا ملفات فقط (.json و .zip)</span>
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
                        <span className={'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ' + (active ? 'bg-emerald-600 text-white' : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300')}>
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

              <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-3 text-xs text-slate-600 dark:text-slate-300">{includeArabicTranslation ? 'Each record includes an English term, Arabic translation, English definition, and optional Arabic definition and example.' : 'Each record contains an English term, English definition, pronunciation, and an English example. Arabic fields are omitted.'} Duplicate terms are merged or skipped during import.</div>
            </div>
          ) : mode === 'mindmap' ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
              <h3 className="text-sm font-extrabold">إعداد الخريطة الذهنية</h3>
              <p className="text-xs text-slate-500">يستخدم هذا المسار مولّد البرومبت الرسمي نفسه المستخدم في صفحة إنشاء الخرائط، دون نسخ مخطط أو إنشاء مسار استيراد جديد.</p>
              <label className="space-y-1 block">
                <span className="text-xs font-bold">عنوان / موضوع الخريطة *</span>
                <MobileSafeInput value={mindMapTopic} onValueChange={setMindMapTopic} placeholder="e.g. Cardiovascular Pathology" className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left" dir="ltr" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">عدد العقد (اختياري)</span>
                  <MobileSafeNumericInput value={mindMapNodeCount} onRawChange={setMindMapNodeCount} min={3} max={80} placeholder="Automatic" className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm" />
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">نمط الخريطة</span>
                  <select value={mindMapStyle} onChange={(event) => setMindMapStyle(event.target.value as MindMapStyle)} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm">
                    <option value="hierarchical">Hierarchical</option><option value="radial">Radial</option><option value="medical_flow">Medical flow</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">صيغة الإخراج</span>
                  <select value={mindMapOutputFormat} onChange={(event) => setMindMapOutputFormat(event.target.value as 'text' | 'file')} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm">
                    <option value="text">Raw JSON text</option><option value="file">Downloadable JSON file</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold">
                  <input type="checkbox" checked={includeArabicTranslation} onChange={(event) => setIncludeArabicTranslation(event.target.checked)} />
                  Arabic node sublabels
                </label>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
              <h3 className="text-sm font-extrabold">توليد أسئلة لموضوع محفوظ</h3>
              <p className="text-xs text-slate-500">هذا المسار ينشئ سجلات أسئلة فقط ويربطها بموضوع موجود. لن ينشئ أو يعدّل موضوعاً أو بلوكاً أو مادة.</p>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">البلوك الموجود *</span>
                  <select value={selectedBlockId} onChange={(event) => { setSelectedBlockId(event.target.value); setSelectedSubjectId(''); }} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm">
                    <option value="">اختر بلوكاً محفوظاً</option>
                    {blocks.map((block) => <option key={block.id} value={block.id}>{block.code} — {block.titleAr || block.titleEn}</option>)}
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">المادة الموجودة *</span>
                  <select value={selectedSubjectId} onChange={(event) => setSelectedSubjectId(event.target.value)} disabled={!selectedBlockId} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm disabled:opacity-50">
                    <option value="">اختر مادة تابعة للبلوك</option>
                    {availableSubjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.code} — {subject.titleAr || subject.titleEn}</option>)}
                  </select>
                </label>
              </div>
              <label className="space-y-1 block">
                <span className="text-xs font-bold">معرّف الموضوع الموجود (topicId) *</span>
                <MobileSafeInput value={questionTopicId} onValueChange={setQuestionTopicId} placeholder="Paste the exact existing topic ID" className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left" dir="ltr" />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs font-bold">عنوان الموضوع لتحديد نطاق الأسئلة *</span>
                <MobileSafeInput value={topicTitleEn} onValueChange={setTopicTitleEn} placeholder="e.g. Acute Coronary Syndrome" className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-left" dir="ltr" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-bold">عدد الأسئلة (1–100)</span>
                  <MobileSafeNumericInput value={questionCountText} onRawChange={setQuestionCountText} min={1} max={100} placeholder="10" className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm" />
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold">
                  <input type="checkbox" checked={includeArabicTranslation} onChange={(event) => setIncludeArabicTranslation(event.target.checked)} />
                  Arabic translations (optional)
                </label>
                <label className="space-y-1 block col-span-2"><span className="text-xs font-bold">صيغة الإخراج</span><select value={questionOutputFormat} onChange={(event) => setQuestionOutputFormat(event.target.value as PackageOutputFormat)} className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"><option value="json">JSON مباشر</option><option value="text">TXT نصي متوافق مع مستورد الأسئلة</option></select></label>
              </div>
              {selectedBlock && selectedSubject ? <p className="text-[11px] text-emerald-700 dark:text-emerald-300">سيتم استخدام المعرّفين: {selectedBlock.id} / {selectedSubject.id}</p> : null}
            </div>
          )}

          <section className="rounded-2xl bg-slate-950 text-slate-100 p-3 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div><div className="text-sm font-extrabold">{mode === 'topic' ? 'البرومبت النهائي للموضوع' : mode === 'terms' ? 'البرومبت النهائي للمصطلحات' : mode === 'mindmap' ? 'البرومبت الرسمي للخريطة الذهنية' : 'البرومبت النهائي للأسئلة'}</div><p className="text-[11px] text-slate-400">جاهز للنسخ إلى ChatGPT أو Gemini أو أي نموذج آخر</p></div>
              <span className="text-[10px] rounded-full bg-emerald-500/15 text-emerald-300 px-2.5 py-1">
                {mode === 'topic'
                  ? topicOutputFormat === 'zip' ? 'TOPIC ZIP' : 'TOPIC JSON'
                  : mode === 'terms'
                  ? termsOutputFormat === 'text' ? 'TERMS TEXT' : termsOutputFormat === 'zip' ? 'TERMS ZIP' : 'GLOBAL TERMS JSON'
                  : mode === 'mindmap'
                  ? 'OFFICIAL MIND MAP JSON'
                  : questionOutputFormat === 'text' ? 'QUESTIONS TXT' : 'QUESTIONS JSON'}
              </span>
            </div>
            <pre dir={promptReady ? 'ltr' : 'rtl'} className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-900 p-3 text-[11px] leading-relaxed text-emerald-100">{promptReady ? generatedPrompt : mode === 'topic' ? 'أكمل اختيار البلوك والمادة وعنوان الموضوع لعرض البرومبت النهائي.' : mode === 'terms' ? 'أدخل مجال المصطلحات وعدد المصطلحات المطلوب لعرض البرومبت النهائي.' : mode === 'mindmap' ? 'أدخل عنوان الخريطة لعرض البرومبت الرسمي.' : 'اختر البلوك والمادة، ثم أدخل topicId الموجود وعنوان الموضوع وعدد الأسئلة.'}</pre>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!promptReady} onClick={() => void copyPrompt()} className="min-h-10 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white disabled:opacity-40 flex items-center gap-2">{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied ? 'تم النسخ' : 'نسخ البرومبت'}</button>
              <button type="button" disabled={!promptReady} onClick={downloadPrompt} className="min-h-10 rounded-xl bg-slate-800 px-4 text-xs font-extrabold text-white disabled:opacity-40 flex items-center gap-2"><Download className="w-4 h-4" />تنزيل TXT</button>
            </div>
          </section>

          <div className="rounded-xl bg-sky-500/5 border border-sky-500/20 p-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {mode === 'terms' && termsOutputFormat === 'text'
                ? 'بعد توليد الأسطر النصية من الذكاء الاصطناعي، انسخها والصقها مباشرة داخل التطبيق.'
                : mode === 'mindmap'
                ? 'استخدم مسار استيراد الخرائط الرسمي من صفحة الخرائط الذهنية؛ لم يتم تغيير أي منطق للاستيراد أو العرض.'
                : mode === 'questions'
                ? 'افتح مستورد الأسئلة المخصص للتحقق من صيغة الأسئلة وربطها بالموضوع قبل الحفظ.'
                : 'بعد أن ينتج الذكاء الاصطناعي النصوص أو ملف JSON / ZIP، استورده محلياً من التطبيق.'}
            </p>
            <div className="flex gap-2">
              {mode === 'mindmap' && onOpenMindMapImport ? <button type="button" onClick={() => { onClose(); onOpenMindMapImport(); }} className="min-h-9 px-3 rounded-lg bg-sky-600 text-white text-xs font-bold flex items-center gap-1"><Upload className="w-3.5 h-3.5" />فتح مستورد الخرائط</button> : null}
              {mode === 'questions' && onOpenQuestionImport ? <button type="button" onClick={() => { onClose(); onOpenQuestionImport(); }} className="min-h-9 px-3 rounded-lg bg-sky-600 text-white text-xs font-bold flex items-center gap-1"><Upload className="w-3.5 h-3.5" />فتح مستورد الأسئلة</button> : null}
              {mode !== 'mindmap' && mode !== 'questions' && onOpenPasteModal ? <button type="button" onClick={() => { onClose(); onOpenPasteModal(mode === 'terms' ? 'terms' : 'topics'); }} className="min-h-9 px-3 rounded-lg bg-sky-600 text-white text-xs font-bold">لصق النص</button> : null}
              {mode !== 'mindmap' && mode !== 'questions' && onOpenUploadModal ? <button type="button" onClick={() => { onClose(); onOpenUploadModal(mode === 'terms' ? 'terms' : 'topics'); }} className="min-h-9 px-3 rounded-lg bg-slate-800 text-white text-xs font-bold flex items-center gap-1"><Upload className="w-3.5 h-3.5" />رفع ملف (.json / .zip)</button> : null}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
