import {
  MIND_MAP_CARD_SHAPES,
  MindMapNodeShape,
  buildMindMapShapePathD
} from '../types/mindMap';

export type DrawingToolType =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'text'
  | 'shape'
  | 'arrow'
  | 'line'
  | 'move';

export type MedicalDrawingStampId =
  | MindMapNodeShape
  | 'lungs'
  | 'brain'
  | 'kidney'
  | 'stomach'
  | 'ecg_wave'
  | 'dna'
  | 'cell'
  | 'capsule';

export interface MedicalDrawingStampMeta {
  id: MedicalDrawingStampId;
  labelAr: string;
  category: 'anatomy' | 'card_shapes';
  defaultColor: string;
}

export const MEDICAL_DRAWING_STAMPS: ReadonlyArray<MedicalDrawingStampMeta> = [
  { id: 'heart', labelAr: 'Anatomical Heart', category: 'anatomy', defaultColor: '#e11d48' },
  { id: 'lungs', labelAr: 'Lungs & Respiratory', category: 'anatomy', defaultColor: '#fb7185' },
  { id: 'brain', labelAr: 'Brain & Nervous System', category: 'anatomy', defaultColor: '#a855f7' },
  { id: 'kidney', labelAr: 'Kidney & Renal Tract', category: 'anatomy', defaultColor: '#d97706' },
  { id: 'stomach', labelAr: 'Stomach & GI Tract', category: 'anatomy', defaultColor: '#ea580c' },
  { id: 'ecg_wave', labelAr: 'ECG Waveform', category: 'anatomy', defaultColor: '#10b981' },
  { id: 'cell', labelAr: 'Biological Cell', category: 'anatomy', defaultColor: '#06b6d4' },
  { id: 'dna', labelAr: 'DNA Double Helix', category: 'anatomy', defaultColor: '#3b82f6' },
  { id: 'capsule', labelAr: 'Drug Capsule', category: 'anatomy', defaultColor: '#14b8a6' },
  { id: 'shield', labelAr: 'Immune Shield', category: 'card_shapes', defaultColor: '#0284c7' },
  { id: 'cross', labelAr: 'Medical Cross', category: 'card_shapes', defaultColor: '#dc2626' },
  { id: 'cloud', labelAr: 'Neural Cloud', category: 'card_shapes', defaultColor: '#6366f1' },
  { id: 'octagon', labelAr: 'Alert Octagon', category: 'card_shapes', defaultColor: '#b91c1c' },
  { id: 'hexagon', labelAr: 'Hexagon Cell', category: 'card_shapes', defaultColor: '#0d9488' },
  { id: 'diamond', labelAr: 'Diamond', category: 'card_shapes', defaultColor: '#8b5cf6' },
  { id: 'circle', labelAr: 'Circle / Focus', category: 'card_shapes', defaultColor: '#2563eb' },
  { id: 'rounded', labelAr: 'Rounded Card', category: 'card_shapes', defaultColor: '#334155' }
] as const;

export const DRAWING_COLOR_PALETTE: ReadonlyArray<{ name: string; hex: string }> = [
  { name: 'Pure White', hex: '#f8fafc' },
  { name: 'Deep Slate', hex: '#0f172a' },
  { name: 'Arterial Red', hex: '#e11d48' },
  { name: 'Venous Blue', hex: '#2563eb' },
  { name: 'Emerald Green', hex: '#10b981' },
  { name: 'Neural Amber', hex: '#f59e0b' },
  { name: 'Histology Purple', hex: '#9333ea' },
  { name: 'Vital Cyan', hex: '#06b6d4' },
  { name: 'Clinical Orange', hex: '#ea580c' },
  { name: 'Pulmonary Pink', hex: '#ec4899' },
  { name: 'Lime Green', hex: '#84cc16' },
  { name: 'Deep Indigo', hex: '#4f46e5' },
  { name: 'Teal', hex: '#14b8a6' },
  { name: 'Anatomical Gray', hex: '#64748b' }
] as const;

export interface DrawingFontOption {
  id: string;
  labelAr: string;
  sampleAr: string;
  cssFamily: string;
}

export const DRAWING_FONT_FAMILIES: ReadonlyArray<DrawingFontOption> = [
  { id: 'cairo', labelAr: 'Cairo Sans', sampleAr: 'Anatomy & Medicine', cssFamily: "'Cairo', sans-serif" },
  { id: 'ibm', labelAr: 'IBM Plex Sans', sampleAr: 'Anatomy & Medicine', cssFamily: "'IBM Plex Sans Arabic', sans-serif" },
  { id: 'tajawal', labelAr: 'Tajawal', sampleAr: 'Anatomy & Medicine', cssFamily: "'Tajawal', sans-serif" },
  { id: 'almarai', labelAr: 'Almarai', sampleAr: 'Anatomy & Medicine', cssFamily: "'Almarai', sans-serif" },
  { id: 'readex', labelAr: 'Readex Pro', sampleAr: 'Anatomy & Medicine', cssFamily: "'Readex Pro', sans-serif" },
  { id: 'alexandria', labelAr: 'Alexandria', sampleAr: 'Anatomy & Medicine', cssFamily: "'Alexandria', sans-serif" },
  { id: 'kufi', labelAr: 'Noto Kufi', sampleAr: 'Anatomy & Medicine', cssFamily: "'Noto Kufi Arabic', sans-serif" },
  { id: 'reem_kufi', labelAr: 'Reem Kufi Display', sampleAr: 'Anatomy & Medicine', cssFamily: "'Reem Kufi', sans-serif" },
  { id: 'changa', labelAr: 'Changa Bold', sampleAr: 'Anatomy & Medicine', cssFamily: "'Changa', sans-serif" },
  { id: 'messiri', labelAr: 'El Messiri', sampleAr: 'Anatomy & Medicine', cssFamily: "'El Messiri', sans-serif" },
  { id: 'amiri', labelAr: 'Amiri Serif', sampleAr: 'Anatomy & Medicine', cssFamily: "'Amiri', Georgia, serif" },
  { id: 'scheherazade', labelAr: 'Scheherazade Classic', sampleAr: 'Anatomy & Medicine', cssFamily: "'Scheherazade New', serif" },
  { id: 'ruqaa', labelAr: 'Aref Ruqaa Script', sampleAr: 'Anatomy & Medicine', cssFamily: "'Aref Ruqaa', serif" },
  { id: 'rakkas', labelAr: 'Rakkas Display', sampleAr: 'Anatomy & Medicine', cssFamily: "'Rakkas', serif" },
  { id: 'lemonada', labelAr: 'Lemonada Handwritten', sampleAr: 'Anatomy & Medicine', cssFamily: "'Lemonada', cursive" },
  { id: 'marhey', labelAr: 'Marhey Casual', sampleAr: 'Anatomy & Medicine', cssFamily: "'Marhey', cursive" },
  { id: 'lalezar', labelAr: 'Lalezar Headline', sampleAr: 'Anatomy & Medicine', cssFamily: "'Lalezar', system-ui" },
  { id: 'lateef', labelAr: 'Lateef Serif', sampleAr: 'Anatomy & Medicine', cssFamily: "'Lateef', serif" },
  { id: 'markazi', labelAr: 'Markazi Academic', sampleAr: 'Anatomy & Medicine', cssFamily: "'Markazi Text', serif" },
  { id: 'harmattan', labelAr: 'Harmattan Clear', sampleAr: 'Anatomy & Medicine', cssFamily: "'Harmattan', sans-serif" },
  { id: 'mono', labelAr: 'JetBrains Mono', sampleAr: 'ECG 120/80', cssFamily: "'JetBrains Mono', monospace" },
  { id: 'inter', labelAr: 'Inter Sans', sampleAr: 'Anatomy & Clinical', cssFamily: "'Inter', system-ui, sans-serif" }
] as const;

export function resolveDrawingFontCss(fontId?: string): string {
  if (!fontId) return DRAWING_FONT_FAMILIES[0].cssFamily;
  const found = DRAWING_FONT_FAMILIES.find((f) => f.id === fontId || f.cssFamily === fontId);
  return found ? found.cssFamily : fontId;
}

export interface DrawingStrokePoint {
  x: number;
  y: number;
}

export interface DrawingElement {
  id: string;
  kind: 'stroke' | 'shape' | 'text' | 'image' | 'arrow' | 'line';
  /** For freehand pen / highlighter / eraser strokes */
  points?: DrawingStrokePoint[];
  isHighlighter?: boolean;
  isEraser?: boolean;
  /** Position & dimensions for shapes, text, images, lines/arrows */
  x: number;
  y: number;
  width: number;
  height: number;
  /** End point for line / arrow */
  x2?: number;
  y2?: number;
  /** Visual styling */
  strokeColor: string;
  fillColor?: string;
  strokeWidth: number;
  opacity?: number;
  /** Shape or medical stamp ID */
  stampId?: MedicalDrawingStampId;
  /** Text content, font size & font family for text elements and labeled shapes */
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  /** Data URL for imported images from phone gallery/memory */
  imageDataUrl?: string;
  /** When true, element is locked into the background so strokes can be drawn/erased freely over it */
  locked?: boolean;
}

export interface MedicalNoteEntry {
  id: string;
  text: string;
  fontFamily?: string;
  fontSize?: number;
  textColor?: string;
  cardColor?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface MedicalDrawingDocument {
  id: string;
  title: string;
  linkedTopicId?: string;
  backgroundMode: 'dark_grid' | 'light_grid' | 'plain_dark' | 'plain_light' | 'lined';
  canvasWidth: number;
  canvasHeight: number;
  elements: DrawingElement[];
  /** Rich full-page clinical notes & free writing attached to the memo */
  writtenNotes: string;
  writtenFontFamily?: string;
  /** Conversation-style timestamped and editable note entries inside the memo */
  noteEntries: MedicalNoteEntry[];
  /** Optional rendered snapshot preview of the drawing board stored inside the Note hub */
  snapshotDataUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export const MEDICAL_DRAWINGS_STORAGE_KEY = 'dictengine_umd_medical_drawings_v1';
export const MEDICAL_DRAWINGS_UPDATED_EVENT = 'umed:medical-drawings-updated';

let memoryDrawingsFallback: MedicalDrawingDocument[] = [];

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

function notifyDrawingsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MEDICAL_DRAWINGS_UPDATED_EVENT));
  }
}

export function createBlankMedicalDrawing(options?: {
  title?: string;
  linkedTopicId?: string;
  backgroundMode?: MedicalDrawingDocument['backgroundMode'];
}): MedicalDrawingDocument {
  const now = new Date().toISOString();
  return {
    id: `draw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: options?.title?.trim() || 'New Note',
    linkedTopicId: options?.linkedTopicId || undefined,
    backgroundMode: options?.backgroundMode || 'dark_grid',
    canvasWidth: 1600,
    canvasHeight: 1100,
    elements: [],
    writtenNotes: '',
    writtenFontFamily: 'cairo',
    noteEntries: [],
    createdAt: now,
    updatedAt: now
  };
}

export function normalizeMedicalDrawingDocument(raw: unknown): MedicalDrawingDocument | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  if (!id) return null;

  const elements: DrawingElement[] = Array.isArray(obj.elements)
    ? (obj.elements as Array<Record<string, unknown>>)
        .filter((el) => el && typeof el === 'object' && typeof el.kind === 'string')
        .map((el, idx) => ({
          id: String(el.id || `el-${idx + 1}`),
          kind: (['stroke', 'shape', 'text', 'image', 'arrow', 'line'].includes(String(el.kind))
            ? el.kind
            : 'stroke') as DrawingElement['kind'],
          points: Array.isArray(el.points)
            ? (el.points as Array<Record<string, unknown>>)
                .filter((pt) => pt && typeof pt.x === 'number' && typeof pt.y === 'number')
                .map((pt) => ({ x: Number(pt.x), y: Number(pt.y) }))
            : undefined,
          isHighlighter: Boolean(el.isHighlighter),
          isEraser: Boolean(el.isEraser),
          x: typeof el.x === 'number' && Number.isFinite(el.x) ? el.x : 0,
          y: typeof el.y === 'number' && Number.isFinite(el.y) ? el.y : 0,
          width: typeof el.width === 'number' && Number.isFinite(el.width) ? el.width : 160,
          height: typeof el.height === 'number' && Number.isFinite(el.height) ? el.height : 110,
          x2: typeof el.x2 === 'number' && Number.isFinite(el.x2) ? el.x2 : undefined,
          y2: typeof el.y2 === 'number' && Number.isFinite(el.y2) ? el.y2 : undefined,
          strokeColor:
            typeof el.strokeColor === 'string' && el.strokeColor.trim()
              ? el.strokeColor.trim()
              : '#34d399',
          fillColor:
            typeof el.fillColor === 'string' && el.fillColor.trim()
              ? el.fillColor.trim()
              : undefined,
          strokeWidth:
            typeof el.strokeWidth === 'number' && Number.isFinite(el.strokeWidth)
              ? Math.max(0.5, Math.min(80, el.strokeWidth))
              : 3,
          opacity:
            typeof el.opacity === 'number' && Number.isFinite(el.opacity)
              ? Math.max(0.1, Math.min(1, el.opacity))
              : 1,
          stampId: typeof el.stampId === 'string' ? (el.stampId as MedicalDrawingStampId) : undefined,
          text: typeof el.text === 'string' ? el.text : undefined,
          fontSize:
            typeof el.fontSize === 'number' && Number.isFinite(el.fontSize)
              ? Math.max(8, Math.min(120, el.fontSize))
              : 20,
          fontFamily: typeof el.fontFamily === 'string' ? el.fontFamily : 'cairo',
          imageDataUrl: typeof el.imageDataUrl === 'string' ? el.imageDataUrl : undefined,
          locked: Boolean(el.locked)
        }))
    : [];

  const now = new Date().toISOString();
  const bgMode = ['dark_grid', 'light_grid', 'plain_dark', 'plain_light', 'lined'].includes(
    String(obj.backgroundMode || '')
  )
    ? (String(obj.backgroundMode) as MedicalDrawingDocument['backgroundMode'])
    : 'dark_grid';

  const rawWrittenNotes = typeof obj.writtenNotes === 'string' ? obj.writtenNotes : '';
  const rawFontFamily = typeof obj.writtenFontFamily === 'string' ? obj.writtenFontFamily : 'cairo';
  const createdAt = typeof obj.createdAt === 'string' ? obj.createdAt : now;
  const updatedAt = typeof obj.updatedAt === 'string' ? obj.updatedAt : now;

  let noteEntries: MedicalNoteEntry[] = Array.isArray(obj.noteEntries)
    ? (obj.noteEntries as Array<Record<string, unknown>>)
        .filter((entry) => entry && typeof entry === 'object' && typeof entry.text === 'string' && entry.text.trim())
        .map((entry, idx) => ({
          id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : `note-${idx + 1}`,
          text: String(entry.text),
          fontFamily: typeof entry.fontFamily === 'string' ? entry.fontFamily : rawFontFamily,
          fontSize:
            typeof entry.fontSize === 'number' && Number.isFinite(entry.fontSize)
              ? Math.max(12, Math.min(64, entry.fontSize))
              : 18,
          textColor:
            typeof entry.textColor === 'string' && entry.textColor.trim()
              ? entry.textColor.trim()
              : undefined,
          cardColor:
            typeof entry.cardColor === 'string' && entry.cardColor.trim()
              ? entry.cardColor.trim()
              : undefined,
          createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : createdAt,
          updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : undefined
        }))
    : [];

  if (noteEntries.length === 0 && rawWrittenNotes.trim()) {
    noteEntries = [
      {
        id: `note-migrated-${id}`,
        text: rawWrittenNotes.trim(),
        fontFamily: rawFontFamily,
        fontSize: 18,
        createdAt,
        updatedAt: updatedAt !== createdAt ? updatedAt : undefined
      }
    ];
  }

  const syncedWrittenNotes =
    noteEntries.length > 0
      ? noteEntries.map((e) => e.text).join('\n\n')
      : rawWrittenNotes;

  return {
    id,
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : 'Note',
    linkedTopicId:
      typeof obj.linkedTopicId === 'string' && obj.linkedTopicId.trim()
        ? obj.linkedTopicId.trim()
        : undefined,
    backgroundMode: bgMode,
    canvasWidth:
      typeof obj.canvasWidth === 'number' && Number.isFinite(obj.canvasWidth)
        ? obj.canvasWidth
        : 1600,
    canvasHeight:
      typeof obj.canvasHeight === 'number' && Number.isFinite(obj.canvasHeight)
        ? obj.canvasHeight
        : 1100,
    elements,
    writtenNotes: syncedWrittenNotes,
    writtenFontFamily: rawFontFamily,
    noteEntries,
    snapshotDataUrl: typeof obj.snapshotDataUrl === 'string' ? obj.snapshotDataUrl : undefined,
    createdAt,
    updatedAt
  };
}

export function loadMedicalDrawings(): MedicalDrawingDocument[] {
  const storage = getSafeStorage();
  if (!storage) return memoryDrawingsFallback.map((d) => ({ ...d }));
  try {
    const raw = storage.getItem(MEDICAL_DRAWINGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeMedicalDrawingDocument(item))
      .filter((item): item is MedicalDrawingDocument => Boolean(item));
  } catch {
    return [];
  }
}

export function saveMedicalDrawings(drawings: MedicalDrawingDocument[]): void {
  const normalized = drawings
    .map((d) => normalizeMedicalDrawingDocument(d))
    .filter((d): d is MedicalDrawingDocument => Boolean(d));
  memoryDrawingsFallback = normalized;
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(MEDICAL_DRAWINGS_STORAGE_KEY, JSON.stringify(normalized));
    notifyDrawingsUpdated();
  } catch {
    // If quota exceeded due to many large images, keep in memory fallback
  }
}

export function upsertMedicalDrawing(doc: MedicalDrawingDocument): MedicalDrawingDocument[] {
  const current = loadMedicalDrawings();
  const nextDoc: MedicalDrawingDocument = {
    ...doc,
    updatedAt: new Date().toISOString()
  };
  const idx = current.findIndex((d) => d.id === nextDoc.id);
  const updated =
    idx >= 0
      ? current.map((d, i) => (i === idx ? nextDoc : d))
      : [nextDoc, ...current];
  saveMedicalDrawings(updated);
  return updated;
}

export function deleteMedicalDrawing(id: string): MedicalDrawingDocument[] {
  const current = loadMedicalDrawings();
  const updated = current.filter((d) => d.id !== id);
  saveMedicalDrawings(updated);
  return updated;
}

/**
 * Smartly merges incoming notes/drawings into the local collection without losing user note entries.
 */
export function mergeMedicalDrawings(
  existing: MedicalDrawingDocument[],
  incomingRaw: unknown[],
  mode: 'merge' | 'replace' | 'ignore' = 'merge'
): { merged: MedicalDrawingDocument[]; importedCount: number; ignoredCount: number } {
  const normalizedIncoming = (Array.isArray(incomingRaw) ? incomingRaw : [])
    .map((item) => normalizeMedicalDrawingDocument(item))
    .filter((item): item is MedicalDrawingDocument => Boolean(item));

  if (normalizedIncoming.length === 0) {
    return { merged: existing, importedCount: 0, ignoredCount: 0 };
  }

  if (mode === 'replace') {
    return {
      merged: normalizedIncoming,
      importedCount: normalizedIncoming.length,
      ignoredCount: 0
    };
  }

  const byId = new Map<string, MedicalDrawingDocument>(existing.map((doc) => [doc.id, doc]));
  let importedCount = 0;
  let ignoredCount = 0;

  for (const inc of normalizedIncoming) {
    const prev = byId.get(inc.id);
    if (!prev) {
      byId.set(inc.id, inc);
      importedCount += 1;
      continue;
    }

    if (mode === 'ignore') {
      ignoredCount += 1;
      continue;
    }

    // Smart merge: union noteEntries by ID (keeping the newer version if edited on either side)
    const entryMap = new Map<string, MedicalNoteEntry>();
    for (const e of prev.noteEntries || []) {
      entryMap.set(e.id, e);
    }
    for (const e of inc.noteEntries || []) {
      const existingEntry = entryMap.get(e.id);
      if (!existingEntry) {
        entryMap.set(e.id, e);
      } else {
        const prevTime = existingEntry.updatedAt || existingEntry.createdAt || '';
        const incTime = e.updatedAt || e.createdAt || '';
        if (incTime >= prevTime) {
          entryMap.set(e.id, e);
        }
      }
    }
    const mergedEntries = Array.from(entryMap.values()).sort((a, b) =>
      (a.createdAt || '').localeCompare(b.createdAt || '')
    );

    const incomingIsNewer = (inc.updatedAt || '') >= (prev.updatedAt || '');
    const mergedWrittenNotes =
      mergedEntries.length > 0
        ? mergedEntries.map((e) => e.text.trim()).filter(Boolean).join('\n\n')
        : incomingIsNewer
          ? inc.writtenNotes || prev.writtenNotes
          : prev.writtenNotes || inc.writtenNotes;

    byId.set(inc.id, {
      ...(incomingIsNewer ? prev : inc),
      ...(incomingIsNewer ? inc : prev),
      elements:
        incomingIsNewer && inc.elements.length > 0
          ? inc.elements
          : prev.elements.length > 0
            ? prev.elements
            : inc.elements,
      snapshotDataUrl: incomingIsNewer
        ? inc.snapshotDataUrl || prev.snapshotDataUrl
        : prev.snapshotDataUrl || inc.snapshotDataUrl,
      noteEntries: mergedEntries,
      writtenNotes: mergedWrittenNotes,
      updatedAt: incomingIsNewer ? inc.updatedAt : prev.updatedAt
    });
    importedCount += 1;
  }

  const merged = Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || '')
  );
  return { merged, importedCount, ignoredCount };
}

/**
 * Generates SVG markup inside `[x, y, width, height]` for any medical stamp or geometric shape.
 */
export function buildMedicalStampSvgMarkup(
  stampId: MedicalDrawingStampId,
  x: number,
  y: number,
  width: number,
  height: number,
  strokeColor: string,
  fillColor: string | undefined,
  strokeWidth: number
): string {
  const w = Math.max(24, width);
  const h = Math.max(24, height);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const fill = fillColor || `${strokeColor}28`;

  if (stampId === 'lungs') {
    // Detailed bilateral lungs + trachea
    const trachea = `M ${cx} ${y + h * 0.04} L ${cx} ${y + h * 0.34} M ${cx} ${y + h * 0.28} L ${cx - w * 0.14} ${y + h * 0.42} M ${cx} ${y + h * 0.28} L ${cx + w * 0.14} ${y + h * 0.42}`;
    const leftLung = `M ${cx - w * 0.06} ${y + h * 0.2} C ${x + w * 0.12} ${y + h * 0.14}, ${x + w * 0.04} ${y + h * 0.55}, ${x + w * 0.08} ${y + h * 0.88} C ${x + w * 0.18} ${y + h * 0.96}, ${cx - w * 0.08} ${y + h * 0.86}, ${cx - w * 0.06} ${y + h * 0.65} Z`;
    const rightLung = `M ${cx + w * 0.06} ${y + h * 0.2} C ${x + w * 0.88} ${y + h * 0.14}, ${x + w * 0.96} ${y + h * 0.55}, ${x + w * 0.92} ${y + h * 0.88} C ${x + w * 0.82} ${y + h * 0.96}, ${cx + w * 0.08} ${y + h * 0.86}, ${cx + w * 0.06} ${y + h * 0.65} Z`;
    return `<g stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">
      <path d="${leftLung}" fill="${fill}" />
      <path d="${rightLung}" fill="${fill}" />
      <path d="${trachea}" fill="none" stroke-width="${Math.max(2, strokeWidth * 1.15)}" />
    </g>`;
  }

  if (stampId === 'brain') {
    // Cerebral hemispheres with sulci/gyri curves
    const outer = buildMindMapShapePathD('cloud', x, y, w, h);
    const sulci = `M ${cx} ${y + h * 0.12} L ${cx} ${y + h * 0.88} M ${x + w * 0.22} ${y + h * 0.38} Q ${x + w * 0.36} ${y + h * 0.28} ${cx - w * 0.04} ${y + h * 0.44} M ${x + w * 0.78} ${y + h * 0.38} Q ${x + w * 0.64} ${y + h * 0.28} ${cx + w * 0.04} ${y + h * 0.44} M ${x + w * 0.25} ${y + h * 0.66} Q ${x + w * 0.38} ${y + h * 0.56} ${cx - w * 0.05} ${y + h * 0.68} M ${x + w * 0.75} ${y + h * 0.66} Q ${x + w * 0.62} ${y + h * 0.56} ${cx + w * 0.05} ${y + h * 0.68}`;
    return `<g stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">
      <path d="${outer}" fill="${fill}" />
      <path d="${sulci}" fill="none" opacity="0.75" />
    </g>`;
  }

  if (stampId === 'kidney') {
    // Bean-shaped anatomical kidney + renal pelvis/ureter
    const bean = `M ${cx + w * 0.14} ${y + h * 0.34} C ${cx - w * 0.06} ${y + h * 0.04}, ${x + w * 0.06} ${y + h * 0.08}, ${x + w * 0.08} ${cy} C ${x + w * 0.06} ${y + h * 0.92}, ${cx - w * 0.06} ${y + h * 0.96}, ${cx + w * 0.14} ${y + h * 0.66} C ${cx - w * 0.04} ${y + h * 0.58}, ${cx - w * 0.04} ${y + h * 0.42}, ${cx + w * 0.14} ${y + h * 0.34} Z`;
    const ureter = `M ${cx + w * 0.08} ${cy} Q ${cx + w * 0.28} ${y + h * 0.58} ${cx + w * 0.26} ${y + h * 0.94}`;
    return `<g stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">
      <path d="${bean}" fill="${fill}" />
      <path d="${ureter}" fill="none" stroke-width="${Math.max(2, strokeWidth * 1.1)}" />
    </g>`;
  }

  if (stampId === 'stomach') {
    // J-shaped anatomical stomach
    const stomachPath = `M ${cx - w * 0.06} ${y + h * 0.06} L ${cx - w * 0.06} ${y + h * 0.22} C ${cx + w * 0.38} ${y + h * 0.12}, ${x + w * 0.94} ${y + h * 0.42}, ${x + w * 0.78} ${y + h * 0.76} C ${x + w * 0.62} ${y + h * 0.98}, ${x + w * 0.22} ${y + h * 0.92}, ${x + w * 0.12} ${y + h * 0.74} L ${x + w * 0.26} ${y + h * 0.66} C ${x + w * 0.36} ${y + h * 0.78}, ${x + w * 0.54} ${y + h * 0.76}, ${x + w * 0.58} ${y + h * 0.58} C ${x + w * 0.62} ${y + h * 0.42}, ${cx + w * 0.06} ${y + h * 0.36}, ${cx - w * 0.18} ${y + h * 0.24} L ${cx - w * 0.18} ${y + h * 0.06} Z`;
    return `<path d="${stomachPath}" fill="${fill}" stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" />`;
  }

  if (stampId === 'ecg_wave') {
    // Classic P-QRS-T electrocardiogram trace inside a subtle monitor frame
    const wave = [
      `M ${x + w * 0.04} ${cy}`,
      `L ${x + w * 0.2} ${cy}`,
      `Q ${x + w * 0.25} ${cy - h * 0.16} ${x + w * 0.3} ${cy}`,
      `L ${x + w * 0.36} ${cy}`,
      `L ${x + w * 0.41} ${cy + h * 0.14}`,
      `L ${x + w * 0.48} ${y + h * 0.12}`,
      `L ${x + w * 0.55} ${y + h * 0.86}`,
      `L ${x + w * 0.61} ${cy}`,
      `L ${x + w * 0.68} ${cy}`,
      `Q ${x + w * 0.76} ${cy - h * 0.24} ${x + w * 0.84} ${cy}`,
      `L ${x + w * 0.96} ${cy}`
    ].join(' ');
    return `<g>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${fill}" stroke="${strokeColor}" stroke-width="${Math.max(1.2, strokeWidth * 0.65)}" stroke-dasharray="5 4" />
      <path d="${wave}" fill="none" stroke="${strokeColor}" stroke-width="${Math.max(2.2, strokeWidth * 1.25)}" stroke-linecap="round" stroke-linejoin="round" />
    </g>`;
  }

  if (stampId === 'cell') {
    // Biological cell with outer membrane, cytoplasm, and nucleus
    const rx = w / 2;
    const ry = h / 2;
    return `<g stroke="${strokeColor}" stroke-width="${strokeWidth}">
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" />
      <ellipse cx="${cx}" cy="${cy}" rx="${rx * 0.38}" ry="${ry * 0.38}" fill="${strokeColor}" fill-opacity="0.35" stroke-dasharray="4 3" />
      <circle cx="${cx - rx * 0.1}" cy="${cy - ry * 0.08}" r="${Math.min(rx, ry) * 0.12}" fill="${strokeColor}" />
    </g>`;
  }

  if (stampId === 'dna') {
    // Double helix DNA strand
    const strandA = `M ${x + w * 0.1} ${y + h * 0.22} C ${x + w * 0.36} ${y + h * 0.88}, ${x + w * 0.64} ${y + h * 0.12}, ${x + w * 0.9} ${y + h * 0.78}`;
    const strandB = `M ${x + w * 0.1} ${y + h * 0.78} C ${x + w * 0.36} ${y + h * 0.12}, ${x + w * 0.64} ${y + h * 0.88}, ${x + w * 0.9} ${y + h * 0.22}`;
    const rungs = [0.22, 0.36, 0.5, 0.64, 0.78]
      .map((t) => {
        const rx = x + w * t;
        return `<line x1="${rx}" y1="${y + h * 0.32}" x2="${rx}" y2="${y + h * 0.68}" stroke="${strokeColor}" stroke-width="${Math.max(1.5, strokeWidth * 0.75)}" opacity="0.65" />`;
      })
      .join('');
    return `<g stroke="${strokeColor}" stroke-width="${Math.max(2, strokeWidth)}" stroke-linecap="round" fill="none">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${fill}" stroke-width="${Math.max(1, strokeWidth * 0.5)}" />
      ${rungs}
      <path d="${strandA}" />
      <path d="${strandB}" />
    </g>`;
  }

  if (stampId === 'capsule' || stampId === 'pill') {
    const r = Math.min(w, h) / 2;
    return `<g stroke="${strokeColor}" stroke-width="${strokeWidth}">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" />
      <line x1="${cx}" y1="${y}" x2="${cx}" y2="${y + h}" stroke="${strokeColor}" stroke-width="${Math.max(1.5, strokeWidth * 0.8)}" opacity="0.65" />
    </g>`;
  }

  if (stampId === 'circle') {
    return `<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${strokeColor}" stroke-width="${strokeWidth}" />`;
  }

  const shapeIds = MIND_MAP_CARD_SHAPES.map((s) => s.id);
  if (shapeIds.includes(stampId as MindMapNodeShape)) {
    const pathD = buildMindMapShapePathD(stampId as MindMapNodeShape, x, y, w, h);
    if (pathD) {
      return `<path d="${pathD}" fill="${fill}" stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" />`;
    }
  }

  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${fill}" stroke="${strokeColor}" stroke-width="${strokeWidth}" />`;
}
