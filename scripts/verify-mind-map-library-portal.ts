import fs from 'node:fs';
import path from 'node:path';
import { parseMindMapInput, MIND_MAP_AI_PROMPTS, buildMindMapGenerationPrompt } from '../src/services/mindMapImportService';
import { computeMindMapLayout } from '../src/services/mindMapLayoutEngine';
import { buildStandaloneMindMapSvg } from '../src/services/mindMapStorageService';
import { parseAndValidateBulkQuestionsText } from '../src/services/quizEngineService';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error('MIND MAP LIBRARY TEST FAILED: ' + message);
}

const canonicalPrompt = MIND_MAP_AI_PROMPTS.json;
const schemaStart = canonicalPrompt.indexOf('{', canonicalPrompt.indexOf('REQUIRED JSON STRUCTURE:'));
const schemaEnd = canonicalPrompt.indexOf('\n\nDATA AND CONTENT RULES:', schemaStart);
assert(schemaStart >= 0 && schemaEnd > schemaStart, 'Canonical prompt must contain one JSON schema example.');
const schema = JSON.parse(canonicalPrompt.slice(schemaStart, schemaEnd));
const schemaIds = new Set<string>(schema.nodes.map((node: { id: string }) => node.id));
assert(schema.nodes.filter((node: { parentId: string | null }) => node.parentId === null).length === 1, 'Canonical schema must contain exactly one root.');
assert(schema.nodes.every((node: { parentId: string | null }) => node.parentId === null || schemaIds.has(node.parentId)), 'Canonical schema parent references must resolve.');
assert(schema.edges.every((edge: { sourceId: string; targetId: string }) => schemaIds.has(edge.sourceId) && schemaIds.has(edge.targetId)), 'Canonical schema edge references must resolve.');
const canonicalParsed = parseMindMapInput(JSON.stringify(schema));
assert(canonicalParsed.success && canonicalParsed.document?.nodes.length === schema.nodes.length, 'Canonical prompt JSON must be fully readable by the UMEDT importer.');
assert(canonicalParsed.document?.edges.length === schema.edges.length, 'Canonical prompt relationships must survive importer parsing.');
const configuredTextPrompt = buildMindMapGenerationPrompt({ topic: 'Atherosclerosis', nodeCount: 32, style: 'hierarchical', outputFormat: 'text' });
assert(configuredTextPrompt.includes('Atherosclerosis') && configuredTextPrompt.includes('Target 32 nodes total') && configuredTextPrompt.includes('"style": "hierarchical"'), 'Configured prompt must include topic, requested node count, and selected layout.');
const configuredFilePrompt = buildMindMapGenerationPrompt({ topic: 'Myocardial Infarction', nodeCount: 18, style: 'medical_flow', outputFormat: 'file' });
assert(configuredFilePrompt.includes('medical-mind-map.json') && configuredFilePrompt.includes('Myocardial Infarction') && configuredFilePrompt.includes('"style": "medical_flow"'), 'File prompt must request a downloadable JSON file with the selected topic and layout.');
const optionalCountPrompt = buildMindMapGenerationPrompt({ topic: 'Heart Failure', style: 'hierarchical', outputFormat: 'text' });
assert(optionalCountPrompt.includes('Heart Failure') && optionalCountPrompt.includes('Choose the number of nodes') && !optionalCountPrompt.includes('Target '), 'Node count must remain optional when omitted.');
const englishOnlyPrompt = buildMindMapGenerationPrompt({ topic: 'Atherosclerosis', style: 'hierarchical', outputFormat: 'text' });
assert(englishOnlyPrompt.includes('English only') && englishOnlyPrompt.includes('Omit the sublabel property') && !englishOnlyPrompt.includes('احتشاء'), 'Mind-map prompts must default to English-only without Arabic translation requirements.');
const bilingualPrompt = buildMindMapGenerationPrompt({ topic: 'Atherosclerosis', style: 'hierarchical', outputFormat: 'text', includeArabicTranslation: true });
assert(bilingualPrompt.includes('concise Arabic translation') && bilingualPrompt.includes('English'), 'Arabic translation must be an explicit optional prompt setting.');

const longExplanation = Array.from({ length: 120 }, (_, i) => `Paragraph ${i + 1}: detailed medical explanation.`).join('\\n\\n');
const parsed = parseMindMapInput(JSON.stringify({
  title: 'Hypertension',
  style: 'hierarchical',
  nodes: [
    { id: 'root', label: 'Hypertension', parentId: null, role: 'root', shape: 'pill', color: '#0f766e' },
    { id: 'n1', label: 'Pathophysiology', parentId: 'root', role: 'mechanism', shape: 'diamond', color: '#2563eb', note: longExplanation }
  ],
  edges: [{ id: 'e1', sourceId: 'root', targetId: 'n1', label: 'causes' }]
}));
assert(parsed.success && Boolean(parsed.document), 'JSON map should be recognized.');
const doc = parsed.document!;
assert(Boolean(doc.nodes[1].note) && doc.nodes[1].note!.length > 3000 && doc.nodes[1].note!.startsWith('Paragraph 1: detailed medical explanation.') && doc.nodes[1].note!.includes('\\n\\n'), 'Long node explanation must be preserved without truncation.');
assert(doc.nodes[0].shape === 'pill' && doc.nodes[0].color === '#0f766e', 'Root shape and color must be preserved.');
assert(doc.nodes[1].shape === 'diamond' && doc.nodes[1].color === '#2563eb', 'Child shape and color must be preserved.');
const svg = buildStandaloneMindMapSvg(doc, computeMindMapLayout(doc));
assert(svg.includes('<polygon') && svg.includes('fill="#2563eb"'), 'Custom shape and color must render in SVG.');

const collisionDoc = {
  ...doc,
  style: 'hierarchical' as const,
  nodes: [
    { id: 'root', label: 'Root', parentId: null, role: 'root' as const },
    { id: 'a', label: 'Branch A', parentId: 'root', role: 'concept' as const, position: { x: 0, y: 0 } },
    { id: 'b', label: 'Branch B', parentId: 'root', role: 'concept' as const, position: { x: 0, y: 0 } },
    { id: 'a1', label: 'Child A1', parentId: 'a', role: 'mechanism' as const, position: { x: 0, y: 0 } },
    { id: 'b1', label: 'Child B1', parentId: 'b', role: 'mechanism' as const, position: { x: 0, y: 0 } }
  ],
  edges: []
};
const collisionLayout = computeMindMapLayout(collisionDoc);
for (let i = 0; i < collisionLayout.nodes.length; i++) {
  for (let j = i + 1; j < collisionLayout.nodes.length; j++) {
    const a = collisionLayout.nodes[i];
    const b = collisionLayout.nodes[j];
    const overlapX = Math.abs(a.x - b.x) < (a.width + b.width) / 2 + 16;
    const overlapY = Math.abs(a.y - b.y) < (a.height + b.height) / 2 + 16;
    assert(!(overlapX && overlapY), 'Visible node cards must not overlap after layout collision resolution.');
  }
}
const parentAwareSvg = buildStandaloneMindMapSvg(collisionDoc, collisionLayout);
assert(parentAwareSvg.includes('↳ Root') || parentAwareSvg.includes('↳ Branch'), 'Child cards must display their parent label.');

const studioPath = path.join(process.cwd(), 'src/components/MindMapStudioModal.tsx');
const studio = fs.readFileSync(studioPath, 'utf8');
assert(studio.includes("useState<'list' | 'create' | 'import' | 'canvas' | 'viewer'>('list')"), 'The dedicated mind-map page must support a direct fullscreen viewer mode.');
assert(studio.includes("setStudioMode('viewer')") && studio.includes('<MindMapFullScreenViewer'), 'Selecting a saved map must open the fullscreen viewer directly.');
assert(studio.includes("setStudioMode('canvas')") && studio.includes('onEdit={() => setStudioMode(\'canvas\')}'), 'Editing must remain available through an explicit viewer action.');
assert(studio.includes('sortMode') && studio.includes('localeCompare') && studio.includes("sortMode === 'created'"), 'Mind maps must be sortable by name and timestamps.');
assert(studio.includes('CalendarClock') && studio.includes('Clock3'), 'Map cards must show creation and last-update timestamps.');
assert(studio.includes('إنشاء يدوي') && studio.includes('استيراد خريطة'), 'The compact add menu must expose only manual creation and import.');
assert(studio.includes('creationTopicId') && studio.includes('importLinkedTopicId'), 'Manual creation and import must independently support topic linking.');
assert(studio.includes('InteractiveMindMapCanvas') && studio.includes('نمط التخطيط'), 'Manual maps must open in the interactive editor with layout settings.');
assert(studio.includes('حفظ الخريطة') && studio.includes('handleSaveActiveMap'), 'The active mind-map editor must expose an explicit save action.');
const promptStudioPath = path.join(process.cwd(), 'src/components/AiContentGuideModal.tsx');
const promptStudio = fs.readFileSync(promptStudioPath, 'utf8');
assert(
  !studio.includes('buildMindMapGenerationPrompt') &&
    promptStudio.includes('buildMindMapGenerationPrompt'),
  'Mind-map prompt generation must exist only in the centralized prompt studio.'
);
assert(
  promptStudio.includes("const [mindMapNodeCount, setMindMapNodeCount] = useState('')") &&
    promptStudio.includes('value={mindMapNodeCount}') &&
    promptStudio.includes('placeholder="Automatic"') &&
    promptStudio.includes('...(parsedNodeCount && Number.isSafeInteger(Number(parsedNodeCount)) ? { nodeCount: Number(parsedNodeCount) } : {})'),
  'The centralized AI prompt studio must keep mind-map node count optional and omit it when cleared.'
);
assert(
  promptStudio.includes("questionOutputFormat === 'text'") &&
    promptStudio.includes('EXPECTED TXT SHAPE') &&
    promptStudio.includes('Answer: A') &&
    promptStudio.includes('Explanation:'),
  'Question TXT prompts must follow the parser-supported bulk question grammar.'
);
assert(studio.includes('parseMindMapInput') && studio.includes('رفع ملف'), 'The dedicated import page must parse pasted content and uploaded files.');
const viewerPath = path.join(process.cwd(), 'src/components/MindMapFullScreenViewer.tsx');
const viewer = fs.readFileSync(viewerPath, 'utf8');
assert(viewer.includes('window.history.replaceState') && viewer.includes('delete nextHistoryState.umedtMindMapViewer'), 'Opening the editor must replace the viewer history state without navigating back and closing the parent studio.');
assert(viewer.includes("max-h-[min(48dvh,420px)]") && viewer.includes('text-[15px]') && viewer.includes('إظهار الشرح') && viewer.includes('إخفاء الشرح'), 'Selected-node explanation must use a larger scrollable sheet with a single show/hide control.');
assert(viewer.includes("type SheetSnapState = 'minimized' | 'expanded'"), 'Explanation sheet must not expose redundant intermediate size modes.');
const libraryPath = path.join(process.cwd(), 'src/components/LibraryView.tsx');
const library = fs.readFileSync(libraryPath, 'utf8');
assert(!library.includes('LibraryMindMapsPortal') && !library.includes('setIsMindMapsPortalOpen'), 'Library must not expose a separate mind-map manager.');
assert(library.includes('مركز استيراد البيانات') && library.includes("setQuizInitialInputMode('paste_text')") && library.includes("setQuizInitialInputMode('file_import')") && library.includes('استيراد خريطة'), 'The unified import center must route all content types to their official import workflows.');
assert(library.includes('onOpenImportCenter'), 'The prompt studio must return to the unified import center rather than opening a parallel importer.');
assert(library.includes('onOpenMindMapCreate') && library.includes('onOpenTopicCreator') && library.includes('initialInputMode'), 'The unified center must provide manual creation and the selected question import mode.');
assert(library.includes('showBuilderTab={isQuizBuilderOpen}'), 'The quiz runner must not expose question creation outside the central content workflow.');
assert(library.includes('{hasLoadedAiGuide &&') && library.includes('lazy(() => import(\'./AiContentGuideModal\')'), 'The AI prompt studio must be code-split and loaded only after the user opens it.');
assert(studio.includes("initialMode?: 'list' | 'create' | 'import'") && studio.includes('onOpenContentCenter'), 'Map creation and import controls must route through the central content workflow.');
assert((studio.match(/if \(onOpenContentCenter\) \{ onOpenContentCenter\(\); return; \}/g) || []).length >= 4, 'Desktop, mobile, and canvas map creation/import actions must use the central entry point.');
const quizModal = fs.readFileSync(path.join(process.cwd(), 'src/components/QuizCenterModal.tsx'), 'utf8');
const topicsHub = fs.readFileSync(path.join(process.cwd(), 'src/components/TopicsHub.tsx'), 'utf8');
assert(quizModal.includes('initialInputMode || \'manual\'') && quizModal.includes('showBuilderTab'), 'The quiz importer must open in the selected manual, paste, or file mode.');
assert(topicsHub.includes("opts?.tab === 'builder' && onOpenContentCenter") && topicsHub.includes('showBuilderTab={false}') && topicsHub.includes('initialCreateTopic'), 'Topic display actions must route question creation and topic creation through the central content workflow.');
const textQuestionSample = [
  'Q1: Which mechanism best explains the clinical finding?',
  'A) Mechanism A',
  'B) Mechanism B',
  'C) Mechanism C',
  'D) Mechanism D',
  'Answer: B',
  'Explanation: Mechanism B explains the finding; the other options do not match the pathophysiology.'
].join('\n');
const parsedTextQuestion = parseAndValidateBulkQuestionsText(textQuestionSample, {
  blockId: 'test-block',
  subjectId: 'test-subject',
  topicId: 'test-topic',
  terms: []
});
assert(parsedTextQuestion.valid && parsedTextQuestion.questions.length === 1, 'The selected TXT question output must pass the official UMEDT bulk-question importer.');
assert(library.includes('mindMapCount') && library.includes('إجمالي الخرائط المحفوظة'), 'Library may show only the mind-map count summary.');
assert(!fs.existsSync(path.join(process.cwd(), 'src/components/LibraryMindMapsPortal.tsx')), 'Legacy duplicate Library mind-map portal must be removed.');
const clipboardPath = path.join(process.cwd(), 'android/app/src/main/java/org/umed2/dictengine/UMEDTClipboardMonitorService.java');
const clipboardService = fs.readFileSync(clipboardPath, 'utf8');
assert(clipboardService.includes('getRecentSelectedText(5000L)') && clipboardService.includes('isSingleWordLookup(selectedWord)'), 'Confirmed copy events must fall back to the fresh single-word selection when Android blocks clipboard reads.');
console.log('[PASS] Central mind-map manager, optional node count, explicit save, and copy-triggered translation fallback.');
