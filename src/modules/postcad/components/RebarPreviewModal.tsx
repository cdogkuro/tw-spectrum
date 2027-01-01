import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileImage,
  Grid,
  Hand,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  MousePointer2,
  Move,
  PenLine,
  Printer,
  RotateCcw,
  Ruler,
  ScanSearch,
  SlidersHorizontal,
  Sun,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  BeamElevationRowData,
  BeamRebarDesignResult,
  ConcreteDesignParams,
  RebarDesignResult,
} from '../utils/twConcreteCode';
import { stripStoryPrefixFromLabel } from '../utils/storyConvention';
import {
  buildBeamSectionSheets,
  CadEntityOverride,
  CadMarkupLine,
  CadMarkupText,
  CadMeasurement,
  CadSheetEdits,
  computeRc05CanvasBounds,
  DEFAULT_RC05_LAYERS,
  EMPTY_CAD_SHEET_EDITS,
  getPxPerCm,
  getRc05SnapPoints,
  RC05_DRAWING_SCALES,
  RC05_SHEET_FRAMES,
  Rc05BeamStyle,
  Rc05BeamViewMode,
  Rc05ColorTheme,
  Rc05DrawingScale,
  Rc05LayerVisibility,
  Rc05RebarSheetSvg,
  Rc05SheetSize,
  Rc05SnapPoint,
} from './Rc05RebarSheetSvg';

type CadTool = 'select' | 'move' | 'pan' | 'zoomWindow' | 'dist' | 'line' | 'text';

interface SvgPoint {
  x: number;
  y: number;
}

interface IndexedCadEntity {
  id: string;
  tag: string;
  x: number;
  y: number;
  w: number;
  h: number;
  origTransform: string;
  origStroke: string;
  origFill: string;
  origStrokeWidth: string;
  origFontSize: string;
  origText: string;
  origDisplay: string;
  isText: boolean;
}

interface EditorSnapshot {
  entityOverrides: Record<string, CadEntityOverride>;
  userLines: CadMarkupLine[];
  userTexts: CadMarkupText[];
  measurements: CadMeasurement[];
}

interface RebarPreviewModalProps {
  /** When true, embeds the interactive CAD viewport directly inline without a separate preview popup */
  inline?: boolean;
  isOpen?: boolean;
  onClose?: () => void;
  design: RebarDesignResult;
  continuousSpans?: BeamRebarDesignResult[];
  continuousJointSupports?: boolean[];
  continuousJointLabels?: Array<string | null>;
  continuousJointAxisLabels?: Array<string | null>;
  continuousJointWidthsCm?: number[];
  stackedElevationRows?: BeamElevationRowData[];
  allBeamDesigns?: BeamRebarDesignResult[];
  storyOrder?: string[];
  sectionSheetIndex?: number;
  onChangeSectionSheetIndex?: (idx: number) => void;
  sectionScopeLabel?: string;
  params: ConcreteDesignParams;
  modelName: string;
  sheetSize?: Rc05SheetSize;
  onChangeSheetSize?: (size: Rc05SheetSize) => void;
  drawingScale?: Rc05DrawingScale;
  onChangeDrawingScale?: (scale: Rc05DrawingScale) => void;
  beamStyle?: Rc05BeamStyle;
  onChangeBeamStyle?: (style: Rc05BeamStyle) => void;
  beamViewMode?: Rc05BeamViewMode;
  onChangeBeamViewMode?: (mode: Rc05BeamViewMode) => void;
  onOpenDetailingSettings?: (tab: Rc05BeamStyle) => void;
  cadEdits?: CadSheetEdits;
  onChangeCadEdits?: (edits: CadSheetEdits) => void;
  onExportDxf: () => void;
  canPrev?: boolean;
  canNext?: boolean;
  onPrevMember?: () => void;
  onNextMember?: () => void;
  memberPositionText?: string;
}

const LAYER_BUTTONS: Array<{
  key: keyof Rc05LayerVisibility;
  label: string;
  swatch: string;
}> = [
  { key: 'conc', label: 'C-MAIN 混凝土', swatch: 'bg-green-500' },
  { key: 'rebar', label: 'C-6 主筋', swatch: 'bg-fuchsia-500' },
  { key: 'stirrup', label: 'C-6 箍筋', swatch: 'bg-purple-400' },
  { key: 'dim', label: 'DIM 尺寸線', swatch: 'bg-red-500' },
  { key: 'symbol', label: 'C-4 剖面符號', swatch: 'bg-cyan-400' },
  { key: 'text', label: 'TEXT 標註', swatch: 'bg-yellow-400' },
  { key: 'border', label: 'BORDER 圖框', swatch: 'bg-amber-300' },
];

const AUTOCAD_SWATCHES: Array<{ hex: string; name: string }> = [
  { hex: '#ff4d4f', name: '紅 (1)' },
  { hex: '#facc15', name: '黃 (2)' },
  { hex: '#22c55e', name: '綠 (3)' },
  { hex: '#00e5ff', name: '青 (4)' },
  { hex: '#3b82f6', name: '藍 (5)' },
  { hex: '#e845f5', name: '洋紅 (6)' },
  { hex: '#ffffff', name: '白 (7)' },
];

function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  const rx2 = rx + rw;
  const ry2 = ry + rh;
  if (Math.max(x1, x2) < rx || Math.min(x1, x2) > rx2) return false;
  if (Math.max(y1, y2) < ry || Math.min(y1, y2) > ry2) return false;
  if (
    (x1 >= rx && x1 <= rx2 && y1 >= ry && y1 <= ry2) ||
    (x2 >= rx && x2 <= rx2 && y2 >= ry && y2 <= ry2)
  ) {
    return true;
  }
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const checks: Array<[number, number]> = [
    [-dx, x1 - rx],
    [dx, rx2 - x1],
    [-dy, y1 - ry],
    [dy, ry2 - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function rectContainsRect(
  outerX: number,
  outerY: number,
  outerW: number,
  outerH: number,
  innerX: number,
  innerY: number,
  innerW: number,
  innerH: number
): boolean {
  return (
    innerX >= outerX &&
    innerY >= outerY &&
    innerX + innerW <= outerX + outerW &&
    innerY + innerH <= outerY + outerH
  );
}

function rectsIntersect(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return ax <= bx + bw && ax + aw >= bx && ay <= by + bh && ay + ah >= by;
}

/** Transform an element's local getBBox() into the root SVG viewBox coordinate space (0..1400, 0..960) */
function getSvgRootBBox(
  el: SVGGraphicsElement,
  svg: SVGSVGElement
): { x: number; y: number; w: number; h: number } | null {
  try {
    const bb = el.getBBox();
    const elCtm = el.getCTM();
    const svgCtm = svg.getCTM();
    if (!elCtm || !svgCtm) {
      return { x: bb.x, y: bb.y, w: bb.width, h: bb.height };
    }
    const rel = svgCtm.inverse().multiply(elCtm);
    const corners = [
      new DOMPoint(bb.x, bb.y).matrixTransform(rel),
      new DOMPoint(bb.x + bb.width, bb.y).matrixTransform(rel),
      new DOMPoint(bb.x + bb.width, bb.y + bb.height).matrixTransform(rel),
      new DOMPoint(bb.x, bb.y + bb.height).matrixTransform(rel),
    ];
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  } catch {
    return null;
  }
}

export const RebarPreviewModal: React.FC<RebarPreviewModalProps> = ({
  inline = false,
  isOpen = true,
  onClose,
  design,
  continuousSpans,
  continuousJointSupports,
  continuousJointLabels,
  continuousJointAxisLabels,
  continuousJointWidthsCm,
  stackedElevationRows,
  allBeamDesigns,
  storyOrder,
  sectionSheetIndex: controlledSectionSheetIndex,
  onChangeSectionSheetIndex,
  sectionScopeLabel,
  params,
  modelName,
  sheetSize: controlledSheetSize,
  onChangeSheetSize,
  drawingScale: controlledDrawingScale,
  onChangeDrawingScale,
  beamStyle: controlledBeamStyle,
  onChangeBeamStyle,
  beamViewMode: controlledBeamViewMode,
  onChangeBeamViewMode,
  onOpenDetailingSettings,
  cadEdits,
  onChangeCadEdits,
  onExportDxf,
  canPrev = false,
  canNext = false,
  onPrevMember,
  onNextMember,
  memberPositionText,
}) => {
  const isVisible = inline ? true : isOpen;
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [layers, setLayers] = useState<Rc05LayerVisibility>(DEFAULT_RC05_LAYERS);
  const [showUserLayer, setShowUserLayer] = useState<boolean>(true);
  const [internalBeamStyle, setInternalBeamStyle] = useState<Rc05BeamStyle>('girder');
  const beamStyle = controlledBeamStyle ?? internalBeamStyle;
  const handleSetBeamStyle = (st: Rc05BeamStyle) => {
    setInternalBeamStyle(st);
    onChangeBeamStyle?.(st);
  };
  const [theme, setTheme] = useState<Rc05ColorTheme>('cadDark');

  const [internalSheetSize, setInternalSheetSize] = useState<Rc05SheetSize>('A1');
  const sheetSize = controlledSheetSize ?? internalSheetSize;
  const handleSetSheetSize = (size: Rc05SheetSize) => {
    setInternalSheetSize(size);
    onChangeSheetSize?.(size);
  };

  const [internalScale, setInternalScale] = useState<Rc05DrawingScale>(20);
  const drawingScale = controlledDrawingScale ?? internalScale;
  const handleSetDrawingScale = (sc: Rc05DrawingScale) => {
    setInternalScale(sc);
    onChangeDrawingScale?.(sc);
  };

  const [internalBeamViewMode, setInternalBeamViewMode] = useState<Rc05BeamViewMode>('elevation');
  const beamViewMode = controlledBeamViewMode ?? internalBeamViewMode;
  const handleSetBeamViewMode = (mode: Rc05BeamViewMode) => {
    setInternalBeamViewMode(mode);
    onChangeBeamViewMode?.(mode);
  };

  const [internalSectionSheetIndex, setInternalSectionSheetIndex] = useState<number>(0);
  const sectionSheetIndex = controlledSectionSheetIndex ?? internalSectionSheetIndex;
  const handleSetSectionSheetIndex = useCallback(
    (idx: number) => {
      setInternalSectionSheetIndex(idx);
      onChangeSectionSheetIndex?.(idx);
    },
    [onChangeSectionSheetIndex]
  );

  const isBeamSectionsMode = design.kind === 'beam' && beamViewMode === 'sections';
  const sectionBeamsSource = useMemo<BeamRebarDesignResult[]>(() => {
    if (design.kind !== 'beam') return [];
    if (allBeamDesigns && allBeamDesigns.length > 0) return allBeamDesigns;
    if (continuousSpans && continuousSpans.length >= 2) return continuousSpans;
    return [design];
  }, [design, allBeamDesigns, continuousSpans]);

  const sectionSheets = useMemo(
    () =>
      isBeamSectionsMode
        ? buildBeamSectionSheets(sectionBeamsSource, sheetSize, drawingScale, storyOrder)
        : [],
    [isBeamSectionsMode, sectionBeamsSource, sheetSize, drawingScale, storyOrder]
  );
  const safeSectionSheetIndex =
    sectionSheets.length > 0 ? Math.max(0, Math.min(sectionSheetIndex, sectionSheets.length - 1)) : 0;
  const activeSectionPage = sectionSheets[safeSectionSheetIndex] ?? null;

  // AutoCAD drafting modes
  const [activeTool, setActiveTool] = useState<CadTool>('select');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [osnapEnabled, setOsnapEnabled] = useState<boolean>(true);
  const [gridSnapEnabled, setGridSnapEnabled] = useState<boolean>(false);
  const [orthoMode, setOrthoMode] = useState<boolean>(false);
  const [showLineweight, setShowLineweight] = useState<boolean>(true);
  const [showProperties, setShowProperties] = useState<boolean>(() => !inline);

  // Crosshair, live coordinates & active OSNAP
  const [cursorScreen, setCursorScreen] = useState<{ x: number; y: number } | null>(null);
  const [cursorSvg, setCursorSvg] = useState<SvgPoint | null>(null);
  const [activeSnap, setActiveSnap] = useState<Rc05SnapPoint | null>(null);

  // Indexed built-in SVG entities + per-entity editable overrides (persisted via cadEdits)
  const [cadEntities, setCadEntities] = useState<IndexedCadEntity[]>([]);
  const [entityOverrides, setEntityOverrides] = useState<Record<string, CadEntityOverride>>(
    () => cadEdits?.entityOverrides ?? {}
  );

  // Selection & Move drag state
  const [selectionBox, setSelectionBox] = useState<{ start: SvgPoint; end: SvgPoint } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [moveBasePt, setMoveBasePt] = useState<SvgPoint | null>(null);

  // Interactive CAD drawing/measurement states (persisted via cadEdits)
  const [draftStart, setDraftStart] = useState<SvgPoint | null>(null);
  const [zoomBox, setZoomBox] = useState<{ start: SvgPoint; end: SvgPoint } | null>(null);
  const [userLines, setUserLines] = useState<CadMarkupLine[]>(() => cadEdits?.userLines ?? []);
  const [userTexts, setUserTexts] = useState<CadMarkupText[]>(() => cadEdits?.userTexts ?? []);
  const [measurements, setMeasurements] = useState<CadMeasurement[]>(
    () => cadEdits?.measurements ?? []
  );
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const lastLoadedFrameRef = useRef<string>(design.frameId);
  const isHydratingRef = useRef<boolean>(false);

  // Inline text creation OR editing existing text
  const [pendingTextPt, setPendingTextPt] = useState<SvgPoint | null>(null);
  const [editingTextEntityId, setEditingTextEntityId] = useState<string | null>(null);
  const [pendingTextVal, setPendingTextVal] = useState<string>('');

  // AutoCAD Command Line state
  const [cmdInput, setCmdInput] = useState<string>('');
  const [cmdLog, setCmdLog] = useState<string>(
    '就緒。所有圖元皆可點選/窗選(右拖藍)/框選(左拖綠)與編輯！雙擊文字可修改，M=移動，Del=刪除，Ctrl+Z=復原'
  );

  const cadRootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const canvasBounds = useMemo(
    () =>
      computeRc05CanvasBounds({
        design,
        continuousSpans,
        continuousJointSupports,
        continuousJointLabels,
        continuousJointAxisLabels,
        continuousJointWidthsCm,
        stackedElevationRows,
        allBeamDesigns,
        storyOrder,
        sectionSheetIndex: safeSectionSheetIndex,
        beamStyle,
        beamViewMode,
        sheetSize,
        drawingScale,
        params,
        showBorder: layers.border,
      }),
    [
      design,
      continuousSpans,
      continuousJointSupports,
      continuousJointLabels,
      continuousJointAxisLabels,
      continuousJointWidthsCm,
      stackedElevationRows,
      allBeamDesigns,
      storyOrder,
      safeSectionSheetIndex,
      beamStyle,
      beamViewMode,
      sheetSize,
      drawingScale,
      params,
      layers.border,
    ]
  );
  const vb = canvasBounds.viewBox;

  // Native non-passive wheel zoom so scrolling inside the inline CAD viewport never scrolls the outer page
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !isVisible) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      setZoom((z) => Math.min(12, Math.max(0.2, Number((z * factor).toFixed(3)))));
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [isVisible]);

  // Auto-frame true-scale drawing extents when scale, paper size, or border visibility changes
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [drawingScale, sheetSize, layers.border]);

  const pushUndoSnapshot = useCallback(() => {
    setUndoStack((prev) => [
      ...prev.slice(-39),
      {
        entityOverrides: JSON.parse(JSON.stringify(entityOverrides)),
        userLines: JSON.parse(JSON.stringify(userLines)),
        userTexts: JSON.parse(JSON.stringify(userTexts)),
        measurements: JSON.parse(JSON.stringify(measurements)),
      },
    ]);
  }, [entityOverrides, userLines, userTexts, measurements]);

  // Index EVERY drawable primitive inside the rendered SVG sheet so 100% of objects are selectable & editable
  useLayoutEffect(() => {
    if (!isVisible || !svgRef.current) return;
    const svg = svgRef.current;
    const nodes = svg.querySelectorAll<SVGGraphicsElement>(
      'line, rect, path, circle, polygon, polyline, text'
    );
    const list: IndexedCadEntity[] = [];
    let idx = 0;
    nodes.forEach((el) => {
      if (el.closest('defs') || el.closest('[data-cad-overlay="true"]') || el.getAttribute('data-cad-bg') === 'true') {
        return;
      }
      const id = `ent-${idx++}`;
      el.setAttribute('data-cad-id', id);

      const isText = el.tagName.toLowerCase() === 'text';

      // Save base attributes once; ALWAYS refresh non-overridden attributes (especially transform & text)
      // from React's fresh render so sheet-size/scale/ratio changes never revert rotated text or labels!
      if (!el.hasAttribute('data-orig-saved')) {
        el.setAttribute('data-orig-saved', '1');
        el.setAttribute('data-orig-transform', el.getAttribute('transform') || '');
        el.setAttribute('data-orig-stroke', el.getAttribute('stroke') || '');
        el.setAttribute('data-orig-fill', el.getAttribute('fill') || '');
        el.setAttribute('data-orig-sw', el.getAttribute('stroke-width') || '');
        el.setAttribute('data-orig-fs', el.getAttribute('font-size') || '');
        el.setAttribute('data-orig-text', isText ? el.textContent || '' : '');
        el.setAttribute('data-orig-display', el.style.display || '');
      } else {
        if (el.getAttribute('data-cad-transform-overridden') !== '1') {
          el.setAttribute('data-orig-transform', el.getAttribute('transform') || '');
        }
        el.setAttribute('data-orig-stroke', el.getAttribute('stroke') || '');
        el.setAttribute('data-orig-fill', el.getAttribute('fill') || '');
        el.setAttribute('data-orig-sw', el.getAttribute('stroke-width') || '');
        el.setAttribute('data-orig-fs', el.getAttribute('font-size') || '');
        if (isText && el.getAttribute('data-cad-text-overridden') !== '1') {
          el.setAttribute('data-orig-text', el.textContent || '');
        }
      }

      const bbox = getSvgRootBBox(el, svg);
      if (!bbox) return;
      list.push({
        id,
        tag: el.tagName.toLowerCase(),
        x: bbox.x,
        y: bbox.y,
        w: bbox.w,
        h: bbox.h,
        origTransform: el.getAttribute('data-orig-transform') || '',
        origStroke: el.getAttribute('data-orig-stroke') || '',
        origFill: el.getAttribute('data-orig-fill') || '',
        origStrokeWidth: el.getAttribute('data-orig-sw') || '',
        origFontSize: el.getAttribute('data-orig-fs') || '',
        origText: el.getAttribute('data-orig-text') || '',
        origDisplay: el.getAttribute('data-orig-display') || '',
        isText,
      });
    });
    setCadEntities(list);
  }, [
    isVisible,
    design,
    continuousSpans,
    stackedElevationRows,
    params,
    beamStyle,
    beamViewMode,
    sheetSize,
    drawingScale,
    safeSectionSheetIndex,
    sectionBeamsSource,
    theme,
    layers,
    showGrid,
  ]);

  // Apply live entityOverrides (dx, dy, color, strokeWidth, fontSize, text, deleted) directly to the SVG DOM
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    for (const ent of cadEntities) {
      const el = svg.querySelector<SVGGraphicsElement>(`[data-cad-id="${ent.id}"]`);
      if (!el) continue;
      const ov = entityOverrides[ent.id];

      // Visibility / Delete
      if (ov?.deleted) {
        el.style.display = 'none';
        continue;
      } else {
        el.style.display = ent.origDisplay;
      }

      // Translation (dx, dy) — ONLY mutate transform when explicitly moved or reverting a move!
      const dx = ov?.dx ?? 0;
      const dy = ov?.dy ?? 0;
      if (dx !== 0 || dy !== 0) {
        el.setAttribute('data-cad-transform-overridden', '1');
        const prefix = ent.origTransform ? `${ent.origTransform} ` : '';
        el.setAttribute('transform', `${prefix}translate(${dx.toFixed(2)}, ${dy.toFixed(2)})`);
      } else if (el.getAttribute('data-cad-transform-overridden') === '1') {
        el.removeAttribute('data-cad-transform-overridden');
        if (ent.origTransform) {
          el.setAttribute('transform', ent.origTransform);
        } else {
          el.removeAttribute('transform');
        }
      }

      // Color override
      if (ov?.color) {
        if (ent.isText) {
          el.style.fill = ov.color;
        } else {
          el.style.stroke = ov.color;
          if (ent.tag === 'polygon' || ent.tag === 'circle') {
            if (ent.origFill && ent.origFill !== 'none') {
              el.style.fill = ov.color;
            }
          }
        }
      } else {
        el.style.stroke = '';
        el.style.fill = '';
      }

      // Stroke width override
      if (ov?.strokeWidth !== undefined && !ent.isText) {
        el.style.setProperty('stroke-width', `${ov.strokeWidth}px`, 'important');
      } else {
        el.style.removeProperty('stroke-width');
      }

      // Text & Font size override (ONLY mutate textContent when user explicitly overrode it or is reverting an override!)
      if (ent.isText) {
        if (ov?.text !== undefined) {
          el.setAttribute('data-cad-text-overridden', '1');
          el.textContent = ov.text;
        } else if (el.getAttribute('data-cad-text-overridden') === '1') {
          el.removeAttribute('data-cad-text-overridden');
          el.textContent = ent.origText;
        }
        if (ov?.fontSize !== undefined) {
          el.style.fontSize = `${ov.fontSize}px`;
        } else {
          el.style.fontSize = '';
        }
      }
    }
  }, [cadEntities, entityOverrides]);

  const sheetKey = isBeamSectionsMode
    ? `beam-sections:${sectionScopeLabel || 'ALL'}:${sheetSize}:${drawingScale}:p${safeSectionSheetIndex}`
    : `${design.frameId}:${design.kind === 'beam' ? beamViewMode : 'col'}`;

  // Hydrate persisted edits when switching to a different member or sheet view (NEVER wipe edits on modal close/reopen!)
  useEffect(() => {
    if (lastLoadedFrameRef.current !== sheetKey) {
      lastLoadedFrameRef.current = sheetKey;
      isHydratingRef.current = true;
      const src = cadEdits ?? EMPTY_CAD_SHEET_EDITS;
      setEntityOverrides(src.entityOverrides);
      setUserLines(src.userLines);
      setUserTexts(src.userTexts);
      setMeasurements(src.measurements);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setSelectedIds([]);
      setUndoStack([]);
      setDraftStart(null);
      setMoveBasePt(null);
      setSelectionBox(null);
      setZoomBox(null);
      queueMicrotask(() => {
        isHydratingRef.current = false;
      });
    }
  }, [sheetKey, cadEdits]);

  // Clear only transient interaction boxes when reopening modal (keep all edits, zoom & pan intact!)
  useEffect(() => {
    if (isVisible) {
      setDraftStart(null);
      setMoveBasePt(null);
      setSelectionBox(null);
      setZoomBox(null);
    }
  }, [isVisible]);

  const onChangeCadEditsRef = useRef(onChangeCadEdits);
  onChangeCadEditsRef.current = onChangeCadEdits;

  // Sync edits upward to parent so closing/reopening preview window & inline view always preserve exact positions
  useEffect(() => {
    if (isHydratingRef.current) return;
    onChangeCadEditsRef.current?.({
      entityOverrides,
      userLines,
      userTexts,
      measurements,
    });
  }, [entityOverrides, userLines, userTexts, measurements]);

  const entityMap = useMemo(() => {
    const m = new Map<string, IndexedCadEntity>();
    for (const e of cadEntities) m.set(e.id, e);
    return m;
  }, [cadEntities]);

  // All OSNAP targets (built-in true-scale geometry + user lines)
  const allSnapPoints = useMemo<Rc05SnapPoint[]>(() => {
    const base = getRc05SnapPoints(
      design,
      drawingScale,
      continuousSpans,
      sheetSize,
      beamViewMode,
      allBeamDesigns,
      safeSectionSheetIndex,
      storyOrder,
      continuousJointSupports,
      continuousJointWidthsCm,
      stackedElevationRows,
      continuousJointAxisLabels,
      params,
      beamStyle
    );
    const extras: Rc05SnapPoint[] = [];
    for (const ln of userLines) {
      extras.push({ x: ln.x1, y: ln.y1, kind: 'END', label: '端點 END' });
      extras.push({ x: ln.x2, y: ln.y2, kind: 'END', label: '端點 END' });
      extras.push({ x: (ln.x1 + ln.x2) / 2, y: (ln.y1 + ln.y2) / 2, kind: 'MID', label: '中點 MID' });
    }
    return [...base, ...extras];
  }, [
    design,
    drawingScale,
    continuousSpans,
    continuousJointSupports,
    continuousJointWidthsCm,
    stackedElevationRows,
    continuousJointAxisLabels,
    params,
    beamStyle,
    sheetSize,
    beamViewMode,
    allBeamDesigns,
    safeSectionSheetIndex,
    storyOrder,
    userLines,
  ]);

  const svgUnitsToCm = useCallback(
    (svgUnits: number) => {
      const pxPerCm = getPxPerCm(sheetSize, drawingScale);
      return svgUnits / pxPerCm;
    },
    [sheetSize, drawingScale]
  );

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDraftStart(null);
    setMoveBasePt(null);
    setZoomBox(null);
    setSelectionBox(null);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) {
        setCmdLog('UNDO：無可復原之操作紀錄。');
        return prev;
      }
      const last = prev[prev.length - 1];
      setEntityOverrides(last.entityOverrides);
      setUserLines(last.userLines);
      setUserTexts(last.userTexts);
      setMeasurements(last.measurements);
      setCmdLog('UNDO：已復原上一步編輯動作。');
      return prev.slice(0, -1);
    });
  }, []);

  const handleDeleteSelected = useCallback(() => {
    if (selectedIds.length === 0) return;
    pushUndoSnapshot();
    const selSet = new Set(selectedIds);

    setUserLines((ls) => ls.filter((l) => !selSet.has(l.id)));
    setUserTexts((ts) => ts.filter((t) => !selSet.has(t.id)));
    setMeasurements((ms) => ms.filter((m) => !selSet.has(m.id)));
    setEntityOverrides((prev) => {
      const next = { ...prev };
      for (const id of selectedIds) {
        if (id.startsWith('ent-')) {
          next[id] = { ...(next[id] || {}), deleted: true };
        }
      }
      return next;
    });
    setCmdLog(`ERASE：已刪除 ${selectedIds.length} 個物件（按 Ctrl+Z 可復原）。`);
    setSelectedIds([]);
  }, [selectedIds, pushUndoSnapshot]);

  const handleResetAllEdits = useCallback(() => {
    pushUndoSnapshot();
    setEntityOverrides({});
    setUserLines([]);
    setUserTexts([]);
    setMeasurements([]);
    setSelectedIds([]);
    setCmdLog('RESET：已還原所有圖元編輯並清除自訂標記。');
  }, [pushUndoSnapshot]);

  const applyMoveDeltaToSelected = useCallback(
    (dx: number, dy: number) => {
      if (selectedIds.length === 0 || (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1)) return;
      pushUndoSnapshot();
      const selSet = new Set(selectedIds);
      const sf = 20 / drawingScale;

      setUserLines((ls) =>
        ls.map((l) =>
          selSet.has(l.id) ? { ...l, x1: l.x1 + dx, y1: l.y1 + dy, x2: l.x2 + dx, y2: l.y2 + dy } : l
        )
      );
      setUserTexts((ts) =>
        ts.map((t) => (selSet.has(t.id) ? { ...t, x: t.x + dx, y: t.y + dy } : t))
      );
      setMeasurements((ms) =>
        ms.map((m) =>
          selSet.has(m.id) ? { ...m, x1: m.x1 + dx, y1: m.y1 + dy, x2: m.x2 + dx, y2: m.y2 + dy } : m
        )
      );
      setEntityOverrides((prev) => {
        const next = { ...prev };
        for (const id of selectedIds) {
          if (id.startsWith('ent-')) {
            const cur = next[id] || {};
            // Built-in entities inside scaled panel have ancestor scale(sf), so divide delta by sf if inside scaled panel
            const el = svgRef.current?.querySelector(`[data-cad-id="${id}"]`);
            const insideScaled = Boolean(el?.closest('g[transform*="scale("]'));
            const adj = insideScaled ? sf : 1;
            next[id] = {
              ...cur,
              dx: (cur.dx ?? 0) + dx / adj,
              dy: (cur.dy ?? 0) + dy / adj,
            };
          }
        }
        return next;
      });
      setCmdLog(
        `MOVE：已移動 ${selectedIds.length} 個物件（ΔX = ${svgUnitsToCm(dx).toFixed(1)} cm, ΔY = ${svgUnitsToCm(-dy).toFixed(1)} cm）。`
      );
    },
    [selectedIds, pushUndoSnapshot, drawingScale, svgUnitsToCm]
  );

  // Keyboard shortcuts
  useEffect(() => {
    if (!isVisible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      // When embedded inline (not fullscreen), only intercept shortcuts while CAD viewport is hovered or focused
      if (inline && !isFullscreen) {
        const insideCad =
          cursorScreen !== null ||
          Boolean(cadRootRef.current && document.activeElement && cadRootRef.current.contains(document.activeElement));
        if (!insideCad) return;
      }

      if (e.key === 'Escape') {
        if (pendingTextPt || editingTextEntityId) {
          setPendingTextPt(null);
          setEditingTextEntityId(null);
          return;
        }
        if (
          draftStart ||
          moveBasePt ||
          zoomBox ||
          selectionBox ||
          selectedIds.length > 0 ||
          activeTool !== 'select'
        ) {
          setDraftStart(null);
          setMoveBasePt(null);
          setZoomBox(null);
          setSelectionBox(null);
          setSelectedIds([]);
          setActiveTool('select');
          setCmdLog('*取消* — 已取消選取並切回選取模式 (SELECT)。');
          return;
        }
        if (inline) {
          if (isFullscreen) setIsFullscreen(false);
        } else {
          onClose?.();
        }
        return;
      }

      if (e.key === 'F3') {
        e.preventDefault();
        setOsnapEnabled((v) => {
          setCmdLog(`OSNAP (F3)：物件鎖點 ${!v ? '開啟' : '關閉'}`);
          return !v;
        });
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        setShowGrid((g) => {
          setCmdLog(`GRID (F7)：格線顯示 ${!g ? '開啟' : '關閉'}`);
          return !g;
        });
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        setOrthoMode((o) => {
          setCmdLog(`ORTHO (F8)：正交鎖定 ${!o ? '開啟' : '關閉'}`);
          return !o;
        });
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        setGridSnapEnabled((s) => {
          setCmdLog(`SNAP (F9)：格線鎖點 ${!s ? '開啟' : '關閉'}`);
          return !s;
        });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '1') {
        e.preventDefault();
        setShowProperties((p) => !p);
        return;
      }

      if (isTyping) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length > 0) {
        e.preventDefault();
        handleDeleteSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(12, Number((z * 1.18).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.2, Number((z / 1.18).toFixed(2))));
      } else if (e.key === '0') {
        resetView();
        setCmdLog('ZOOM EXTENTS：已適應全圖範圍。');
      } else if (e.key === 'ArrowLeft') {
        if (isBeamSectionsMode) {
          if (safeSectionSheetIndex > 0) handleSetSectionSheetIndex(safeSectionSheetIndex - 1);
        } else if (canPrev && onPrevMember) {
          onPrevMember();
        }
      } else if (e.key === 'ArrowRight') {
        if (isBeamSectionsMode) {
          if (safeSectionSheetIndex < sectionSheets.length - 1) {
            handleSetSectionSheetIndex(safeSectionSheetIndex + 1);
          }
        } else if (canNext && onNextMember) {
          onNextMember();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isVisible,
    inline,
    isFullscreen,
    cursorScreen,
    onClose,
    resetView,
    isBeamSectionsMode,
    safeSectionSheetIndex,
    sectionSheets.length,
    handleSetSectionSheetIndex,
    canPrev,
    canNext,
    onPrevMember,
    onNextMember,
    draftStart,
    moveBasePt,
    zoomBox,
    selectionBox,
    selectedIds,
    activeTool,
    pendingTextPt,
    editingTextEntityId,
    handleUndo,
    handleDeleteSelected,
  ]);

  if (!isVisible) return null;

  const clientToSvgPoint = (clientX: number, clientY: number): SvgPoint | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
      return { x: pt.x, y: pt.y };
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: vb.x + ((clientX - rect.left) / rect.width) * vb.w,
      y: vb.y + ((clientY - rect.top) / rect.height) * vb.h,
    };
  };

  const resolveSnappedPoint = (raw: SvgPoint): { pt: SvgPoint; snap: Rc05SnapPoint | null } => {
    if (osnapEnabled) {
      const threshold = 16 / Math.max(zoom, 0.5);
      let best: Rc05SnapPoint | null = null;
      let bestDist = threshold;
      for (const sp of allSnapPoints) {
        const d = Math.hypot(sp.x - raw.x, sp.y - raw.y);
        if (d < bestDist) {
          bestDist = d;
          best = sp;
        }
      }
      if (best) return { pt: { x: best.x, y: best.y }, snap: best };
    }
    if (gridSnapEnabled) {
      const gx = Math.round(raw.x / 28) * 28;
      const gy = Math.round(raw.y / 28) * 28;
      return { pt: { x: gx, y: gy }, snap: { x: gx, y: gy, kind: 'INT', label: '格點 SNAP' } };
    }
    return { pt: raw, snap: null };
  };

  const applyOrtho = (start: SvgPoint, current: SvgPoint): SvgPoint => {
    if (!orthoMode) return current;
    const dx = Math.abs(current.x - start.x);
    const dy = Math.abs(current.y - start.y);
    return dx >= dy ? { x: current.x, y: start.y } : { x: start.x, y: current.y };
  };

  /** Get live translated bounding box of a built-in CAD entity in SVG root coordinates */
  const getEntityLiveBBox = (ent: IndexedCadEntity) => {
    const ov = entityOverrides[ent.id];
    const el = svgRef.current?.querySelector(`[data-cad-id="${ent.id}"]`);
    const insideScaled = Boolean(el?.closest('g[transform*="scale("]'));
    const sf = insideScaled ? 20 / drawingScale : 1;
    const dx = (ov?.dx ?? 0) * sf;
    const dy = (ov?.dy ?? 0) * sf;
    return { x: ent.x + dx, y: ent.y + dy, w: Math.max(ent.w, 1), h: Math.max(ent.h, 1) };
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rawPt = clientToSvgPoint(e.clientX, e.clientY);
    if (!rawPt) return;

    // Check user texts first
    for (let i = userTexts.length - 1; i >= 0; i--) {
      const t = userTexts[i];
      const tw = Math.max(30, t.text.length * 10);
      if (rawPt.x >= t.x - 4 && rawPt.x <= t.x + tw + 4 && rawPt.y >= t.y - 16 && rawPt.y <= t.y + 6) {
        setEditingTextEntityId(t.id);
        setPendingTextVal(t.text);
        setSelectedIds([t.id]);
        setCmdLog(`DDEDIT：正在編輯文字「${t.text}」。`);
        return;
      }
    }

    // Check built-in SVG <text> entities
    for (let i = cadEntities.length - 1; i >= 0; i--) {
      const ent = cadEntities[i];
      if (!ent.isText || entityOverrides[ent.id]?.deleted) continue;
      const bb = getEntityLiveBBox(ent);
      if (
        rawPt.x >= bb.x - 4 &&
        rawPt.x <= bb.x + bb.w + 4 &&
        rawPt.y >= bb.y - 4 &&
        rawPt.y <= bb.y + bb.h + 4
      ) {
        const curText = entityOverrides[ent.id]?.text ?? ent.origText;
        setEditingTextEntityId(ent.id);
        setPendingTextVal(curText);
        setSelectedIds([ent.id]);
        setCmdLog(`DDEDIT：正在編輯圖面文字「${curText}」。`);
        return;
      }
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    // Middle button always pans
    if (e.button === 1 || (e.button === 0 && activeTool === 'pan')) {
      e.preventDefault();
      setIsPanning(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
      return;
    }

    if (e.button !== 0) return;
    const rawPt = clientToSvgPoint(e.clientX, e.clientY);
    if (!rawPt) return;

    if (activeTool === 'select') {
      setSelectionBox({ start: rawPt, end: rawPt });
      return;
    }

    if (activeTool === 'zoomWindow') {
      setZoomBox({ start: rawPt, end: rawPt });
      setCmdLog('ZOOM WINDOW：拖曳至對角點以放大區域...');
      return;
    }

    const { pt } = resolveSnappedPoint(rawPt);

    if (activeTool === 'move') {
      if (selectedIds.length === 0) {
        setCmdLog('MOVE：請先使用選取工具 (S) 窗選/框選欲移動的物件！');
        setActiveTool('select');
        return;
      }
      if (!moveBasePt) {
        setMoveBasePt(pt);
        setCmdLog('MOVE：已指定基準點，請點選目標位置（支援 F3 物件鎖點 / F8 正交）...');
      } else {
        const destPt = activeSnap ? pt : applyOrtho(moveBasePt, pt);
        applyMoveDeltaToSelected(destPt.x - moveBasePt.x, destPt.y - moveBasePt.y);
        setMoveBasePt(null);
        setActiveTool('select');
      }
      return;
    }

    if (activeTool === 'text') {
      setPendingTextPt(pt);
      setEditingTextEntityId(null);
      setPendingTextVal('');
      setCmdLog(`TEXT：指定位置 (${svgUnitsToCm(pt.x).toFixed(1)}, ${svgUnitsToCm(960 - pt.y).toFixed(1)})，請輸入標註文字。`);
      return;
    }

    if (activeTool === 'dist' || activeTool === 'line') {
      if (!draftStart) {
        setDraftStart(pt);
        setCmdLog(
          activeTool === 'dist'
            ? 'DIST：已鎖定起點，請點選終點以計算距離...'
            : 'LINE：已鎖定起點，請點選終點（F3 物件鎖點 / F8 正交）...'
        );
      } else {
        const endPt = activeSnap ? pt : applyOrtho(draftStart, pt);
        pushUndoSnapshot();
        if (activeTool === 'dist') {
          const dx = endPt.x - draftStart.x;
          const dy = endPt.y - draftStart.y;
          const distCm = svgUnitsToCm(Math.hypot(dx, dy));
          const dxCm = svgUnitsToCm(Math.abs(dx));
          const dyCm = svgUnitsToCm(Math.abs(dy));
          const angleDeg = (Math.atan2(-dy, dx) * 180) / Math.PI;
          setMeasurements((prev) => [
            ...prev,
            {
              id: `m-${Date.now()}`,
              x1: draftStart.x,
              y1: draftStart.y,
              x2: endPt.x,
              y2: endPt.y,
              distCm,
              dxCm,
              dyCm,
              angleDeg,
            },
          ]);
          setCmdLog(
            `DIST 結果：距離 D = ${distCm.toFixed(1)} cm | ΔX = ${dxCm.toFixed(1)} cm | ΔY = ${dyCm.toFixed(1)} cm | 角度 = ${angleDeg.toFixed(1)}°`
          );
        } else {
          setUserLines((prev) => [
            ...prev,
            {
              id: `l-${Date.now()}`,
              x1: draftStart.x,
              y1: draftStart.y,
              x2: endPt.x,
              y2: endPt.y,
              color: '#38bdf8',
              strokeWidth: 0.9,
            },
          ]);
          const lenCm = svgUnitsToCm(Math.hypot(endPt.x - draftStart.x, endPt.y - draftStart.y));
          setCmdLog(`LINE：已繪製參考線（長度約 ${lenCm.toFixed(1)} cm）。`);
        }
        setDraftStart(null);
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    if (vp) {
      const rect = vp.getBoundingClientRect();
      setCursorScreen({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }
    const rawPt = clientToSvgPoint(e.clientX, e.clientY);
    if (rawPt) {
      if (selectionBox) {
        setSelectionBox((prev) => (prev ? { ...prev, end: rawPt } : null));
        setCursorSvg(rawPt);
        setActiveSnap(null);
      } else if (zoomBox) {
        setZoomBox((prev) => (prev ? { ...prev, end: rawPt } : null));
        setCursorSvg(rawPt);
        setActiveSnap(null);
      } else {
        const shouldSnap = activeTool !== 'pan';
        if (shouldSnap) {
          const { pt, snap } = resolveSnappedPoint(rawPt);
          setCursorSvg(pt);
          setActiveSnap(snap);
        } else {
          setCursorSvg(rawPt);
          setActiveSnap(null);
        }
      }
    }
    if (isPanning) {
      setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isPanning) {
      setIsPanning(false);
    }

    // Complete Point / Window (Left->Right, Blue Solid) / Crossing (Right->Left, Green Dashed) Selection
    if (selectionBox) {
      const isCrossing = selectionBox.end.x < selectionBox.start.x;
      const rx = Math.min(selectionBox.start.x, selectionBox.end.x);
      const ry = Math.min(selectionBox.start.y, selectionBox.end.y);
      const rw = Math.abs(selectionBox.end.x - selectionBox.start.x);
      const rh = Math.abs(selectionBox.end.y - selectionBox.start.y);

      const isSingleClick = rw < 4 && rh < 4;
      const pickPad = 7 / Math.max(zoom, 0.5);
      const qx = isSingleClick ? rx - pickPad : rx;
      const qy = isSingleClick ? ry - pickPad : ry;
      const qw = isSingleClick ? pickPad * 2 : rw;
      const qh = isSingleClick ? pickPad * 2 : rh;
      const crossingMode = isSingleClick || isCrossing;

      const hits: string[] = [];

      // 1. User lines
      for (const ln of userLines) {
        const inside =
          ln.x1 >= qx && ln.x1 <= qx + qw && ln.y1 >= qy && ln.y1 <= qy + qh &&
          ln.x2 >= qx && ln.x2 <= qx + qw && ln.y2 >= qy && ln.y2 <= qy + qh;
        if (crossingMode ? segmentIntersectsRect(ln.x1, ln.y1, ln.x2, ln.y2, qx, qy, qw, qh) : inside) {
          hits.push(ln.id);
        }
      }
      // 2. User measurements
      for (const m of measurements) {
        const inside =
          m.x1 >= qx && m.x1 <= qx + qw && m.y1 >= qy && m.y1 <= qy + qh &&
          m.x2 >= qx && m.x2 <= qx + qw && m.y2 >= qy && m.y2 <= qy + qh;
        if (crossingMode ? segmentIntersectsRect(m.x1, m.y1, m.x2, m.y2, qx, qy, qw, qh) : inside) {
          hits.push(m.id);
        }
      }
      // 3. User texts
      for (const t of userTexts) {
        const tw = Math.max(24, t.text.length * 10);
        const th = 14;
        if (
          crossingMode
            ? rectsIntersect(qx, qy, qw, qh, t.x, t.y - th, tw, th)
            : rectContainsRect(qx, qy, qw, qh, t.x, t.y - th, tw, th)
        ) {
          hits.push(t.id);
        }
      }
      // 4. ALL Built-in SVG CAD Entities (lines, rects, paths, circles, polygons, texts!)
      const builtinHits: Array<{ id: string; area: number }> = [];
      for (const ent of cadEntities) {
        if (entityOverrides[ent.id]?.deleted) continue;
        const bb = getEntityLiveBBox(ent);
        const matched = crossingMode
          ? rectsIntersect(qx, qy, qw, qh, bb.x, bb.y, bb.w, bb.h)
          : rectContainsRect(qx, qy, qw, qh, bb.x, bb.y, bb.w, bb.h);
        if (matched) {
          builtinHits.push({ id: ent.id, area: bb.w * bb.h });
        }
      }

      if (isSingleClick) {
        // On single click, pick the smallest/most specific hit (e.g. a rebar line or text rather than the outer sheet border!)
        if (hits.length > 0) {
          const picked = hits[hits.length - 1];
          setSelectedIds((prev) =>
            e.shiftKey
              ? prev.includes(picked)
                ? prev.filter((x) => x !== picked)
                : [...prev, picked]
              : [picked]
          );
          setCmdLog('點選：已選取 1 個自訂物件（可於右側性質面板編輯、按 M 移動、Del 刪除）。');
        } else if (builtinHits.length > 0) {
          builtinHits.sort((a, b) => a.area - b.area);
          const picked = builtinHits[0].id;
          const ent = entityMap.get(picked);
          setSelectedIds((prev) =>
            e.shiftKey
              ? prev.includes(picked)
                ? prev.filter((x) => x !== picked)
                : [...prev, picked]
              : [picked]
          );
          setCmdLog(
            `點選：已選取 ${ent?.tag.toUpperCase() || '物件'}${ent?.isText ? `「${entityOverrides[picked]?.text ?? ent.origText}」` : ''}（按 M 移動 / 右側性質面板編輯 / Del 刪除）。`
          );
        } else if (!e.shiftKey) {
          setSelectedIds([]);
        }
      } else {
        const allHits = [...hits, ...builtinHits.map((b) => b.id)];
        setSelectedIds((prev) =>
          e.shiftKey ? Array.from(new Set([...prev, ...allHits])) : allHits
        );
        const modeLabel = isCrossing ? '框選 Crossing (綠虛線)' : '窗選 Window (藍實線)';
        setCmdLog(
          allHits.length > 0
            ? `${modeLabel}：已選取 ${allHits.length} 個物件（可按 M 移動、右側性質面板批量改色/改線寬、Del 刪除）。`
            : `${modeLabel}：未選取任何物件。`
        );
      }

      setSelectionBox(null);
    }

    if (zoomBox && viewportRef.current) {
      const bw = Math.abs(zoomBox.end.x - zoomBox.start.x);
      const bh = Math.abs(zoomBox.end.y - zoomBox.start.y);
      if (bw > 10 && bh > 10) {
        const cx = (zoomBox.start.x + zoomBox.end.x) / 2;
        const cy = (zoomBox.start.y + zoomBox.end.y) / 2;
        const vbAspect = vb.w / Math.max(vb.h, 1);
        const targetZoom = Math.min(10, Math.max(1.1, Math.min(vb.w / bw, vb.h / bh) * 0.9));
        const vpRect = viewportRef.current.getBoundingClientRect();
        const baseW = Math.min(vpRect.width, vpRect.height * vbAspect);
        const baseH = baseW / vbAspect;
        const vbCx = vb.x + vb.w / 2;
        const vbCy = vb.y + vb.h / 2;
        const offsetX = ((vbCx - cx) / vb.w) * baseW * targetZoom;
        const offsetY = ((vbCy - cy) / vb.h) * baseH * targetZoom;
        setZoom(Number(targetZoom.toFixed(2)));
        setPan({ x: offsetX, y: offsetY });
        setCmdLog(`ZOOM WINDOW：已放大至 ${Math.round(targetZoom * 100)}%。`);
      }
      setZoomBox(null);
      setActiveTool('select');
    }
  };

  const handleCommandSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = cmdInput.trim().toUpperCase();
    setCmdInput('');
    if (!raw) return;

    if (raw === 'ZE' || raw === 'ZOOM E' || raw === 'FIT') {
      resetView();
      setCmdLog('ZOOM EXTENTS：已適應全圖範圍。');
    } else if (raw === 'S' || raw === 'SELECT') {
      setActiveTool('select');
      setDraftStart(null);
      setMoveBasePt(null);
      setCmdLog('SELECT：已切換為選取模式（右拖=窗選藍框 / 左拖=框選綠虛線）。');
    } else if (raw === 'M' || raw === 'MOVE') {
      if (selectedIds.length === 0) {
        setCmdLog('MOVE：請先點選/窗選/框選欲移動的物件！');
      } else {
        setActiveTool('move');
        setMoveBasePt(null);
        setCmdLog(`MOVE：已選取 ${selectedIds.length} 個物件，請於圖面指定移動基準點。`);
      }
    } else if (raw === 'Z' || raw === 'ZOOM') {
      setActiveTool('zoomWindow');
      setDraftStart(null);
      setCmdLog('ZOOM WINDOW：請在圖面上拖曳框選放大範圍。');
    } else if (raw === 'P' || raw === 'PAN') {
      setActiveTool('pan');
      setDraftStart(null);
      setCmdLog('PAN：已切換為平移模式。');
    } else if (raw === 'DI' || raw === 'DIST') {
      setActiveTool('dist');
      setDraftStart(null);
      setCmdLog('DIST：請點選起點與終點量測距離。');
    } else if (raw === 'L' || raw === 'LINE') {
      setActiveTool('line');
      setDraftStart(null);
      setCmdLog('LINE：請點選兩點繪製線段。');
    } else if (raw === 'T' || raw === 'TEXT') {
      setActiveTool('text');
      setDraftStart(null);
      setCmdLog('TEXT：請點選位置插入文字。');
    } else if (raw === 'E' || raw === 'ERASE' || raw === 'DEL') {
      handleDeleteSelected();
    } else if (raw === 'U' || raw === 'UNDO') {
      handleUndo();
    } else if (raw === 'CLEAR' || raw === 'RESET') {
      handleResetAllEdits();
    } else if (raw === 'OSNAP') {
      setOsnapEnabled((v) => !v);
    } else if (raw === 'SNAP') {
      setGridSnapEnabled((v) => !v);
    } else if (raw === 'GRID') {
      setShowGrid((g) => !g);
    } else if (raw === 'ORTHO') {
      setOrthoMode((o) => !o);
    } else if (raw === 'LWT') {
      setShowLineweight((lw) => !lw);
    } else {
      setCmdLog(`未知命令 "${raw}"。支援：S / M / P / Z / ZE / DI / L / T / E / U / OSNAP / SNAP / GRID / ORTHO / LWT / RESET`);
    }
  };

  const handleConfirmPendingText = (e: React.FormEvent) => {
    e.preventDefault();
    const val = pendingTextVal.trim();
    if (editingTextEntityId) {
      pushUndoSnapshot();
      if (editingTextEntityId.startsWith('ent-')) {
        setEntityOverrides((prev) => ({
          ...prev,
          [editingTextEntityId]: { ...(prev[editingTextEntityId] || {}), text: val },
        }));
      } else {
        setUserTexts((ts) =>
          ts.map((t) => (t.id === editingTextEntityId ? { ...t, text: val } : t))
        );
      }
      setCmdLog(`DDEDIT：已更新文字為「${val}」。`);
      setEditingTextEntityId(null);
      setPendingTextVal('');
      return;
    }

    if (pendingTextPt && val) {
      pushUndoSnapshot();
      setUserTexts((prev) => [
        ...prev,
        {
          id: `t-${Date.now()}`,
          x: pendingTextPt.x,
          y: pendingTextPt.y,
          text: val,
          color: '#38bdf8',
          fontSize: 12,
        },
      ]);
      setCmdLog(`TEXT：已新增標註「${val}」。`);
    }
    setPendingTextPt(null);
    setPendingTextVal('');
  };

  // Properties Panel bulk updaters (works for BOTH built-in & user objects!)
  const updateSelectedColor = (color: string) => {
    if (selectedIds.length === 0) return;
    pushUndoSnapshot();
    const selSet = new Set(selectedIds);
    setUserLines((ls) => ls.map((l) => (selSet.has(l.id) ? { ...l, color } : l)));
    setUserTexts((ts) => ts.map((t) => (selSet.has(t.id) ? { ...t, color } : t)));
    setEntityOverrides((prev) => {
      const next = { ...prev };
      for (const id of selectedIds) {
        if (id.startsWith('ent-')) {
          next[id] = { ...(next[id] || {}), color };
        }
      }
      return next;
    });
    setCmdLog(`PROPERTIES：已變更 ${selectedIds.length} 個物件顏色為 ${color}。`);
  };

  const updateSelectedStrokeWidth = (sw: number) => {
    if (selectedIds.length === 0) return;
    pushUndoSnapshot();
    const selSet = new Set(selectedIds);
    setUserLines((ls) => ls.map((l) => (selSet.has(l.id) ? { ...l, strokeWidth: sw } : l)));
    setEntityOverrides((prev) => {
      const next = { ...prev };
      for (const id of selectedIds) {
        if (id.startsWith('ent-')) {
          next[id] = { ...(next[id] || {}), strokeWidth: sw };
        }
      }
      return next;
    });
    setShowLineweight(true);
    setCmdLog(`PROPERTIES：已變更 ${selectedIds.length} 個物件線寬為 ${sw}px。`);
  };

  const updateSingleTextProps = (id: string, nextText?: string, nextFontSize?: number) => {
    pushUndoSnapshot();
    if (id.startsWith('ent-')) {
      setEntityOverrides((prev) => ({
        ...prev,
        [id]: {
          ...(prev[id] || {}),
          ...(nextText !== undefined ? { text: nextText } : {}),
          ...(nextFontSize !== undefined ? { fontSize: nextFontSize } : {}),
        },
      }));
    } else {
      setUserTexts((ts) =>
        ts.map((t) =>
          t.id === id
            ? {
                ...t,
                ...(nextText !== undefined ? { text: nextText } : {}),
                ...(nextFontSize !== undefined ? { fontSize: nextFontSize } : {}),
              }
            : t
        )
      );
    }
  };

  const toggleLayer = (key: keyof Rc05LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgRef.current);
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = isBeamSectionsMode
      ? `BeamSections_P${safeSectionSheetIndex + 1}of${sectionSheets.length}_${sheetSize}_1-${drawingScale}.svg`
      : `${design.label}_CAD_${sheetSize}_1-${drawingScale}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    if (!svgRef.current) return;
    // Clone the SVG so we can produce a crisp white-paper engineering plot (CTB style) without mutating the viewport
    const cloned = svgRef.current.cloneNode(true) as SVGSVGElement;
    cloned.querySelectorAll('[data-cad-bg="true"]').forEach((el) => el.remove());
    cloned.querySelectorAll('style').forEach((el) => {
      if (el.textContent?.includes('rc05-cad-thin')) el.remove();
    });
    cloned.querySelectorAll('.rc05-cad-thin').forEach((el) => el.classList.remove('rc05-cad-thin'));
    cloned.setAttribute('style', 'background-color: #ffffff; width: 100%; height: 100%; display: block;');

    const serializer = new XMLSerializer();
    let svgString = serializer.serializeToString(cloned);

    // Remap MODEL-space dark colors to crisp high-contrast PAPER-space plot colors automatically when printing
    if (theme === 'cadDark') {
      const darkToPrint: Array<[RegExp, string]> = [
        [/#080b10/gi, '#ffffff'],
        [/#000000/gi, '#ffffff'],
        [/rgba\(\s*15\s*,\s*23\s*,\s*42\s*,\s*0\.55\s*\)/gi, '#f8fafc'],
        [/#ffff00/gi, '#b45309'],
        [/#ff00ff/gi, '#a21caf'],
        [/#ff0000/gi, '#dc2626'],
        [/#00ff00/gi, '#15803d'],
        [/#00ffff/gi, '#0369a1'],
        [/#22c55e/gi, '#166534'],
        [/#e845f5/gi, '#86198f'],
        [/#d946ef/gi, '#6b21a8'],
        [/#ff4d4f/gi, '#b91c1c'],
        [/#00e5ff/gi, '#0369a1'],
        [/#facc15/gi, '#0f172a'],
        [/#86efac/gi, '#334155'],
      ];
      for (const [pattern, replacement] of darkToPrint) {
        svgString = svgString.replace(pattern, replacement);
      }
    }

    const docTitle = isBeamSectionsMode
      ? `梁配筋橫斷面圖集 第 ${safeSectionSheetIndex + 1}/${sectionSheets.length} 張 (${sheetSize} 1:${drawingScale})`
      : `${design.label} 配筋詳圖 (${sheetSize} 1:${drawingScale})`;

    // Iframe-safe printing (avoids window.open popup blocks inside embedded environments)
    const printFrame = document.createElement('iframe');
    printFrame.style.position = 'fixed';
    printFrame.style.right = '0';
    printFrame.style.bottom = '0';
    printFrame.style.width = '0';
    printFrame.style.height = '0';
    printFrame.style.border = '0';
    printFrame.setAttribute('aria-hidden', 'true');
    document.body.appendChild(printFrame);

    const frameDoc = printFrame.contentDocument || printFrame.contentWindow?.document;
    if (!frameDoc || !printFrame.contentWindow) {
      document.body.removeChild(printFrame);
      return;
    }

    frameDoc.open();
    frameDoc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${docTitle}</title>
    <style>
      @page { size: ${sheetSize} landscape; margin: 4mm; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #ffffff; display: flex; align-items: center; justify-content: center; overflow: hidden; }
      svg { width: 100%; height: auto; max-width: 100%; max-height: 100%; shape-rendering: geometricPrecision; text-rendering: geometricPrecision; }
    </style>
  </head>
  <body>${svgString}</body>
</html>`);
    frameDoc.close();

    const cleanup = () => {
      if (printFrame.parentNode) {
        printFrame.parentNode.removeChild(printFrame);
      }
    };

    const printWin = printFrame.contentWindow;
    printWin.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(() => {
      printWin.focus();
      printWin.print();
      setTimeout(cleanup, 1500);
    }, 180);
  };

  const activeEndPt = draftStart && cursorSvg ? (activeSnap ? cursorSvg : applyOrtho(draftStart, cursorSvg)) : null;
  const liveDistCm =
    draftStart && activeEndPt
      ? svgUnitsToCm(Math.hypot(activeEndPt.x - draftStart.x, activeEndPt.y - draftStart.y))
      : 0;

  const movePreviewPt = moveBasePt && cursorSvg ? (activeSnap ? cursorSvg : applyOrtho(moveBasePt, cursorSvg)) : null;

  const selectedSet = new Set(selectedIds);
  const gripSize = 4.2 / Math.max(zoom, 0.7);
  const snapSize = 6 / Math.max(zoom, 0.7);

  // Single selected text entity info for Properties panel
  const singleSelectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const singleBuiltinEnt = singleSelectedId?.startsWith('ent-') ? entityMap.get(singleSelectedId) : null;
  const singleUserText = singleSelectedId ? userTexts.find((t) => t.id === singleSelectedId) : null;
  const editableTextValue = singleBuiltinEnt?.isText
    ? entityOverrides[singleBuiltinEnt.id]?.text ?? singleBuiltinEnt.origText
    : singleUserText?.text ?? null;
  const editableFontSize = singleBuiltinEnt?.isText
    ? entityOverrides[singleBuiltinEnt.id]?.fontSize ?? (parseFloat(singleBuiltinEnt.origFontSize) || 10.5)
    : singleUserText?.fontSize ?? null;

  const cadOverlay = (
    <g>
      {/* Selected Built-in Entities Highlight + Blue Square Grips */}
      {selectedIds
        .filter((id) => id.startsWith('ent-'))
        .slice(0, 120)
        .map((id) => {
          const ent = entityMap.get(id);
          if (!ent || entityOverrides[id]?.deleted) return null;
          const bb = getEntityLiveBBox(ent);
          const pad = 2;
          return (
            <g key={id} pointerEvents="none">
              <rect
                x={bb.x - pad}
                y={bb.y - pad}
                width={bb.w + pad * 2}
                height={bb.h + pad * 2}
                fill="rgba(59, 130, 246, 0.14)"
                stroke="#3b82f6"
                strokeWidth="1.0"
                strokeDasharray="3 2"
                vectorEffect="non-scaling-stroke"
              />
              {selectedIds.length <= 20 &&
                [
                  [bb.x - pad, bb.y - pad],
                  [bb.x + bb.w + pad, bb.y + bb.h + pad],
                ].map(([gx, gy], idx) => (
                  <rect
                    key={idx}
                    x={gx - gripSize / 2}
                    y={gy - gripSize / 2}
                    width={gripSize}
                    height={gripSize}
                    fill="#3b82f6"
                    stroke="#ffffff"
                    strokeWidth="0.6"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
            </g>
          );
        })}

      {/* Committed User Markups & Measurements */}
      {showUserLayer && (
        <g>
          {userLines.map((ln) => {
            const isSel = selectedSet.has(ln.id);
            return (
              <g key={ln.id}>
                <line
                  x1={ln.x1}
                  y1={ln.y1}
                  x2={ln.x2}
                  y2={ln.y2}
                  stroke={isSel ? '#60a5fa' : ln.color}
                  strokeWidth={isSel ? Math.max(1.5, ln.strokeWidth + 0.5) : ln.strokeWidth}
                  strokeDasharray={isSel ? '4 2' : undefined}
                  vectorEffect="non-scaling-stroke"
                />
                {isSel ? (
                  [
                    [ln.x1, ln.y1],
                    [(ln.x1 + ln.x2) / 2, (ln.y1 + ln.y2) / 2],
                    [ln.x2, ln.y2],
                  ].map(([gx, gy], idx) => (
                    <rect
                      key={idx}
                      x={gx - gripSize / 2}
                      y={gy - gripSize / 2}
                      width={gripSize}
                      height={gripSize}
                      fill="#3b82f6"
                      stroke="#ffffff"
                      strokeWidth="0.6"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))
                ) : (
                  <>
                    <circle cx={ln.x1} cy={ln.y1} r="2.0" fill={ln.color} />
                    <circle cx={ln.x2} cy={ln.y2} r="2.0" fill={ln.color} />
                  </>
                )}
              </g>
            );
          })}
          {userTexts.map((t) => {
            const isSel = selectedSet.has(t.id);
            return (
              <g key={t.id}>
                <text
                  x={t.x}
                  y={t.y}
                  fill={isSel ? '#60a5fa' : t.color}
                  fontSize={t.fontSize}
                  fontWeight="600"
                  fontFamily="'Microsoft JhengHei', JetBrains Mono, sans-serif"
                >
                  {t.text}
                </text>
                {isSel && (
                  <rect
                    x={t.x - gripSize / 2}
                    y={t.y - gripSize / 2}
                    width={gripSize}
                    height={gripSize}
                    fill="#3b82f6"
                    stroke="#ffffff"
                    strokeWidth="0.6"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </g>
            );
          })}
          {measurements.map((m) => {
            const isSel = selectedSet.has(m.id);
            const mx = (m.x1 + m.x2) / 2;
            const my = (m.y1 + m.y2) / 2;
            return (
              <g key={m.id}>
                <line
                  x1={m.x1}
                  y1={m.y1}
                  x2={m.x2}
                  y2={m.y2}
                  stroke={isSel ? '#60a5fa' : '#facc15'}
                  strokeWidth={isSel ? '1.5' : '0.9'}
                  strokeDasharray="5 3"
                  vectorEffect="non-scaling-stroke"
                />
                {isSel ? (
                  [
                    [m.x1, m.y1],
                    [m.x2, m.y2],
                  ].map(([gx, gy], idx) => (
                    <rect
                      key={idx}
                      x={gx - gripSize / 2}
                      y={gy - gripSize / 2}
                      width={gripSize}
                      height={gripSize}
                      fill="#3b82f6"
                      stroke="#ffffff"
                      strokeWidth="0.6"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))
                ) : (
                  <>
                    <circle cx={m.x1} cy={m.y1} r="2.2" fill="#facc15" />
                    <circle cx={m.x2} cy={m.y2} r="2.2" fill="#facc15" />
                  </>
                )}
                <rect
                  x={mx - 42}
                  y={my - 14}
                  width="84"
                  height="16"
                  rx="2"
                  fill="#0b101b"
                  fillOpacity="0.9"
                  stroke={isSel ? '#60a5fa' : '#facc15'}
                  strokeWidth="0.6"
                />
                <text
                  x={mx}
                  y={my - 3}
                  textAnchor="middle"
                  fill={isSel ? '#93c5fd' : '#facc15'}
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {m.distCm.toFixed(1)} cm
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* Live MOVE Displacement Vector Preview */}
      {moveBasePt && movePreviewPt && (
        <g pointerEvents="none">
          <line
            x1={moveBasePt.x}
            y1={moveBasePt.y}
            x2={movePreviewPt.x}
            y2={movePreviewPt.y}
            stroke="#38bdf8"
            strokeWidth="1.0"
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
          />
          <circle cx={moveBasePt.x} cy={moveBasePt.y} r="3" fill="none" stroke="#38bdf8" strokeWidth="1" />
          <text
            x={(moveBasePt.x + movePreviewPt.x) / 2}
            y={(moveBasePt.y + movePreviewPt.y) / 2 - 6}
            textAnchor="middle"
            fill="#38bdf8"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
          >
            Δ={svgUnitsToCm(Math.hypot(movePreviewPt.x - moveBasePt.x, movePreviewPt.y - moveBasePt.y)).toFixed(1)} cm
          </text>
        </g>
      )}

      {/* Live Rubberband Preview for DIST / LINE */}
      {draftStart && activeEndPt && (
        <g pointerEvents="none">
          <line
            x1={draftStart.x}
            y1={draftStart.y}
            x2={activeEndPt.x}
            y2={activeEndPt.y}
            stroke={activeTool === 'dist' ? '#facc15' : '#38bdf8'}
            strokeWidth="0.9"
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
          />
          <circle cx={draftStart.x} cy={draftStart.y} r="2.8" fill="none" stroke="#facc15" strokeWidth="1" />
          <text
            x={(draftStart.x + activeEndPt.x) / 2}
            y={(draftStart.y + activeEndPt.y) / 2 - 6}
            textAnchor="middle"
            fill="#facc15"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
          >
            {liveDistCm.toFixed(1)} cm
          </text>
        </g>
      )}

      {/* Window (Blue Solid) / Crossing (Green Dashed) Selection Box */}
      {selectionBox && (() => {
        const isCrossing = selectionBox.end.x < selectionBox.start.x;
        const x = Math.min(selectionBox.start.x, selectionBox.end.x);
        const y = Math.min(selectionBox.start.y, selectionBox.end.y);
        const w = Math.abs(selectionBox.end.x - selectionBox.start.x);
        const h = Math.abs(selectionBox.end.y - selectionBox.start.y);
        return (
          <g pointerEvents="none">
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              fill={isCrossing ? 'rgba(34, 197, 94, 0.16)' : 'rgba(59, 130, 246, 0.18)'}
              stroke={isCrossing ? '#22c55e' : '#3b82f6'}
              strokeWidth="1.0"
              strokeDasharray={isCrossing ? '5 3' : undefined}
              vectorEffect="non-scaling-stroke"
            />
            {w > 22 && h > 14 && (
              <text
                x={x + 6}
                y={y + 13}
                fill={isCrossing ? '#4ade80' : '#93c5fd'}
                fontSize="9.5"
                fontFamily="'Microsoft JhengHei', JetBrains Mono, sans-serif"
              >
                {isCrossing ? '框選 Crossing' : '窗選 Window'}
              </text>
            )}
          </g>
        );
      })()}

      {/* Live Zoom Window Box */}
      {zoomBox && (
        <rect
          x={Math.min(zoomBox.start.x, zoomBox.end.x)}
          y={Math.min(zoomBox.start.y, zoomBox.end.y)}
          width={Math.abs(zoomBox.end.x - zoomBox.start.x)}
          height={Math.abs(zoomBox.end.y - zoomBox.start.y)}
          fill="rgba(250, 204, 21, 0.12)"
          stroke="#facc15"
          strokeWidth="0.9"
          strokeDasharray="5 3"
          vectorEffect="non-scaling-stroke"
        />
      )}

      {/* AutoCAD Bright Green OSNAP Marker */}
      {activeSnap && (
        <g pointerEvents="none">
          {activeSnap.kind === 'END' && (
            <rect
              x={activeSnap.x - snapSize}
              y={activeSnap.y - snapSize}
              width={snapSize * 2}
              height={snapSize * 2}
              fill="none"
              stroke="#22c55e"
              strokeWidth="1.6"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {activeSnap.kind === 'MID' && (
            <polygon
              points={`${activeSnap.x},${activeSnap.y - snapSize * 1.15} ${activeSnap.x - snapSize * 1.05},${activeSnap.y + snapSize * 0.9} ${activeSnap.x + snapSize * 1.05},${activeSnap.y + snapSize * 0.9}`}
              fill="none"
              stroke="#22c55e"
              strokeWidth="1.6"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {activeSnap.kind === 'INT' && (
            <g stroke="#22c55e" strokeWidth="1.6" vectorEffect="non-scaling-stroke">
              <line x1={activeSnap.x - snapSize} y1={activeSnap.y - snapSize} x2={activeSnap.x + snapSize} y2={activeSnap.y + snapSize} />
              <line x1={activeSnap.x + snapSize} y1={activeSnap.y - snapSize} x2={activeSnap.x - snapSize} y2={activeSnap.y + snapSize} />
            </g>
          )}
          {activeSnap.kind === 'CEN' && (
            <circle cx={activeSnap.x} cy={activeSnap.y} r={snapSize} fill="none" stroke="#22c55e" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
          )}
          <rect
            x={activeSnap.x + snapSize + 4}
            y={activeSnap.y - 16}
            width={Math.max(54, activeSnap.label.length * 7.5)}
            height="15"
            rx="1.5"
            fill="#fef08a"
            stroke="#1e293b"
            strokeWidth="0.6"
          />
          <text
            x={activeSnap.x + snapSize + 8}
            y={activeSnap.y - 5.5}
            fill="#0f172a"
            fontSize="8.8"
            fontWeight="700"
            fontFamily="'Microsoft JhengHei', JetBrains Mono, sans-serif"
          >
            {activeSnap.label}
          </text>
        </g>
      )}
    </g>
  );

  const toolItems: Array<{
    id: CadTool;
    label: string;
    shortcut: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'select', label: '選取 (點選/右拖窗選/左拖框選)', shortcut: 'S', icon: MousePointer2 },
    { id: 'move', label: '移動已選物件', shortcut: 'M', icon: Move },
    { id: 'pan', label: '平移視口 (中鍵亦可)', shortcut: 'P', icon: Hand },
    { id: 'zoomWindow', label: '框選縮放', shortcut: 'Z', icon: ScanSearch },
    { id: 'dist', label: '距離量測', shortcut: 'DI', icon: Ruler },
    { id: 'line', label: '繪製線段', shortcut: 'L', icon: PenLine },
    { id: 'text', label: '文字標註', shortcut: 'T', icon: Type },
  ];

  const isModalFrame = !inline || isFullscreen;

  return (
    <div
      ref={cadRootRef}
      tabIndex={-1}
      className={
        isModalFrame
          ? 'fixed inset-0 z-50 flex flex-col bg-[#161a1f] text-slate-100 select-none outline-none'
          : 'rounded-md overflow-hidden border border-[#343d48] flex flex-col bg-[#161a1f] text-slate-100 select-none h-[720px] xl:h-[780px] outline-none'
      }
      role={isModalFrame ? 'dialog' : 'region'}
      aria-modal={isModalFrame ? true : undefined}
      aria-label="AutoCAD 配筋圖真實比例繪圖視窗"
    >
      {/* 1. Top AutoCAD Application Ribbon Bar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#212830] border-b border-[#343d48]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="px-2 py-0.5 text-[11px] font-mono font-bold rounded-xs bg-red-600/90 text-white tracking-wide">
            CAD
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold text-slate-100 truncate">
                {isBeamSectionsMode
                  ? `梁配筋橫斷面圖集 (${sectionScopeLabel || '全部樓層'}) — 第 ${safeSectionSheetIndex + 1} / ${sectionSheets.length} 張`
                  : `${stripStoryPrefixFromLabel(design.story, design.label)} (${design.sectionLabel}) — ${design.story}`}
              </h2>
              <span className="text-[11px] font-mono text-cyan-300 hidden md:inline">
                {isBeamSectionsMode && activeSectionPage
                  ? `共 ${sectionBeamsSource.length} 支梁 · 本張 ${activeSectionPage.beamRangeLabel}`
                  : design.rebarSummaryText}
              </span>
            </div>
          </div>

          {isBeamSectionsMode ? (
            <div className="flex items-center gap-1 ml-1 pl-2.5 border-l border-[#343d48]">
              <button
                type="button"
                onClick={() => handleSetSectionSheetIndex(Math.max(0, safeSectionSheetIndex - 1))}
                disabled={safeSectionSheetIndex <= 0}
                title="上一張橫斷面圖 (←)"
                className="p-1 rounded bg-[#181d23] border border-[#3a4450] text-slate-200 hover:border-cyan-400 disabled:opacity-35"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <select
                aria-label="選擇梁橫斷面圖張次"
                value={safeSectionSheetIndex}
                onChange={(e) => handleSetSectionSheetIndex(Number(e.target.value))}
                className="bg-[#181d23] border border-[#3a4450] rounded px-1.5 py-0.5 text-[11px] font-mono text-emerald-300 focus:outline-none focus:border-emerald-400 cursor-pointer"
              >
                {sectionSheets.map((pg) => (
                  <option key={pg.pageIndex} value={pg.pageIndex} className="bg-[#181d23] text-slate-100">
                    第 {pg.pageIndex + 1}/{pg.totalPages} 張 ({pg.beamRangeLabel})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  handleSetSectionSheetIndex(Math.min(sectionSheets.length - 1, safeSectionSheetIndex + 1))
                }
                disabled={safeSectionSheetIndex >= sectionSheets.length - 1}
                title="下一張橫斷面圖 (→)"
                className="p-1 rounded bg-[#181d23] border border-[#3a4450] text-slate-200 hover:border-cyan-400 disabled:opacity-35"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            (onPrevMember || onNextMember) && (
              <div className="flex items-center gap-1 ml-1 pl-2.5 border-l border-[#343d48]">
                <button
                  type="button"
                  onClick={onPrevMember}
                  disabled={!canPrev}
                  title="上一支構件 (←)"
                  className="p-1 rounded bg-[#181d23] border border-[#3a4450] text-slate-200 hover:border-cyan-400 disabled:opacity-35"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                {memberPositionText && (
                  <span className="px-1.5 text-[11px] font-mono text-slate-300 tabular-nums">
                    {memberPositionText}
                  </span>
                )}
                <button
                  type="button"
                  onClick={onNextMember}
                  disabled={!canNext}
                  title="下一支構件 (→)"
                  className="p-1 rounded bg-[#181d23] border border-[#3a4450] text-slate-200 hover:border-cyan-400 disabled:opacity-35"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Scale Selector */}
          <div className="flex items-center gap-1 rounded bg-[#181d23] px-2 py-1 border border-[#3a4450]">
            <span className="text-[11px] text-slate-400">比例</span>
            <select
              aria-label="選擇出圖比例"
              value={drawingScale}
              onChange={(e) => handleSetDrawingScale(Number(e.target.value) as Rc05DrawingScale)}
              className="bg-transparent text-xs font-mono font-semibold text-amber-300 focus:outline-none cursor-pointer"
            >
              {RC05_DRAWING_SCALES.map((sc) => (
                <option key={sc} value={sc} className="bg-[#181d23] text-slate-100">
                  1:{sc}
                </option>
              ))}
            </select>
          </div>

          {/* Sheet Frame Size Selector */}
          <div className="flex items-center gap-1 rounded bg-[#181d23] px-2 py-1 border border-[#3a4450]">
            <span className="text-[11px] text-slate-400">圖框</span>
            <select
              aria-label="選擇圖框尺寸"
              value={sheetSize}
              onChange={(e) => handleSetSheetSize(e.target.value as Rc05SheetSize)}
              className="bg-transparent text-xs font-mono font-semibold text-cyan-300 focus:outline-none cursor-pointer"
            >
              {(Object.keys(RC05_SHEET_FRAMES) as Rc05SheetSize[]).map((sz) => (
                <option key={sz} value={sz} className="bg-[#181d23] text-slate-100">
                  {RC05_SHEET_FRAMES[sz].label}
                </option>
              ))}
            </select>
          </div>

          {design.kind === 'beam' && (
            <>
              {/* Beam Sheet Type Switcher: Longitudinal Elevation vs Grouped Cross-Sections */}
              <div className="flex items-center rounded bg-[#181d23] p-0.5 border border-[#3a4450]">
                <button
                  type="button"
                  onClick={() => handleSetBeamViewMode('elevation')}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors ${
                    beamViewMode === 'elevation'
                      ? 'bg-emerald-500/20 text-emerald-300 font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  梁縱斷面圖
                </button>
                <button
                  type="button"
                  onClick={() => handleSetBeamViewMode('sections')}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors ${
                    beamViewMode === 'sections'
                      ? 'bg-emerald-500/20 text-emerald-300 font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  梁橫斷面圖集{isBeamSectionsMode ? ` (${sectionSheets.length}張)` : ''}
                </button>
              </div>

              <div className="flex items-center rounded bg-[#181d23] p-0.5 border border-[#3a4450]">
                <button
                  type="button"
                  onClick={() => handleSetBeamStyle('girder')}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors ${
                    beamStyle === 'girder'
                      ? 'bg-cyan-500/20 text-cyan-300 font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  大梁
                </button>
                <button
                  type="button"
                  onClick={() => handleSetBeamStyle('secondary')}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors ${
                    beamStyle === 'secondary'
                      ? 'bg-cyan-500/20 text-cyan-300 font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  小梁
                </button>
              </div>

              {onOpenDetailingSettings && (
                <button
                  type="button"
                  onClick={() => onOpenDetailingSettings(beamStyle)}
                  title="設定大梁／小梁主筋截斷點係數 (a, b, c, d) 與肋筋配置範圍 (e, f)"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-amber-500/15 border border-amber-500/45 text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>截斷/箍筋係數</span>
                </button>
              )}
            </>
          )}

          {/* Properties Inspector Toggle (Ctrl+1) */}
          <button
            type="button"
            onClick={() => setShowProperties((p) => !p)}
            title="開關性質面板 PROPERTIES (Ctrl+1)"
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border ${
              showProperties
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-[#181d23] border-[#3a4450] text-slate-300'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>性質</span>
          </button>

          <button
            type="button"
            onClick={handleExportSvg}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-[#181d23] border border-[#3a4450] text-slate-200 hover:border-slate-400"
          >
            <FileImage className="w-3.5 h-3.5" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-[#181d23] border border-[#3a4450] text-slate-200 hover:border-slate-400"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>列印</span>
          </button>
          <button
            type="button"
            onClick={onExportDxf}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400"
          >
            <Download className="w-3.5 h-3.5" />
            <span>匯出 DXF</span>
          </button>
          {inline ? (
            <button
              type="button"
              onClick={() => setIsFullscreen((f) => !f)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-[#2c3440] text-slate-200 hover:bg-cyan-500/25 hover:text-cyan-200"
              title={isFullscreen ? '退出全螢幕 (Esc)' : '全螢幕檢視 CAD 視窗'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>退出全螢幕</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>全螢幕</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onClose?.()}
              className="p-1 rounded bg-[#2c3440] text-slate-300 hover:bg-red-600/80 hover:text-white"
              title="關閉繪圖視窗 (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 2. Layer Properties Strip */}
      <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-[#1b2128] border-b border-[#2e3640] text-[11px]">
        <span className="text-slate-400 font-mono mr-1">LAYER:</span>
        {LAYER_BUTTONS.map(({ key, label, swatch }) => (
          <button
            key={key}
            type="button"
            onClick={() => toggleLayer(key)}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs border font-mono transition-colors ${
              layers[key]
                ? 'bg-[#262f3a] border-[#485566] text-slate-100'
                : 'bg-transparent border-[#2c343e] text-slate-500'
            }`}
          >
            <span className={`w-2 h-2 rounded-xs ${swatch} ${layers[key] ? 'opacity-100' : 'opacity-25'}`} />
            <span>{label}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setShowUserLayer((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs border font-mono transition-colors ${
            showUserLayer
              ? 'bg-[#262f3a] border-sky-500/60 text-sky-200'
              : 'bg-transparent border-[#2c343e] text-slate-500'
          }`}
        >
          <span className={`w-2 h-2 rounded-xs bg-sky-400 ${showUserLayer ? 'opacity-100' : 'opacity-25'}`} />
          <span>USER-CAD ({userLines.length + userTexts.length + measurements.length})</span>
        </button>
        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={handleDeleteSelected}
            className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-red-500/20 border border-red-500/50 text-red-200 hover:bg-red-500/30 font-mono"
          >
            <Trash2 className="w-3 h-3" />
            <span>刪除已選 ({selectedIds.length})</span>
          </button>
        )}
      </div>

      {/* 3. Main Workspace: Left Tool Palette + Center Canvas + Right Properties Inspector */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left AutoCAD Vertical Tool Palette */}
        <div className="w-12 shrink-0 bg-[#1b2128] border-r border-[#2e3640] flex flex-col items-center py-2 gap-1.5">
          {toolItems.map(({ id, label, shortcut, icon: Icon }) => {
            const active = activeTool === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTool(id);
                  setDraftStart(null);
                  setMoveBasePt(null);
                  setZoomBox(null);
                  setSelectionBox(null);
                  setCmdLog(`${shortcut} (${label})：已啟用工具。`);
                }}
                title={`${label} (${shortcut})`}
                className={`w-9 h-9 rounded flex flex-col items-center justify-center border transition-colors ${
                  active
                    ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                    : 'bg-[#232a33] border-transparent text-slate-300 hover:border-[#4b5869] hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[8px] font-mono leading-none mt-0.5">{shortcut}</span>
              </button>
            );
          })}

          <div className="w-7 h-px bg-[#2e3640] my-1" />

          <button
            type="button"
            onClick={handleUndo}
            title="復原上一步 (Ctrl+Z / U)"
            className="w-9 h-8 rounded flex items-center justify-center bg-[#232a33] text-slate-300 hover:text-white hover:border hover:border-[#4b5869]"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleResetAllEdits}
            title="重設全部圖面編輯 (RESET)"
            className="w-9 h-8 rounded flex items-center justify-center bg-[#232a33] text-slate-300 hover:text-amber-300 hover:border hover:border-amber-500/50"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Center AutoCAD Drawing Canvas (True-Scale Model/Paper Space) */}
        <div
          ref={viewportRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onDoubleClick={handleDoubleClick}
          onMouseLeave={() => {
            setIsPanning(false);
            setCursorScreen(null);
            setActiveSnap(null);
          }}
          onAuxClick={(e) => {
            if (e.button === 1) e.preventDefault();
          }}
          style={{ backgroundColor: theme === 'cadDark' ? '#000000' : '#e5e7eb' }}
          className={`relative flex-1 min-w-0 min-h-0 overflow-hidden flex items-center justify-center ${
            isPanning ? 'cursor-grabbing' : 'cursor-none'
          }`}
        >
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
              transition: isPanning ? 'none' : 'transform 60ms linear',
            }}
            className="w-full h-full"
          >
            <Rc05RebarSheetSvg
              design={design}
              continuousSpans={continuousSpans}
              continuousJointSupports={continuousJointSupports}
              continuousJointLabels={continuousJointLabels}
              continuousJointAxisLabels={continuousJointAxisLabels}
              continuousJointWidthsCm={continuousJointWidthsCm}
              stackedElevationRows={stackedElevationRows}
              allBeamDesigns={allBeamDesigns}
              storyOrder={storyOrder}
              sectionSheetIndex={safeSectionSheetIndex}
              sectionScopeLabel={sectionScopeLabel}
              params={params}
              modelName={modelName}
              layers={layers}
              beamStyle={beamStyle}
              beamViewMode={beamViewMode}
              theme={theme}
              sheetSize={sheetSize}
              drawingScale={drawingScale}
              showGrid={showGrid}
              showLineweight={showLineweight}
              overlayContent={cadOverlay}
              svgRef={svgRef}
            />
          </div>

          {/* Full-Viewport AutoCAD Crosshair Cursor + Pickbox */}
          {cursorScreen && !isPanning && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden z-20">
              <div
                style={{ top: cursorScreen.y, left: 0, right: 0, height: 1 }}
                className={`absolute ${theme === 'cadDark' ? 'bg-white/45' : 'bg-slate-900/45'}`}
              />
              <div
                style={{ left: cursorScreen.x, top: 0, bottom: 0, width: 1 }}
                className={`absolute ${theme === 'cadDark' ? 'bg-white/45' : 'bg-slate-900/45'}`}
              />
              <div
                style={{ left: cursorScreen.x - 5, top: cursorScreen.y - 5, width: 11, height: 11 }}
                className={`absolute border ${theme === 'cadDark' ? 'border-white/80' : 'border-slate-900/80'}`}
              />
            </div>
          )}

          {/* Inline Text Create / Edit Popover */}
          {(pendingTextPt || editingTextEntityId) && (
            <form
              onSubmit={handleConfirmPendingText}
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded bg-[#212830] border border-sky-400 px-3 py-2 shadow-2xl"
            >
              <span className="text-xs font-mono text-sky-300">
                {editingTextEntityId ? 'DDEDIT:' : 'TEXT:'}
              </span>
              <input
                autoFocus
                type="text"
                value={pendingTextVal}
                onChange={(e) => setPendingTextVal(e.target.value)}
                placeholder="輸入文字內容..."
                className="w-64 bg-[#11161c] border border-slate-600 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-sky-400"
              />
              <button
                type="submit"
                className="px-2.5 py-1 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400"
              >
                確定
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingTextPt(null);
                  setEditingTextEntityId(null);
                }}
                className="px-2 py-1 text-xs rounded bg-slate-700 text-slate-200 hover:bg-slate-600"
              >
                取消
              </button>
            </form>
          )}
        </div>

        {/* Right AutoCAD Properties Inspector (PROPERTIES / Ctrl+1) */}
        {showProperties && (
          <aside className="w-64 shrink-0 bg-[#1b2128] border-l border-[#2e3640] flex flex-col overflow-y-auto text-xs">
            <div className="px-3 py-2 bg-[#212830] border-b border-[#2e3640] flex items-center justify-between">
              <span className="font-mono font-semibold text-slate-200 text-[11px]">
                PROPERTIES 性質面板
              </span>
              <span className="text-[10px] font-mono text-cyan-300">
                已選 {selectedIds.length}
              </span>
            </div>

            {selectedIds.length === 0 ? (
              <div className="p-3.5 space-y-2.5 text-[11px] text-slate-400 leading-relaxed">
                <p className="text-slate-300 font-medium">尚未選取任何物件</p>
                <ul className="space-y-1.5 list-disc pl-4">
                  <li>
                    <span className="text-slate-200">點選</span>：直接點擊任一條線、鋼筋、符號或文字（按住 Shift 多選）
                  </li>
                  <li>
                    <span className="text-blue-300">窗選 (藍實線)</span>：由左往右拖曳，完全包覆即選取
                  </li>
                  <li>
                    <span className="text-emerald-300">框選 (綠虛線)</span>：由右往左拖曳，碰到即選取
                  </li>
                  <li>
                    <span className="text-amber-300">雙擊文字</span>：可直接修改任何標註與標題欄文字
                  </li>
                </ul>
              </div>
            ) : (
              <div className="p-3 space-y-4">
                {/* Selection Summary */}
                <div className="rounded bg-[#14181d] border border-[#2e3640] p-2.5 space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-400">選取數量</span>
                    <span className="text-sky-300 font-semibold">{selectedIds.length} 個物件</span>
                  </div>
                  {singleBuiltinEnt && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">圖元類型</span>
                      <span className="text-slate-200">{singleBuiltinEnt.tag.toUpperCase()}</span>
                    </div>
                  )}
                </div>

                {/* Text Content & Font Size Editor (when a single text is selected) */}
                {editableTextValue !== null && singleSelectedId && (
                  <div className="space-y-2">
                    <label className="block text-[11px] font-medium text-slate-300">文字內容</label>
                    <input
                      type="text"
                      value={editableTextValue}
                      onChange={(e) => updateSingleTextProps(singleSelectedId, e.target.value, undefined)}
                      className="w-full bg-[#11161c] border border-slate-600 rounded px-2 py-1.5 text-xs text-white focus:outline-none focus:border-sky-400"
                    />
                    {editableFontSize !== null && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-slate-400">字體大小</span>
                        <input
                          type="number"
                          min={6}
                          max={36}
                          step={0.5}
                          value={editableFontSize}
                          onChange={(e) =>
                            updateSingleTextProps(
                              singleSelectedId,
                              undefined,
                              Math.max(6, Number(e.target.value) || 10)
                            )
                          }
                          className="w-20 bg-[#11161c] border border-slate-600 rounded px-2 py-1 text-xs font-mono text-white text-right"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* AutoCAD Color Swatches */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-300">顏色 (Color)</div>
                  <div className="grid grid-cols-7 gap-1">
                    {AUTOCAD_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() => updateSelectedColor(sw.hex)}
                        title={sw.name}
                        style={{ backgroundColor: sw.hex }}
                        className="h-6 rounded-xs border border-slate-600 hover:scale-110 transition-transform"
                      />
                    ))}
                  </div>
                </div>

                {/* Stroke Width */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-300">線寬 (Lineweight)</div>
                  <div className="grid grid-cols-5 gap-1 font-mono text-[10px]">
                    {[0.5, 0.8, 1.2, 1.8, 2.5].map((sw) => (
                      <button
                        key={sw}
                        type="button"
                        onClick={() => updateSelectedStrokeWidth(sw)}
                        className="py-1 rounded-xs bg-[#232a33] border border-[#3a4450] text-slate-200 hover:border-sky-400"
                      >
                        {sw}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quick Nudge / Move Actions */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-300">位置移動 (MOVE)</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTool('move');
                        setMoveBasePt(null);
                        setCmdLog(`MOVE：請於圖面點選基準點與目標點移動 ${selectedIds.length} 個物件。`);
                      }}
                      className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-sky-500/20 border border-sky-400 text-sky-200 hover:bg-sky-500/30 font-medium"
                    >
                      <Move className="w-3.5 h-3.5" />
                      <span>圖面移動 (M)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteSelected}
                      className="inline-flex items-center justify-center gap-1 py-1.5 rounded bg-red-500/20 border border-red-500/60 text-red-200 hover:bg-red-500/30 font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>刪除 (Del)</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1 pt-1 font-mono text-[10px]">
                    <button
                      type="button"
                      onClick={() => applyMoveDeltaToSelected(-8, 0)}
                      className="py-1 rounded-xs bg-[#232a33] border border-[#3a4450] hover:border-sky-400"
                    >
                      ← 左移
                    </button>
                    <button
                      type="button"
                      onClick={() => applyMoveDeltaToSelected(8, 0)}
                      className="py-1 rounded-xs bg-[#232a33] border border-[#3a4450] hover:border-sky-400"
                    >
                      右移 →
                    </button>
                    <button
                      type="button"
                      onClick={() => applyMoveDeltaToSelected(0, -8)}
                      className="py-1 rounded-xs bg-[#232a33] border border-[#3a4450] hover:border-sky-400"
                    >
                      ↑ 上移
                    </button>
                    <button
                      type="button"
                      onClick={() => applyMoveDeltaToSelected(0, 8)}
                      className="py-1 rounded-xs bg-[#232a33] border border-[#3a4450] hover:border-sky-400"
                    >
                      ↓ 下移
                    </button>
                  </div>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* 4. AutoCAD Command Line */}
      <div className="shrink-0 bg-[#14181d] border-t border-[#2e3640] px-3 py-1.5 font-mono text-[11px]">
        <div className="text-slate-400 truncate mb-0.5">{cmdLog}</div>
        <form onSubmit={handleCommandSubmit} className="flex items-center gap-2">
          <span className="text-cyan-400 font-semibold shrink-0">Command:</span>
          <input
            type="text"
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            placeholder="輸入指令 (S / M / P / Z / ZE / DI / L / T / E / U / OSNAP / SNAP / GRID / ORTHO / LWT / RESET)..."
            className="flex-1 bg-transparent text-slate-100 placeholder:text-slate-600 focus:outline-none"
          />
        </form>
      </div>

      {/* 5. AutoCAD Bottom Status Bar (Fixed single-line height to prevent OSNAP hover layout-shift jitter) */}
      <div className="shrink-0 h-8 flex items-center justify-between flex-nowrap gap-2 px-3 bg-[#1b2128] border-t border-[#2e3640] text-[11px] font-mono overflow-x-auto whitespace-nowrap">
        <div className="flex items-center flex-nowrap gap-2.5 text-slate-300 tabular-nums shrink-0">
          <span className="inline-block w-[205px] shrink-0">
            {cursorSvg
              ? `X: ${svgUnitsToCm(cursorSvg.x).toFixed(1)}  Y: ${svgUnitsToCm(960 - cursorSvg.y).toFixed(1)} cm`
              : 'X: ---  Y: --- cm'}
          </span>
          <span className="text-slate-500 shrink-0">|</span>
          <span className="text-amber-300 font-semibold shrink-0">真實比例 1:{drawingScale}</span>
          <span className="text-cyan-300 shrink-0">圖框 {sheetSize}</span>
          {layers.border && (
            <span
              className={
                canvasBounds.overflowsSheet
                  ? 'px-1.5 py-0.5 rounded-xs bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[10px] shrink-0'
                  : 'px-1.5 py-0.5 rounded-xs bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[10px] shrink-0'
              }
            >
              {canvasBounds.overflowsSheet ? `超出 ${sheetSize} 圖框（未縮放）` : `符合 ${sheetSize} 圖框`}
            </span>
          )}
          <span
            className={`inline-block w-[112px] truncate shrink-0 ${
              activeSnap ? 'text-emerald-400' : 'text-slate-600'
            }`}
          >
            {activeSnap ? `鎖點：${activeSnap.label}` : '鎖點：---'}
          </span>
        </div>

        <div className="flex items-center flex-nowrap gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'cadDark' ? 'printLight' : 'cadDark'))}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[#262f3a] border border-[#3e4a59] text-slate-200 hover:border-cyan-400"
            title="切換模型空間黑底 / 出圖白底"
          >
            {theme === 'cadDark' ? <Moon className="w-3 h-3 text-sky-300" /> : <Sun className="w-3 h-3 text-amber-300" />}
            <span>{theme === 'cadDark' ? 'MODEL' : 'PAPER'}</span>
          </button>

          <button
            type="button"
            onClick={() => setOsnapEnabled((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border ${
              osnapEnabled
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-[#232a33] border-[#343d48] text-slate-400'
            }`}
            title="物件鎖點 OSNAP (F3)"
          >
            <Magnet className="w-3 h-3" />
            <span>OSNAP</span>
          </button>

          <button
            type="button"
            onClick={() => setGridSnapEnabled((v) => !v)}
            className={`px-2 py-0.5 rounded-xs border ${
              gridSnapEnabled
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-[#232a33] border-[#343d48] text-slate-400'
            }`}
            title="格線鎖點 SNAP (F9)"
          >
            SNAP
          </button>

          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border ${
              showGrid
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-[#232a33] border-[#343d48] text-slate-400'
            }`}
            title="切換格線 GRID (F7)"
          >
            <Grid className="w-3 h-3" />
            <span>GRID</span>
          </button>

          <button
            type="button"
            onClick={() => setOrthoMode((o) => !o)}
            className={`px-2 py-0.5 rounded-xs border ${
              orthoMode
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-[#232a33] border-[#343d48] text-slate-400'
            }`}
            title="切換正交鎖定 ORTHO (F8)"
          >
            ORTHO
          </button>

          <button
            type="button"
            onClick={() => setShowLineweight((lw) => !lw)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border ${
              showLineweight
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-[#232a33] border-[#343d48] text-slate-400'
            }`}
            title="切換線寬顯示 LWT"
          >
            <Minus className="w-3 h-3" />
            <span>LWT</span>
          </button>

          <div className="flex items-center rounded-xs bg-[#232a33] border border-[#343d48] overflow-hidden ml-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.2, Number((z / 1.18).toFixed(2))))}
              className="px-1.5 py-0.5 text-slate-300 hover:bg-slate-700"
              title="縮小 (-)"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={resetView}
              className="px-2 py-0.5 text-slate-200 hover:bg-slate-700 border-x border-[#343d48] tabular-nums"
              title="重設縮放 (0)"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(12, Number((z * 1.18).toFixed(2))))}
              className="px-1.5 py-0.5 text-slate-300 hover:bg-slate-700"
              title="放大 (+)"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={resetView}
              className="px-1.5 py-0.5 text-cyan-300 hover:bg-slate-700 border-l border-[#343d48]"
              title="全圖範圍 (ZE)"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
