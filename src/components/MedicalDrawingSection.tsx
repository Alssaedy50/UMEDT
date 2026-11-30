import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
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
  Download,
  Plus,
  Maximize2,
  Minimize2,
  FileText,
  Save,
  Check,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Sparkles,
  Layers
} from 'lucide-react';
import { TopicArticle } from '../types/lexicon';
import {
  DRAWING_COLOR_PALETTE,
  DrawingElement,
  DrawingStrokePoint,
  DrawingToolType,
  MEDICAL_DRAWINGS_UPDATED_EVENT,
  MEDICAL_DRAWING_STAMPS,
  MedicalDrawingDocument,
  MedicalDrawingStampId,
  buildMedicalStampSvgMarkup,
  createBlankMedicalDrawing,
  deleteMedicalDrawing,
  loadMedicalDrawings,
  upsertMedicalDrawing
} from '../services/medicalDrawingService';
import { prepareAndDownloadFile } from '../utils/downloadHelper';
import { detectTextDirection } from '../utils/bidiHelper';

interface MedicalDrawingSectionProps {
  topics: TopicArticle[];
  initialTopic?: TopicArticle | null;
  showToast: (msg: string) => void;
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const MedicalDrawingSection: React.FC<MedicalDrawingSectionProps> = ({
  topics,
  initialTopic = null,
  showToast
}) => {
  const [drawings, setDrawings] = useState<MedicalDrawingDocument[]>(() => {
    const existing = loadMedicalDrawings();
    if (existing.length > 0) return existing;
    const initial = createBlankMedicalDrawing({
      title: initialTopic
        ? `لوحة رسم: ${initialTopic.titleAr || initialTopic.titleEn || initialTopic.title}`
        : 'لوحة الرسم والكتابة الطبية',
      linkedTopicId: initialTopic?.id
    });
    return upsertMedicalDrawing(initial);
  });

  const [activeDrawingId, setActiveDrawingId] = useState<string>(() => drawings[0]?.id || '');
  const activeDoc = useMemo(
    () => drawings.find((d) => d.id === activeDrawingId) || drawings[0] || null,
    [drawings, activeDrawingId]
  );

  // Full-screen workspace mode & Full-page writing studio mode
  const [isFullscreenStudio, setIsFullscreenStudio] = useState<boolean>(false);
  const [isFullPageWritingOpen, setIsFullPageWritingOpen] = useState<boolean>(false);
  const [showStampsDrawer, setShowStampsDrawer] = useState<boolean>(false);

  // Active Tool & Style States
  const [activeTool, setActiveTool] = useState<DrawingToolType>('pen');
  const [activeColor, setActiveColor] = useState<string>('#10b981');
  const [activeStrokeWidth, setActiveStrokeWidth] = useState<number>(3.5);
  const [activeFontSize, setActiveFontSize] = useState<number>(22);
  const [activeStampId, setActiveStampId] = useState<MedicalDrawingStampId>('heart');
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);

  // Undo / Redo Stacks per board
  const [undoStack, setUndoStack] = useState<DrawingElement[][]>([]);
  const [redoStack, setRedoStack] = useState<DrawingElement[][]>([]);

  // Viewport Zoom & Pan
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Live Pointer Interaction State
  const svgContainerRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [draftElement, setDraftElement] = useState<DrawingElement | null>(null);
  const dragRef = useRef<{
    mode: 'draw_stroke' | 'draw_vector' | 'move_element' | 'resize_element' | 'pan_canvas';
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    elementId?: string;
    origElX?: number;
    origElY?: number;
    origElW?: number;
    origElH?: number;
    origElX2?: number;
    origElY2?: number;
  } | null>(null);

  // Inline / Full-page text modal for adding or editing a canvas text box or shape label
  const [editingCanvasTextModal, setEditingCanvasTextModal] = useState<{
    elementId?: string;
    x: number;
    y: number;
    text: string;
    fontSize: number;
    color: string;
  } | null>(null);

  // Full-Page Writing Document State
  const [writingDraftTitle, setWritingDraftTitle] = useState<string>(activeDoc?.title || '');
  const [writingDraftBody, setWritingDraftBody] = useState<string>(activeDoc?.writtenNotes || '');
  const [writingFontSize, setWritingFontSize] = useState<number>(18);
  const [writingPaperTheme, setWritingPaperTheme] = useState<'dark' | 'sepia' | 'light'>('dark');

  useEffect(() => {
    if (activeDoc) {
      setWritingDraftTitle(activeDoc.title);
      setWritingDraftBody(activeDoc.writtenNotes || '');
    }
  }, [activeDoc?.id]);

  useEffect(() => {
    const sync = () => setDrawings(loadMedicalDrawings());
    window.addEventListener(MEDICAL_DRAWINGS_UPDATED_EVENT, sync);
    return () => window.removeEventListener(MEDICAL_DRAWINGS_UPDATED_EVENT, sync);
  }, []);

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

  const handleCreateNewBoard = () => {
    const created = createBlankMedicalDrawing({
      title: `لوحة طبية ${drawings.length + 1}`,
      linkedTopicId: initialTopic?.id
    });
    const list = upsertMedicalDrawing(created);
    setDrawings(list);
    setActiveDrawingId(created.id);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedElementId(null);
    showToast('تم إنشاء لوحة رسم وكتابة طبية جديدة');
  };

  const handleDeleteCurrentBoard = () => {
    if (!activeDoc) return;
    const remaining = deleteMedicalDrawing(activeDoc.id);
    if (remaining.length === 0) {
      const fresh = createBlankMedicalDrawing();
      const saved = upsertMedicalDrawing(fresh);
      setDrawings(saved);
      setActiveDrawingId(fresh.id);
    } else {
      setDrawings(remaining);
      setActiveDrawingId(remaining[0].id);
    }
    setUndoStack([]);
    setRedoStack([]);
    showToast('تم حذف اللوحة');
  };

  const handleClearCanvasElements = () => {
    if (!activeDoc || activeDoc.elements.length === 0) return;
    commitDocumentUpdate({ ...activeDoc, elements: [] }, true);
    setSelectedElementId(null);
    showToast('تم مسح عناصر اللوحة (مع إمكانية التراجع)');
  };

  const handleInsertMedicalStamp = (stampId: MedicalDrawingStampId) => {
    if (!activeDoc) return;
    const stampMeta = MEDICAL_DRAWING_STAMPS.find((s) => s.id === stampId);
    const offset = (activeDoc.elements.length % 6) * 28;
    const newEl: DrawingElement = {
      id: `el-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind: 'shape',
      stampId,
      x: 260 + offset,
      y: 160 + offset,
      width: 210,
      height: 150,
      strokeColor: activeColor || stampMeta?.defaultColor || '#e11d48',
      fillColor: `${activeColor || stampMeta?.defaultColor || '#e11d48'}26`,
      strokeWidth: Math.max(2, activeStrokeWidth),
      text: stampMeta?.labelAr || '',
      fontSize: 16
    };
    commitDocumentUpdate({
      ...activeDoc,
      elements: [...activeDoc.elements, newEl]
    });
    setSelectedElementId(newEl.id);
    setActiveTool('move');
    setShowStampsDrawer(false);
    showToast(`تم إدراج شكل «${stampMeta?.labelAr || stampId}» — يمكنك تحريكه أو تكبيره أو الكتابة عليه`);
  };

  // Import Image or Shape from Phone Memory (Gallery / Files)
  const handleImportImageFromPhone = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeDoc) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) return;

      // Downscale ultra-large phone photos to max 1280px so drawing on top remains buttery fast and localStorage-friendly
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

        const displayW = Math.min(560, Math.max(220, Math.round(targetW * 0.6)));
        const displayH = Math.min(440, Math.max(160, Math.round(targetH * (displayW / Math.max(1, targetW)))));

        const newImageEl: DrawingElement = {
          id: `img-${Date.now()}`,
          kind: 'image',
          x: 180,
          y: 120,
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
        showToast('تم استيراد الصورة من الجهاز — يمكنك الآن الرسم والكتابة فوقها مباشرة');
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
    const pt = toCanvasCoords(e.clientX, e.clientY);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);

    if (activeTool === 'text') {
      setEditingCanvasTextModal({
        x: pt.x,
        y: pt.y,
        text: '',
        fontSize: activeFontSize,
        color: activeColor
      });
      return;
    }

    if (activeTool === 'shape') {
      const stampMeta = MEDICAL_DRAWING_STAMPS.find((s) => s.id === activeStampId);
      const id = `el-${Date.now()}`;
      const draft: DrawingElement = {
        id,
        kind: 'shape',
        stampId: activeStampId,
        x: pt.x - 95,
        y: pt.y - 65,
        width: 190,
        height: 130,
        strokeColor: activeColor,
        fillColor: `${activeColor}26`,
        strokeWidth: Math.max(2, activeStrokeWidth),
        text: stampMeta?.labelAr || '',
        fontSize: 16
      };
      commitDocumentUpdate({
        ...activeDoc,
        elements: [...activeDoc.elements, draft]
      });
      setSelectedElementId(id);
      setActiveTool('move');
      return;
    }

    if (activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'eraser') {
      const id = `st-${Date.now()}`;
      const isEraser = activeTool === 'eraser';
      const isHighlighter = activeTool === 'highlighter';
      const bgHex =
        activeDoc.backgroundMode === 'light_grid' ||
        activeDoc.backgroundMode === 'plain_light' ||
        activeDoc.backgroundMode === 'lined'
          ? '#f8fafc'
          : '#0b111e';
      const strokeDraft: DrawingElement = {
        id,
        kind: 'stroke',
        points: [pt],
        isHighlighter,
        isEraser,
        x: pt.x,
        y: pt.y,
        width: 1,
        height: 1,
        strokeColor: isEraser ? bgHex : activeColor,
        strokeWidth: isEraser
          ? Math.max(18, activeStrokeWidth * 4)
          : isHighlighter
            ? Math.max(14, activeStrokeWidth * 3.2)
            : activeStrokeWidth,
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
        strokeWidth: Math.max(2, activeStrokeWidth)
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

    // Default in 'move' mode when clicking empty background: pan canvas
    setSelectedElementId(null);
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
    isResizeHandle = false
  ) => {
    if (activeTool !== 'move' && activeTool !== 'text') return;
    e.stopPropagation();
    setSelectedElementId(el.id);

    if (activeTool === 'text' && (el.kind === 'text' || el.kind === 'shape')) {
      setEditingCanvasTextModal({
        elementId: el.id,
        x: el.x,
        y: el.y,
        text: el.text || '',
        fontSize: el.fontSize || activeFontSize,
        color: el.strokeColor || activeColor
      });
      return;
    }

    const pt = toCanvasCoords(e.clientX, e.clientY);
    dragRef.current = {
      mode: isResizeHandle ? 'resize_element' : 'move_element',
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
      commitDocumentUpdate({ ...activeDoc, elements: updated }, false);
      return;
    }

    if (st.mode === 'resize_element' && st.elementId) {
      const dx = pt.x - st.startX;
      const dy = pt.y - st.startY;
      const updated = activeDoc.elements.map((el) =>
        el.id === st.elementId
          ? {
              ...el,
              width: Math.max(48, (st.origElW ?? el.width) + dx),
              height: Math.max(36, (st.origElH ?? el.height) + dy)
            }
          : el
      );
      commitDocumentUpdate({ ...activeDoc, elements: updated }, false);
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
    if (editingCanvasTextModal.elementId) {
      const updated = activeDoc.elements.map((el) =>
        el.id === editingCanvasTextModal.elementId
          ? {
              ...el,
              text: cleanText,
              fontSize: editingCanvasTextModal.fontSize,
              strokeColor: editingCanvasTextModal.color
            }
          : el
      );
      commitDocumentUpdate({ ...activeDoc, elements: updated });
    } else if (cleanText) {
      const lines = cleanText.split('\n');
      const longest = Math.max(...lines.map((l) => l.length), 6);
      const boxW = Math.max(120, Math.round(longest * editingCanvasTextModal.fontSize * 0.62 + 28));
      const boxH = Math.max(44, Math.round(lines.length * editingCanvasTextModal.fontSize * 1.45 + 18));
      const newTextEl: DrawingElement = {
        id: `txt-${Date.now()}`,
        kind: 'text',
        x: editingCanvasTextModal.x,
        y: editingCanvasTextModal.y,
        width: boxW,
        height: boxH,
        text: cleanText,
        fontSize: editingCanvasTextModal.fontSize,
        strokeColor: editingCanvasTextModal.color,
        strokeWidth: 2
      };
      commitDocumentUpdate({
        ...activeDoc,
        elements: [...activeDoc.elements, newTextEl]
      });
      setSelectedElementId(newTextEl.id);
    }
    setEditingCanvasTextModal(null);
  };

  const handleSaveFullPageWriting = () => {
    if (!activeDoc) return;
    commitDocumentUpdate(
      {
        ...activeDoc,
        title: writingDraftTitle.trim() || activeDoc.title,
        writtenNotes: writingDraftBody
      },
      false
    );
    showToast('تم حفظ صفحة الكتابة والملاحظات الطبية');
  };

  const handleInsertWrittenNoteOntoCanvas = () => {
    if (!activeDoc || !writingDraftBody.trim()) return;
    const snippet = writingDraftBody.trim().slice(0, 320);
    const lines = snippet.split('\n').slice(0, 8);
    const newTextEl: DrawingElement = {
      id: `txt-${Date.now()}`,
      kind: 'text',
      x: 140,
      y: 120,
      width: 380,
      height: Math.max(80, lines.length * 28 + 30),
      text: lines.join('\n'),
      fontSize: 18,
      strokeColor: activeColor,
      strokeWidth: 2
    };
    commitDocumentUpdate({
      ...activeDoc,
      title: writingDraftTitle.trim() || activeDoc.title,
      writtenNotes: writingDraftBody,
      elements: [...activeDoc.elements, newTextEl]
    });
    setIsFullPageWritingOpen(false);
    setSelectedElementId(newTextEl.id);
    showToast('تم إدراج النص المكتوب داخل لوحة الرسم');
  };

  // Build standalone SVG string for export
  const buildBoardStandaloneSvg = (): string => {
    if (!activeDoc) return '';
    const isLight =
      activeDoc.backgroundMode === 'light_grid' ||
      activeDoc.backgroundMode === 'plain_light' ||
      activeDoc.backgroundMode === 'lined';
    const bgFill = isLight ? '#f8fafc' : '#0b111e';
    const w = activeDoc.canvasWidth || 1600;
    const h = activeDoc.canvasHeight || 1100;

    const elementsMarkup = activeDoc.elements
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
          const lbl = el.text
            ? `<text x="${el.x + el.width / 2}" y="${el.y + el.height / 2 + 5}" text-anchor="middle" font-family="'IBM Plex Sans Arabic', Cairo, sans-serif" font-size="${el.fontSize || 16}" font-weight="800" fill="${isLight ? '#0f172a' : '#f8fafc'}">${escapeXml(el.text)}</text>`
            : '';
          return `<g>${shapeSvg}${lbl}</g>`;
        }
        if (el.kind === 'text' && el.text) {
          const lines = el.text.split('\n');
          const fs = el.fontSize || 20;
          const tLines = lines
            .map(
              (line, idx) =>
                `<text x="${el.x + 12}" y="${el.y + 24 + idx * (fs * 1.38)}" font-family="'IBM Plex Sans Arabic', Cairo, sans-serif" font-size="${fs}" font-weight="700" fill="${el.strokeColor}">${escapeXml(line)}</text>`
            )
            .join('');
          return `<g>${tLines}</g>`;
        }
        return '';
      })
      .join('\n');

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <rect x="0" y="0" width="${w}" height="${h}" fill="${bgFill}" />
  ${elementsMarkup}
</svg>`;
  };

  const handleExportSvg = async () => {
    if (!activeDoc) return;
    const svg = buildBoardStandaloneSvg();
    const safeName = (activeDoc.title || 'medical-drawing')
      .replace(/[^\w\u0600-\u06FF-]+/g, '-')
      .slice(0, 48);
    const res = await prepareAndDownloadFile({
      filename: `${safeName || 'medical-drawing'}.svg`,
      content: svg,
      mime: 'image/svg+xml;charset=utf-8'
    });
    showToast(res.initiated ? 'تم تصدير اللوحة كملف SVG عالي الدقة' : 'تعذر تصدير اللوحة');
  };

  const renderElementOnCanvas = (el: DrawingElement, isDraft = false) => {
    const isSelected = !isDraft && selectedElementId === el.id;
    const isLightBg =
      activeDoc?.backgroundMode === 'light_grid' ||
      activeDoc?.backgroundMode === 'plain_light' ||
      activeDoc?.backgroundMode === 'lined';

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
          onPointerDown={(e) => handleElementPointerDown(el, e, false)}
          className={activeTool === 'move' ? 'cursor-move' : ''}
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
          {isSelected && (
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
          onPointerDown={(e) => handleElementPointerDown(el, e, false)}
          className={activeTool === 'move' ? 'cursor-move' : ''}
        >
          <image
            href={el.imageDataUrl}
            x={el.x}
            y={el.y}
            width={el.width}
            height={el.height}
            preserveAspectRatio="none"
          />
          {isSelected && (
            <>
              <rect
                x={el.x - 2}
                y={el.y - 2}
                width={el.width + 4}
                height={el.height + 4}
                fill="none"
                stroke="#10b981"
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
              <g
                onPointerDown={(e) => handleElementPointerDown(el, e, true)}
                className="cursor-nwse-resize"
              >
                <rect
                  x={el.x + el.width - 10}
                  y={el.y + el.height - 10}
                  width={18}
                  height={18}
                  rx={4}
                  fill="#10b981"
                  stroke="#ffffff"
                  strokeWidth={2}
                />
              </g>
            </>
          )}
        </g>
      );
    }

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
      const textDir = detectTextDirection(el.text || '');
      return (
        <g
          key={el.id}
          onPointerDown={(e) => handleElementPointerDown(el, e, false)}
          onDoubleClick={() =>
            setEditingCanvasTextModal({
              elementId: el.id,
              x: el.x,
              y: el.y,
              text: el.text || '',
              fontSize: el.fontSize || 16,
              color: el.strokeColor
            })
          }
          className="cursor-pointer"
        >
          <g dangerouslySetInnerHTML={{ __html: markup }} />
          {el.text && (
            <text
              x={el.x + el.width / 2}
              y={el.y + el.height / 2 + 5}
              textAnchor="middle"
              style={{ direction: textDir, unicodeBidi: 'isolate' }}
              fontFamily="'IBM Plex Sans Arabic', Cairo, Inter, sans-serif"
              fontSize={el.fontSize || 16}
              fontWeight={800}
              fill={isLightBg ? '#0f172a' : '#f8fafc'}
              className="select-none pointer-events-none"
            >
              {el.text}
            </text>
          )}
          {isSelected && (
            <>
              <rect
                x={el.x - 4}
                y={el.y - 4}
                width={el.width + 8}
                height={el.height + 8}
                rx={10}
                fill="none"
                stroke="#34d399"
                strokeWidth={2}
                strokeDasharray="5 4"
              />
              <g
                onPointerDown={(e) => handleElementPointerDown(el, e, true)}
                className="cursor-nwse-resize"
              >
                <rect
                  x={el.x + el.width - 8}
                  y={el.y + el.height - 8}
                  width={16}
                  height={16}
                  rx={4}
                  fill="#10b981"
                  stroke="#ffffff"
                  strokeWidth={2}
                />
              </g>
            </>
          )}
        </g>
      );
    }

    if (el.kind === 'text' && el.text) {
      const lines = el.text.split('\n');
      const fs = el.fontSize || 20;
      const dir = detectTextDirection(el.text);
      return (
        <g
          key={el.id}
          onPointerDown={(e) => handleElementPointerDown(el, e, false)}
          onDoubleClick={() =>
            setEditingCanvasTextModal({
              elementId: el.id,
              x: el.x,
              y: el.y,
              text: el.text || '',
              fontSize: fs,
              color: el.strokeColor
            })
          }
          className="cursor-pointer"
        >
          <rect
            x={el.x}
            y={el.y}
            width={el.width}
            height={el.height}
            rx={10}
            fill={isSelected ? 'rgba(16,185,129,0.12)' : 'transparent'}
            stroke={isSelected ? '#34d399' : 'transparent'}
            strokeWidth={1.8}
            strokeDasharray={isSelected ? '5 4' : undefined}
          />
          {lines.map((line, idx) => (
            <text
              key={idx}
              x={dir === 'rtl' ? el.x + el.width - 12 : el.x + 12}
              y={el.y + fs + 6 + idx * (fs * 1.38)}
              textAnchor={dir === 'rtl' ? 'end' : 'start'}
              style={{ direction: dir, unicodeBidi: 'isolate' }}
              fontFamily="'IBM Plex Sans Arabic', Cairo, Inter, sans-serif"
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

  const isLightBoard =
    activeDoc.backgroundMode === 'light_grid' ||
    activeDoc.backgroundMode === 'plain_light' ||
    activeDoc.backgroundMode === 'lined';

  const boardBackgroundStyle: React.CSSProperties =
    activeDoc.backgroundMode === 'dark_grid'
      ? {
          backgroundColor: '#0b111e',
          backgroundImage: 'radial-gradient(circle, rgba(148,163,184,0.14) 1px, transparent 1px)',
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
              backgroundImage: 'repeating-linear-gradient(0deg, transparent, transparent 31px, rgba(148,163,184,0.28) 32px)'
            }
          : activeDoc.backgroundMode === 'plain_light'
            ? { backgroundColor: '#ffffff' }
            : { backgroundColor: '#090d16' };

  const workspaceBody = (
    <div
      dir="rtl"
      className={
        isFullscreenStudio
          ? 'fixed inset-0 z-[165] flex flex-col bg-slate-950 text-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
          : 'flex flex-col gap-3'
      }
    >
      {/* Hidden File Input for Importing Images / Shapes from Phone Storage */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*,.svg,.png,.jpg,.jpeg,.webp"
        onChange={handleImportImageFromPhone}
        className="hidden"
      />

      {/* Top Board Bar: Board Selector, Full-Page Writing Studio Button, Import Image from Phone, Fullscreen */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-2.5 ${
          isFullscreenStudio
            ? 'mx-3 mt-2 border-slate-800 bg-slate-900/95'
            : 'border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
          <select
            dir="auto"
            value={activeDoc.id}
            onChange={(e) => {
              setActiveDrawingId(e.target.value);
              setUndoStack([]);
              setRedoStack([]);
              setSelectedElementId(null);
            }}
            className="min-h-9 max-w-[200px] sm:max-w-[240px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-extrabold text-slate-900 dark:text-white"
          >
            {drawings.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleCreateNewBoard}
            className="min-h-9 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1"
            title="لوحة رسم جديدة"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>لوحة جديدة</span>
          </button>

          {/* Dedicated Full-Page Elegant Medical Writing Studio Button */}
          <button
            type="button"
            onClick={() => {
              setWritingDraftTitle(activeDoc.title);
              setWritingDraftBody(activeDoc.writtenNotes || '');
              setIsFullPageWritingOpen(true);
            }}
            className="min-h-9 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black flex items-center gap-1.5 shadow-sm"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>صفحة الكتابة الكاملة</span>
          </button>

          {/* Import Image / Shape from Phone Memory */}
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="min-h-9 px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold flex items-center gap-1.5 hover:bg-emerald-500/25"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>استيراد صورة من الهاتف</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleExportSvg()}
            className="min-h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1"
            title="حفظ وتصدير اللوحة"
          >
            <Download className="w-3.5 h-3.5 text-emerald-500" />
            <span className="hidden sm:inline">تصدير</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreenStudio((v) => !v)}
            className="min-h-9 px-2.5 rounded-xl bg-slate-900 text-white dark:bg-slate-800 dark:text-emerald-300 border border-slate-700 text-xs font-extrabold flex items-center gap-1"
            title={isFullscreenStudio ? 'تصغير اللوحة' : 'فتح اللوحة بملء الشاشة'}
          >
            {isFullscreenStudio ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>إنهاء ملء الشاشة</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>ملء الشاشة</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Drawing Tools, Medical Shapes, Colors & Stroke Sizes Bar */}
      <div
        className={`flex flex-col gap-2 rounded-2xl border p-2.5 ${
          isFullscreenStudio
            ? 'mx-3 border-slate-800 bg-slate-900/95'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        {/* Row 1: Primary Drawing Tools + Undo/Redo/Delete */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'pen', label: 'قلم رسم', icon: PenTool },
                { id: 'highlighter', label: 'تظليل فسفوري', icon: Highlighter },
                { id: 'eraser', label: 'ممحاة', icon: Eraser },
                { id: 'text', label: 'كتابة نص', icon: Type },
                { id: 'arrow', label: 'سهم طبي', icon: ArrowUpRight },
                { id: 'line', label: 'خط مستقيم', icon: Minus },
                { id: 'move', label: 'تحريك وتكبير', icon: Move }
              ] as const
            ).map((tool) => {
              const Icon = tool.icon;
              const isActive = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setActiveTool(tool.id)}
                  className={`min-h-9 px-2.5 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all ${
                    isActive
                      ? 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950 shadow-xs'
                      : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-emerald-400/50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tool.label}</span>
                </button>
              );
            })}

            {/* Medical Shapes & Anatomical Stamps Drawer Toggle */}
            <button
              type="button"
              onClick={() => setShowStampsDrawer((v) => !v)}
              className={`min-h-9 px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all ${
                showStampsDrawer || activeTool === 'shape'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20'
              }`}
            >
              <Shapes className="w-3.5 h-3.5" />
              <span>أشكال طبية وتشريحية ♥</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              className="min-h-8 px-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-bold disabled:opacity-35"
              title="تراجع"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              className="min-h-8 px-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-bold disabled:opacity-35"
              title="إعادة"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            {selectedElementId && (
              <button
                type="button"
                onClick={handleDeleteSelectedElement}
                className="min-h-8 px-2.5 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 text-xs font-extrabold flex items-center gap-1"
                title="حذف العنصر المحدد"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف المحدد</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClearCanvasElements}
              className="min-h-8 px-2.5 rounded-xl border border-rose-500/30 text-rose-600 dark:text-rose-400 text-[11px] font-bold"
              title="مسح اللوحة"
            >
              مسح الكل
            </button>
          </div>
        </div>

        {/* Row 2: Rich Color Palette, Stroke Size Selector & Paper Background Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 dark:border-slate-800 pt-2">
          {/* Colors */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-extrabold text-slate-500 ml-1">الألوان:</span>
            {DRAWING_COLOR_PALETTE.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => {
                  setActiveColor(c.hex);
                  if (selectedElementId && activeDoc) {
                    const updated = activeDoc.elements.map((el) =>
                      el.id === selectedElementId
                        ? {
                            ...el,
                            strokeColor: c.hex,
                            fillColor: el.kind === 'shape' ? `${c.hex}26` : el.fillColor
                          }
                        : el
                    );
                    commitDocumentUpdate({ ...activeDoc, elements: updated });
                  }
                }}
                title={c.name}
                className={`h-6 w-6 rounded-full border-2 transition-transform ${
                  activeColor === c.hex
                    ? 'scale-115 border-white ring-2 ring-emerald-400'
                    : 'border-slate-400/40 hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          {/* Sizes & Background Style */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <span className="text-[10px] font-extrabold text-slate-500">الحجم:</span>
              {(
                [
                  { w: 2, label: 'دقيق' },
                  { w: 3.5, label: 'متوسط' },
                  { w: 6, label: 'عريض' },
                  { w: 10, label: 'سميك' }
                ] as const
              ).map((sz) => (
                <button
                  key={sz.w}
                  type="button"
                  onClick={() => {
                    setActiveStrokeWidth(sz.w);
                    if (selectedElementId && activeDoc) {
                      const updated = activeDoc.elements.map((el) =>
                        el.id === selectedElementId ? { ...el, strokeWidth: sz.w } : el
                      );
                      commitDocumentUpdate({ ...activeDoc, elements: updated });
                    }
                  }}
                  className={`min-h-7 px-2 rounded-lg text-[10px] font-extrabold ${
                    Math.abs(activeStrokeWidth - sz.w) < 0.5
                      ? 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950'
                      : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950'
                  }`}
                >
                  {sz.label}
                </button>
              ))}
            </div>

            <select
              value={activeDoc.backgroundMode}
              onChange={(e) =>
                commitDocumentUpdate(
                  {
                    ...activeDoc,
                    backgroundMode: e.target.value as MedicalDrawingDocument['backgroundMode']
                  },
                  false
                )
              }
              className="min-h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 text-[10px] font-extrabold"
            >
              <option value="dark_grid">شبكة طبية داكنة</option>
              <option value="light_grid">شبكة طبية فاتحة</option>
              <option value="lined">ورق مسطر للكتابة</option>
              <option value="plain_dark">خلفية داكنة صافية</option>
              <option value="plain_light">سبورة بيضاء صافية</option>
            </select>
          </div>
        </div>

        {/* Expandable Medical & Anatomical Shapes Gallery */}
        {showStampsDrawer && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 dark:bg-slate-950/90 p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-rose-600 dark:text-rose-300">
                اختر شكلاً طبياً أو تشريحياً لإدراجه على اللوحة (يمكنك تكبيره وتحريكه والكتابة بداخله):
              </span>
              <button
                type="button"
                onClick={() => setShowStampsDrawer(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-9 gap-1.5">
              {MEDICAL_DRAWING_STAMPS.map((st) => {
                const miniSvg = buildMedicalStampSvgMarkup(
                  st.id,
                  4,
                  4,
                  56,
                  38,
                  st.defaultColor,
                  `${st.defaultColor}33`,
                  2.2
                );
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      setActiveStampId(st.id);
                      handleInsertMedicalStamp(st.id);
                    }}
                    className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 hover:border-emerald-400 transition-all"
                  >
                    <svg viewBox="0 0 64 46" className="w-11 h-8 overflow-visible">
                      <g dangerouslySetInnerHTML={{ __html: miniSvg }} />
                    </svg>
                    <span className="text-[10px] font-extrabold text-center leading-tight line-clamp-1">
                      {st.labelAr}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Interactive Drawing & Image Annotation Canvas */}
      <div
        ref={svgContainerRef}
        dir="ltr"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        style={boardBackgroundStyle}
        className={`relative w-full overflow-hidden rounded-2xl border border-slate-300 dark:border-slate-800 touch-none select-none ${
          isFullscreenStudio ? 'flex-1 mx-3 mb-2 w-auto' : 'h-[60vh] min-h-[430px]'
        } ${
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
            width={activeDoc.canvasWidth || 1600}
            height={activeDoc.canvasHeight || 1100}
            className="overflow-visible"
          >
            {activeDoc.elements.map((el) => renderElementOnCanvas(el, false))}
            {draftElement && renderElementOnCanvas(draftElement, true)}
          </svg>
        </div>

        {/* Floating Zoom & Quick Full-Page Writing Indicator */}
        <div
          dir="rtl"
          data-draw-ui="true"
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none"
        >
          <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl bg-slate-900/90 text-white border border-slate-700 px-3 py-1.5 text-[11px] font-bold shadow-lg">
            <span>العناصر: {activeDoc.elements.length}</span>
            {activeDoc.writtenNotes && (
              <button
                type="button"
                onClick={() => setIsFullPageWritingOpen(true)}
                className="text-emerald-400 underline mr-2"
              >
                يحتوي على ملاحظات مكتوبة ({activeDoc.writtenNotes.length} حرف)
              </button>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-1 rounded-xl bg-slate-900/90 text-white border border-slate-700 p-1 shadow-lg">
            <button
              type="button"
              onClick={() => setZoom((z) => Number(Math.max(0.35, z * 0.85).toFixed(2)))}
              className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center"
              title="تصغير"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="px-2 h-7 rounded-lg hover:bg-white/10 font-mono text-[10px] font-extrabold"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Number(Math.min(2.5, z * 1.18).toFixed(2)))}
              className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center"
              title="تكبير"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Modal for Adding/Editing Text directly on the Drawing Canvas */}
      {editingCanvasTextModal && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[195] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          onClick={() => setEditingCanvasTextModal(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveCanvasTextModal}
            className="w-full max-w-md rounded-3xl border border-emerald-500/35 bg-white dark:bg-slate-900 p-5 text-slate-900 dark:text-white shadow-2xl space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                كتابة نص أو تسمية طبية على اللوحة
              </h3>
              <button
                type="button"
                onClick={() => setEditingCanvasTextModal(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={4}
              dir="auto"
              autoFocus
              value={editingCanvasTextModal.text}
              onChange={(e) =>
                setEditingCanvasTextModal({ ...editingCanvasTextModal, text: e.target.value })
              }
              placeholder="اكتب الشرح أو التسمية التشريحية هنا..."
              className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm font-bold focus:outline-none focus:border-emerald-500"
            />

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-500">حجم الخط:</span>
                {[16, 22, 30, 40].map((fs) => (
                  <button
                    key={fs}
                    type="button"
                    onClick={() =>
                      setEditingCanvasTextModal({ ...editingCanvasTextModal, fontSize: fs })
                    }
                    className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${
                      editingCanvasTextModal.fontSize === fs
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800'
                    }`}
                  >
                    {fs}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 min-h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>إدراج النص على اللوحة</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingCanvasTextModal(null)}
                className="min-h-10 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* FULL-PAGE ELEGANT MEDICAL WRITING STUDIO (خيار الكتابة بصفحة كاملة وتصميم احترافي وأنيق) */}
      {isFullPageWritingOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[200] flex flex-col bg-[#080f1a] text-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
        >
          {/* Top Elegant Header */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-500/20 bg-[#0b1624] px-4 sm:px-6 py-3.5 shadow-md">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500/25 to-teal-500/25 border border-emerald-400/35 flex items-center justify-center text-emerald-300 shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-black text-emerald-300 truncate">
                  استوديو الكتابة الطبية المتكامل بملء الصفحة
                </h2>
                <p className="text-[11px] text-slate-400 truncate">
                  مساحة كتابة حرة ومريحة للملخصات السريرية والملاحظات المرتبطة بلوحة الرسم
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleInsertWrittenNoteOntoCanvas}
                className="min-h-9 px-3 rounded-xl border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-extrabold flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>إدراج النص داخل لوحة الرسم</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSaveFullPageWriting();
                  setIsFullPageWritingOpen(false);
                }}
                className="min-h-9 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ والعودة للرسم</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSaveFullPageWriting();
                  setIsFullPageWritingOpen(false);
                }}
                className="w-9 h-9 rounded-xl border border-white/10 bg-white/5 hover:bg-rose-500/20 flex items-center justify-center"
                title="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Formatting & Paper Theme Sub-Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#0d1a2b] px-4 sm:px-6 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-slate-400">نمط الورقة:</span>
              {(
                [
                  { id: 'dark', label: 'ليلي مريح للعين' },
                  { id: 'sepia', label: 'ورق طبي دافئ' },
                  { id: 'light', label: 'أبيض أكاديمي' }
                ] as const
              ).map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => setWritingPaperTheme(th.id)}
                  className={`px-3 py-1 rounded-xl text-[11px] font-extrabold transition-all ${
                    writingPaperTheme === th.id
                      ? 'bg-emerald-400 text-slate-950'
                      : 'border border-white/10 bg-white/5 text-slate-300'
                  }`}
                >
                  {th.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-slate-400">حجم الخط:</span>
              {[15, 18, 22, 26].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setWritingFontSize(sz)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold ${
                    writingFontSize === sz
                      ? 'bg-emerald-400 text-slate-950'
                      : 'border border-white/10 bg-white/5 text-slate-300'
                  }`}
                >
                  {sz}px
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  setWritingDraftBody((prev) =>
                    `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}• `
                  )
                }
                className="px-2.5 py-1 rounded-xl border border-emerald-400/30 bg-emerald-500/10 text-emerald-300 text-[11px] font-extrabold"
              >
                + نقطة طبية
              </button>
            </div>
          </div>

          {/* Full-Page Writing Surface */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-6 flex justify-center">
            <div
              className={`w-full max-w-4xl rounded-3xl border shadow-2xl flex flex-col overflow-hidden transition-colors ${
                writingPaperTheme === 'light'
                  ? 'bg-white border-slate-200 text-slate-900'
                  : writingPaperTheme === 'sepia'
                    ? 'bg-[#fcf8eb] border-amber-300/60 text-slate-900'
                    : 'bg-[#0c1624] border-emerald-500/25 text-slate-100'
              }`}
            >
              {/* Document Title & Linked Topic Input */}
              <div
                className={`px-5 sm:px-8 pt-5 pb-3 border-b flex flex-wrap items-center justify-between gap-3 ${
                  writingPaperTheme === 'dark' ? 'border-slate-800' : 'border-slate-200'
                }`}
              >
                <input
                  type="text"
                  dir="auto"
                  value={writingDraftTitle}
                  onChange={(e) => setWritingDraftTitle(e.target.value)}
                  placeholder="عنوان الملخص أو اللوحة الطبية..."
                  className="flex-1 min-w-[220px] bg-transparent text-lg sm:text-xl font-black focus:outline-none"
                />
                {topics.length > 0 && (
                  <select
                    dir="auto"
                    value={activeDoc.linkedTopicId || ''}
                    onChange={(e) =>
                      commitDocumentUpdate(
                        {
                          ...activeDoc,
                          linkedTopicId: e.target.value || undefined
                        },
                        false
                      )
                    }
                    className={`min-h-9 rounded-xl border px-3 text-xs font-bold ${
                      writingPaperTheme === 'dark'
                        ? 'border-slate-700 bg-slate-900 text-slate-200'
                        : 'border-slate-300 bg-slate-100 text-slate-800'
                    }`}
                  >
                    <option value="">غير مرتبطة بموضوع محدد</option>
                    {topics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.titleAr || t.titleEn || t.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Main Full-Height Textarea */}
              <textarea
                dir="auto"
                value={writingDraftBody}
                onChange={(e) => setWritingDraftBody(e.target.value)}
                placeholder="اكتب ملاحظاتك وشروحاتك الطبية هنا بحرية كاملة وبصفحة مستقلة وأنيقة..."
                style={{
                  fontSize: `${writingFontSize}px`,
                  lineHeight: 1.85,
                  backgroundImage:
                    writingPaperTheme === 'dark'
                      ? 'repeating-linear-gradient(0deg, transparent, transparent 35px, rgba(148,163,184,0.07) 36px)'
                      : 'repeating-linear-gradient(0deg, transparent, transparent 35px, rgba(100,116,139,0.13) 36px)'
                }}
                className="flex-1 w-full min-h-[58vh] px-5 sm:px-8 py-5 bg-transparent font-semibold resize-none focus:outline-none"
              />

              {/* Footer Status Bar */}
              <div
                className={`px-5 sm:px-8 py-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${
                  writingPaperTheme === 'dark'
                    ? 'border-slate-800 bg-slate-950/60 text-slate-400'
                    : 'border-slate-200 bg-slate-100/80 text-slate-600'
                }`}
              >
                <span>
                  عدد الكلمات:{' '}
                  {writingDraftBody.trim() ? writingDraftBody.trim().split(/\s+/).length : 0} | عدد
                  الأحرف: {writingDraftBody.length}
                </span>
                <button
                  type="button"
                  onClick={handleDeleteCurrentBoard}
                  className="text-rose-500 hover:underline flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف هذه اللوحة</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return workspaceBody;
};
