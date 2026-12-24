import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { sanitizeSvgHtml } from '../utils/svgSanitizer';
import {
  PenTool,
  Highlighter,
  Eraser,
  Type,
  Shapes,
  Image as ImageIcon,
  Move,
  ArrowUpRight,
  Minus,
  Undo2,
  Redo2,
  Trash2,
  Plus,
  FileText,
  Check,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Palette,
  Eye,
  EyeOff,
  ArrowLeft,
  Pipette,
  Send,
  Smartphone,
  Share2,
  MoreVertical,
  MoreHorizontal,
  PanelRight,
  Edit3,
  Clock,
  Lock,
  Unlock,
  ChevronDown,
  ChevronUp,
  Copy,
  ClipboardPaste,
  FileDown
} from 'lucide-react';
import { TopicArticle } from '../types/lexicon';
import {
  DRAWING_COLOR_PALETTE,
  DRAWING_FONT_FAMILIES,
  DrawingElement,
  DrawingStrokePoint,
  DrawingToolType,
  MEDICAL_DRAWINGS_UPDATED_EVENT,
  MEDICAL_DRAWING_STAMPS,
  MedicalDrawingDocument,
  MedicalDrawingStampId,
  MedicalNoteEntry,
  buildMedicalStampSvgMarkup,
  createBlankMedicalDrawing,
  deleteMedicalDrawing,
  loadMedicalDrawings,
  resolveDrawingFontCss,
  upsertMedicalDrawing
} from '../services/medicalDrawingService';
import {
  base64ToUint8Array,
  prepareAndDownloadFile,
  shareFileWithVerification,
  uint8ArrayToBase64
} from '../utils/downloadHelper';
import {
  renderHighResDrawingPngBytes,
  renderNoteAsPdfBytes,
  renderNoteAsPngBytes
} from '../utils/noteExportHelper';
import {
  readClipboardTextSafe,
  readNativeClipboardTextSync,
  writeClipboardTextSafe
} from '../utils/clipboardHelper';
import { MobileSafeTextarea } from './MobileSafeInput';
import {
  decryptBotTokenFromStorage,
  loadTelegramBackupConfig,
  redactBotTokenFromText
} from '../services/telegramBackupService';
import { detectTextDirection } from '../utils/bidiHelper';

interface MedicalDrawingSectionProps {
  topics: TopicArticle[];
  initialTopic?: TopicArticle | null;
  onCloseDrawing?: () => void;
  showToast: (msg: string) => void;
}

type SideMenuGroup = 'tools' | 'style' | 'insert' | null;
type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

const SAMPLE_STROKE_SIZES: ReadonlyArray<number> = [1, 2, 3.5, 6, 10, 16, 24, 36];
const QUICK_STROKE_SIZES: ReadonlyArray<number> = [2, 4, 8];

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatNoteDateTime(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

function isLongNoteEntry(text: string): boolean {
  const clean = (text || '').trim();
  return clean.length > 220 || clean.split('\n').length > 5;
}

function wrapTextForCanvas(rawText: string, maxCharsPerLine = 38): string {
  const paragraphs = rawText.replace(/\r\n/g, '\n').split('\n');
  const outLines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      outLines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        if (word.length > maxCharsPerLine) {
          for (let i = 0; i < word.length; i += maxCharsPerLine) {
            outLines.push(word.slice(i, i + maxCharsPerLine));
          }
        } else {
          current = word;
        }
      } else if (current.length + 1 + word.length <= maxCharsPerLine) {
        current = `${current} ${word}`;
      } else {
        outLines.push(current);
        if (word.length > maxCharsPerLine) {
          for (let i = 0; i < word.length; i += maxCharsPerLine) {
            outLines.push(word.slice(i, i + maxCharsPerLine));
          }
          current = '';
        } else {
          current = word;
        }
      }
    }
    if (current) outLines.push(current);
  }
  return outLines.join('\n');
}

function distToSegment(
  p: { x: number; y: number },
  v: { x: number; y: number },
  w: { x: number; y: number }
): number {
  const l2 = (v.x - w.x) ** 2 + (v.y - w.y) ** 2;
  if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
  let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(
    p.x - (v.x + t * (w.x - v.x)),
    p.y - (v.y + t * (w.y - v.y))
  );
}

/**
 * Real vector eraser: erases actual stroke segments or vector elements touched by point `pt`
 * instead of painting a fake background-colored stroke.
 */
function eraseElementsAtPoint(
  elements: DrawingElement[],
  pt: { x: number; y: number },
  radius: number
): { next: DrawingElement[]; changed: boolean } {
  let changed = false;
  const next: DrawingElement[] = [];

  for (const el of elements) {
    if (el.isEraser) {
      changed = true;
      continue;
    }

    // Locked elements (shapes/images/text) are protected from the eraser so strokes can be erased cleanly on top
    if (el.locked) {
      next.push(el);
      continue;
    }

    if (el.kind === 'stroke' && el.points && el.points.length > 0) {
      const hitThreshold = radius + (el.strokeWidth || 3) * 0.5;
      let strokeTouched = false;
      const segments: DrawingStrokePoint[][] = [];
      let currentSeg: DrawingStrokePoint[] = [];

      for (let i = 0; i < el.points.length; i++) {
        const p = el.points[i];
        const prev = i > 0 ? el.points[i - 1] : null;
        const hitPoint = Math.hypot(p.x - pt.x, p.y - pt.y) <= hitThreshold;
        const hitSeg = prev ? distToSegment(pt, prev, p) <= hitThreshold : false;

        if (hitPoint || hitSeg) {
          strokeTouched = true;
          if (currentSeg.length >= 2) {
            segments.push(currentSeg);
          }
          currentSeg = [];
        } else {
          currentSeg.push(p);
        }
      }
      if (currentSeg.length >= 2) {
        segments.push(currentSeg);
      }

      if (!strokeTouched) {
        next.push(el);
      } else {
        changed = true;
        segments.forEach((seg, idx) => {
          next.push({
            ...el,
            id: idx === 0 ? el.id : `${el.id}-s${idx}-${Math.random().toString(36).slice(2, 5)}`,
            points: seg
          });
        });
      }
      continue;
    }

    if (el.kind === 'line' || el.kind === 'arrow') {
      const x2 = el.x2 ?? el.x + 80;
      const y2 = el.y2 ?? el.y + 80;
      if (
        distToSegment(pt, { x: el.x, y: el.y }, { x: x2, y: y2 }) <=
        radius + (el.strokeWidth || 2)
      ) {
        changed = true;
        continue;
      }
      next.push(el);
      continue;
    }

    if (el.kind === 'shape' || el.kind === 'text' || el.kind === 'image') {
      const withinX = pt.x >= el.x - radius && pt.x <= el.x + (el.width || 120) + radius;
      const withinY = pt.y >= el.y - radius && pt.y <= el.y + (el.height || 80) + radius;
      if (withinX && withinY) {
        changed = true;
        continue;
      }
      next.push(el);
      continue;
    }

    next.push(el);
  }

  return { next, changed };
}

export const MedicalDrawingSection: React.FC<MedicalDrawingSectionProps> = ({
  initialTopic = null,
  onCloseDrawing,
  showToast
}) => {
  const [drawings, setDrawings] = useState<MedicalDrawingDocument[]>(() => {
    const existing = loadMedicalDrawings();
    if (existing.length > 0) return existing;
    const initial = createBlankMedicalDrawing({
      title: initialTopic
        ? `Note: ${initialTopic.titleEn || initialTopic.titleAr || initialTopic.title}`
        : 'Note 1',
      linkedTopicId: initialTopic?.id
    });
    return upsertMedicalDrawing(initial);
  });

  const [activeDrawingId, setActiveDrawingId] = useState<string>(() => drawings[0]?.id || '');
  const activeDoc = useMemo(
    () => drawings.find((d) => d.id === activeDrawingId) || drawings[0] || null,
    [drawings, activeDrawingId]
  );

  // Persistent Top Main Section Bar + Bottom-to-Top Borderless Side Rail + Pop-out More Card + Note Hub
  const [isDockHidden, setIsDockHidden] = useState<boolean>(false);
  const [activeSideMenu, setActiveSideMenu] = useState<SideMenuGroup>('tools');
  const [moreCardSection, setMoreCardSection] = useState<SideMenuGroup>(null);
  const [isNoteHubOpen, setIsNoteHubOpen] = useState<boolean>(false);
  const [isMemosSidebarOpen, setIsMemosSidebarOpen] = useState<boolean>(false);
  const [isFontPopoverOpen, setIsFontPopoverOpen] = useState<boolean>(false);
  const [activePopoverId, setActivePopoverId] = useState<string | null>(null);
  const [editingNoteEntryId, setEditingNoteEntryId] = useState<string | null>(null);
  const [isBusySavingOrSending, setIsBusySavingOrSending] = useState<boolean>(false);

  // Active Tool & Style States (Pen is always ready by default)
  const [activeTool, setActiveTool] = useState<DrawingToolType>('pen');
  const [activeColor, setActiveColor] = useState<string>('#e11d48');
  const [customColors, setCustomColors] = useState<string[]>([]);
  const [activeStrokeWidth, setActiveStrokeWidth] = useState<number>(3.5);
  const [activeFontSize, setActiveFontSize] = useState<number>(22);
  const [activeFontFamily, setActiveFontFamily] = useState<string>('cairo');
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);

  // Undo / Redo Stacks per memo
  const [undoStack, setUndoStack] = useState<DrawingElement[][]>([]);
  const [redoStack, setRedoStack] = useState<DrawingElement[][]>([]);

  // Viewport Zoom & Pan
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Live Pointer Interaction State
  const svgContainerRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const colorInputRef = useRef<HTMLInputElement | null>(null);
  const noteComposerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const isComposerComposingRef = useRef<boolean>(false);
  const dragHistoryPushedRef = useRef<boolean>(false);
  const [draftElement, setDraftElement] = useState<DrawingElement | null>(null);
  const dragRef = useRef<{
    mode:
      | 'draw_stroke'
      | 'erase_elements'
      | 'draw_vector'
      | 'move_element'
      | 'resize_element'
      | 'pan_canvas';
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    elementId?: string;
    resizeCorner?: ResizeCorner;
    origElX?: number;
    origElY?: number;
    origElW?: number;
    origElH?: number;
    origElX2?: number;
    origElY2?: number;
  } | null>(null);

  // Inline text modal for adding or editing a canvas text box
  const [editingCanvasTextModal, setEditingCanvasTextModal] = useState<{
    elementId?: string;
    x: number;
    y: number;
    text: string;
    fontSize: number;
    fontFamily: string;
    color: string;
  } | null>(null);
  const [isCanvasTextFontPickerOpen, setIsCanvasTextFontPickerOpen] = useState<boolean>(false);

  useAndroidBackHandler(
    Boolean(
      editingCanvasTextModal ||
        isCanvasTextFontPickerOpen ||
        isFontPopoverOpen ||
        activePopoverId ||
        editingNoteEntryId ||
        isNoteHubOpen ||
        isMemosSidebarOpen
    ),
    () => {
      if (isCanvasTextFontPickerOpen) {
        setIsCanvasTextFontPickerOpen(false);
        return true;
      }
      if (editingCanvasTextModal) {
        setEditingCanvasTextModal(null);
        return true;
      }
      if (isFontPopoverOpen) {
        setIsFontPopoverOpen(false);
        return true;
      }
      if (activePopoverId) {
        setActivePopoverId(null);
        return true;
      }
      if (editingNoteEntryId) {
        setEditingNoteEntryId(null);
        return true;
      }
      if (isNoteHubOpen) {
        setIsNoteHubOpen(false);
        return true;
      }
      if (isMemosSidebarOpen) {
        setIsMemosSidebarOpen(false);
        return true;
      }
      return false;
    },
    BACK_PRIORITY.POPUP
  );

  // Note Hub Conversation & Composer State
  const [writingDraftTitle, setWritingDraftTitle] = useState<string>(activeDoc?.title || '');
  const [writingDraftBody, setWritingDraftBody] = useState<string>('');
  const [writingFontSize, setWritingFontSize] = useState<number>(18);
  const [writingFontFamily, setWritingFontFamily] = useState<string>(
    activeDoc?.writtenFontFamily || 'cairo'
  );
  const [writingPaperTheme, setWritingPaperTheme] = useState<'dark' | 'sepia' | 'light'>('dark');
  const [writingTextColor, setWritingTextColor] = useState<string>('');
  const [expandedNoteEntryIds, setExpandedNoteEntryIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (activeDoc) {
      setWritingDraftTitle(activeDoc.title);
      setWritingDraftBody('');
      setWritingTextColor('');
      setEditingNoteEntryId(null);
      setActivePopoverId(null);
      setExpandedNoteEntryIds({});
      setWritingFontFamily(activeDoc.writtenFontFamily || 'cairo');
    }
  }, [activeDoc?.id]);

  useEffect(() => {
    const sync = () => setDrawings(loadMedicalDrawings());
    window.addEventListener(MEDICAL_DRAWINGS_UPDATED_EVENT, sync);
    return () => window.removeEventListener(MEDICAL_DRAWINGS_UPDATED_EVENT, sync);
  }, []);

  const selectedElement = useMemo(
    () => (activeDoc && selectedElementId ? activeDoc.elements.find((e) => e.id === selectedElementId) || null : null),
    [activeDoc, selectedElementId]
  );

  const lockableElements = useMemo(
    () =>
      activeDoc
        ? activeDoc.elements.filter(
            (el) => !el.isEraser && (el.kind === 'shape' || el.kind === 'image' || el.kind === 'text')
          )
        : [],
    [activeDoc]
  );

  const hasLockedElements = useMemo(
    () => lockableElements.some((el) => Boolean(el.locked)),
    [lockableElements]
  );

  const hasUnlockedLockableElements = useMemo(
    () => lockableElements.some((el) => !el.locked),
    [lockableElements]
  );

  const orderedCanvasElements = useMemo(() => {
    if (!activeDoc) return [];
    const lockedUnderlay = activeDoc.elements.filter(
      (el) => el.locked && (el.kind === 'shape' || el.kind === 'image')
    );
    const foreground = activeDoc.elements.filter(
      (el) => !(el.locked && (el.kind === 'shape' || el.kind === 'image'))
    );
    return [...lockedUnderlay, ...foreground];
  }, [activeDoc]);

  const commitDocumentUpdate = useCallback(
    (nextDoc: MedicalDrawingDocument, pushHistory = true) => {
      if (pushHistory && activeDoc) {
        setUndoStack((prev) => [...prev.slice(-24), activeDoc.elements]);
        setRedoStack([]);
      }
      const updatedList = upsertMedicalDrawing(nextDoc);
      setDrawings(updatedList);
    },
    [activeDoc]
  );

  const syncMemoEntriesLocally = useCallback(
    (nextTitle: string, nextEntries: MedicalNoteEntry[], nextFont: string) => {
      if (!activeDoc) return;
      const joinedText = nextEntries.map((e) => e.text.trim()).filter(Boolean).join('\n\n');
      const updatedList = upsertMedicalDrawing({
        ...activeDoc,
        title: nextTitle.trim() || activeDoc.title,
        noteEntries: nextEntries,
        writtenNotes: joinedText,
        writtenFontFamily: nextFont
      });
      setDrawings(updatedList);
    },
    [activeDoc]
  );

  const applyColorChoice = (hex: string) => {
    const normalizedHex = hex.trim();
    if (!normalizedHex) return;
    setActiveColor(normalizedHex);
    if (selectedElementId && activeDoc) {
      const updated = activeDoc.elements.map((el) =>
        el.id === selectedElementId
          ? {
              ...el,
              strokeColor: normalizedHex,
              fillColor: el.kind === 'shape' ? `${normalizedHex}26` : el.fillColor
            }
          : el
      );
      commitDocumentUpdate({ ...activeDoc, elements: updated });
      return;
    }
    // Picking a color when no element is selected ensures drawing is immediately ready
    if (activeTool === 'eraser' || activeTool === 'move') {
      setActiveTool('pen');
    }
  };

  const applyStrokeWidthChoice = (widthVal: number) => {
    const clamped = Math.max(0.5, Math.min(80, Number(widthVal.toFixed(1))));
    setActiveStrokeWidth(clamped);
    if (selectedElementId && activeDoc) {
      const updated = activeDoc.elements.map((el) =>
        el.id === selectedElementId ? { ...el, strokeWidth: clamped } : el
      );
      commitDocumentUpdate({ ...activeDoc, elements: updated });
      return;
    }
    if (activeTool === 'move') {
      setActiveTool('pen');
    }
  };

  // Scale currently selected element smoothly around its center (for quick +/- resizing)
  const scaleSelectedElement = (factor: number) => {
    if (!activeDoc || !selectedElementId) return;
    const updated = activeDoc.elements.map((el) => {
      if (el.id !== selectedElementId) return el;
      if (el.kind === 'text') {
        const nextFs = Math.max(10, Math.min(96, Math.round((el.fontSize || 20) * factor)));
        const scaleRatio = nextFs / Math.max(1, el.fontSize || 20);
        return {
          ...el,
          fontSize: nextFs,
          width: Math.max(80, Math.round((el.width || 140) * scaleRatio)),
          height: Math.max(36, Math.round((el.height || 48) * scaleRatio))
        };
      }
      if (el.kind === 'shape' || el.kind === 'image') {
        const nextW = Math.max(44, Math.min(1200, Math.round((el.width || 160) * factor)));
        const nextH = Math.max(36, Math.min(1000, Math.round((el.height || 120) * factor)));
        const dx = (nextW - (el.width || 160)) / 2;
        const dy = (nextH - (el.height || 120)) / 2;
        return {
          ...el,
          x: Math.round(el.x - dx),
          y: Math.round(el.y - dy),
          width: nextW,
          height: nextH
        };
      }
      return el;
    });
    commitDocumentUpdate({ ...activeDoc, elements: updated });
  };

  // Lock or unlock the currently selected element so user can draw freely on top of it
  const handleToggleLockSelectedElement = () => {
    if (!activeDoc || !selectedElementId) return;
    const target = activeDoc.elements.find((el) => el.id === selectedElementId);
    if (!target) return;
    const nextLocked = !target.locked;
    const updated = activeDoc.elements.map((el) =>
      el.id === selectedElementId ? { ...el, locked: nextLocked } : el
    );
    commitDocumentUpdate({ ...activeDoc, elements: updated });
    if (nextLocked) {
      setSelectedElementId(null);
      if (activeTool === 'move') setActiveTool('pen');
      showToast('Element locked for drawing on top');
    } else {
      showToast('Element unlocked');
    }
  };

  // Lock all unlocked shapes/images/text at once, or unlock all when all are locked
  const handleToggleLockAllShapes = () => {
    if (!activeDoc || lockableElements.length === 0) return;
    const shouldLockAll = hasUnlockedLockableElements;
    const updated = activeDoc.elements.map((el) =>
      el.kind === 'shape' || el.kind === 'image' || el.kind === 'text'
        ? { ...el, locked: shouldLockAll }
        : el
    );
    commitDocumentUpdate({ ...activeDoc, elements: updated });
    if (shouldLockAll) {
      setSelectedElementId(null);
      if (activeTool === 'move') setActiveTool('pen');
      showToast('All shapes locked for drawing on top');
    } else {
      showToast('All shapes unlocked');
    }
  };

  const handleUndo = () => {
    if (!activeDoc || undoStack.length === 0) return;
    const previousElements = undoStack[undoStack.length - 1];
    setRedoStack((prev) => [...prev, activeDoc.elements]);
    setUndoStack((prev) => prev.slice(0, -1));
    commitDocumentUpdate({ ...activeDoc, elements: previousElements }, false);
  };

  const handleRedo = () => {
    if (!activeDoc || redoStack.length === 0) return;
    const nextElements = redoStack[redoStack.length - 1];
    setUndoStack((prev) => [...prev, activeDoc.elements]);
    setRedoStack((prev) => prev.slice(0, -1));
    commitDocumentUpdate({ ...activeDoc, elements: nextElements }, false);
  };

  const handleCreateNewMemo = () => {
    const created = createBlankMedicalDrawing({
      title: `Note ${drawings.length + 1}`,
      linkedTopicId: initialTopic?.id
    });
    const list = upsertMedicalDrawing(created);
    setDrawings(list);
    setActiveDrawingId(created.id);
    setWritingDraftTitle(created.title);
    setWritingDraftBody('');
    setEditingNoteEntryId(null);
    setActivePopoverId(null);
    setIsMemosSidebarOpen(false);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedElementId(null);
    showToast('New note created');
  };

  const handleDeleteMemoById = (memoId: string) => {
    const remaining = deleteMedicalDrawing(memoId);
    if (remaining.length === 0) {
      const fresh = createBlankMedicalDrawing({ title: 'Note 1' });
      const saved = upsertMedicalDrawing(fresh);
      setDrawings(saved);
      setActiveDrawingId(fresh.id);
    } else {
      setDrawings(remaining);
      if (activeDrawingId === memoId) {
        setActiveDrawingId(remaining[0].id);
      }
    }
    setActivePopoverId(null);
    setUndoStack([]);
    setRedoStack([]);
    showToast('Note deleted');
  };

  const handleClearCanvasElements = () => {
    if (!activeDoc || activeDoc.elements.length === 0) return;
    commitDocumentUpdate({ ...activeDoc, elements: [] }, true);
    setSelectedElementId(null);
    setMoreCardSection(null);
    showToast('Canvas cleared');
  };

  // Compute the center of the current visible canvas viewport so inserted shapes/images always appear in view
  const getVisibleCanvasCenter = (): { x: number; y: number } => {
    const rect = svgContainerRef.current?.getBoundingClientRect();
    const viewW = rect?.width || 390;
    const viewH = rect?.height || 700;
    return {
      x: Math.round((viewW / 2 - pan.x) / zoom),
      y: Math.round((viewH / 2 - pan.y) / zoom)
    };
  };

  // Insert clean shape WITHOUT any text inside, centered in view, while keeping drawing tool active
  const handleInsertMedicalStamp = (stampId: MedicalDrawingStampId) => {
    if (!activeDoc) return;
    const stampMeta = MEDICAL_DRAWING_STAMPS.find((s) => s.id === stampId);
    const center = getVisibleCanvasCenter();
    const shapeW = 190;
    const shapeH = 140;
    const offset = (activeDoc.elements.length % 5) * 14;
    const color = activeColor || stampMeta?.defaultColor || '#e11d48';

    const newEl: DrawingElement = {
      id: `el-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: 'shape',
      stampId,
      x: Math.round(center.x - shapeW / 2 + offset),
      y: Math.round(center.y - shapeH / 2 + offset),
      width: shapeW,
      height: shapeH,
      strokeColor: color,
      fillColor: `${color}26`,
      strokeWidth: Math.max(2, activeStrokeWidth),
      text: ''
    };
    commitDocumentUpdate({
      ...activeDoc,
      elements: [...activeDoc.elements, newEl]
    });
    // Select the shape for instant drag/resize/recolor while keeping Pen ready when tapping outside!
    setSelectedElementId(newEl.id);
    if (activeTool === 'eraser' || activeTool === 'move') {
      setActiveTool('pen');
    }
    setMoreCardSection(null);
  };

  const handleImportImageFromPhone = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeDoc) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) return;

      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        let targetW = img.naturalWidth || 640;
        let targetH = img.naturalHeight || 480;
        if (targetW > maxDim || targetH > maxDim) {
          const ratio = Math.min(maxDim / targetW, maxDim / targetH);
          targetW = Math.round(targetW * ratio);
          targetH = Math.round(targetH * ratio);
        }

        const offscreen = document.createElement('canvas');
        offscreen.width = targetW;
        offscreen.height = targetH;
        const ctx = offscreen.getContext('2d');
        let finalDataUrl = rawDataUrl;
        if (ctx && !file.type.includes('svg')) {
          ctx.drawImage(img, 0, 0, targetW, targetH);
          finalDataUrl = offscreen.toDataURL('image/jpeg', 0.86);
        }

        const displayW = Math.min(340, Math.max(180, Math.round(targetW * 0.45)));
        const displayH = Math.min(
          300,
          Math.max(140, Math.round(targetH * (displayW / Math.max(1, targetW))))
        );
        const center = getVisibleCanvasCenter();

        const newImageEl: DrawingElement = {
          id: `img-${Date.now()}`,
          kind: 'image',
          x: Math.round(center.x - displayW / 2),
          y: Math.round(center.y - displayH / 2),
          width: displayW,
          height: displayH,
          strokeColor: activeColor,
          strokeWidth: 2,
          imageDataUrl: finalDataUrl
        };

        commitDocumentUpdate({
          ...activeDoc,
          elements: [...activeDoc.elements, newImageEl]
        });
        setSelectedElementId(newImageEl.id);
        setActiveTool('pen');
        setMoreCardSection(null);
        showToast('Image imported');
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Convert screen coordinates to SVG canvas coordinates
  const toCanvasCoords = (clientX: number, clientY: number): { x: number; y: number } => {
    const container = svgContainerRef.current;
    if (!container) return { x: 0, y: 0 };
    const rect = container.getBoundingClientRect();
    return {
      x: Math.round((clientX - rect.left - pan.x) / zoom),
      y: Math.round((clientY - rect.top - pan.y) / zoom)
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeDoc) return;
    if ((e.target as HTMLElement).closest('[data-draw-ui="true"]')) return;

    if (moreCardSection) {
      setMoreCardSection(null);
    }

    const pt = toCanvasCoords(e.clientX, e.clientY);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);

    // Tapping empty canvas deselects any active shape and immediately proceeds with the active tool
    if (selectedElementId) {
      setSelectedElementId(null);
    }

    if (activeTool === 'text') {
      setIsCanvasTextFontPickerOpen(false);
      setEditingCanvasTextModal({
        x: pt.x,
        y: pt.y,
        text: '',
        fontSize: activeFontSize,
        fontFamily: activeFontFamily,
        color: activeColor
      });
      return;
    }

    if (activeTool === 'eraser') {
      dragHistoryPushedRef.current = false;
      const radius = Math.max(14, activeStrokeWidth * 2.5);
      const { next, changed } = eraseElementsAtPoint(activeDoc.elements, pt, radius);
      if (changed) {
        dragHistoryPushedRef.current = true;
        commitDocumentUpdate({ ...activeDoc, elements: next }, true);
      }
      dragRef.current = {
        mode: 'erase_elements',
        startX: pt.x,
        startY: pt.y,
        origPanX: pan.x,
        origPanY: pan.y
      };
      return;
    }

    if (activeTool === 'pen' || activeTool === 'highlighter') {
      const id = `st-${Date.now()}`;
      const isHighlighter = activeTool === 'highlighter';
      const strokeDraft: DrawingElement = {
        id,
        kind: 'stroke',
        points: [pt],
        isHighlighter,
        x: pt.x,
        y: pt.y,
        width: 1,
        height: 1,
        strokeColor: activeColor,
        strokeWidth: isHighlighter ? Math.max(12, activeStrokeWidth * 2.8) : activeStrokeWidth,
        opacity: isHighlighter ? 0.38 : 1
      };
      setDraftElement(strokeDraft);
      dragRef.current = {
        mode: 'draw_stroke',
        startX: pt.x,
        startY: pt.y,
        origPanX: pan.x,
        origPanY: pan.y
      };
      return;
    }

    if (activeTool === 'arrow' || activeTool === 'line') {
      const id = `vec-${Date.now()}`;
      const vecDraft: DrawingElement = {
        id,
        kind: activeTool,
        x: pt.x,
        y: pt.y,
        x2: pt.x + 10,
        y2: pt.y + 10,
        width: 10,
        height: 10,
        strokeColor: activeColor,
        strokeWidth: Math.max(1.5, activeStrokeWidth)
      };
      setDraftElement(vecDraft);
      dragRef.current = {
        mode: 'draw_vector',
        startX: pt.x,
        startY: pt.y,
        origPanX: pan.x,
        origPanY: pan.y
      };
      return;
    }

    // Move tool on empty canvas pans the canvas
    dragRef.current = {
      mode: 'pan_canvas',
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y
    };
  };

  const handleElementPointerDown = (
    el: DrawingElement,
    e: React.PointerEvent<SVGGElement>,
    resizeCorner: ResizeCorner | null = null
  ) => {
    if (!activeDoc) return;

    // Locked elements pass straight through during drawing/erasing so you can draw & erase over them with zero conflict.
    // In Move mode, tapping a locked element selects it so you can unlock it individually.
    if (el.locked) {
      if (activeTool !== 'move') {
        return;
      }
      e.stopPropagation();
      setSelectedElementId(el.id);
      return;
    }

    if (activeTool === 'eraser') {
      e.stopPropagation();
      commitDocumentUpdate({
        ...activeDoc,
        elements: activeDoc.elements.filter((item) => item.id !== el.id)
      });
      if (selectedElementId === el.id) setSelectedElementId(null);
      return;
    }

    const isAlreadySelected = selectedElementId === el.id;
    const isSelectableObject = el.kind === 'shape' || el.kind === 'image' || el.kind === 'text';

    // Unlocked shapes, images, and text can ALWAYS be tapped to re-select and adjust them at any time.
    // Lines/arrows only intercept when selected or in Move mode.
    if (!isSelectableObject && !isAlreadySelected && activeTool !== 'move') {
      return;
    }

    e.stopPropagation();
    svgContainerRef.current?.setPointerCapture?.(e.pointerId);
    setSelectedElementId(el.id);

    if (activeTool === 'text' && el.kind === 'text' && !resizeCorner) {
      setIsCanvasTextFontPickerOpen(false);
      setEditingCanvasTextModal({
        elementId: el.id,
        x: el.x,
        y: el.y,
        text: el.text || '',
        fontSize: el.fontSize || activeFontSize,
        fontFamily: el.fontFamily || activeFontFamily,
        color: el.strokeColor || activeColor
      });
      return;
    }

    dragHistoryPushedRef.current = false;
    const pt = toCanvasCoords(e.clientX, e.clientY);
    dragRef.current = {
      mode: resizeCorner ? 'resize_element' : 'move_element',
      resizeCorner: resizeCorner || undefined,
      startX: pt.x,
      startY: pt.y,
      origPanX: pan.x,
      origPanY: pan.y,
      elementId: el.id,
      origElX: el.x,
      origElY: el.y,
      origElW: el.width,
      origElH: el.height,
      origElX2: el.x2,
      origElY2: el.y2
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || !activeDoc) return;

    if (st.mode === 'pan_canvas') {
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      setPan({ x: st.origPanX + dx, y: st.origPanY + dy });
      return;
    }

    const pt = toCanvasCoords(e.clientX, e.clientY);

    if (st.mode === 'erase_elements') {
      const radius = Math.max(14, activeStrokeWidth * 2.5);
      const { next, changed } = eraseElementsAtPoint(activeDoc.elements, pt, radius);
      if (changed) {
        const shouldPushHistory = !dragHistoryPushedRef.current;
        dragHistoryPushedRef.current = true;
        commitDocumentUpdate({ ...activeDoc, elements: next }, shouldPushHistory);
      }
      return;
    }

    if (st.mode === 'draw_stroke' && draftElement) {
      const pts = draftElement.points || [];
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 2) {
        setDraftElement({
          ...draftElement,
          points: [...pts, pt]
        });
      }
      return;
    }

    if (st.mode === 'draw_vector' && draftElement) {
      setDraftElement({
        ...draftElement,
        x2: pt.x,
        y2: pt.y
      });
      return;
    }

    if (st.mode === 'move_element' && st.elementId) {
      const dx = pt.x - st.startX;
      const dy = pt.y - st.startY;
      const shouldPushHistory = !dragHistoryPushedRef.current;
      dragHistoryPushedRef.current = true;
      const updated = activeDoc.elements.map((el) => {
        if (el.id !== st.elementId) return el;
        if (el.kind === 'arrow' || el.kind === 'line') {
          return {
            ...el,
            x: (st.origElX ?? el.x) + dx,
            y: (st.origElY ?? el.y) + dy,
            x2: (st.origElX2 ?? el.x2 ?? el.x) + dx,
            y2: (st.origElY2 ?? el.y2 ?? el.y) + dy
          };
        }
        return {
          ...el,
          x: (st.origElX ?? el.x) + dx,
          y: (st.origElY ?? el.y) + dy
        };
      });
      commitDocumentUpdate({ ...activeDoc, elements: updated }, shouldPushHistory);
      return;
    }

    if (st.mode === 'resize_element' && st.elementId) {
      const dx = pt.x - st.startX;
      const dy = pt.y - st.startY;
      const origX = st.origElX ?? 0;
      const origY = st.origElY ?? 0;
      const origW = st.origElW ?? 160;
      const origH = st.origElH ?? 120;
      const corner = st.resizeCorner || 'se';
      const minW = 44;
      const minH = 36;

      let nextX = origX;
      let nextY = origY;
      let nextW = origW;
      let nextH = origH;

      if (corner === 'se') {
        nextW = Math.max(minW, origW + dx);
        nextH = Math.max(minH, origH + dy);
      } else if (corner === 'sw') {
        nextW = Math.max(minW, origW - dx);
        nextX = origX + (origW - nextW);
        nextH = Math.max(minH, origH + dy);
      } else if (corner === 'ne') {
        nextW = Math.max(minW, origW + dx);
        nextH = Math.max(minH, origH - dy);
        nextY = origY + (origH - nextH);
      } else if (corner === 'nw') {
        nextW = Math.max(minW, origW - dx);
        nextX = origX + (origW - nextW);
        nextH = Math.max(minH, origH - dy);
        nextY = origY + (origH - nextH);
      }

      const shouldPushHistory = !dragHistoryPushedRef.current;
      dragHistoryPushedRef.current = true;

      const updated = activeDoc.elements.map((el) =>
        el.id === st.elementId
          ? {
              ...el,
              x: Math.round(nextX),
              y: Math.round(nextY),
              width: Math.round(nextW),
              height: Math.round(nextH)
            }
          : el
      );
      commitDocumentUpdate({ ...activeDoc, elements: updated }, shouldPushHistory);
    }
  };

  const handleCanvasPointerUp = () => {
    if (draftElement && activeDoc) {
      commitDocumentUpdate({
        ...activeDoc,
        elements: [...activeDoc.elements, draftElement]
      });
      setDraftElement(null);
    }
    dragHistoryPushedRef.current = false;
    dragRef.current = null;
  };

  const handleDeleteSelectedElement = () => {
    if (!activeDoc || !selectedElementId) return;
    commitDocumentUpdate({
      ...activeDoc,
      elements: activeDoc.elements.filter((el) => el.id !== selectedElementId)
    });
    setSelectedElementId(null);
  };

  const handleSaveCanvasTextModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDoc || !editingCanvasTextModal) return;
    const cleanText = editingCanvasTextModal.text.trim();
    setActiveFontFamily(editingCanvasTextModal.fontFamily);
    setActiveFontSize(editingCanvasTextModal.fontSize);

    if (editingCanvasTextModal.elementId) {
      const updated = activeDoc.elements.map((el) =>
        el.id === editingCanvasTextModal.elementId
          ? {
              ...el,
              text: cleanText,
              fontSize: editingCanvasTextModal.fontSize,
              fontFamily: editingCanvasTextModal.fontFamily,
              strokeColor: editingCanvasTextModal.color
            }
          : el
      );
      commitDocumentUpdate({ ...activeDoc, elements: updated });
    } else if (cleanText) {
      const lines = cleanText.split('\n');
      const longest = Math.max(...lines.map((l) => l.length), 6);
      const boxW = Math.max(120, Math.round(longest * editingCanvasTextModal.fontSize * 0.65 + 28));
      const boxH = Math.max(
        44,
        Math.round(lines.length * editingCanvasTextModal.fontSize * 1.48 + 20)
      );
      const newTextEl: DrawingElement = {
        id: `txt-${Date.now()}`,
        kind: 'text',
        x: editingCanvasTextModal.x,
        y: editingCanvasTextModal.y,
        width: boxW,
        height: boxH,
        text: cleanText,
        fontSize: editingCanvasTextModal.fontSize,
        fontFamily: editingCanvasTextModal.fontFamily,
        strokeColor: editingCanvasTextModal.color,
        strokeWidth: 2
      };
      commitDocumentUpdate({
        ...activeDoc,
        elements: [...activeDoc.elements, newTextEl]
      });
      setSelectedElementId(newTextEl.id);
    }
    // Automatically restore Pen after inserting text so user can immediately draw again
    setActiveTool('pen');
    setIsCanvasTextFontPickerOpen(false);
    setEditingCanvasTextModal(null);
  };

  const resetComposerHeight = useCallback(() => {
    if (noteComposerInputRef.current) {
      noteComposerInputRef.current.style.height = '40px';
    }
  }, []);

  const syncComposerHeight = useCallback(() => {
    const el = noteComposerInputRef.current;
    if (!el || isComposerComposingRef.current) return;
    const prevHeight = el.style.height;
    if (!el.value) {
      if (prevHeight !== '40px') {
        el.style.height = '40px';
      }
      return;
    }
    el.style.height = 'auto';
    const nextH = Math.min(168, Math.max(40, el.scrollHeight));
    const nextHeightStr = `${nextH}px`;
    if (nextHeightStr !== prevHeight || el.style.height !== nextHeightStr) {
      el.style.height = nextHeightStr;
    }
  }, []);

  useEffect(() => {
    if (!isNoteHubOpen || isComposerComposingRef.current) return;
    const raf = requestAnimationFrame(() => {
      syncComposerHeight();
    });
    return () => cancelAnimationFrame(raf);
  }, [writingDraftBody, isNoteHubOpen, syncComposerHeight]);

  const insertTextIntoComposer = useCallback(
    (rawPasted: string) => {
      const normalized = rawPasted.replace(/\r\n/g, '\n');
      if (!normalized) return;
      const el = noteComposerInputRef.current;
      if (el) {
        const liveVal = el.value ?? '';
        const start =
          typeof el.selectionStart === 'number' ? el.selectionStart : liveVal.length;
        const end =
          typeof el.selectionEnd === 'number' ? el.selectionEnd : liveVal.length;
        const nextVal = `${liveVal.slice(0, start)}${normalized}${liveVal.slice(end)}`;
        const nextPos = start + normalized.length;
        el.value = nextVal;
        setWritingDraftBody(nextVal);
        requestAnimationFrame(() => {
          if (noteComposerInputRef.current) {
            try {
              noteComposerInputRef.current.setSelectionRange(nextPos, nextPos);
            } catch {
              // ignore
            }
            syncComposerHeight();
          }
        });
      } else {
        setWritingDraftBody((prev) => (prev ? `${prev}\n${normalized}` : normalized));
        requestAnimationFrame(() => syncComposerHeight());
      }
    },
    [syncComposerHeight]
  );

  const handlePasteFromClipboardButton = async () => {
    try {
      const clipResult = await readClipboardTextSafe();
      if (clipResult.supported) {
        if (clipResult.text && clipResult.text.length > 0) {
          insertTextIntoComposer(clipResult.text);
          noteComposerInputRef.current?.focus();
          showToast(`Pasted full text (${clipResult.text.length} chars)`);
          return;
        }
        showToast('Clipboard is empty');
        return;
      }
    } catch {
      // Clipboard API blocked; focus textarea so user can use native paste
    }
    noteComposerInputRef.current?.focus();
    showToast('Long-press inside the text box and select "Paste"');
  };

  const handleCommitNoteComposer = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeDoc) return;
    const liveBody = noteComposerInputRef.current?.value ?? writingDraftBody;
    const cleanText = liveBody.trim();
    if (!cleanText) return;
    const nowIso = new Date().toISOString();
    const currentEntries = Array.isArray(activeDoc.noteEntries) ? activeDoc.noteEntries : [];

    let nextEntries: MedicalNoteEntry[];
    if (editingNoteEntryId) {
      nextEntries = currentEntries.map((entry) =>
        entry.id === editingNoteEntryId
          ? {
              ...entry,
              text: cleanText,
              fontFamily: writingFontFamily,
              fontSize: writingFontSize,
              textColor: writingTextColor || undefined,
              updatedAt: nowIso
            }
          : entry
      );
      showToast('Note updated');
    } else {
      const newEntry: MedicalNoteEntry = {
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text: cleanText,
        fontFamily: writingFontFamily,
        fontSize: writingFontSize,
        textColor: writingTextColor || undefined,
        createdAt: nowIso
      };
      nextEntries = [...currentEntries, newEntry];
    }

    syncMemoEntriesLocally(writingDraftTitle, nextEntries, writingFontFamily);
    if (noteComposerInputRef.current) {
      noteComposerInputRef.current.value = '';
    }
    setWritingDraftBody('');
    setEditingNoteEntryId(null);
    setIsFontPopoverOpen(false);
    setTimeout(resetComposerHeight, 0);
  };

  const handleStartEditNoteEntry = (entry: MedicalNoteEntry) => {
    setEditingNoteEntryId(entry.id);
    if (noteComposerInputRef.current) {
      noteComposerInputRef.current.value = entry.text;
    }
    setWritingDraftBody(entry.text);
    if (entry.fontFamily) setWritingFontFamily(entry.fontFamily);
    if (entry.fontSize) setWritingFontSize(entry.fontSize);
    setWritingTextColor(entry.textColor || '');
    setActivePopoverId(null);
    setTimeout(() => {
      syncComposerHeight();
      noteComposerInputRef.current?.focus();
    }, 30);
  };

  const handleDeleteNoteEntry = (entryId: string) => {
    if (!activeDoc) return;
    const nextEntries = (activeDoc.noteEntries || []).filter((e) => e.id !== entryId);
    syncMemoEntriesLocally(writingDraftTitle, nextEntries, writingFontFamily);
    if (editingNoteEntryId === entryId) {
      setEditingNoteEntryId(null);
      if (noteComposerInputRef.current) {
        noteComposerInputRef.current.value = '';
      }
      setWritingDraftBody('');
      setTimeout(resetComposerHeight, 0);
    }
    setActivePopoverId(null);
    showToast('Note deleted');
  };

  const handleCopyNoteEntryText = async (rawText: string) => {
    const clean = (rawText || '').trim();
    setActivePopoverId(null);
    if (!clean) return;
    const ok = await writeClipboardTextSafe(clean);
    showToast(ok ? 'Full text copied' : 'Failed to copy');
  };

  const handlePasteNoteEntryToCanvas = (entry: MedicalNoteEntry) => {
    if (!activeDoc) return;
    const raw = (entry.text || '').trim();
    if (!raw) return;

    const wrappedText = wrapTextForCanvas(raw, 38);
    const lines = wrappedText.split('\n');
    const fs = Math.min(24, Math.max(15, entry.fontSize || activeFontSize));
    const longest = Math.max(...lines.map((l) => l.length), 8);
    const boxW = Math.min(540, Math.max(160, Math.round(longest * fs * 0.6 + 28)));
    const boxH = Math.max(48, Math.round(lines.length * fs * 1.44 + 22));

    const isDarkCanvas =
      activeDoc.backgroundMode === 'dark_grid' || activeDoc.backgroundMode === 'plain_dark';
    const baseColor = entry.textColor || activeColor;
    const lowerColor = baseColor.toLowerCase();
    const textColor =
      isDarkCanvas && (lowerColor === '#0f172a' || lowerColor === '#000000')
        ? '#f8fafc'
        : !isDarkCanvas && (lowerColor === '#f8fafc' || lowerColor === '#ffffff')
          ? '#0f172a'
          : baseColor;

    const center = getVisibleCanvasCenter();
    const newTextEl: DrawingElement = {
      id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: 'text',
      x: Math.max(24, Math.round(center.x - boxW / 2)),
      y: Math.max(64, Math.round(center.y - Math.min(boxH, 260) / 2)),
      width: boxW,
      height: boxH,
      text: wrappedText,
      fontSize: fs,
      fontFamily: entry.fontFamily || writingFontFamily || activeFontFamily,
      strokeColor: textColor,
      strokeWidth: 2
    };

    commitDocumentUpdate({
      ...activeDoc,
      elements: [...activeDoc.elements, newTextEl]
    });
    setSelectedElementId(newTextEl.id);
    setActiveTool('pen');
    setActivePopoverId(null);
    setIsNoteHubOpen(false);
    showToast('Text pasted onto drawing canvas');
  };

  const resolveDocWithFlushedDraft = (targetDoc: MedicalDrawingDocument): MedicalDrawingDocument => {
    if (!activeDoc || targetDoc.id !== activeDoc.id) return targetDoc;
    const liveBody = noteComposerInputRef.current?.value ?? writingDraftBody;
    const cleanDraft = liveBody.trim();
    const currentEntries = Array.isArray(activeDoc.noteEntries) ? activeDoc.noteEntries : [];
    let nextEntries = currentEntries;
    if (cleanDraft) {
      const nowIso = new Date().toISOString();
      if (editingNoteEntryId) {
        nextEntries = currentEntries.map((entry) =>
          entry.id === editingNoteEntryId
            ? {
                ...entry,
                text: cleanDraft,
                fontFamily: writingFontFamily,
                fontSize: writingFontSize,
                textColor: writingTextColor || undefined,
                updatedAt: nowIso
              }
            : entry
        );
      } else {
        nextEntries = [
          ...currentEntries,
          {
            id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            text: cleanDraft,
            fontFamily: writingFontFamily,
            fontSize: writingFontSize,
            textColor: writingTextColor || undefined,
            createdAt: nowIso
          }
        ];
      }
      if (noteComposerInputRef.current) {
        noteComposerInputRef.current.value = '';
      }
      setWritingDraftBody('');
      setEditingNoteEntryId(null);
      setTimeout(resetComposerHeight, 0);
    }
    const joinedText = nextEntries.map((e) => e.text.trim()).filter(Boolean).join('\n\n');
    const updatedDoc: MedicalDrawingDocument = {
      ...activeDoc,
      title: writingDraftTitle.trim() || activeDoc.title,
      noteEntries: nextEntries,
      writtenNotes: joinedText,
      writtenFontFamily: writingFontFamily
    };
    const updatedList = upsertMedicalDrawing(updatedDoc);
    setDrawings(updatedList);
    return updatedDoc;
  };

  const buildFormattedMemoTranscript = (doc: MedicalDrawingDocument): string => {
    const entries = Array.isArray(doc.noteEntries) ? doc.noteEntries : [];
    if (entries.length === 0) return (doc.writtenNotes || '').trim();
    return entries
      .map((entry, idx) => {
        const stamp = formatNoteDateTime(entry.createdAt);
        const edited = entry.updatedAt ? ` (Edited: ${formatNoteDateTime(entry.updatedAt)})` : '';
        return `[#${idx + 1} • ${stamp}${edited}]\n${entry.text.trim()}`;
      })
      .join('\n\n────────────────────\n\n');
  };

  // Build standalone SVG for any memo document (clean shapes without embedded labels)
  const buildDocumentStandaloneSvg = useCallback(
    (doc: MedicalDrawingDocument): { svg: string; width: number; height: number } => {
      const isLight =
        doc.backgroundMode === 'light_grid' ||
        doc.backgroundMode === 'plain_light' ||
        doc.backgroundMode === 'lined';
      const bgFill =
        doc.backgroundMode === 'lined'
          ? '#fffbeb'
          : isLight
            ? '#f8fafc'
            : '#0b111e';

      const rawClean = doc.elements.filter((el) => !el.isEraser);
      const cleanElements = [
        ...rawClean.filter((el) => el.locked && (el.kind === 'shape' || el.kind === 'image')),
        ...rawClean.filter((el) => !(el.locked && (el.kind === 'shape' || el.kind === 'image')))
      ];
      let maxRight = 1000;
      let maxBottom = 750;
      for (const el of cleanElements) {
        if (el.kind === 'stroke' && el.points) {
          for (const p of el.points) {
            if (p.x + 80 > maxRight) maxRight = p.x + 80;
            if (p.y + 80 > maxBottom) maxBottom = p.y + 80;
          }
        } else {
          const r = Math.max(el.x + (el.width || 120), el.x2 || 0) + 80;
          const b = Math.max(el.y + (el.height || 100), el.y2 || 0) + 80;
          if (r > maxRight) maxRight = r;
          if (b > maxBottom) maxBottom = b;
        }
      }
      const w = Math.min(2400, Math.max(900, Math.round(maxRight)));
      const h = Math.min(2000, Math.max(700, Math.round(maxBottom)));

      const elementsMarkup = cleanElements
        .map((el) => {
          if (el.kind === 'image' && el.imageDataUrl) {
            return `<image href="${el.imageDataUrl}" x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" preserveAspectRatio="none" />`;
          }
          if (el.kind === 'stroke' && el.points && el.points.length > 0) {
            const d = el.points
              .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
              .join(' ');
            return `<path d="${d}" fill="none" stroke="${el.strokeColor}" stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${el.opacity ?? 1}" />`;
          }
          if (el.kind === 'line' || el.kind === 'arrow') {
            const x2 = el.x2 ?? el.x + 80;
            const y2 = el.y2 ?? el.y + 80;
            const marker =
              el.kind === 'arrow' ? ` marker-end="url(#draw-arrow-${el.id})"` : '';
            const markerDef =
              el.kind === 'arrow'
                ? `<defs><marker id="draw-arrow-${el.id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M 0 1 L 9 5 L 0 9 z" fill="${el.strokeColor}" /></marker></defs>`
                : '';
            return `<g>${markerDef}<line x1="${el.x}" y1="${el.y}" x2="${x2}" y2="${y2}" stroke="${el.strokeColor}" stroke-width="${el.strokeWidth}" stroke-linecap="round"${marker} /></g>`;
          }
          if (el.kind === 'shape' && el.stampId) {
            const shapeSvg = buildMedicalStampSvgMarkup(
              el.stampId,
              el.x,
              el.y,
              el.width,
              el.height,
              el.strokeColor,
              el.fillColor,
              el.strokeWidth
            );
            return `<g>${shapeSvg}</g>`;
          }
          if (el.kind === 'text' && el.text) {
            const lines = el.text.split('\n');
            const fs = el.fontSize || 20;
            const fontCss = resolveDrawingFontCss(el.fontFamily);
            const tLines = lines
              .map(
                (line, idx) =>
                  `<text x="${el.x + 12}" y="${el.y + 24 + idx * (fs * 1.38)}" font-family="${escapeXml(fontCss)}" font-size="${fs}" font-weight="700" fill="${el.strokeColor}">${escapeXml(line)}</text>`
              )
              .join('');
            return `<g>${tLines}</g>`;
          }
          return '';
        })
        .join('\n');

      const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <rect x="0" y="0" width="${w}" height="${h}" fill="${bgFill}" />
  ${elementsMarkup}
</svg>`;
      return { svg, width: w, height: h };
    },
    []
  );

  const rasterizeDocumentDrawingPng = useCallback(
    async (
      doc: MedicalDrawingDocument,
      options?: { scale?: number; maxDimension?: number }
    ): Promise<{ bytes: Uint8Array; dataUrl: string } | null> => {
      const scale = options?.scale ?? 2;
      const maxDimension = options?.maxDimension ?? 2400;
      const highRes = await renderHighResDrawingPngBytes(doc, {
        scale,
        maxDimension,
        requireSnapshot: false
      });
      if (highRes) {
        return { bytes: highRes.bytes, dataUrl: highRes.dataUrl };
      }

      const { svg, width, height } = buildDocumentStandaloneSvg(doc);
      const safeScale = Math.max(1, Math.min(scale, maxDimension / Math.max(width, height)));
      const outW = Math.round(width * safeScale);
      const outH = Math.round(height * safeScale);
      return new Promise((resolve) => {
        const img = new Image();
        const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            canvas.width = outW;
            canvas.height = outH;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              URL.revokeObjectURL(url);
              resolve(null);
              return;
            }
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, outW, outH);
            URL.revokeObjectURL(url);
            const dataUrl = canvas.toDataURL('image/png');
            const commaIdx = dataUrl.indexOf(',');
            if (commaIdx !== -1) {
              resolve({
                bytes: base64ToUint8Array(dataUrl.slice(commaIdx + 1)),
                dataUrl
              });
            } else {
              resolve(null);
            }
          } catch {
            URL.revokeObjectURL(url);
            resolve(null);
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(null);
        };
        img.src = url;
      });
    },
    [buildDocumentStandaloneSvg]
  );

  // Open Note Hub while preserving activeSideMenu for when user returns to drawing
  const handleOpenNoteHub = () => {
    if (!activeDoc) return;
    setMoreCardSection(null);
    setWritingDraftTitle(activeDoc.title);
    setWritingDraftBody('');
    setEditingNoteEntryId(null);
    setActivePopoverId(null);
    setIsFontPopoverOpen(false);
    setWritingFontFamily(activeDoc.writtenFontFamily || 'cairo');
    setIsNoteHubOpen(true);
  };

  // Explicitly save current drawing into the Note
  const handleSaveDrawingAsNote = async () => {
    if (!activeDoc) return;
    const validElements = activeDoc.elements.filter((el) => !el.isEraser);
    if (validElements.length === 0) {
      showToast('Drawing canvas is empty');
      return;
    }
    const snap = await rasterizeDocumentDrawingPng(activeDoc);
    if (snap?.dataUrl) {
      const updatedList = upsertMedicalDrawing({
        ...activeDoc,
        snapshotDataUrl: snap.dataUrl
      });
      setDrawings(updatedList);
      setMoreCardSection(null);
      showToast('Drawing saved to note');
    } else {
      showToast('Failed to save drawing');
    }
  };

  const handleRemoveSavedDrawingFromNote = () => {
    if (!activeDoc) return;
    const updatedList = upsertMedicalDrawing({
      ...activeDoc,
      snapshotDataUrl: undefined
    });
    setDrawings(updatedList);
    showToast('Drawing removed from note');
  };

  // Unified Export / Share Note in PDF, PNG Image, or Plain Text
  const handleExportOrShareNote = async (
    rawTargetDoc: MedicalDrawingDocument = activeDoc!,
    format: 'pdf' | 'png' | 'txt',
    action: 'save' | 'share'
  ) => {
    if (!rawTargetDoc || isBusySavingOrSending) return;
    setActivePopoverId(null);
    const targetDoc = resolveDocWithFlushedDraft(rawTargetDoc);
    const title = (targetDoc.title || 'Note').trim();
    const body = buildFormattedMemoTranscript(targetDoc);
    const hasDrawing = Boolean(targetDoc.snapshotDataUrl);

    if (!body && !hasDrawing) {
      showToast('Note is empty and cannot be exported');
      return;
    }

    setIsBusySavingOrSending(true);
    try {
      const safeName = title.replace(/[^\w\u0600-\u06FF-]+/g, '-').slice(0, 44) || 'memo';

      if (format === 'pdf') {
        showToast('Preparing PDF file...');
        const pdfBytes = await renderNoteAsPdfBytes(targetDoc, {
          paperTheme: writingPaperTheme,
          fontFamily: writingFontFamily,
          fontSize: writingFontSize
        });
        if (action === 'save') {
          const res = await prepareAndDownloadFile({
            filename: `${safeName}.pdf`,
            content: pdfBytes,
            mime: 'application/pdf'
          });
          showToast(
            res.initiated
              ? `Note saved as PDF (${res.sizeKB} KB)`
              : res.error || 'Failed to save PDF file'
          );
        } else {
          const res = await shareFileWithVerification({
            filename: `${safeName}.pdf`,
            content: pdfBytes,
            mime: 'application/pdf',
            title,
            text: `Medical Note PDF: ${title}`
          });
          showToast(res.initiated ? res.messageAr : 'Failed to share PDF file');
        }
        return;
      }

      if (format === 'png') {
        showToast('Preparing note image...');
        const pngBytes = await renderNoteAsPngBytes(targetDoc, {
          paperTheme: writingPaperTheme,
          fontFamily: writingFontFamily,
          fontSize: writingFontSize
        });
        if (action === 'save') {
          const res = await prepareAndDownloadFile({
            filename: `${safeName}.png`,
            content: pngBytes,
            mime: 'image/png'
          });
          showToast(
            res.initiated
              ? `Note saved as image (${res.sizeKB} KB)`
              : res.error || 'Failed to save image'
          );
        } else {
          const res = await shareFileWithVerification({
            filename: `${safeName}.png`,
            content: pngBytes,
            mime: 'image/png',
            title,
            text: `Medical Note: ${title}`
          });
          showToast(res.initiated ? res.messageAr : 'Failed to share image');
        }
        return;
      }

      // Plain text (.txt) + optional drawing PNG
      const fullContent = `# ${title}\nDate: ${formatNoteDateTime(
        targetDoc.updatedAt || new Date().toISOString()
      )}\n\n${body}\n`;

      if (action === 'save') {
        let savedAny = false;
        if (body) {
          const resTxt = await prepareAndDownloadFile({
            filename: `${safeName}.txt`,
            content: fullContent,
            mime: 'text/plain;charset=utf-8'
          });
          if (resTxt.initiated) savedAny = true;
        }
        if (hasDrawing && targetDoc.snapshotDataUrl) {
          const highRes = await renderHighResDrawingPngBytes(targetDoc, {
            scale: 3,
            maxDimension: 3600
          });
          if (highRes) {
            const resImg = await prepareAndDownloadFile({
              filename: `${safeName}.png`,
              content: highRes.bytes,
              mime: highRes.mime
            });
            if (resImg.initiated) savedAny = true;
          }
        }
        showToast(savedAny ? 'Text note saved to device' : 'Failed to save note');
      } else {
        const res = await shareFileWithVerification({
          filename: `${safeName}.txt`,
          content: fullContent,
          mime: 'text/plain;charset=utf-8',
          title,
          text: fullContent
        });
        showToast(res.initiated ? res.messageAr : 'Failed to share note');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to process note';
      showToast(`Export error: ${msg}`);
    } finally {
      setIsBusySavingOrSending(false);
    }
  };

  // Upload Whole Note to Telegram with explicit status notifications & Android native fallback
  const handleUploadMemoToTelegram = async (rawTargetDoc: MedicalDrawingDocument = activeDoc!) => {
    if (!rawTargetDoc || isBusySavingOrSending) return;
    setActivePopoverId(null);
    const targetDoc = resolveDocWithFlushedDraft(rawTargetDoc);
    const title = (targetDoc.title || 'Note').trim();
    const body = buildFormattedMemoTranscript(targetDoc);
    if (!body && !targetDoc.snapshotDataUrl) {
      showToast('Note is empty and cannot be uploaded');
      return;
    }

    const tgConfig = loadTelegramBackupConfig();
    const cleanToken = decryptBotTokenFromStorage(
      tgConfig.botToken || tgConfig.encryptedBotToken || ''
    );
    const cleanChatId = (tgConfig.chatId || '').trim();

    if (!cleanToken || !cleanChatId) {
      showToast('Please configure the Bot Token and Channel ID in Telegram settings first');
      return;
    }

    setIsBusySavingOrSending(true);
    showToast('Uploading note to Telegram...');

    const sendDocWithNativeFallback = async (
      docFilename: string,
      docMime: string,
      bytes: Uint8Array,
      docCaption: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const endpointUrl = `https://api.telegram.org/bot${cleanToken}/sendDocument`;
      try {
        const formData = new FormData();
        formData.append('chat_id', cleanChatId);
        formData.append(
          'document',
          new Blob([bytes as unknown as BlobPart], { type: docMime }),
          docFilename
        );
        formData.append('caption', docCaption.slice(0, 1000));
        const res = await fetch(endpointUrl, { method: 'POST', body: formData });
        const data = await res.json();
        if (res.ok && data?.ok) return { ok: true };
        return { ok: false, error: data?.description || `HTTP ${res.status}` };
      } catch (err) {
        // Fallback to Android native multipart upload bridge if WebView blocks CORS
        const nativeBridge =
          typeof window !== 'undefined'
            ? (
                window as unknown as {
                  UMEDNativeDownloader?: {
                    uploadMultipartDocument?: (
                      url: string,
                      chatId: string,
                      caption: string,
                      filename: string,
                      mime: string,
                      b64: string
                    ) => string;
                  };
                }
              ).UMEDNativeDownloader
            : undefined;
        if (typeof nativeBridge?.uploadMultipartDocument === 'function') {
          try {
            const rawResp = nativeBridge.uploadMultipartDocument(
              endpointUrl,
              cleanChatId,
              docCaption.slice(0, 1000),
              docFilename,
              docMime,
              uint8ArrayToBase64(bytes)
            );
            const wrapper = JSON.parse(rawResp || '{}') as {
              ok?: boolean;
              body?: string;
              error?: string;
            };
            const tgJson = wrapper.body ? JSON.parse(wrapper.body) : null;
            if (wrapper.ok && tgJson?.ok) return { ok: true };
            return { ok: false, error: tgJson?.description || wrapper.error || 'Upload failed' };
          } catch (nativeErr) {
            return {
              ok: false,
              error: nativeErr instanceof Error ? nativeErr.message : String(nativeErr)
            };
          }
        }
        return { ok: false, error: err instanceof Error ? err.message : 'Unable to connect to Telegram' };
      }
    };

    try {
      const safeName = title.replace(/[^\w\u0600-\u06FF-]+/g, '-').slice(0, 44) || 'memo';
      const fullContent = `📝 ${title}\n📅 ${formatNoteDateTime(targetDoc.updatedAt)}\n\n${body}`;
      let sentAnything = false;
      let lastError = '';

      // Upload attached drawing snapshot at full high resolution if present
      if (targetDoc.snapshotDataUrl) {
        const highRes = await renderHighResDrawingPngBytes(targetDoc, {
          scale: 3,
          maxDimension: 3600
        });
        if (highRes) {
          const imgRes = await sendDocWithNativeFallback(
            `${safeName}.png`,
            highRes.mime,
            highRes.bytes,
            body && body.length <= 900 ? `🎨 ${title}\n\n${body}` : `🎨 ${title}`
          );
          if (imgRes.ok) {
            sentAnything = true;
          } else if (imgRes.error) {
            lastError = imgRes.error;
          }
        }
      }

      // Upload text content (message if short, PDF document if long or rich)
      if (body && (!sentAnything || body.length > 900)) {
        if (fullContent.length <= 3800) {
          const res = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: cleanChatId,
              text: fullContent
            })
          });
          const data = await res.json();
          if (res.ok && data?.ok) {
            sentAnything = true;
          } else {
            lastError = data?.description || `HTTP ${res.status}`;
          }
        } else {
          const pdfBytes = await renderNoteAsPdfBytes(targetDoc, {
            paperTheme: writingPaperTheme,
            fontFamily: writingFontFamily,
            fontSize: writingFontSize
          });
          const docRes = await sendDocWithNativeFallback(
            `${safeName}.pdf`,
            'application/pdf',
            pdfBytes,
            `📝 ${title}\n📅 ${formatNoteDateTime(targetDoc.updatedAt)}`
          );
          if (docRes.ok) {
            sentAnything = true;
          } else if (docRes.error) {
            lastError = docRes.error;
          }
        }
      }

      if (sentAnything) {
        showToast(`Note "${title}" uploaded to Telegram successfully`);
      } else {
        showToast(
          redactBotTokenFromText(
            lastError ? `Failed to upload note to Telegram: ${lastError}` : 'Failed to upload note to Telegram',
            cleanToken
          )
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect to Telegram';
      showToast(redactBotTokenFromText(`Unable to connect to Telegram: ${msg}`, cleanToken));
    } finally {
      setIsBusySavingOrSending(false);
    }
  };

  // Reusable compact action menu for Note Hub header & sidebar items
  const renderNoteActionMenu = (memo: MedicalDrawingDocument) => (
    <div
      onClick={(e) => e.stopPropagation()}
      className="absolute right-0 top-9 z-50 w-48 rounded-2xl border border-slate-700 bg-slate-900/98 backdrop-blur-xl p-1.5 shadow-2xl text-[11px] font-bold text-slate-100 space-y-0.5"
    >
      <button
        type="button"
        disabled={isBusySavingOrSending}
        onClick={() => void handleExportOrShareNote(memo, 'pdf', 'save')}
        className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left text-emerald-300 disabled:opacity-50"
      >
        <FileDown className="w-3.5 h-3.5 shrink-0" />
        <span>Save as PDF</span>
      </button>

      <button
        type="button"
        disabled={isBusySavingOrSending}
        onClick={() => void handleExportOrShareNote(memo, 'png', 'save')}
        className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left text-sky-300 disabled:opacity-50"
      >
        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
        <span>Save as Image</span>
      </button>

      <button
        type="button"
        disabled={isBusySavingOrSending}
        onClick={() => void handleExportOrShareNote(memo, 'txt', 'save')}
        className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left text-slate-200 disabled:opacity-50"
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0 text-slate-400" />
        <span>Save as Text (.txt)</span>
      </button>

      <div className="h-px bg-slate-800 my-1" />

      <button
        type="button"
        disabled={isBusySavingOrSending}
        onClick={() => void handleExportOrShareNote(memo, 'pdf', 'share')}
        className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left text-teal-300 disabled:opacity-50"
      >
        <Share2 className="w-3.5 h-3.5 shrink-0" />
        <span>Share as PDF</span>
      </button>

      <button
        type="button"
        disabled={isBusySavingOrSending}
        onClick={() => void handleExportOrShareNote(memo, 'png', 'share')}
        className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left text-cyan-300 disabled:opacity-50"
      >
        <Share2 className="w-3.5 h-3.5 shrink-0" />
        <span>Share as Image</span>
      </button>

      <button
        type="button"
        disabled={isBusySavingOrSending}
        onClick={() => void handleUploadMemoToTelegram(memo)}
        className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left text-indigo-300 disabled:opacity-50"
      >
        <Send className="w-3.5 h-3.5 shrink-0" />
        <span>Upload to Telegram</span>
      </button>

      <div className="h-px bg-slate-800 my-1" />

      <button
        type="button"
        onClick={() => handleDeleteMemoById(memo.id)}
        className="w-full px-2.5 py-2 rounded-xl hover:bg-rose-500/20 flex items-center gap-2 text-left text-rose-400"
      >
        <Trash2 className="w-3.5 h-3.5 shrink-0" />
        <span>Delete Note</span>
      </button>
    </div>
  );

  // Render 4 generous touch-friendly corner resize handles for selected shapes & images
  const renderResizeHandles = (el: DrawingElement) => {
    const corners: Array<{ corner: ResizeCorner; cx: number; cy: number; cursor: string }> = [
      { corner: 'nw', cx: el.x, cy: el.y, cursor: 'cursor-nwse-resize' },
      { corner: 'ne', cx: el.x + el.width, cy: el.y, cursor: 'cursor-nesw-resize' },
      { corner: 'sw', cx: el.x, cy: el.y + el.height, cursor: 'cursor-nesw-resize' },
      { corner: 'se', cx: el.x + el.width, cy: el.y + el.height, cursor: 'cursor-nwse-resize' }
    ];

    return (
      <>
        <rect
          x={el.x - 3}
          y={el.y - 3}
          width={el.width + 6}
          height={el.height + 6}
          rx={10}
          fill="none"
          stroke="#10b981"
          strokeWidth={2}
          strokeDasharray="6 4"
          className="pointer-events-none"
        />
        {corners.map(({ corner, cx, cy, cursor }) => (
          <g
            key={corner}
            onPointerDown={(e) => handleElementPointerDown(el, e, corner)}
            className={cursor}
          >
            {/* Large invisible hit target for easy mobile touch resizing */}
            <circle cx={cx} cy={cy} r={20} fill="transparent" />
            {/* Crisp visible handle */}
            <circle
              cx={cx}
              cy={cy}
              r={7}
              fill="#10b981"
              stroke="#ffffff"
              strokeWidth={2.2}
            />
          </g>
        ))}
      </>
    );
  };

  const renderElementOnCanvas = (el: DrawingElement, isDraft = false) => {
    if (el.isEraser) return null;
    const isSelected = !isDraft && selectedElementId === el.id;
    const isLockedPassThrough = Boolean(el.locked) && activeTool !== 'move';

    if (el.kind === 'stroke' && el.points && el.points.length > 0) {
      const d = el.points
        .map((pt: DrawingStrokePoint, i: number) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
        .join(' ');
      return (
        <path
          key={el.id}
          d={d}
          fill="none"
          stroke={el.strokeColor}
          strokeWidth={el.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={el.opacity ?? 1}
          className="pointer-events-none"
        />
      );
    }

    if (el.kind === 'line' || el.kind === 'arrow') {
      const x2 = el.x2 ?? el.x + 80;
      const y2 = el.y2 ?? el.y + 80;
      const markerId = `live-arrow-${el.id}`;
      return (
        <g
          key={el.id}
          onPointerDown={(e) => handleElementPointerDown(el, e, null)}
          style={isLockedPassThrough ? { pointerEvents: 'none' } : undefined}
          className={!el.locked && (isSelected || activeTool === 'move') ? 'cursor-move' : ''}
        >
          {el.kind === 'arrow' && (
            <defs>
              <marker
                id={markerId}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto"
              >
                <path d="M 0 1 L 9 5 L 0 9 z" fill={el.strokeColor} />
              </marker>
            </defs>
          )}
          <line
            x1={el.x}
            y1={el.y}
            x2={x2}
            y2={y2}
            stroke={el.strokeColor}
            strokeWidth={el.strokeWidth}
            strokeLinecap="round"
            markerEnd={el.kind === 'arrow' ? `url(#${markerId})` : undefined}
          />
          {isSelected && !el.locked && (
            <>
              <circle cx={el.x} cy={el.y} r={6} fill="#10b981" stroke="#fff" strokeWidth={2} />
              <circle cx={x2} cy={y2} r={6} fill="#10b981" stroke="#fff" strokeWidth={2} />
            </>
          )}
        </g>
      );
    }

    if (el.kind === 'image' && el.imageDataUrl) {
      return (
        <g
          key={el.id}
          onPointerDown={(e) => handleElementPointerDown(el, e, null)}
          style={isLockedPassThrough ? { pointerEvents: 'none' } : undefined}
          className={!el.locked ? 'cursor-move' : activeTool === 'move' ? 'cursor-pointer' : ''}
        >
          <image
            href={el.imageDataUrl}
            x={el.x}
            y={el.y}
            width={el.width}
            height={el.height}
            preserveAspectRatio="none"
          />
          {isSelected && !el.locked && renderResizeHandles(el)}
          {el.locked && (isSelected || activeTool === 'move') && (
            <rect
              x={el.x - 2}
              y={el.y - 2}
              width={el.width + 4}
              height={el.height + 4}
              rx={8}
              fill="none"
              stroke={isSelected ? '#f59e0b' : 'rgba(245,158,11,0.55)'}
              strokeWidth={isSelected ? 2.4 : 1.5}
              strokeDasharray="6 4"
              className="pointer-events-none"
            />
          )}
        </g>
      );
    }

    // Clean shapes WITHOUT any text labels inside
    if (el.kind === 'shape' && el.stampId) {
      const markup = buildMedicalStampSvgMarkup(
        el.stampId,
        el.x,
        el.y,
        el.width,
        el.height,
        el.strokeColor,
        el.fillColor,
        el.strokeWidth
      );
      return (
        <g
          key={el.id}
          onPointerDown={(e) => handleElementPointerDown(el, e, null)}
          style={isLockedPassThrough ? { pointerEvents: 'none' } : undefined}
          className={!el.locked ? 'cursor-move' : activeTool === 'move' ? 'cursor-pointer' : ''}
        >
          {/* Full hit rect for unlocked shapes (and locked shapes in Move mode) so tapping hollow shapes is effortless */}
          {(!el.locked || activeTool === 'move') && (
            <rect
              x={el.x}
              y={el.y}
              width={el.width}
              height={el.height}
              fill="transparent"
            />
          )}
          <g dangerouslySetInnerHTML={{ __html: sanitizeSvgHtml(markup) }} />
          {isSelected && !el.locked && renderResizeHandles(el)}
          {el.locked && (isSelected || activeTool === 'move') && (
            <rect
              x={el.x - 2}
              y={el.y - 2}
              width={el.width + 4}
              height={el.height + 4}
              rx={10}
              fill="none"
              stroke={isSelected ? '#f59e0b' : 'rgba(245,158,11,0.55)'}
              strokeWidth={isSelected ? 2.4 : 1.5}
              strokeDasharray="6 4"
              className="pointer-events-none"
            />
          )}
        </g>
      );
    }

    if (el.kind === 'text' && el.text) {
      const lines = el.text.split('\n');
      const fs = el.fontSize || 20;
      const dir = detectTextDirection(el.text);
      const fontCss = resolveDrawingFontCss(el.fontFamily);
      return (
        <g
          key={el.id}
          onPointerDown={(e) => handleElementPointerDown(el, e, null)}
          onDoubleClick={() => {
            if (el.locked) return;
            setIsCanvasTextFontPickerOpen(false);
            setEditingCanvasTextModal({
              elementId: el.id,
              x: el.x,
              y: el.y,
              text: el.text || '',
              fontSize: fs,
              fontFamily: el.fontFamily || activeFontFamily,
              color: el.strokeColor
            });
          }}
          style={isLockedPassThrough ? { pointerEvents: 'none' } : undefined}
          className={!el.locked ? 'cursor-move' : activeTool === 'move' ? 'cursor-pointer' : ''}
        >
          <rect
            x={el.x}
            y={el.y}
            width={el.width}
            height={el.height}
            rx={10}
            fill={
              isSelected
                ? el.locked
                  ? 'rgba(245,158,11,0.12)'
                  : 'rgba(16,185,129,0.12)'
                : 'transparent'
            }
            stroke={
              isSelected
                ? el.locked
                  ? '#f59e0b'
                  : '#34d399'
                : el.locked && activeTool === 'move'
                  ? 'rgba(245,158,11,0.5)'
                  : 'transparent'
            }
            strokeWidth={1.8}
            strokeDasharray={isSelected || (el.locked && activeTool === 'move') ? '5 4' : undefined}
          />
          {lines.map((line, idx) => (
            <text
              key={idx}
              x={dir === 'rtl' ? el.x + el.width - 12 : el.x + 12}
              y={el.y + fs + 6 + idx * (fs * 1.38)}
              textAnchor={dir === 'rtl' ? 'end' : 'start'}
              style={{ direction: dir, unicodeBidi: 'isolate' }}
              fontFamily={fontCss}
              fontSize={fs}
              fontWeight={800}
              fill={el.strokeColor}
              className="select-none"
            >
              {line}
            </text>
          ))}
        </g>
      );
    }

    return null;
  };

  if (!activeDoc) return null;

  const boardBackgroundStyle: React.CSSProperties =
    activeDoc.backgroundMode === 'dark_grid'
      ? {
          backgroundColor: '#0b111e',
          backgroundImage: 'radial-gradient(circle, rgba(148,163,184,0.16) 1px, transparent 1px)',
          backgroundSize: '24px 24px'
        }
      : activeDoc.backgroundMode === 'light_grid'
        ? {
            backgroundColor: '#f8fafc',
            backgroundImage: 'radial-gradient(circle, rgba(100,116,139,0.22) 1px, transparent 1px)',
            backgroundSize: '24px 24px'
          }
        : activeDoc.backgroundMode === 'lined'
          ? {
              backgroundColor: '#fffbeb',
              backgroundImage:
                'repeating-linear-gradient(0deg, transparent, transparent 31px, rgba(148,163,184,0.28) 32px)'
            }
          : activeDoc.backgroundMode === 'plain_light'
            ? { backgroundColor: '#ffffff' }
            : { backgroundColor: '#090d16' };

  const ActiveToolIcon =
    activeTool === 'highlighter'
      ? Highlighter
      : activeTool === 'eraser'
        ? Eraser
        : activeTool === 'text'
          ? Type
          : activeTool === 'arrow'
            ? ArrowUpRight
            : activeTool === 'line'
              ? Minus
              : activeTool === 'move'
                ? Move
                : PenTool;

  const quickColors = useMemo(() => {
    const combined = [...customColors, ...DRAWING_COLOR_PALETTE.map((c) => c.hex)];
    const unique: string[] = [];
    for (const hex of combined) {
      if (!unique.some((u) => u.toLowerCase() === hex.toLowerCase())) {
        unique.push(hex);
      }
      if (unique.length >= 5) break;
    }
    return unique;
  }, [customColors]);

  return (
    <div
      dir="ltr"
      className="fixed inset-0 z-[260] w-screen h-dvh overflow-hidden select-none touch-none bg-slate-950"
    >
      {/* Hidden File Input for Importing Images from Phone Storage */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*,.svg,.png,.jpg,.jpeg,.webp"
        onChange={handleImportImageFromPhone}
        className="hidden"
      />

      {/* Hidden Native Color Picker Input for Unlimited Colors */}
      <input
        ref={colorInputRef}
        type="color"
        value={
          (selectedElement?.strokeColor || activeColor).startsWith('#') &&
          (selectedElement?.strokeColor || activeColor).length === 7
            ? selectedElement?.strokeColor || activeColor
            : '#e11d48'
        }
        onChange={(e) => {
          const picked = e.target.value;
          applyColorChoice(picked);
          setCustomColors((prev) =>
            prev.includes(picked) ? prev : [picked, ...prev].slice(0, 12)
          );
        }}
        className="hidden"
      />

      {/* 100% Edge-to-Edge Borderless Full-Screen Drawing Canvas */}
      <div
        ref={svgContainerRef}
        dir="ltr"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        style={boardBackgroundStyle}
        className={`absolute inset-0 w-full h-full overflow-hidden ${
          activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'eraser'
            ? 'cursor-crosshair'
            : activeTool === 'text'
              ? 'cursor-text'
              : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`
          }}
        >
          <svg
            width={activeDoc.canvasWidth || 2200}
            height={activeDoc.canvasHeight || 1800}
            className="overflow-visible"
          >
            {orderedCanvasElements.map((el) => renderElementOnCanvas(el, false))}
            {draftElement && renderElementOnCanvas(draftElement, true)}
          </svg>
        </div>

        {/* PERMANENT UNHIDEABLE COMPACT QUICK BAR (Bottom-Left): Pen, Eraser, Undo & Redo */}
        <div
          dir="ltr"
          data-draw-ui="true"
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-2.5 z-30 flex items-center gap-1 rounded-full bg-slate-900/88 backdrop-blur-md border border-white/20 px-1.5 py-1 shadow-[0_6px_22px_rgba(0,0,0,0.45)] pointer-events-auto"
        >
          <button
            type="button"
            onClick={() => {
              setSelectedElementId(null);
              setActiveTool('pen');
            }}
            title="Pen / Draw"
            className={`w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-all ${
              activeTool === 'pen'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-100 hover:bg-white/10'
            }`}
          >
            <PenTool className="w-4 h-4" strokeWidth={2.3} />
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedElementId(null);
              setActiveTool('eraser');
            }}
            title="Eraser / Delete"
            className={`w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-all ${
              activeTool === 'eraser'
                ? 'bg-rose-500 text-white shadow-sm'
                : 'text-slate-100 hover:bg-white/10'
            }`}
          >
            <Eraser className="w-4 h-4" strokeWidth={2.3} />
          </button>

          <div className="h-4 w-px bg-white/15 shrink-0 mx-0.5" />

          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="Undo"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-100 hover:bg-white/10 active:scale-90 transition-all disabled:opacity-30"
          >
            <Undo2 className="w-4 h-4" strokeWidth={2.4} />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title="Redo"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-100 hover:bg-white/10 active:scale-90 transition-all disabled:opacity-30"
          >
            <Redo2 className="w-4 h-4" strokeWidth={2.4} />
          </button>
        </div>

        {/* FLOATING QUICK BAR FOR SELECTED SHAPE / IMAGE / TEXT (Positioned cleanly above bottom bar) */}
        {selectedElement && (
          <div
            dir="ltr"
            data-draw-ui="true"
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed bottom-[max(3.85rem,calc(env(safe-area-inset-bottom)+3.25rem))] inset-x-0 z-30 flex justify-center pointer-events-none px-12"
          >
            <div className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-slate-900/92 backdrop-blur-md border border-white/20 px-2.5 py-1.5 shadow-2xl max-w-full overflow-x-auto">
              {selectedElement.locked ? (
                <>
                  <span className="text-[11px] font-bold text-amber-300 px-1.5 flex items-center gap-1 shrink-0">
                    <Lock className="w-3.5 h-3.5" />
                    Locked
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleLockSelectedElement}
                    className="h-7 px-2.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold flex items-center gap-1 shrink-0"
                    title="Unlock element"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    Unlock
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedElementId(null)}
                    className="w-6 h-6 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0"
                    title="Close"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  {/* Direct Color Picker for Selected Shape / Text / Vector */}
                  {selectedElement.kind !== 'image' && (
                    <>
                      {quickColors.slice(0, 4).map((hex) => {
                        const isSel =
                          selectedElement.strokeColor.toLowerCase() === hex.toLowerCase();
                        return (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => applyColorChoice(hex)}
                            className={`w-5 h-5 rounded-full transition-transform shrink-0 ${
                              isSel
                                ? 'ring-2 ring-emerald-400 scale-115'
                                : 'ring-1 ring-white/55 opacity-95'
                            }`}
                            style={{ backgroundColor: hex }}
                            title="Change color"
                          />
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => colorInputRef.current?.click()}
                        className="w-6 h-6 rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center shrink-0"
                        title="Custom color"
                      >
                        <Pipette className="w-3.5 h-3.5 text-emerald-300" />
                      </button>
                      <div className="h-4 w-px bg-slate-700/80 shrink-0" />
                    </>
                  )}

                  {/* Quick Edit for Text Elements */}
                  {selectedElement.kind === 'text' && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsCanvasTextFontPickerOpen(false);
                        setEditingCanvasTextModal({
                          elementId: selectedElement.id,
                          x: selectedElement.x,
                          y: selectedElement.y,
                          text: selectedElement.text || '',
                          fontSize: selectedElement.fontSize || activeFontSize,
                          fontFamily: selectedElement.fontFamily || activeFontFamily,
                          color: selectedElement.strokeColor || activeColor
                        });
                      }}
                      className="w-6 h-6 rounded-full bg-slate-800 hover:bg-slate-700 text-sky-300 flex items-center justify-center shrink-0"
                      title="Edit text"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {/* Effortless One-Tap Resize (- / +) in addition to 4 Corner Handles */}
                  {(selectedElement.kind === 'shape' ||
                    selectedElement.kind === 'image' ||
                    selectedElement.kind === 'text') && (
                    <>
                      <button
                        type="button"
                        onClick={() => scaleSelectedElement(0.85)}
                        className="w-6 h-6 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0"
                        title="Shrink"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scaleSelectedElement(1.18)}
                        className="w-6 h-6 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0"
                        title="Enlarge"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <div className="h-4 w-px bg-slate-700/80 shrink-0" />
                      {/* Lock this shape so you can freely draw on top of it without interference */}
                      <button
                        type="button"
                        onClick={handleToggleLockSelectedElement}
                        className="w-6 h-6 rounded-full bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 flex items-center justify-center shrink-0"
                        title="Lock shape to draw over it"
                      >
                        <Lock className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleDeleteSelectedElement}
                    className="w-6 h-6 rounded-full bg-rose-500/20 hover:bg-rose-500/35 text-rose-400 flex items-center justify-center shrink-0"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedElementId(null)}
                    className="w-6 h-6 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center shrink-0"
                    title="Done"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* PERSISTENT FLOATING TOP MAIN BAR (4 Main Sections stay visible & active section stays selected) */}
        {!isDockHidden && (
          <div
            dir="ltr"
            data-draw-ui="true"
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-[max(0.6rem,env(safe-area-inset-top))] inset-x-2.5 z-25 flex justify-center pointer-events-none"
          >
            <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-slate-900/90 backdrop-blur-md border border-slate-700/80 px-1.5 py-1 shadow-2xl">
              {onCloseDrawing && (
                <button
                  type="button"
                  onClick={onCloseDrawing}
                  className="w-8 h-8 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition-all shrink-0"
                  title="Exit"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}

              <div className="h-4 w-px bg-slate-700/80 shrink-0" />

              {/* MAIN SECTION 1: Tools */}
              <button
                type="button"
                onClick={() => {
                  setMoreCardSection(null);
                  setActiveSideMenu((prev) => (prev === 'tools' ? null : 'tools'));
                }}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-all shrink-0 ${
                  activeSideMenu === 'tools'
                    ? 'bg-emerald-500 text-slate-950 shadow-md ring-2 ring-emerald-300/60'
                    : 'bg-slate-800 text-emerald-400 hover:bg-slate-700'
                }`}
                title="Tools"
              >
                <ActiveToolIcon className="w-4 h-4" />
              </button>

              {/* MAIN SECTION 2: Color & Size */}
              <button
                type="button"
                onClick={() => {
                  setMoreCardSection(null);
                  setActiveSideMenu((prev) => (prev === 'style' ? null : 'style'));
                }}
                className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-all shrink-0 ${
                  activeSideMenu === 'style'
                    ? 'bg-emerald-500 text-slate-950 shadow-md ring-2 ring-emerald-300/60'
                    : 'bg-slate-800 text-white hover:bg-slate-700'
                }`}
                title="Color & Size"
              >
                <Palette className="w-4 h-4" />
                <span
                  className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full border border-white/90 ring-1 ring-slate-950/90"
                  style={{ backgroundColor: activeColor }}
                />
              </button>

              {/* MAIN SECTION 3: Shapes & Image */}
              <button
                type="button"
                onClick={() => {
                  setMoreCardSection(null);
                  setActiveSideMenu((prev) => (prev === 'insert' ? null : 'insert'));
                }}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-all shrink-0 ${
                  activeSideMenu === 'insert'
                    ? 'bg-emerald-500 text-slate-950 shadow-md ring-2 ring-emerald-300/60'
                    : 'bg-slate-800 text-rose-400 hover:bg-slate-700'
                }`}
                title="Shapes & Images"
              >
                <Shapes className="w-4 h-4" />
              </button>

              {/* MAIN SECTION 4: THE NOTE HUB */}
              <button
                type="button"
                onClick={handleOpenNoteHub}
                className="relative w-9 h-9 rounded-full bg-slate-800 text-teal-300 hover:bg-slate-700 flex items-center justify-center transition-all shrink-0"
                title="Notes"
              >
                <FileText className="w-4 h-4" />
                {drawings.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-slate-700 border border-slate-500/80 text-white text-[9px] font-bold flex items-center justify-center">
                    {drawings.length}
                  </span>
                )}
              </button>

              <div className="h-4 w-px bg-slate-700/80 shrink-0" />

              {/* Hide All Options Toggle */}
              <button
                type="button"
                onClick={() => {
                  setMoreCardSection(null);
                  setIsDockHidden(true);
                }}
                className="w-8 h-8 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-all shrink-0"
                title="Hide Toolbar"
              >
                <EyeOff className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* MINIMAL RESTORE BUTTON WHEN DOCK IS HIDDEN */}
        {isDockHidden && (
          <div
            dir="ltr"
            data-draw-ui="true"
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed top-[max(0.65rem,env(safe-area-inset-top))] right-2.5 z-25 flex items-center pointer-events-auto"
          >
            <button
              type="button"
              onClick={() => setIsDockHidden(false)}
              className="w-9 h-9 rounded-full bg-slate-900/88 backdrop-blur-md border border-white/20 text-white shadow-lg flex items-center justify-center active:scale-90 transition-transform"
              title="Show Toolbar"
            >
              <Eye className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* RIGHT-SIDE ULTRA-SLIM UNIVERSAL-CONTRAST VERTICAL RAIL: BOTTOM-TO-TOP
            Compatible with every paper & paint background */}
        {!isDockHidden && activeSideMenu !== null && (
          <div
            dir="ltr"
            data-draw-ui="true"
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-2 z-25 flex flex-row-reverse items-end gap-2 pointer-events-none"
          >
            {/* 1. Compact High-Contrast Glass Capsule Growing Bottom-to-Top */}
            <div className="pointer-events-auto w-10 rounded-full bg-slate-900/88 backdrop-blur-md border border-white/20 shadow-[0_6px_24px_rgba(0,0,0,0.45)] flex flex-col-reverse items-center gap-1 py-1.5">
              {/* SECTION 1: TOOLS (Bottom: Primary Tools -> Branch: Save Drawing -> Top: More Card) */}
              {activeSideMenu === 'tools' && (
                <>
                  {/* Primary Elements (Bottom) */}
                  {(
                    [
                      { id: 'pen', title: 'Pen', icon: PenTool },
                      { id: 'highlighter', title: 'Highlighter', icon: Highlighter },
                      { id: 'eraser', title: 'Eraser', icon: Eraser },
                      { id: 'text', title: 'Text', icon: Type },
                      { id: 'move', title: 'Move & Select Locked', icon: Move }
                    ] as const
                  ).map((tool) => {
                    const Icon = tool.icon;
                    const isActive = activeTool === tool.id;
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => setActiveTool(tool.id)}
                        title={tool.title}
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                          isActive
                            ? 'bg-emerald-500 text-slate-950 shadow-sm'
                            : 'text-slate-100 hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-4 h-4" strokeWidth={isActive ? 2.5 : 2.1} />
                      </button>
                    );
                  })}

                  <div className="w-5 h-px bg-white/15 my-0.5" />

                  {/* Branch Option: Save Drawing as Note */}
                  <button
                    type="button"
                    disabled={activeDoc.elements.length === 0 || isBusySavingOrSending}
                    onClick={() => void handleSaveDrawingAsNote()}
                    title="Save drawing to note"
                    className="w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-all disabled:opacity-25 text-emerald-400 hover:bg-emerald-500/20"
                  >
                    <Check className="w-4 h-4" strokeWidth={2.6} />
                  </button>

                  {/* Top: Pop-out Card Trigger for More Tools */}
                  <button
                    type="button"
                    onClick={() =>
                      setMoreCardSection((prev) => (prev === 'tools' ? null : 'tools'))
                    }
                    title="More"
                    className={`w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-all ${
                      moreCardSection === 'tools'
                        ? 'bg-emerald-500/25 text-emerald-300'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <MoreHorizontal className="w-4 h-4" strokeWidth={2.4} />
                  </button>
                </>
              )}

              {/* SECTION 2: STYLE (Bottom: 5 Compact Colors -> Branch: 3 Compact Sizes -> Top: More Card) */}
              {activeSideMenu === 'style' && (
                <>
                  {/* Primary Elements (Bottom): 5 High-Contrast Color Dots */}
                  {quickColors.map((hex) => {
                    const isSelected = activeColor.toLowerCase() === hex.toLowerCase();
                    return (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => applyColorChoice(hex)}
                        className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 hover:bg-white/10 transition-colors"
                        title="Color"
                      >
                        <span
                          className={`w-[18px] h-[18px] rounded-full transition-transform ${
                            isSelected
                              ? 'scale-110 ring-2 ring-emerald-400 ring-offset-1 ring-offset-slate-900'
                              : 'ring-1 ring-white/50'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      </button>
                    );
                  })}

                  <div className="w-5 h-px bg-white/15 my-0.5" />

                  {/* Branch Options (Above Colors): 3 Compact Stroke Sizes */}
                  {QUICK_STROKE_SIZES.map((sz) => {
                    const isSelected = Math.abs(activeStrokeWidth - sz) < 0.8;
                    const dotPx = sz === 2 ? 6 : sz === 4 ? 10 : 14;
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => applyStrokeWidthChoice(sz)}
                        title={`${sz}px`}
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-all ${
                          isSelected
                            ? 'bg-emerald-500/25 ring-1 ring-emerald-400'
                            : 'hover:bg-white/10'
                        }`}
                      >
                        <span
                          className="rounded-full ring-1 ring-white/55"
                          style={{
                            width: `${dotPx}px`,
                            height: `${dotPx}px`,
                            backgroundColor: activeColor
                          }}
                        />
                      </button>
                    );
                  })}

                  {/* Top: Pop-out Card Trigger for More Colors & Unlimited Sizes */}
                  <button
                    type="button"
                    onClick={() =>
                      setMoreCardSection((prev) => (prev === 'style' ? null : 'style'))
                    }
                    title="More Colors & Sizes"
                    className={`w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-all ${
                      moreCardSection === 'style'
                        ? 'bg-emerald-500/25 text-emerald-300'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <MoreHorizontal className="w-4 h-4" strokeWidth={2.4} />
                  </button>
                </>
              )}

              {/* SECTION 3: INSERT (Bottom: Image Import -> Branch: 3 Quick Shapes -> Lock All Shapes -> Top: More Card) */}
              {activeSideMenu === 'insert' && (
                <>
                  {/* Primary Element (Bottom): Image Import */}
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-all text-emerald-300 hover:bg-white/10"
                    title="Import Image"
                  >
                    <ImageIcon className="w-4 h-4" strokeWidth={2.2} />
                  </button>

                  {/* Branch Options (Above): 3 Compact Medical Shapes */}
                  {MEDICAL_DRAWING_STAMPS.slice(0, 3).map((st) => {
                    const miniSvg = buildMedicalStampSvgMarkup(
                      st.id,
                      4,
                      4,
                      56,
                      38,
                      st.defaultColor,
                      `${st.defaultColor}40`,
                      3
                    );
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => handleInsertMedicalStamp(st.id)}
                        title={st.labelAr}
                        className="w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-all hover:bg-white/10"
                      >
                        <svg viewBox="0 0 64 46" className="w-6 h-5 overflow-visible">
                          <g dangerouslySetInnerHTML={{ __html: sanitizeSvgHtml(miniSvg) }} />
                        </svg>
                      </button>
                    );
                  })}

                  {/* Group Lock / Unlock All Shapes so user can draw freely over all shapes at once */}
                  {lockableElements.length > 0 && (
                    <>
                      <div className="w-5 h-px bg-white/15 my-0.5" />
                      <button
                        type="button"
                        onClick={handleToggleLockAllShapes}
                        title={
                          hasUnlockedLockableElements
                            ? 'Lock all shapes to draw over them'
                            : 'Unlock all shapes'
                        }
                        className={`w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-all ${
                          !hasUnlockedLockableElements && hasLockedElements
                            ? 'bg-amber-500/25 text-amber-300'
                            : 'text-slate-100 hover:bg-white/10'
                        }`}
                      >
                        {!hasUnlockedLockableElements && hasLockedElements ? (
                          <Unlock className="w-4 h-4" strokeWidth={2.3} />
                        ) : (
                          <Lock className="w-4 h-4" strokeWidth={2.3} />
                        )}
                      </button>
                    </>
                  )}

                  {/* Top: Pop-out Card Trigger for More Shapes */}
                  <button
                    type="button"
                    onClick={() =>
                      setMoreCardSection((prev) => (prev === 'insert' ? null : 'insert'))
                    }
                    title="More Shapes"
                    className={`w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-all ${
                      moreCardSection === 'insert'
                        ? 'bg-emerald-500/25 text-emerald-300'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <MoreHorizontal className="w-4 h-4" strokeWidth={2.4} />
                  </button>
                </>
              )}
            </div>

            {/* 2. POP-OUT FLOATING CARD FOR "MORE" OPTIONS (Aligned neatly beside the side rail) */}
            {moreCardSection !== null && (
              <div className="pointer-events-auto w-56 max-h-[68dvh] overflow-y-auto rounded-3xl bg-slate-900/95 backdrop-blur-xl border border-slate-700/90 p-3 shadow-2xl text-white space-y-3 mb-1">
                <div className="flex items-center justify-between">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <button
                    type="button"
                    onClick={() => setMoreCardSection(null)}
                    className="w-6 h-6 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                    title="Close"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* MORE TOOLS CARD */}
                {moreCardSection === 'tools' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-around gap-1">
                      {(
                        [
                          { id: 'line', title: 'Straight Line', icon: Minus },
                          { id: 'arrow', title: 'Arrow', icon: ArrowUpRight }
                        ] as const
                      ).map((t) => {
                        const Icon = t.icon;
                        const isActive = activeTool === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setActiveTool(t.id);
                              setMoreCardSection(null);
                            }}
                            title={t.title}
                            className={`flex-1 h-9 rounded-xl flex items-center justify-center transition-all ${
                              isActive
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={handleClearCanvasElements}
                        className="flex-1 h-9 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 flex items-center justify-center"
                        title="Clear All"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    </div>

                    {lockableElements.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          handleToggleLockAllShapes();
                          setMoreCardSection(null);
                        }}
                        className={`w-full h-9 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                          !hasUnlockedLockableElements && hasLockedElements
                            ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                            : 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                        }`}
                      >
                        {!hasUnlockedLockableElements && hasLockedElements ? (
                          <>
                            <Unlock className="w-3.5 h-3.5" />
                            <span>Unlock All Shapes</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            <span>Lock All Shapes</span>
                          </>
                        )}
                      </button>
                    )}

                    {/* 5 Paper Background Swatches */}
                    <div className="grid grid-cols-5 gap-1.5">
                      {(
                        [
                          {
                            id: 'dark_grid',
                            title: 'Dark Grid',
                            previewStyle: {
                              backgroundColor: '#0b111e',
                              backgroundImage:
                                'radial-gradient(circle, rgba(148,163,184,0.45) 1px, transparent 1px)',
                              backgroundSize: '6px 6px'
                            }
                          },
                          {
                            id: 'plain_dark',
                            title: 'Plain Dark',
                            previewStyle: { backgroundColor: '#090d16' }
                          },
                          {
                            id: 'lined',
                            title: 'Lined Paper',
                            previewStyle: {
                              backgroundColor: '#fffbeb',
                              backgroundImage:
                                'repeating-linear-gradient(0deg, transparent, transparent 5px, rgba(148,163,184,0.6) 6px)'
                            }
                          },
                          {
                            id: 'light_grid',
                            title: 'Light Grid',
                            previewStyle: {
                              backgroundColor: '#f8fafc',
                              backgroundImage:
                                'radial-gradient(circle, rgba(71,85,105,0.45) 1px, transparent 1px)',
                              backgroundSize: '6px 6px'
                            }
                          },
                          {
                            id: 'plain_light',
                            title: 'Plain White',
                            previewStyle: { backgroundColor: '#ffffff' }
                          }
                        ] as const
                      ).map((bg) => (
                        <button
                          key={bg.id}
                          type="button"
                          title={bg.title}
                          onClick={() =>
                            commitDocumentUpdate(
                              {
                                ...activeDoc,
                                backgroundMode: bg.id
                              },
                              false
                            )
                          }
                          style={bg.previewStyle}
                          className={`h-7 rounded-lg border-2 transition-all ${
                            activeDoc.backgroundMode === bg.id
                              ? 'border-emerald-400 scale-105'
                              : 'border-slate-700 opacity-75 hover:opacity-100'
                          }`}
                        />
                      ))}
                    </div>

                    {/* Zoom Controls */}
                    <div className="flex items-center justify-between gap-1.5 bg-slate-950/80 rounded-2xl p-1.5 border border-slate-800">
                      <button
                        type="button"
                        onClick={() =>
                          setZoom((z) => Number(Math.min(4, z * 1.18).toFixed(2)))
                        }
                        className="w-8 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
                        title="Zoom In"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setZoom(1);
                          setPan({ x: 0, y: 0 });
                        }}
                        className="font-mono text-[10px] font-black text-emerald-400"
                      >
                        {Math.round(zoom * 100)}%
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setZoom((z) => Number(Math.max(0.25, z * 0.85).toFixed(2)))
                        }
                        className="w-8 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
                        title="Zoom Out"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* MORE STYLE CARD */}
                {moreCardSection === 'style' && (
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => colorInputRef.current?.click()}
                      className="w-full h-9 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 flex items-center justify-center gap-2"
                      title="Infinite Color Wheel"
                    >
                      <span
                        className="w-5 h-5 rounded-full border border-white shrink-0"
                        style={{
                          background:
                            'conic-gradient(from 0deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)'
                        }}
                      />
                      <Pipette className="w-3.5 h-3.5 text-emerald-300" />
                    </button>

                    <div className="grid grid-cols-5 gap-2">
                      {DRAWING_COLOR_PALETTE.map((c) => {
                        const isSelected = activeColor.toLowerCase() === c.hex.toLowerCase();
                        return (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => applyColorChoice(c.hex)}
                            title={c.name}
                            className={`w-6 h-6 rounded-full mx-auto border border-white/25 transition-transform ${
                              isSelected
                                ? 'ring-2 ring-emerald-400 scale-115'
                                : 'opacity-85 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: c.hex }}
                          />
                        );
                      })}
                    </div>

                    <div className="space-y-2 pt-1 border-t border-slate-800">
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0.5}
                          max={64}
                          step={0.5}
                          value={activeStrokeWidth}
                          onChange={(e) => applyStrokeWidthChoice(Number(e.target.value))}
                          className="flex-1 accent-emerald-400"
                        />
                        <span
                          className="font-mono text-[10px] font-black text-emerald-400 w-9 text-left"
                          dir="ltr"
                        >
                          {activeStrokeWidth}
                        </span>
                      </div>

                      <div className="grid grid-cols-4 gap-1.5">
                        {SAMPLE_STROKE_SIZES.map((sz) => {
                          const isSelected = Math.abs(activeStrokeWidth - sz) < 0.3;
                          return (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => applyStrokeWidthChoice(sz)}
                              className={`h-7 rounded-xl flex items-center justify-center border transition-all ${
                                isSelected
                                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                                  : 'bg-slate-950/70 border-slate-800 text-slate-300'
                              }`}
                            >
                              <span className="text-[10px] font-mono" dir="ltr">
                                {sz}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* MORE SHAPES CARD */}
                {moreCardSection === 'insert' && (
                  <div className="grid grid-cols-3 gap-2 max-h-60 overflow-y-auto p-0.5">
                    {MEDICAL_DRAWING_STAMPS.map((st) => {
                      const miniSvg = buildMedicalStampSvgMarkup(
                        st.id,
                        4,
                        4,
                        56,
                        38,
                        st.defaultColor,
                        `${st.defaultColor}33`,
                        2.4
                      );
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => handleInsertMedicalStamp(st.id)}
                          title={st.labelAr}
                          className="h-12 rounded-2xl border border-slate-800 bg-slate-950/90 hover:border-emerald-400 flex items-center justify-center p-1 transition-all"
                        >
                          <svg viewBox="0 0 64 46" className="w-9 h-7 overflow-visible">
                            <g dangerouslySetInnerHTML={{ __html: sanitizeSvgHtml(miniSvg) }} />
                          </svg>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact Modal for Adding/Editing Keyboard Text on Canvas with On-Demand Pop-up Font Picker */}
      {editingCanvasTextModal && (
        <div
          dir="ltr"
          className="fixed inset-0 z-[280] flex items-center justify-center bg-black/70 p-3 sm:p-4 backdrop-blur-xs"
          onClick={() => {
            setIsCanvasTextFontPickerOpen(false);
            setEditingCanvasTextModal(null);
            setActiveTool('pen');
          }}
        >
          <form
            onClick={(e) => {
              e.stopPropagation();
              if (isCanvasTextFontPickerOpen) setIsCanvasTextFontPickerOpen(false);
            }}
            onSubmit={handleSaveCanvasTextModal}
            className="relative w-full max-w-sm rounded-3xl border border-emerald-500/35 bg-slate-900 p-3.5 text-white shadow-2xl space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 relative">
                {/* Compact On-Demand Font Picker Pop-up Trigger */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsCanvasTextFontPickerOpen((prev) => !prev);
                  }}
                  className="h-8 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-100 flex items-center gap-1.5 max-w-[190px]"
                  title="Choose Font Family"
                >
                  <Type className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span
                    className="truncate"
                    style={{ fontFamily: resolveDrawingFontCss(editingCanvasTextModal.fontFamily) }}
                  >
                    {DRAWING_FONT_FAMILIES.find((f) => f.id === editingCanvasTextModal.fontFamily)
                      ?.labelAr || 'Font'}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                      isCanvasTextFontPickerOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {/* On-Demand Floating Pop-up Font List */}
                {isCanvasTextFontPickerOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute top-10 left-0 z-40 w-64 max-h-56 overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950/98 backdrop-blur-xl p-1.5 shadow-2xl space-y-1"
                  >
                    {DRAWING_FONT_FAMILIES.map((f) => {
                      const isSelected = editingCanvasTextModal.fontFamily === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            setActiveFontFamily(f.id);
                            setEditingCanvasTextModal({
                              ...editingCanvasTextModal,
                              fontFamily: f.id
                            });
                            setIsCanvasTextFontPickerOpen(false);
                          }}
                          className={`w-full rounded-xl px-2.5 py-1.5 text-left flex items-center justify-between gap-2 transition-colors ${
                            isSelected
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'text-slate-200 hover:bg-slate-800/90'
                          }`}
                        >
                          <span
                            style={{ fontFamily: f.cssFamily }}
                            className="text-sm font-bold truncate"
                          >
                            {f.sampleAr}
                          </span>
                          <span className="text-[10px] text-slate-400 truncate max-w-[110px]">
                            {f.labelAr}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsCanvasTextFontPickerOpen(false);
                  setEditingCanvasTextModal(null);
                  setActiveTool('pen');
                }}
                className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 shrink-0"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={2}
              dir="auto"
              autoFocus
              autoComplete="on"
              autoCorrect="on"
              autoCapitalize="sentences"
              spellCheck={true}
              inputMode="text"
              value={editingCanvasTextModal.text}
              onChange={(e) =>
                setEditingCanvasTextModal({ ...editingCanvasTextModal, text: e.target.value })
              }
              style={{
                fontFamily: resolveDrawingFontCss(editingCanvasTextModal.fontFamily),
                fontSize: `${Math.min(32, Math.max(15, editingCanvasTextModal.fontSize))}px`,
                color: editingCanvasTextModal.color
              }}
              placeholder="Type text..."
              className="w-full rounded-2xl border border-slate-700 bg-slate-950 p-3 font-bold focus:outline-none focus:border-emerald-500"
            />

            {/* Compact Font Size Slider */}
            <div className="flex items-center gap-2 bg-slate-950/90 border border-slate-800 rounded-2xl px-3 py-1.5">
              <Type className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="range"
                min={10}
                max={96}
                step={1}
                value={editingCanvasTextModal.fontSize}
                onChange={(e) => {
                  const fs = Number(e.target.value);
                  setActiveFontSize(fs);
                  setEditingCanvasTextModal({
                    ...editingCanvasTextModal,
                    fontSize: fs
                  });
                }}
                className="flex-1 accent-emerald-500"
              />
              <span
                className="font-mono text-xs font-extrabold text-emerald-400 w-10 text-left"
                dir="ltr"
              >
                {editingCanvasTextModal.fontSize}px
              </span>
            </div>

            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="submit"
                className="flex-1 min-h-9 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center"
                title="Confirm"
              >
                <Check className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsCanvasTextFontPickerOpen(false);
                  setEditingCanvasTextModal(null);
                  setActiveTool('pen');
                }}
                className="min-h-9 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center"
                title="Cancel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CENTRAL NOTE & MEMOS HUB */}
      {isNoteHubOpen && (
        <div
          dir="ltr"
          onClick={() => {
            if (activePopoverId) setActivePopoverId(null);
            if (isFontPopoverOpen) setIsFontPopoverOpen(false);
          }}
          style={{ WebkitUserSelect: 'text', userSelect: 'text', touchAction: 'auto' }}
          className={`fixed inset-0 z-[290] flex flex-col select-text touch-auto pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] transition-colors ${
            writingPaperTheme === 'light'
              ? 'bg-slate-100 text-slate-900'
              : writingPaperTheme === 'sepia'
                ? 'bg-[#f6f0de] text-slate-900'
                : 'bg-[#070d17] text-slate-100'
          }`}
        >
          {/* ULTRA-CLEAN SINGLE HEADER BAR */}
          <header
            onClick={(e) => e.stopPropagation()}
            className="relative z-30 flex items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0b1523] text-white px-3 py-2 shadow-md"
          >
            {/* Left: Sidebar Drawer Toggle + Editable Memo Title */}
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => {
                  setIsMemosSidebarOpen((prev) => !prev);
                  setActivePopoverId(null);
                  setIsFontPopoverOpen(false);
                }}
                className="relative w-9 h-9 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700/80 text-emerald-300 flex items-center justify-center shrink-0 transition-all"
                title="Saved Notes"
              >
                <PanelRight className="w-4 h-4" />
              </button>

              <div className="min-w-0 flex-1">
                <input
                  type="text"
                  dir="auto"
                  autoComplete="on"
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  spellCheck={true}
                  inputMode="text"
                  value={writingDraftTitle}
                  onChange={(e) => {
                    const val = e.target.value;
                    setWritingDraftTitle(val);
                    syncMemoEntriesLocally(
                      val,
                      activeDoc.noteEntries || [],
                      writingFontFamily
                    );
                  }}
                  placeholder="Note title..."
                  className="w-full bg-transparent text-sm font-black text-white focus:outline-none truncate select-text"
                />
                <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                  <Clock className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{formatNoteDateTime(activeDoc.updatedAt)}</span>
                </div>
              </div>
            </div>

            {/* Right: Current Note Export/Save/Share Menu + Return to Drawing Button */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsFontPopoverOpen(false);
                    setActivePopoverId((prev) =>
                      prev === 'header-active-memo' ? null : 'header-active-memo'
                    );
                  }}
                  className="w-9 h-9 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700/80 text-slate-200 flex items-center justify-center transition-all"
                  title="Save & Share Note"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
                {activePopoverId === 'header-active-memo' && renderNoteActionMenu(activeDoc)}
              </div>

              <button
                type="button"
                onClick={() => {
                  resolveDocWithFlushedDraft(activeDoc);
                  setIsNoteHubOpen(false);
                }}
                className="w-9 h-9 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center shrink-0 shadow-sm transition-all"
                title="Drawing Canvas"
              >
                <PenTool className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* MAIN WORKSPACE: IN-PAGE SAVED MEMOS POPUP + CONVERSATION NOTE STREAM */}
          <div className="relative flex-1 flex overflow-hidden">
            {isMemosSidebarOpen && (
              <div
                onClick={() => setIsMemosSidebarOpen(false)}
                className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md max-h-[82dvh] rounded-3xl bg-[#0b1523] text-white border border-slate-700 shadow-2xl flex flex-col overflow-hidden"
                >
              <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-slate-800">
                <div className="flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-black text-white">{drawings.length}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCreateNewMemo}
                    className="w-8 h-8 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center"
                    title="New Note"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMemosSidebarOpen(false)}
                    className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                    title="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                {drawings.map((memo) => {
                  const isCurrent = memo.id === activeDoc.id;
                  const entriesCount = Array.isArray(memo.noteEntries)
                    ? memo.noteEntries.length
                    : memo.writtenNotes
                      ? 1
                      : 0;
                  const hasSavedDrawing = Boolean(memo.snapshotDataUrl);
                  const lastSnippet =
                    Array.isArray(memo.noteEntries) && memo.noteEntries.length > 0
                      ? memo.noteEntries[memo.noteEntries.length - 1].text
                      : memo.writtenNotes || '';
                  const popoverKey = `sidebar-memo-${memo.id}`;

                  return (
                    <div
                      key={memo.id}
                      className={`relative rounded-2xl border p-2.5 transition-all ${
                        isCurrent
                          ? 'border-emerald-400/80 bg-emerald-950/30 shadow-md'
                          : 'border-slate-800/90 bg-slate-900/70 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            resolveDocWithFlushedDraft(activeDoc);
                            setActiveDrawingId(memo.id);
                            setUndoStack([]);
                            setRedoStack([]);
                            setSelectedElementId(null);
                            setActivePopoverId(null);
                            setIsMemosSidebarOpen(false);
                          }}
                          className="flex-1 min-w-0 text-left space-y-1"
                        >
                          <div className="flex items-center gap-1.5">
                            <span dir="auto" className="text-xs font-black text-white truncate">
                              {memo.title}
                            </span>
                            {isCurrent && (
                              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                            )}
                            {hasSavedDrawing && (
                              <ImageIcon className="w-3 h-3 text-emerald-400 shrink-0" />
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                            <span>{formatNoteDateTime(memo.updatedAt)}</span>
                            {entriesCount > 0 && <span>• {entriesCount}</span>}
                          </div>

                          {lastSnippet ? (
                            <p dir="auto" className="text-[11px] text-slate-300 line-clamp-2 leading-relaxed">
                              {lastSnippet}
                            </p>
                          ) : null}
                        </button>

                        {/* 4 Clean Options per Note: Share Directly, Save to Phone, Upload to Telegram, Delete */}
                        <div className="relative shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActivePopoverId((prev) =>
                                prev === popoverKey ? null : popoverKey
                              );
                            }}
                            className="w-7 h-7 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                            title="Note Options"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>

                          {activePopoverId === popoverKey && renderNoteActionMenu(memo)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
                </div>
              </div>
            )}

            {/* MAIN CONVERSATION-STYLE NOTE STREAM & COMPOSER */}
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-3">
                <div className="max-w-3xl mx-auto space-y-3">
                  {/* Saved Drawing Card ONLY when explicitly saved as a note */}
                  {Boolean(activeDoc.snapshotDataUrl) && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={`relative rounded-3xl border p-3 shadow-sm transition-all ${
                        writingPaperTheme === 'dark'
                          ? 'bg-[#0e1a2b] border-emerald-500/30 text-slate-100'
                          : 'bg-white border-emerald-600/30 text-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-1.5 text-[10px] opacity-70 font-mono">
                          <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{formatNoteDateTime(activeDoc.updatedAt)}</span>
                        </div>

                        <button
                          type="button"
                          onClick={handleRemoveSavedDrawingFromNote}
                          className="w-6 h-6 rounded-lg bg-slate-800/80 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 flex items-center justify-center"
                          title="Remove drawing from note"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div
                        onClick={() => setIsNoteHubOpen(false)}
                        className="cursor-pointer rounded-2xl border border-slate-800/80 bg-slate-950 p-2 flex items-center justify-center max-h-56 overflow-hidden"
                        title="Tap to edit on drawing canvas"
                      >
                        <img
                          src={activeDoc.snapshotDataUrl}
                          alt={activeDoc.title}
                          className="max-h-52 w-auto object-contain rounded-xl"
                        />
                      </div>
                    </div>
                  )}

                  {/* Timestamped Conversation Note Bubbles */}
                  {(activeDoc.noteEntries || []).length === 0 && !activeDoc.snapshotDataUrl ? (
                    <div className="py-16 text-center opacity-50">
                      <FileText className="w-8 h-8 text-emerald-400 mx-auto" />
                    </div>
                  ) : (
                    (activeDoc.noteEntries || []).map((entry) => {
                      const isBeingEdited = editingNoteEntryId === entry.id;
                      const entryFontCss = resolveDrawingFontCss(
                        entry.fontFamily || writingFontFamily
                      );
                      const entryFontSize = entry.fontSize || writingFontSize;
                      const entryPopoverKey = `entry-menu-${entry.id}`;
                      const isMenuOpen = activePopoverId === entryPopoverKey;
                      const isLong = isLongNoteEntry(entry.text);
                      const isExpanded = Boolean(expandedNoteEntryIds[entry.id]);

                      return (
                        <div key={entry.id} className="space-y-1.5">
                          <div
                            className={`relative rounded-3xl border px-4 py-3 transition-all shadow-sm ${
                              isBeingEdited
                                ? 'border-emerald-400 ring-2 ring-emerald-400/30 bg-emerald-950/25'
                                : writingPaperTheme === 'light'
                                  ? 'bg-white border-slate-200/90 text-slate-900'
                                  : writingPaperTheme === 'sepia'
                                    ? 'bg-[#fcf8eb] border-amber-900/20 text-slate-900'
                                    : 'bg-[#0d1828] border-slate-800/90 text-slate-100'
                            }`}
                          >
                            {/* Top Row: Timestamp + Three-Dots Action Menu */}
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <div className="flex items-center gap-2 text-[10px] opacity-65 min-w-0">
                                <span className="flex items-center gap-1 font-medium truncate">
                                  <Clock className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                                  {formatNoteDateTime(entry.createdAt)}
                                </span>
                                {entry.updatedAt && (
                                  <span className="text-amber-400 font-bold truncate">
                                    • {formatNoteDateTime(entry.updatedAt)}
                                  </span>
                                )}
                              </div>

                              <div className="relative shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIsFontPopoverOpen(false);
                                    setActivePopoverId((prev) =>
                                      prev === entryPopoverKey ? null : entryPopoverKey
                                    );
                                  }}
                                  className={`w-7 h-7 rounded-xl flex items-center justify-center transition-colors ${
                                    writingPaperTheme === 'dark'
                                      ? 'text-slate-300 hover:bg-slate-800'
                                      : 'text-slate-600 hover:bg-slate-200/80'
                                  }`}
                                  title="Message Options"
                                >
                                  <MoreVertical className="w-4 h-4" />
                                </button>

                                {isMenuOpen && (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    className="absolute right-0 top-8 z-50 w-44 rounded-2xl border border-slate-700 bg-slate-900/98 backdrop-blur-xl p-1.5 shadow-2xl text-[11px] font-bold text-slate-100 space-y-0.5"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => handleStartEditNoteEntry(entry)}
                                      className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left text-slate-100"
                                    >
                                      <Edit3 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                                      <span>Edit</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handlePasteNoteEntryToCanvas(entry)}
                                      className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-800 flex items-center gap-2 text-left text-teal-300"
                                    >
                                      <PenTool className="w-3.5 h-3.5 shrink-0" />
                                      <span>Paste to Canvas</span>
                                    </button>

                                    <div className="h-px bg-slate-800 my-1" />

                                    <button
                                      type="button"
                                      onClick={() => handleDeleteNoteEntry(entry.id)}
                                      className="w-full px-2.5 py-2 rounded-xl hover:bg-rose-500/20 flex items-center gap-2 text-left text-rose-400"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                      <span>Delete</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Message Body with Smooth Collapse when Long */}
                            <div
                              className={`relative ${
                                isLong && !isExpanded ? 'max-h-40 overflow-hidden' : ''
                              }`}
                            >
                              <div
                                dir="auto"
                                style={{
                                  fontFamily: entryFontCss,
                                  fontSize: `${entryFontSize}px`,
                                  lineHeight: 1.7,
                                  color: entry.textColor || undefined
                                }}
                                className="whitespace-pre-wrap break-words font-semibold select-text"
                              >
                                {entry.text}
                              </div>

                              {isLong && !isExpanded && (
                                <div
                                  className={`pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t to-transparent ${
                                    writingPaperTheme === 'light'
                                      ? 'from-white'
                                      : writingPaperTheme === 'sepia'
                                        ? 'from-[#fcf8eb]'
                                        : 'from-[#0d1828]'
                                  }`}
                                />
                              )}
                            </div>

                            {/* Direct Copy Action at Bottom of Message Bubble */}
                            <div
                              className={`mt-2.5 pt-1.5 border-t flex items-center justify-end ${
                                writingPaperTheme === 'dark'
                                  ? 'border-slate-800/80'
                                  : writingPaperTheme === 'sepia'
                                    ? 'border-amber-900/15'
                                    : 'border-slate-200/80'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleCopyNoteEntryText(entry.text);
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-bold transition-colors active:scale-95 ${
                                  writingPaperTheme === 'dark'
                                    ? 'bg-slate-800/80 hover:bg-slate-700 text-sky-300'
                                    : writingPaperTheme === 'sepia'
                                      ? 'bg-amber-900/10 hover:bg-amber-900/15 text-amber-950'
                                      : 'bg-slate-100 hover:bg-slate-200 text-sky-700'
                                }`}
                                title="Copy Text"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </button>
                            </div>
                          </div>

                          {/* Dedicated Separate Expand/Collapse Button Below Long Messages */}
                          {isLong && (
                            <div className="flex justify-center">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedNoteEntryIds((prev) => ({
                                    ...prev,
                                    [entry.id]: !prev[entry.id]
                                  }));
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-[11px] font-bold transition-all active:scale-95 ${
                                  writingPaperTheme === 'dark'
                                    ? 'bg-slate-900/90 border-slate-700/80 text-emerald-300 hover:bg-slate-800'
                                    : 'bg-white border-slate-300 text-emerald-700 hover:bg-slate-50 shadow-xs'
                                }`}
                              >
                                {isExpanded ? (
                                  <>
                                    <ChevronUp className="w-3.5 h-3.5" />
                                    <span>Show Less</span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="w-3.5 h-3.5" />
                                    <span>Show More</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* BOTTOM CONVERSATION COMPOSER BAR */}
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative z-30 border-t border-slate-800/85 bg-[#0b1523] px-3 py-2 text-white"
              >
                <div className="max-w-3xl mx-auto space-y-1.5">
                  {editingNoteEntryId && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-2.5 py-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Editing Note</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteEntryId(null);
                          setWritingDraftBody('');
                          resetComposerHeight();
                        }}
                        className="w-6 h-6 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                        title="Cancel Edit"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {isFontPopoverOpen && (
                    <div className="absolute bottom-full left-3 right-3 sm:left-auto sm:right-3 sm:w-80 mb-2 z-50 rounded-3xl border border-slate-700/90 bg-slate-900/98 backdrop-blur-xl p-3 shadow-2xl space-y-2.5">
                      <div className="flex items-center justify-between">
                        <Type className="w-4 h-4 text-emerald-300" />
                        <button
                          type="button"
                          onClick={() => setIsFontPopoverOpen(false)}
                          className="w-6 h-6 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-3 bg-slate-950/80 border border-slate-800 rounded-2xl px-2.5 py-2">
                        <div className="flex items-center gap-1.5 shrink-0">
                          {(
                            [
                              { id: 'dark', color: '#0c1624', label: 'Dark' },
                              { id: 'sepia', color: '#fcf8eb', label: 'Sepia' },
                              { id: 'light', color: '#ffffff', label: 'Light' }
                            ] as const
                          ).map((th) => (
                            <button
                              key={th.id}
                              type="button"
                              title={th.label}
                              onClick={() => setWritingPaperTheme(th.id)}
                              style={{ backgroundColor: th.color }}
                              className={`w-5 h-5 rounded-full border-2 ${
                                writingPaperTheme === th.id
                                  ? 'border-emerald-400 scale-110'
                                  : 'border-slate-600'
                              }`}
                            />
                          ))}
                        </div>

                        <div className="flex items-center gap-2 flex-1">
                          <input
                            type="range"
                            min={13}
                            max={48}
                            step={1}
                            value={writingFontSize}
                            onChange={(e) => setWritingFontSize(Number(e.target.value))}
                            className="flex-1 accent-emerald-400"
                          />
                          <span
                            className="font-mono text-[11px] font-bold text-emerald-300 shrink-0"
                            dir="ltr"
                          >
                            {writingFontSize}px
                          </span>
                        </div>
                      </div>

                      <div className="bg-slate-950/80 border border-slate-800 rounded-2xl px-2.5 py-2 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-300">
                          <span className="flex items-center gap-1.5">
                            <Palette className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Text Color</span>
                          </span>
                          {writingTextColor && (
                            <button
                              type="button"
                              onClick={() => setWritingTextColor('')}
                              className="text-[10px] text-slate-400 hover:text-white"
                            >
                              Auto
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setWritingTextColor('')}
                            title="Auto Color"
                            className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-[10px] font-black transition-transform ${
                              !writingTextColor
                                ? 'border-emerald-400 scale-110 bg-slate-800 text-emerald-300'
                                : 'border-slate-600 bg-slate-900 text-slate-400'
                            }`}
                          >
                            A
                          </button>
                          {[
                            '#f8fafc',
                            '#0f172a',
                            '#10b981',
                            '#38bdf8',
                            '#f59e0b',
                            '#fb7185',
                            '#a78bfa',
                            '#2dd4bf',
                            '#fb923c',
                            '#facc15'
                          ].map((swatch) => (
                            <button
                              key={swatch}
                              type="button"
                              onClick={() => setWritingTextColor(swatch)}
                              style={{ backgroundColor: swatch }}
                              title={swatch}
                              className={`w-6 h-6 rounded-full border-2 transition-transform ${
                                writingTextColor.toLowerCase() === swatch.toLowerCase()
                                  ? 'border-emerald-400 scale-110 ring-2 ring-emerald-400/35'
                                  : 'border-slate-600/80 hover:scale-105'
                              }`}
                            />
                          ))}
                          <label
                            title="Custom Color"
                            className="relative w-6 h-6 rounded-full border-2 border-slate-500 overflow-hidden cursor-pointer flex items-center justify-center"
                            style={{
                              background:
                                'conic-gradient(#ef4444, #f59e0b, #10b981, #38bdf8, #8b5cf6, #ec4899, #ef4444)'
                            }}
                          >
                            <input
                              type="color"
                              value={writingTextColor || '#10b981'}
                              onChange={(e) => setWritingTextColor(e.target.value)}
                              className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                            />
                          </label>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                        {DRAWING_FONT_FAMILIES.map((f) => {
                          const isSelected = writingFontFamily === f.id;
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => {
                                setWritingFontFamily(f.id);
                                setIsFontPopoverOpen(false);
                              }}
                              style={{ fontFamily: f.cssFamily }}
                              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold text-left truncate border transition-all ${
                                isSelected
                                  ? 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-xs'
                                  : 'bg-slate-950/90 text-slate-200 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              {f.labelAr}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleCommitNoteComposer} className="flex items-end gap-1.5">
                    <button
                      type="submit"
                      disabled={!writingDraftBody.trim()}
                      className="w-10 h-10 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-35 text-slate-950 flex items-center justify-center shrink-0 shadow-md transition-all"
                      title={editingNoteEntryId ? 'Confirm' : 'Send'}
                    >
                      {editingNoteEntryId ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                    </button>

                    <MobileSafeTextarea
                      ref={noteComposerInputRef}
                      rows={1}
                      dir="auto"
                      autoComplete="on"
                      autoCorrect="on"
                      autoCapitalize="sentences"
                      spellCheck={true}
                      inputMode="text"
                      enterKeyHint="enter"
                      value={writingDraftBody}
                      onValueChange={(nextVal) => {
                        setWritingDraftBody(nextVal);
                      }}
                      onCompositionStart={() => {
                        isComposerComposingRef.current = true;
                      }}
                      onCompositionEnd={() => {
                        isComposerComposingRef.current = false;
                        requestAnimationFrame(() => syncComposerHeight());
                      }}
                      onPaste={(e) => {
                        const webPasted =
                          e.clipboardData?.getData('text/plain') ||
                          e.clipboardData?.getData('text') ||
                          '';
                        const nativePasted = readNativeClipboardTextSync() || '';
                        const normalizedWeb = webPasted.replace(/\r\n/g, '\n');
                        const normalizedNative = nativePasted.replace(/\r\n/g, '\n');
                        const prefixCheckLen = Math.min(200, normalizedWeb.length);
                        const shouldUseNativeFull =
                          normalizedNative.length > 0 &&
                          (!normalizedWeb ||
                            (normalizedNative.length > normalizedWeb.length &&
                              normalizedNative.startsWith(
                                normalizedWeb.slice(0, prefixCheckLen)
                              )));
                        const fullPasted = shouldUseNativeFull ? nativePasted : webPasted;
                        if (fullPasted) {
                          e.preventDefault();
                          insertTextIntoComposer(fullPasted);
                        } else {
                          requestAnimationFrame(() => syncComposerHeight());
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                          e.preventDefault();
                          handleCommitNoteComposer();
                        }
                      }}
                      placeholder="Write a note..."
                      style={{
                        fontFamily: resolveDrawingFontCss(writingFontFamily),
                        fontSize: `${Math.min(22, Math.max(14, writingFontSize))}px`,
                        color: writingTextColor || undefined,
                        WebkitUserSelect: 'text',
                        userSelect: 'text',
                        touchAction: 'auto'
                      }}
                      className="flex-1 min-h-[40px] max-h-[168px] overflow-y-auto rounded-2xl border border-slate-700/90 bg-slate-950/90 px-3.5 py-2 text-white placeholder:text-slate-500 font-semibold leading-normal resize-none select-text touch-auto focus:outline-none focus:border-emerald-400"
                    />

                    <button
                      type="button"
                      onClick={() => void handlePasteFromClipboardButton()}
                      className="w-10 h-10 rounded-2xl border bg-slate-900 border-slate-700/90 text-emerald-300 hover:bg-slate-800 flex items-center justify-center shrink-0 transition-all"
                      title="Paste from Clipboard"
                    >
                      <ClipboardPaste className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActivePopoverId(null);
                        setIsFontPopoverOpen((prev) => !prev);
                      }}
                      className={`relative w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 transition-all ${
                        isFontPopoverOpen
                          ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                          : 'bg-slate-900 border-slate-700/90 text-slate-200 hover:bg-slate-800'
                      }`}
                      title="Font & Color"
                    >
                      <Type className="w-4 h-4" />
                      {writingTextColor && (
                        <span
                          style={{ backgroundColor: writingTextColor }}
                          className="absolute bottom-1 right-1 w-2.5 h-2.5 rounded-full border border-slate-900"
                        />
                      )}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
