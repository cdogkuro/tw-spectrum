import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MaterialApplyPayload } from '../../data/engineeringMaterialsCatalog';
import {
  Anchor,
  ArrowLeft,
  BookOpen,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Eye,
  FileDown,
  FileText,
  FolderOpen,
  GitBranch,
  Layers,
  Loader2,
  LogOut,
  Moon,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  Shield,
  SlidersHorizontal,
  Sun,
  Trash2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import type { ContentAdminTab } from '../../components/ContentAdminModal';
import { PWAInstallButton } from '../../components/PWAInstallButton';
import type { VersionInfoContent } from '../../config/version';
import { logUsageEvent } from '../../utils/usageLogger';
import {
  BASE_PLATE_3D_PRESETS,
  BasePlateSvg,
  BoltConnectionSvg,
  MemberLtbChartSvg,
  MemberPmChartSvg,
  RbsConnectionSvg,
  SteelSectionSvg,
  type BasePlate3DCamera,
  type BasePlateViewMode,
  type ConnectionFailurePathView,
} from './components/SteelDiagrams';
import { SteelTheoryGuideView } from './components/SteelTheoryGuideView';
import {
  SteelCalcProcessPanel,
  buildBasePlateCalcSteps,
  buildConnectionCalcSteps,
  buildMemberCalcSteps,
  buildRbsCalcSteps,
} from './components/SteelCalcProcessPanel';
import { SteelReportPreviewModal } from './components/SteelReportPreviewModal';
import { BasePlateFemContourPanel } from './components/BasePlateFemContourPanel';
import {
  TwCompositeTab,
  TwConcentratedForceTab,
  TwConnDetailTab,
  TwLoadCombServiceTab,
} from './components/TwLrfdExtendedTabs';
import {
  ANCHOR_DIAMETERS_MM,
  ANCHOR_ROD_GRADES,
  BOLT_DIAMETERS_MM,
  BOLT_GRADES,
  STEEL_MATERIALS,
  STEEL_SECTIONS,
  WELD_ELECTRODES,
} from './data/steelCatalog';
import {
  KN_PER_TF,
  STEEL_MEMBER_PRESETS,
  analyzeSteelBasePlate,
  analyzeSteelConnection,
  analyzeSteelMember,
  analyzeSteelRbsConnection,
  autoFitPlateToBolts,
  buildBasePlateAnchorPreset,
  buildCustomBoltPreset,
  createDefaultSteelModel,
  formatForce,
  formatMoment,
  formatStress,
  formatUnitMoment,
  generateBasePlateAnchorLayout,
  generateConnectionBoltLayout,
  getSteelDesignCodeLabel,
  getSteelDesignCodeShortLabel,
  kgfCm2ToMpa,
  knToTonf,
  mpaToKgfCm2,
} from './engine/steelDesignEngine';
import { ANCHOR_INSTALL_TYPE_OPTIONS } from './engine/twConcreteCh17AnchorEngine';
import { SteelNumberInput } from './components/SteelNumberInput';
import {
  createSteelRecordId,
  deleteSteelRecord,
  listSteelRecords,
  loadSteelDraft,
  saveSteelDraft,
  saveSteelRecord,
} from './storage/steelStorage';
import type {
  AnchorAdhesiveEnv,
  AnchorInstallType,
  AnchorSupplementaryReinf,
  BasePlateAnchorLayoutMode,
  BasePlateColumnOrientation,
  BasePlateContactType,
  BasePlateShearMode,
  BoltLayoutMode,
  CustomAnchorCoord,
  CustomBoltCoord,
  SavedSteelRecord,
  SteelCheckItem,
  SteelDesignModel,
  SteelSectionCategory,
  SteelSubTab,
} from './types/steel';
import { BasePlateAutoDesignPanel } from './components/BasePlateAutoDesignPanel';
import {
  buildSteelReportPreview,
  exportSteelPdfReport,
  exportSteelWordReport,
  getSteelReportTabLabel,
  type SteelLrfdSpecialSnapshot,
  type SteelReportTargetTab,
} from './utils/steelReportExport';

export interface SteelModuleProps {
  isDark: boolean;
  onToggleDark: () => void;
  onBackHome: () => void;
  initialRecordId?: string | null;
  onConsumeInitialRecord?: () => void;
  pendingMaterialPreset?: MaterialApplyPayload | null;
  onConsumeMaterialPreset?: () => void;
  versionInfo: VersionInfoContent;
  onOpenVersionModal: () => void;
  onOpenAllowlistModal: () => void;
  onOpenContentAdmin: (initialTab: ContentAdminTab) => void;
  onExportManual: () => void;
  exportingManual: boolean;
  showToast: (msg: string) => void;
  onRecordsChanged?: (records: SavedSteelRecord[]) => void;
}

const INPUT_CLS =
  'h-8 w-full rounded-[4px] border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-[#3b82f6] focus:outline-none dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]';

const SELECT_CLS =
  'h-8 w-full rounded-[4px] border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-[#3b82f6] focus:outline-none dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]';

const LABEL_CLS =
  'block text-[11px] font-medium text-slate-600 dark:text-[#8494a7] mb-1';

const CARD_CLS =
  'rounded-[6px] border border-slate-200 bg-white p-4 dark:border-[#212c3d] dark:bg-[#0f141c]';

const CheckTable: React.FC<{ checks: SteelCheckItem[] }> = ({ checks }) => (
  <div className="overflow-x-auto rounded-[6px] border border-slate-200 bg-white dark:border-[#212c3d] dark:bg-[#0f141c]">
    <table className="w-full border-collapse text-left text-xs">
      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
        <tr>
          <th className="px-3.5 py-2.5 font-semibold">規範檢核項目</th>
          <th className="hidden px-3 py-2.5 font-semibold sm:table-cell">規範條文</th>
          <th className="px-3 py-2.5 font-semibold">需求 / 設計強度</th>
          <th className="px-3 py-2.5 text-right font-semibold">D/C 比</th>
          <th className="px-3.5 py-2.5 text-center font-semibold">結果</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-[#212c3d]">
        {checks.map((ck) => {
          const pct = Math.min(Math.max(ck.ratio * 100, 0), 100);
          const barColor = !ck.pass
            ? 'bg-red-500'
            : ck.ratio >= 0.85
              ? 'bg-amber-500'
              : 'bg-emerald-500';
          return (
            <tr
              key={ck.id}
              className="transition-colors hover:bg-slate-50 dark:hover:bg-[#151c27]"
            >
              <td className="px-3.5 py-2.5">
                <div className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
                  {ck.title}
                </div>
                {ck.note && (
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8494a7]">
                    {ck.note}
                  </div>
                )}
              </td>
              <td className="hidden px-3 py-2.5 font-mono text-[11px] text-slate-500 sm:table-cell dark:text-[#8494a7] whitespace-nowrap">
                {ck.codeRef}
              </td>
              <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700 dark:text-[#cbd5e1]">
                <div>{ck.demand}</div>
                <div className="text-slate-500 dark:text-[#8494a7]">{ck.capacity}</div>
              </td>
              <td className="px-3 py-2.5 text-right">
                <div
                  className={`font-mono font-bold tabular-nums ${
                    !ck.pass
                      ? 'text-red-600 dark:text-red-400'
                      : ck.ratio >= 0.85
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {ck.ratio.toFixed(3)}
                </div>
                <div className="mt-1 ml-auto h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-[#151c27]">
                  <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                </div>
              </td>
              <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                {ck.pass ? (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    OK
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-red-600 dark:text-red-400">
                    <XCircle className="h-3.5 w-3.5" />
                    NG
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);

export const SteelModule: React.FC<SteelModuleProps> = ({
  isDark,
  onToggleDark,
  onBackHome,
  initialRecordId,
  onConsumeInitialRecord,
  pendingMaterialPreset,
  onConsumeMaterialPreset,
  versionInfo,
  onOpenVersionModal,
  onOpenAllowlistModal,
  onOpenContentAdmin,
  onExportManual,
  exportingManual,
  showToast,
  onRecordsChanged,
}) => {
  const [model, setModel] = useState<SteelDesignModel>(() => {
    const draft = loadSteelDraft();
    return draft?.model
      ? { ...draft.model, designCode: 'TW_STEEL', designMethod: 'LRFD' }
      : createDefaultSteelModel();
  });

  const [activeTab, setActiveTab] = useState<SteelSubTab>(() => {
    const draft = loadSteelDraft();
    return draft?.model?.subTab ?? 'member';
  });

  const [activeRecordId, setActiveRecordId] = useState<string | null>(() => {
    const draft = loadSteelDraft();
    return draft?.activeRecordId ?? null;
  });

  const [activeRecordName, setActiveRecordName] = useState<string>(() => {
    const draft = loadSteelDraft();
    return draft?.activeRecordName ?? '';
  });

  const [sectionFilter, setSectionFilter] = useState<'ALL' | SteelSectionCategory>('ALL');
  const [savedRecords, setSavedRecords] = useState<SavedSteelRecord[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [exportingWord, setExportingWord] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [reportPreviewOpen, setReportPreviewOpen] = useState(false);
  const [selectedBoltId, setSelectedBoltId] = useState<string | null>(null);
  const [selectedBoltIds, setSelectedBoltIds] = useState<string[]>([]);
  const [boltSnapMm, setBoltSnapMm] = useState<number>(5);
  const [connFailurePathView, setConnFailurePathView] =
    useState<ConnectionFailurePathView>('all');
  const [boltShiftXMm, setBoltShiftXMm] = useState<number>(10);
  const [boltShiftYMm, setBoltShiftYMm] = useState<number>(10);
  const [selectedAnchorId, setSelectedAnchorId] = useState<string | null>(null);
  const [selectedAnchorIds, setSelectedAnchorIds] = useState<string[]>([]);
  const [anchorSnapMm, setAnchorSnapMm] = useState<number>(10);
  const [anchorShiftXMm, setAnchorShiftXMm] = useState<number>(10);
  const [anchorShiftYMm, setAnchorShiftYMm] = useState<number>(10);
  const [bpSectionViewMode, setBpSectionViewMode] = useState<BasePlateViewMode>('3d');
  const [bpCamera3D, setBpCamera3D] = useState<BasePlate3DCamera>({
    yawDeg: BASE_PLATE_3D_PRESETS[0].yawDeg,
    pitchDeg: BASE_PLATE_3D_PRESETS[0].pitchDeg,
  });
  const [showCh17BreakoutDetail, setShowCh17BreakoutDetail] = useState<boolean>(true);

  const handleSelectBolts = (ids: string[]) => {
    const dedup = Array.from(new Set(ids));
    setSelectedBoltIds(dedup);
    setSelectedBoltId(dedup.length > 0 ? dedup[dedup.length - 1] : null);
  };

  const handleSelectAnchors = (ids: string[]) => {
    const dedup = Array.from(new Set(ids));
    setSelectedAnchorIds(dedup);
    setSelectedAnchorId(dedup.length > 0 ? dedup[dedup.length - 1] : null);
  };

  const { user, isAdmin, pendingRequestCount, signOut } = useAuth();

  const handleChangeCustomBolts = (
    bolts: CustomBoltCoord[],
    plateWidthMm: number,
    plateHeightMm: number
  ) => {
    setModel((p) => ({
      ...p,
      connection: {
        ...p.connection,
        layoutMode: 'custom',
        customBolts: bolts,
        customPlateWidthMm: plateWidthMm,
        customPlateHeightMm: plateHeightMm,
      },
    }));
  };

  const handleSwitchBoltMode = (mode: BoltLayoutMode) => {
    setSelectedBoltId(null);
    setModel((p) => {
      if (mode === 'custom') {
        if (p.connection.customBolts && p.connection.customBolts.length > 0) {
          return {
            ...p,
            connection: { ...p.connection, layoutMode: 'custom' },
          };
        }
        const preset = buildCustomBoltPreset('from-current', p.connection);
        return {
          ...p,
          connection: {
            ...p.connection,
            layoutMode: 'custom',
            customBolts: preset.bolts,
            customPlateWidthMm: preset.plateWidthMm,
            customPlateHeightMm: preset.plateHeightMm,
          },
        };
      }
      if (mode === 'staggered') {
        return {
          ...p,
          connection: {
            ...p.connection,
            layoutMode: 'staggered',
            staggerOffsetMm:
              p.connection.staggerOffsetMm ?? Math.round(p.connection.pitchMm / 2),
            staggerTrimOddCols: p.connection.staggerTrimOddCols ?? true,
          },
        };
      }
      return {
        ...p,
        connection: { ...p.connection, layoutMode: 'grid' },
      };
    });
  };

  const handleApplyBoltPreset = (
    preset: 'from-current' | 'staggered' | 'c-shape' | 'l-shape'
  ) => {
    setSelectedBoltId(null);
    setModel((p) => {
      const baseInput =
        preset === 'from-current'
          ? { ...p.connection, layoutMode: 'grid' as const }
          : p.connection;
      const generated = buildCustomBoltPreset(preset, baseInput);
      return {
        ...p,
        connection: {
          ...p.connection,
          layoutMode: 'custom',
          customBolts: generated.bolts,
          customPlateWidthMm: generated.plateWidthMm,
          customPlateHeightMm: generated.plateHeightMm,
        },
      };
    });
  };

  const handleAddBolt = () => {
    const geom = generateConnectionBoltLayout(model.connection);
    const currentBolts: CustomBoltCoord[] = geom.bolts.map((b) => ({
      id: b.id,
      xMm: Math.round(b.plateXMm * 10) / 10,
      yMm: Math.round(b.plateYMm * 10) / 10,
    }));
    let plateW = Math.round(geom.plateWidthMm);
    let plateH = Math.round(geom.plateHeightMm);
    const db = model.connection.boltDiaMm;
    const minPitch = Math.ceil(3.0 * db);
    const minEdge = Math.max(Math.ceil(1.5 * db), 30);
    const edgeH = Math.max(model.connection.edgeDistHorizMm, minEdge);
    const edgeV = Math.max(model.connection.edgeDistVertMm, minEdge);
    const stepX = Math.max(model.connection.gageMm, minPitch);
    const stepY = Math.max(model.connection.pitchMm, minPitch);
    const refBolt =
      currentBolts.find((b) => b.id === selectedBoltId) ??
      currentBolts[currentBolts.length - 1];

    const isClearOfAll = (x: number, y: number) =>
      currentBolts.every((b) => Math.hypot(b.xMm - x, b.yMm - y) >= minPitch - 0.5);

    const candidates: Array<{ x: number; y: number }> = refBolt
      ? [
          { x: refBolt.xMm + stepX, y: refBolt.yMm },
          { x: refBolt.xMm, y: refBolt.yMm - stepY },
          { x: refBolt.xMm, y: refBolt.yMm + stepY },
          { x: refBolt.xMm - stepX, y: refBolt.yMm },
        ]
      : [{ x: Math.round(plateW / 2), y: 0 }];

    // First look for a compliant slot within the current plate bounds
    let chosen = candidates.find(
      (pt) =>
        pt.x >= minEdge &&
        pt.x <= plateW - minEdge &&
        Math.abs(pt.y) <= plateH / 2 - minEdge &&
        isClearOfAll(pt.x, pt.y)
    );

    // If none fit inside the current plate, place to the right of the rightmost column and expand plate width
    if (!chosen) {
      const maxX = currentBolts.length > 0 ? Math.max(...currentBolts.map((b) => b.xMm)) : edgeH;
      const candX = Math.round(maxX + stepX);
      const candY = refBolt ? Math.round(refBolt.yMm) : 0;
      chosen = { x: candX, y: candY };
      plateW = Math.max(plateW, candX + edgeH);
      plateH = Math.max(plateH, Math.ceil((Math.abs(candY) + edgeV) * 2));
    }

    const newId = `b-${Date.now().toString(36)}`;
    handleChangeCustomBolts(
      [...currentBolts, { id: newId, xMm: Math.round(chosen.x), yMm: Math.round(chosen.y) }],
      plateW,
      plateH
    );
    handleSelectBolts([newId]);
  };

  const handleDeleteBolt = (id: string) => {
    const geom = generateConnectionBoltLayout(model.connection);
    if (geom.bolts.length <= 1) return;
    const remaining: CustomBoltCoord[] = geom.bolts
      .filter((b) => b.id !== id)
      .map((b) => ({
        id: b.id,
        xMm: Math.round(b.plateXMm * 10) / 10,
        yMm: Math.round(b.plateYMm * 10) / 10,
      }));
    handleChangeCustomBolts(
      remaining,
      Math.round(geom.plateWidthMm),
      Math.round(geom.plateHeightMm)
    );
    handleSelectBolts(selectedBoltIds.filter((bid) => bid !== id));
  };

  const handleDeleteSelectedBolts = () => {
    const geom = generateConnectionBoltLayout(model.connection);
    const targetSet = new Set(
      selectedBoltIds.length > 0 ? selectedBoltIds : selectedBoltId ? [selectedBoltId] : []
    );
    if (targetSet.size === 0) return;
    const remaining: CustomBoltCoord[] = geom.bolts
      .filter((b) => !targetSet.has(b.id))
      .map((b) => ({
        id: b.id,
        xMm: Math.round(b.plateXMm * 10) / 10,
        yMm: Math.round(b.plateYMm * 10) / 10,
      }));
    if (remaining.length < 1) return;
    handleChangeCustomBolts(
      remaining,
      Math.round(geom.plateWidthMm),
      Math.round(geom.plateHeightMm)
    );
    handleSelectBolts([]);
  };

  const handleTranslateSelectedBolts = (dxMm: number, dyMm: number) => {
    if (!Number.isFinite(dxMm) || !Number.isFinite(dyMm)) return;
    if (Math.abs(dxMm) < 1e-6 && Math.abs(dyMm) < 1e-6) return;
    const geom = generateConnectionBoltLayout(model.connection);
    const targetSet = new Set(
      selectedBoltIds.length > 0 ? selectedBoltIds : selectedBoltId ? [selectedBoltId] : []
    );
    const activeBolts = geom.bolts.filter((b) => targetSet.has(b.id));
    if (activeBolts.length === 0) return;
    const plateW = Math.round(geom.plateWidthMm);
    const plateH = Math.round(geom.plateHeightMm);
    const minXBound = 10;
    const maxXBound = Math.max(plateW - 10, 10);
    const halfH = Math.max(plateH / 2 - 10, 0);
    let minDx = -Infinity;
    let maxDx = Infinity;
    let minDy = -Infinity;
    let maxDy = Infinity;
    for (const b of activeBolts) {
      minDx = Math.max(minDx, minXBound - b.plateXMm);
      maxDx = Math.min(maxDx, maxXBound - b.plateXMm);
      minDy = Math.max(minDy, -halfH - b.plateYMm);
      maxDy = Math.min(maxDy, halfH - b.plateYMm);
    }
    const clampedDx = Math.max(minDx, Math.min(maxDx, dxMm));
    const clampedDy = Math.max(minDy, Math.min(maxDy, dyMm));
    const updated: CustomBoltCoord[] = geom.bolts.map((b) =>
      targetSet.has(b.id)
        ? {
            id: b.id,
            xMm: Math.round((b.plateXMm + clampedDx) * 10) / 10,
            yMm: Math.round((b.plateYMm + clampedDy) * 10) / 10,
          }
        : {
            id: b.id,
            xMm: Math.round(b.plateXMm * 10) / 10,
            yMm: Math.round(b.plateYMm * 10) / 10,
          }
    );
    handleChangeCustomBolts(updated, plateW, plateH);
  };

  const handleAutoFitPlate = () => {
    const geom = generateConnectionBoltLayout(model.connection);
    const currentBolts: CustomBoltCoord[] = geom.bolts.map((b) => ({
      id: b.id,
      xMm: b.plateXMm,
      yMm: b.plateYMm,
    }));
    const fitted = autoFitPlateToBolts(
      currentBolts,
      model.connection.edgeDistHorizMm,
      model.connection.edgeDistVertMm
    );
    handleChangeCustomBolts(fitted.bolts, fitted.plateWidthMm, fitted.plateHeightMm);
  };

  // ================= Base Plate Anchor & Column Orientation Handlers =================
  const handleToggleColumnOrientation = (orient?: BasePlateColumnOrientation) => {
    setModel((p) => {
      const nextOrient: BasePlateColumnOrientation =
        orient ?? ((p.baseplate.columnOrientation ?? 'X') === 'X' ? 'Y' : 'X');
      return {
        ...p,
        baseplate: {
          ...p.baseplate,
          columnOrientation: nextOrient,
        },
      };
    });
  };

  const handleChangeCustomAnchors = (anchors: CustomAnchorCoord[]) => {
    setModel((p) => ({
      ...p,
      baseplate: {
        ...p.baseplate,
        anchorLayoutMode: 'custom',
        customAnchors: anchors,
        anchorTotalCount: anchors.length,
      },
    }));
  };

  const handleSwitchAnchorMode = (mode: BasePlateAnchorLayoutMode) => {
    setSelectedAnchorId(null);
    setModel((p) => {
      const bp = p.baseplate;
      if (mode === 'custom') {
        const existing = bp.customAnchors && bp.customAnchors.length > 0
          ? bp.customAnchors
          : buildBasePlateAnchorPreset('from-current', bp);
        return {
          ...p,
          baseplate: {
            ...bp,
            anchorLayoutMode: 'custom',
            customAnchors: existing,
            anchorTotalCount: existing.length,
          },
        };
      }
      if (mode === 'perimeter') {
        const nx = Math.max(bp.anchorColsX ?? 4, 2);
        const ny = Math.max(bp.anchorRowsY ?? 4, 2);
        return {
          ...p,
          baseplate: {
            ...bp,
            anchorLayoutMode: 'perimeter',
            anchorColsX: nx,
            anchorRowsY: ny,
            anchorEdgeXMm: bp.anchorEdgeXMm ?? bp.anchorEdgeDistMm,
            anchorEdgeYMm: bp.anchorEdgeYMm ?? bp.anchorEdgeDistMm,
            anchorTotalCount: Math.max(2 * nx + 2 * ny - 4, 4),
          },
        };
      }
      const rows = Math.max(bp.anchorRowsY ?? Math.max(Math.floor(bp.anchorTotalCount / 2), 2), 1);
      return {
        ...p,
        baseplate: {
          ...bp,
          anchorLayoutMode: 'two-side',
          anchorRowsY: rows,
          anchorEdgeXMm: bp.anchorEdgeXMm ?? bp.anchorEdgeDistMm,
          anchorEdgeYMm: bp.anchorEdgeYMm ?? bp.anchorEdgeDistMm,
          anchorTotalCount: rows * 2,
        },
      };
    });
  };

  const handleApplyAnchorPreset = (
    preset: 'from-current' | 'two-side' | 'perimeter' | 'four-corner' | 'cross-8'
  ) => {
    setSelectedAnchorId(null);
    setModel((p) => {
      const generated = buildBasePlateAnchorPreset(preset, p.baseplate);
      return {
        ...p,
        baseplate: {
          ...p.baseplate,
          anchorLayoutMode: 'custom',
          customAnchors: generated,
          anchorTotalCount: generated.length,
        },
      };
    });
  };

  const handleAddAnchor = () => {
    const bp = model.baseplate;
    const current = generateBasePlateAnchorLayout(bp);
    const N = Math.max(bp.plateNMm, 100);
    const B = Math.max(bp.plateBMm, 100);
    const edgeX = Math.min(Math.max(bp.anchorEdgeXMm ?? bp.anchorEdgeDistMm, 30), N * 0.42);
    const edgeY = Math.min(Math.max(bp.anchorEdgeYMm ?? bp.anchorEdgeDistMm, 30), B * 0.42);
    const halfX = Math.round(N / 2 - edgeX);
    const halfY = Math.round(B / 2 - edgeY);
    const minClear = Math.max(bp.anchorDiaMm * 2.5, 60);

    const isClear = (x: number, y: number) =>
      current.every((a) => Math.hypot(a.xMm - x, a.yMm - y) >= minClear);

    const candidates: Array<{ x: number; y: number }> = [
      { x: 0, y: halfY },
      { x: 0, y: -halfY },
      { x: -halfX, y: 0 },
      { x: halfX, y: 0 },
      { x: -Math.round(halfX / 2), y: halfY },
      { x: Math.round(halfX / 2), y: halfY },
      { x: -Math.round(halfX / 2), y: -halfY },
      { x: Math.round(halfX / 2), y: -halfY },
      { x: -halfX, y: Math.round(halfY / 2) },
      { x: halfX, y: Math.round(halfY / 2) },
      { x: -halfX, y: -Math.round(halfY / 2) },
      { x: halfX, y: -Math.round(halfY / 2) },
    ];
    const chosen =
      candidates.find((pt) => isClear(pt.x, pt.y)) ?? {
        x: 0,
        y: Math.round((Math.random() - 0.5) * halfY),
      };

    const newId = `a-${Date.now().toString(36)}`;
    handleChangeCustomAnchors([
      ...current.map((a) => ({ ...a })),
      { id: newId, xMm: chosen.x, yMm: chosen.y },
    ]);
    handleSelectAnchors([newId]);
  };

  const handleDeleteAnchor = (id: string) => {
    const current = generateBasePlateAnchorLayout(model.baseplate);
    if (current.length <= 2) return;
    const remaining = current.filter((a) => a.id !== id).map((a) => ({ ...a }));
    handleChangeCustomAnchors(remaining);
    handleSelectAnchors(selectedAnchorIds.filter((aid) => aid !== id));
  };

  const handleDeleteSelectedAnchors = () => {
    const current = generateBasePlateAnchorLayout(model.baseplate);
    const targetSet = new Set(
      selectedAnchorIds.length > 0 ? selectedAnchorIds : selectedAnchorId ? [selectedAnchorId] : []
    );
    if (targetSet.size === 0) return;
    const remaining = current.filter((a) => !targetSet.has(a.id)).map((a) => ({ ...a }));
    if (remaining.length < 2) return;
    handleChangeCustomAnchors(remaining);
    handleSelectAnchors([]);
  };

  const handleTranslateSelectedAnchors = (dxMm: number, dyMm: number) => {
    if (!Number.isFinite(dxMm) || !Number.isFinite(dyMm)) return;
    if (Math.abs(dxMm) < 1e-6 && Math.abs(dyMm) < 1e-6) return;
    const current = generateBasePlateAnchorLayout(model.baseplate).map((a) => ({ ...a }));
    const targetSet = new Set(
      selectedAnchorIds.length > 0 ? selectedAnchorIds : selectedAnchorId ? [selectedAnchorId] : []
    );
    const activeAnchors = current.filter((a) => targetSet.has(a.id));
    if (activeAnchors.length === 0) return;
    const plateN = Math.max(model.baseplate.plateNMm, 1);
    const plateB = Math.max(model.baseplate.plateBMm, 1);
    const minEdgeClamp = Math.min(
      Math.max(model.baseplate.anchorDiaMm, 20),
      Math.min(plateN, plateB) * 0.35
    );
    const maxX = Math.max(plateN / 2 - minEdgeClamp, 0);
    const maxY = Math.max(plateB / 2 - minEdgeClamp, 0);
    let minDx = -Infinity;
    let maxDx = Infinity;
    let minDy = -Infinity;
    let maxDy = Infinity;
    for (const a of activeAnchors) {
      minDx = Math.max(minDx, -maxX - a.xMm);
      maxDx = Math.min(maxDx, maxX - a.xMm);
      minDy = Math.max(minDy, -maxY - a.yMm);
      maxDy = Math.min(maxDy, maxY - a.yMm);
    }
    const clampedDx = Math.max(minDx, Math.min(maxDx, dxMm));
    const clampedDy = Math.max(minDy, Math.min(maxDy, dyMm));
    const updated = current.map((a) =>
      targetSet.has(a.id)
        ? {
            ...a,
            xMm: Math.round((a.xMm + clampedDx) * 10) / 10,
            yMm: Math.round((a.yMm + clampedDy) * 10) / 10,
          }
        : a
    );
    handleChangeCustomAnchors(updated);
  };

  const handleMirrorSelectedAnchor = (axis: 'x' | 'y' | 'quad') => {
    if (!selectedAnchorId) return;
    const current = generateBasePlateAnchorLayout(model.baseplate).map((a) => ({ ...a }));
    const target = current.find((a) => a.id === selectedAnchorId);
    if (!target) return;

    const mirrorPts: Array<{ xMm: number; yMm: number }> =
      axis === 'x'
        ? [{ xMm: target.xMm, yMm: -target.yMm }]
        : axis === 'y'
          ? [{ xMm: -target.xMm, yMm: target.yMm }]
          : [
              { xMm: -target.xMm, yMm: target.yMm },
              { xMm: target.xMm, yMm: -target.yMm },
              { xMm: -target.xMm, yMm: -target.yMm },
            ];

    let added = 0;
    const next = [...current];
    mirrorPts.forEach((pt, idx) => {
      const dup = next.some((a) => Math.hypot(a.xMm - pt.xMm, a.yMm - pt.yMm) < 5);
      if (!dup) {
        next.push({
          id: `a-${Date.now().toString(36)}-${idx}`,
          xMm: Math.round(pt.xMm * 10) / 10,
          yMm: Math.round(pt.yMm * 10) / 10,
        });
        added += 1;
      }
    });
    if (added > 0) {
      handleChangeCustomAnchors(next);
    }
  };

  // Auto-save draft
  useEffect(() => {
    saveSteelDraft({
      model,
      activeRecordId,
      activeRecordName,
      updatedAt: Date.now(),
    });
  }, [model, activeRecordId, activeRecordName]);

  // Load saved records & handle deep-link from Portal Home
  useEffect(() => {
    let cancelled = false;
    listSteelRecords()
      .then((list) => {
        if (cancelled) return;
        setSavedRecords(list);
        onRecordsChanged?.(list);
        if (initialRecordId) {
          const target = list.find((r) => r.id === initialRecordId);
          if (target) {
            setModel({ ...target.model, designCode: 'TW_STEEL', designMethod: 'LRFD' });
            setActiveRecordId(target.id);
            setActiveRecordName(target.name);
            setActiveTab(target.model.subTab);
            showToast(`已載入鋼構造設計專案「${target.name}」`);
          }
          onConsumeInitialRecord?.();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialRecordId, onConsumeInitialRecord, onRecordsChanged, showToast]);

  // Apply material / section / concrete preset chosen from the global MaterialLookupModal
  useEffect(() => {
    if (!pendingMaterialPreset) return;
    if (pendingMaterialPreset.kind === 'steel-grade' && pendingMaterialPreset.steelMaterialId) {
      setModel((prev) => ({
        ...prev,
        subTab: 'member',
        member: {
          ...prev.member,
          materialId: pendingMaterialPreset.steelMaterialId!,
        },
      }));
      setActiveTab('member');
      showToast(`已帶入結構鋼材：${pendingMaterialPreset.label}`);
    } else if (pendingMaterialPreset.kind === 'steel-section' && pendingMaterialPreset.steelSectionId) {
      setModel((prev) => ({
        ...prev,
        subTab: 'member',
        member: {
          ...prev.member,
          sectionId: pendingMaterialPreset.steelSectionId!,
          useCustomSection: false,
        },
      }));
      setActiveTab('member');
      showToast(`已帶入型鋼斷面：${pendingMaterialPreset.label}`);
    } else if (pendingMaterialPreset.kind === 'concrete' && pendingMaterialPreset.fcMpa !== undefined) {
      setModel((prev) => ({
        ...prev,
        subTab: 'baseplate',
        baseplate: {
          ...prev.baseplate,
          concreteFcMpa: pendingMaterialPreset.fcMpa!,
        },
      }));
      setActiveTab('baseplate');
      showToast(`已帶入柱底板混凝土強度：${pendingMaterialPreset.label}`);
    }
    onConsumeMaterialPreset?.();
  }, [pendingMaterialPreset, onConsumeMaterialPreset, showToast]);

  // Live computations for all 4 design sub-engines
  const memberRes = useMemo(
    () => analyzeSteelMember(model.member, model.designMethod, model.unitSystem),
    [model.member, model.designMethod, model.unitSystem]
  );

  const rbsRes = useMemo(
    () => analyzeSteelRbsConnection(model.rbs, model.unitSystem),
    [model.rbs, model.unitSystem]
  );

  const connRes = useMemo(
    () => analyzeSteelConnection(model.connection, model.designMethod, model.unitSystem),
    [model.connection, model.designMethod, model.unitSystem]
  );

  const bpRes = useMemo(
    () => analyzeSteelBasePlate(model.baseplate, model.designMethod, model.unitSystem),
    [model.baseplate, model.designMethod, model.unitSystem]
  );

  const filteredSections = useMemo(
    () =>
      sectionFilter === 'ALL'
        ? STEEL_SECTIONS
        : STEEL_SECTIONS.filter((s) => s.category === sectionFilter),
    [sectionFilter]
  );

  const hBeamSections = useMemo(
    () => STEEL_SECTIONS.filter((s) => s.category === 'RH' || s.category === 'BH'),
    []
  );

  const handleSelectTab = (tab: SteelSubTab) => {
    setActiveTab(tab);
    if (tab === 'member' || tab === 'rbs' || tab === 'connection' || tab === 'baseplate') {
      setModel((prev) => ({ ...prev, subTab: tab }));
    }
  };

  const handleReset = () => {
    const def = createDefaultSteelModel();
    setModel(def);
    setActiveRecordId(null);
    setActiveRecordName('');
    setActiveTab('member');
    showToast('已重設為預設台灣鋼構範例參數');
  };

  const handleAutoRbsGeometry = () => {
    const beam = rbsRes.beamSection;
    const a = Math.round((0.6 * beam.bfMm) / 5) * 5;
    const b = Math.round((0.75 * beam.dMm) / 10) * 10;
    const c = Math.round((0.2 * beam.bfMm) / 5) * 5;
    setModel((prev) => ({
      ...prev,
      rbs: { ...prev.rbs, rbsAMm: a, rbsBMm: b, rbsCMm: c },
    }));
    showToast(`已依台灣規範 §13.4.5 自動建議削骨尺寸：a=${a}, b=${b}, c=${c} mm`);
  };

  const lrfdSpecialSnapshotRef = useRef<SteelLrfdSpecialSnapshot>({});
  const handleCompositeSnapshot = useCallback(
    (data: NonNullable<SteelLrfdSpecialSnapshot['composite']>) => {
      lrfdSpecialSnapshotRef.current.composite = data;
    },
    []
  );
  const handleConcentratedSnapshot = useCallback(
    (data: NonNullable<SteelLrfdSpecialSnapshot['concentrated']>) => {
      lrfdSpecialSnapshotRef.current.concentrated = data;
    },
    []
  );
  const handleLoadCombSnapshot = useCallback(
    (data: NonNullable<SteelLrfdSpecialSnapshot['loadcomb']>) => {
      lrfdSpecialSnapshotRef.current.loadcomb = data;
    },
    []
  );
  const handleConnDetailSnapshot = useCallback(
    (data: NonNullable<SteelLrfdSpecialSnapshot['conndetail']>) => {
      lrfdSpecialSnapshotRef.current.conndetail = data;
    },
    []
  );

  const exportTargetTab: SteelReportTargetTab =
    activeTab === 'theory' || activeTab === 'saved' ? model.subTab : activeTab;
  const exportTabLabel = getSteelReportTabLabel(exportTargetTab);

  const reportViewOptions = useMemo(
    () => ({
      baseplate: {
        sectionViewMode: bpSectionViewMode,
        camera3D: bpCamera3D,
      },
    }),
    [bpSectionViewMode, bpCamera3D]
  );

  const reportPreviewDoc = useMemo(() => {
    if (!reportPreviewOpen) return null;
    return buildSteelReportPreview(
      model,
      memberRes,
      rbsRes,
      connRes,
      bpRes,
      activeRecordName || model.title,
      exportTargetTab,
      lrfdSpecialSnapshotRef.current,
      reportViewOptions
    );
  }, [
    reportPreviewOpen,
    model,
    memberRes,
    rbsRes,
    connRes,
    bpRes,
    activeRecordName,
    exportTargetTab,
    reportViewOptions,
  ]);

  const handleExportWord = async () => {
    try {
      setExportingWord(true);
      await exportSteelWordReport(
        model,
        memberRes,
        rbsRes,
        connRes,
        bpRes,
        activeRecordName || model.title,
        exportTargetTab,
        lrfdSpecialSnapshotRef.current,
        reportViewOptions
      );
      void logUsageEvent({
        action: 'export_word',
        moduleId: 'steel',
        detail: `匯出鋼構造「${exportTabLabel}」計算書 Word（${activeRecordName || model.title}）`,
      });
      showToast(`已匯出「${exportTabLabel}」設計計算書 Word (.docx)`);
    } catch {
      showToast('Word 計算書匯出失敗，請重試');
    } finally {
      setExportingWord(false);
    }
  };

  const handleExportPdf = async () => {
    try {
      setExportingPdf(true);
      await exportSteelPdfReport(
        model,
        memberRes,
        rbsRes,
        connRes,
        bpRes,
        activeRecordName || model.title,
        exportTargetTab,
        lrfdSpecialSnapshotRef.current,
        reportViewOptions
      );
      void logUsageEvent({
        action: 'export_pdf',
        moduleId: 'steel',
        detail: `匯出鋼構造「${exportTabLabel}」計算書 PDF（${activeRecordName || model.title}）`,
      });
      showToast(`已匯出「${exportTabLabel}」設計計算書 PDF (.pdf，含 400 DPI 工程圖)`);
    } catch {
      showToast('PDF 計算書匯出失敗，請重試');
    } finally {
      setExportingPdf(false);
    }
  };

  const openSaveModal = () => {
    setDraftName(activeRecordName || `${memberRes.section.name} 鋼構檢核`);
    setDraftNotes('');
    setSaveModalOpen(true);
  };

  const handleConfirmSave = async (asNew: boolean) => {
    const cleanName = draftName.trim() || '未命名鋼構設計專案';
    const existing = !asNew && activeRecordId ? savedRecords.find((r) => r.id === activeRecordId) : null;
    const id = existing ? existing.id : createSteelRecordId();
    const activeSub = model.subTab;

    const sectionLabel =
      activeSub === 'member'
        ? `${memberRes.section.name} (${memberRes.material.id})`
        : activeSub === 'rbs'
          ? `梁 ${rbsRes.beamSection.name} / 柱 ${rbsRes.colSection.name}`
          : activeSub === 'connection'
            ? `${connRes.totalBolts}-M${model.connection.boltDiaMm} ${connRes.boltGrade.id}`
            : `${bpRes.colSection.name} · ${model.baseplate.plateNMm}×${model.baseplate.plateBMm}`;

    const metricLabel =
      activeSub === 'member'
        ? `PMM ${memberRes.pmmRatio.toFixed(3)}`
        : activeSub === 'rbs'
          ? `SCWB ${rbsRes.scwbRatio.toFixed(2)}`
          : activeSub === 'connection'
            ? `D/C ${connRes.governingRatio.toFixed(3)}`
            : `tp ${bpRes.tpReqMm.toFixed(1)}/${model.baseplate.plateThicknessMm}mm`;

    const pass =
      activeSub === 'member'
        ? memberRes.overallPass
        : activeSub === 'rbs'
          ? rbsRes.overallPass
          : activeSub === 'connection'
            ? connRes.overallPass
            : bpRes.overallPass;

    const rec: SavedSteelRecord = {
      id,
      name: cleanName,
      notes: draftNotes.trim() || undefined,
      updatedAt: Date.now(),
      model: { ...model, title: cleanName },
      summary: {
        subTab: activeSub,
        designMethod: model.designMethod,
        sectionLabel,
        metricLabel,
        pass,
      },
    };
    await saveSteelRecord(rec);
    const updated = await listSteelRecords();
    setSavedRecords(updated);
    onRecordsChanged?.(updated);
    setActiveRecordId(id);
    setActiveRecordName(cleanName);
    setSaveModalOpen(false);
    void logUsageEvent({
      action: 'save_record',
      moduleId: 'steel',
      detail: `儲存鋼構專案「${cleanName}」`,
    });
    showToast(`已儲存專案「${cleanName}」`);
  };

  const handleLoadRecord = (rec: SavedSteelRecord) => {
    setModel({ ...rec.model, designCode: 'TW_STEEL', designMethod: 'LRFD' });
    setActiveRecordId(rec.id);
    setActiveRecordName(rec.name);
    setActiveTab(rec.model.subTab);
    showToast(`已載入專案「${rec.name}」`);
  };

  const handleDeleteRecord = async (id: string) => {
    await deleteSteelRecord(id);
    const updated = await listSteelRecords();
    setSavedRecords(updated);
    onRecordsChanged?.(updated);
    if (activeRecordId === id) {
      setActiveRecordId(null);
      setActiveRecordName('');
    }
    showToast('已刪除專案紀錄');
  };

  const numChange = (val: string, fallback = 0) => {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  };

  const forceUnit = 'tonf';
  const momentUnit = 'tonf·m';
  const toDispForce = (kn: number) => Number((kn / KN_PER_TF).toFixed(2));
  const fromDispForce = (val: string, fallbackKN = 0) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallbackKN;
    return Number((n * KN_PER_TF).toFixed(4));
  };
  const toDispStress = (mpa: number) => Number(mpaToKgfCm2(mpa).toFixed(0));
  const fromDispStress = (val: string, fallbackKgfCm2 = 280) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return Number(kgfCm2ToMpa(fallbackKgfCm2).toFixed(4));
    return Number(kgfCm2ToMpa(n).toFixed(4));
  };

  const isLrfdSpecialTab =
    activeTab === 'composite' ||
    activeTab === 'concentrated' ||
    activeTab === 'loadcomb' ||
    activeTab === 'conndetail';

  const navTabs: Array<{ id: SteelSubTab; label: string; shortLabel: string }> = [
    { id: 'member', label: '構件設計', shortLabel: '構件' },
    { id: 'rbs', label: '梁柱剛接', shortLabel: 'RBS' },
    { id: 'connection', label: '螺栓焊道', shortLabel: '螺栓' },
    { id: 'baseplate', label: '柱底板及錨栓', shortLabel: '底板錨栓' },
    { id: 'composite', label: 'LRFD 專項', shortLabel: 'LRFD 專項' },
    { id: 'theory', label: '規範理論', shortLabel: '理論' },
    { id: 'saved', label: `專案 (${savedRecords.length})`, shortLabel: '專案' },
  ];

  const lrfdSpecialSubTabs: Array<{ id: SteelSubTab; label: string; badge: string }> = [
    { id: 'composite', label: '合成構材（合成梁 / CFT / SRC）', badge: 'Ch.9' },
    { id: 'concentrated', label: '集中力腹板與翼板檢核', badge: '§11.2' },
    { id: 'loadcomb', label: 'LRFD 載重組合與使用性', badge: 'Ch.2/11' },
    { id: 'conndetail', label: '接合細部（撬力／樞接）', badge: '§5.4/Ch.10' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#090c10] dark:text-[#f1f5f9]">
      {/* Top Technical Header (48px Variation 2 CAD Workstation) */}
      <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 sm:px-4 dark:border-[#212c3d] dark:bg-[#0f141c]">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-slate-200 bg-slate-50 px-2.5 font-mono text-[11px] font-medium text-slate-600 transition-colors hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7] dark:hover:border-[#3b82f6] dark:hover:text-[#f1f5f9] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">主頁</span>
          </button>

          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[4px] bg-[#2563eb] text-white">
              <Wrench className="h-3.5 w-3.5" />
            </div>
            <span className="truncate text-[13px] font-bold tracking-tight text-slate-950 dark:text-[#f1f5f9] whitespace-nowrap">
              07 · 鋼構造構件與抗彎接頭檢核
            </span>
            <button
              type="button"
              onClick={onOpenVersionModal}
              className="hidden rounded-[3px] bg-blue-50 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-blue-700 sm:inline dark:bg-[#38bdf8]/10 dark:text-[#38bdf8] whitespace-nowrap shrink-0"
            >
              {versionInfo.currentVersion}
            </button>
          </div>
        </div>

        {/* Center Navigation Tabs (Desktop) */}
        <nav className="hidden h-full items-center lg:flex">
          {navTabs.map((t) => {
            const active = t.id === 'composite' ? isLrfdSpecialTab : activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectTab(t.id)}
                className={`flex h-full items-center border-b-2 px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#38bdf8] bg-gradient-to-b from-transparent to-[#38bdf8]/10 text-blue-700 dark:text-[#f1f5f9]'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </nav>

        {/* Right Compact CAD Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={openSaveModal}
            className="inline-flex h-7 items-center gap-1.5 rounded-[4px] bg-[#2563eb] px-2.5 font-mono text-[11px] font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">儲存專案</span>
          </button>

          <button
            type="button"
            onClick={onToggleDark}
            aria-label={isDark ? '切換淺色模式' : '切換深色模式'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-400 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9]"
          >
            {isDark ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <PWAInstallButton compact />

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAllowlistModal}
              title="白名單與後台管理"
              className="hidden h-7 items-center gap-1 rounded-[4px] border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] font-semibold text-slate-700 hover:border-blue-400 xl:inline-flex dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#38bdf8] whitespace-nowrap"
            >
              <Shield className="h-3.5 w-3.5" />
              {pendingRequestCount > 0 && <span>({pendingRequestCount})</span>}
            </button>
          )}

          {user?.email && (
            <button
              type="button"
              onClick={() => void signOut()}
              title={`登出 (${user.email})`}
              className="hidden h-7 items-center gap-1 rounded-[4px] border border-red-200 bg-red-50 px-2 font-mono text-[11px] font-semibold text-red-700 hover:bg-red-100 md:inline-flex dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300 whitespace-nowrap"
            >
              <LogOut className="h-3 w-3" />
            </button>
          )}
        </div>
      </header>

      {/* Secondary Engineering Toolbar Strip (Design Method, Units, Exports, Admin/Manual) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-3 py-1.5 text-[11px] sm:px-4 dark:border-[#212c3d] dark:bg-[#0b0f15]">
        <div className="flex flex-wrap items-center gap-2 font-mono">
          {/* Design Code Badge (Taiwan Steel Code) */}
          <span className="inline-flex items-center rounded-[4px] bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">
            台灣規範
          </span>

          {/* LRFD Design Method Badge */}
          <span className="inline-flex items-center rounded-[4px] bg-[#2563eb] px-2.5 py-1 text-[11px] font-bold text-white">
            LRFD
          </span>

          {/* Unified Metric Unit System Badge */}
          <div className="inline-flex items-center rounded-[4px] border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#cbd5e1]">
            公制 (tonf · kgf/cm² · mm · cm · m)
          </div>

          <span className="hidden text-slate-500 md:inline dark:text-[#8494a7]">
            規範：{getSteelDesignCodeLabel()}
          </span>
          {activeRecordName && (
            <span className="hidden text-blue-700 xl:inline dark:text-[#38bdf8]">
              · 專案：{activeRecordName}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            title={`預覽目前分頁「${exportTabLabel}」完整設計計算書`}
            onClick={() => setReportPreviewOpen(true)}
            className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-blue-300 bg-blue-50 px-2.5 font-mono text-[11px] font-semibold text-blue-700 transition-colors hover:border-blue-500 hover:bg-blue-100 dark:border-sky-500/45 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:border-sky-400 dark:hover:bg-sky-900/60 whitespace-nowrap"
          >
            <Eye className="h-3 w-3" />
            預覽計算書
          </button>
          <button
            type="button"
            disabled={exportingWord}
            title={`匯出目前分頁「${exportTabLabel}」Word 計算書`}
            onClick={() => void handleExportWord()}
            className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2.5 font-mono text-[11px] font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] whitespace-nowrap"
          >
            {exportingWord ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileText className="h-3 w-3" />}
            Word 計算書
          </button>
          <button
            type="button"
            disabled={exportingPdf}
            title={`匯出目前分頁「${exportTabLabel}」PDF 計算書`}
            onClick={() => void handleExportPdf()}
            className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2.5 font-mono text-[11px] font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:opacity-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9] dark:hover:border-[#3b82f6] dark:hover:text-[#38bdf8] whitespace-nowrap"
          >
            {exportingPdf ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileDown className="h-3 w-3" />}
            PDF 計算書
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2 font-mono text-[11px] font-medium text-slate-600 hover:border-amber-400 hover:text-amber-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7] dark:hover:text-[#f1f5f9] whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden sm:inline">重設</span>
          </button>
          <button
            type="button"
            disabled={exportingManual}
            onClick={onExportManual}
            className="hidden h-7 items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2 font-mono text-[11px] font-medium text-slate-600 hover:border-blue-400 sm:inline-flex dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7] dark:hover:text-[#f1f5f9] whitespace-nowrap"
          >
            <BookOpen className="h-3 w-3" />
            說明書
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onOpenContentAdmin('modules')}
              className="hidden h-7 items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2 font-mono text-[11px] font-medium text-slate-600 hover:border-blue-400 xl:inline-flex dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7] dark:hover:text-[#38bdf8] whitespace-nowrap"
            >
              <Layers className="h-3 w-3" />
              後台
            </button>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <main className="flex-1 pb-20 lg:pb-8">
        {/* ================= TAB 1: MEMBER PMM & LTB ================= */}
        {activeTab === 'member' && (
          <div className="mx-auto grid max-w-[1520px] grid-cols-1 gap-4 p-4 lg:grid-cols-[360px_1fr]">
            {/* Left Parameter Dock */}
            <aside className="space-y-4">
              {/* Quick Presets */}
              <div className={CARD_CLS}>
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                    台灣常用斷面範例
                  </span>
                  <span className="font-mono text-[10.5px] text-slate-500 dark:text-[#8494a7]">
                    一鍵帶入
                  </span>
                </div>
                <div className="space-y-1.5">
                  {STEEL_MEMBER_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setModel((prev) => ({ ...prev, member: { ...p.input } }))}
                      className="w-full rounded-[4px] border border-slate-200 bg-slate-50 px-2.5 py-2 text-left transition-colors hover:border-[#3b82f6] dark:border-[#212c3d] dark:bg-[#151c27] dark:hover:border-[#3b82f6]"
                    >
                      <div className="font-mono text-xs font-semibold text-slate-900 dark:text-[#f1f5f9]">
                        {p.label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8494a7]">
                        {p.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Section & Material Selector */}
              <div className={CARD_CLS}>
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                    斷面庫與鋼材規格
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-[#8494a7]">
                    <input
                      type="checkbox"
                      checked={model.member.useCustomSection}
                      onChange={(e) =>
                        setModel((prev) => ({
                          ...prev,
                          member: { ...prev.member, useCustomSection: e.target.checked },
                        }))
                      }
                      className="accent-[#2563eb]"
                    />
                    自訂尺寸
                  </label>
                </div>

                {!model.member.useCustomSection ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-4 gap-1 rounded-[4px] bg-slate-100 p-0.5 dark:bg-[#0a0d13]">
                      {(['ALL', 'RH', 'BH', 'BOX'] as const).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setSectionFilter(cat)}
                          className={`rounded-[3px] py-1 font-mono text-[11px] font-semibold transition-colors ${
                            sectionFilter === cat
                              ? 'bg-[#2563eb] text-white'
                              : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                          }`}
                        >
                          {cat === 'ALL' ? '全部' : cat}
                        </button>
                      ))}
                    </div>

                    <div>
                      <label className={LABEL_CLS}>台灣常用斷面（RH / BH / BOX）</label>
                      <select
                        value={model.member.sectionId}
                        onChange={(e) =>
                          setModel((prev) => ({
                            ...prev,
                            member: { ...prev.member, sectionId: e.target.value },
                          }))
                        }
                        className={SELECT_CLS}
                      >
                        {filteredSections.map((sec) => (
                          <option key={sec.id} value={sec.id}>
                            {sec.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div>
                      <label className={LABEL_CLS}>斷面型式</label>
                      <select
                        value={model.member.customCategory}
                        onChange={(e) =>
                          setModel((prev) => ({
                            ...prev,
                            member: {
                              ...prev.member,
                              customCategory: e.target.value as SteelSectionCategory,
                            },
                          }))
                        }
                        className={SELECT_CLS}
                      >
                        <option value="RH">RH 熱軋 H 型鋼</option>
                        <option value="BH">BH 焊接組合 H 型鋼</option>
                        <option value="BOX">BOX 焊接箱型柱</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={LABEL_CLS}>高度 H / d (mm)</label>
                        <SteelNumberInput
                          value={model.member.customD}
                          onChange={(e) =>
                            setModel((p) => ({
                              ...p,
                              member: { ...p.member, customD: numChange(e.target.value, 500) },
                            }))
                          }
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>寬度 B / bf (mm)</label>
                        <SteelNumberInput
                          value={model.member.customBf}
                          onChange={(e) =>
                            setModel((p) => ({
                              ...p,
                              member: { ...p.member, customBf: numChange(e.target.value, 250) },
                            }))
                          }
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>
                          {model.member.customCategory === 'BOX' ? '箱板厚 t (mm)' : '腹板厚 tw (mm)'}
                        </label>
                        <SteelNumberInput
                          value={model.member.customTw}
                          onChange={(e) =>
                            setModel((p) => ({
                              ...p,
                              member: { ...p.member, customTw: numChange(e.target.value, 12) },
                            }))
                          }
                          className={INPUT_CLS}
                        />
                      </div>
                      {model.member.customCategory !== 'BOX' && (
                        <div>
                          <label className={LABEL_CLS}>翼板厚 tf (mm)</label>
                          <SteelNumberInput
                            value={model.member.customTf}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                member: { ...p.member, customTf: numChange(e.target.value, 20) },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-3 grid grid-cols-1 gap-2.5">
                  <div>
                    <label className={LABEL_CLS}>結構鋼材等級</label>
                    <select
                      value={model.member.materialId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, materialId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {STEEL_MATERIALS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} (Fy={formatStress(m.fyMpa, 0)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className={LABEL_CLS}>耐震寬厚比等級 (台灣規範 表 13.1)</label>
                    <select
                      value={model.member.seismicDuctility}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: {
                            ...p.member,
                            seismicDuctility: e.target.value as 'none' | 'md' | 'hd',
                          },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      <option value="none">一般結構（僅檢核台灣規範 表 4.5-1）</option>
                      <option value="md">中韌性構件 (λmd · IMF)</option>
                      <option value="hd">高韌性構件 (λhd · SMF 特殊抗彎構架)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Design Forces & Unbraced Lengths */}
              <div className={CARD_CLS}>
                <div className="mb-3 text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                  設計內力（{model.designMethod} · 輸入單位 {forceUnit} / {momentUnit}）
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={LABEL_CLS}>軸力 Pu ({forceUnit}, 壓正拉負)</label>
                    <SteelNumberInput
                      step={model.unitSystem === 'tf-m' ? '1' : '10'}
                      value={toDispForce(model.member.puKN)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, puKN: fromDispForce(e.target.value) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>強軸彎矩 Mux ({momentUnit})</label>
                    <SteelNumberInput
                      step={model.unitSystem === 'tf-m' ? '1' : '10'}
                      value={toDispForce(model.member.muxKNm)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, muxKNm: fromDispForce(e.target.value) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>弱軸彎矩 Muy ({momentUnit})</label>
                    <SteelNumberInput
                      step={model.unitSystem === 'tf-m' ? '1' : '10'}
                      value={toDispForce(model.member.muyKNm)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, muyKNm: fromDispForce(e.target.value) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>強軸剪力 Vux ({forceUnit})</label>
                    <SteelNumberInput
                      step={model.unitSystem === 'tf-m' ? '1' : '10'}
                      value={toDispForce(model.member.vuxKN)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, vuxKN: fromDispForce(e.target.value) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div className="mt-4 mb-2.5 border-t border-slate-100 pt-3 text-xs font-bold text-slate-900 dark:border-[#212c3d] dark:text-[#f1f5f9]">
                  有效挫屈長度與 LTB 參數
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={LABEL_CLS}>強軸長度 Lx (m)</label>
                    <SteelNumberInput
                      step="0.1"
                      value={model.member.lxM}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, lxM: numChange(e.target.value, 4) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>有效長度係數 Kx</label>
                    <SteelNumberInput
                      step="0.05"
                      value={model.member.kx}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, kx: numChange(e.target.value, 1) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>弱軸長度 Ly (m)</label>
                    <SteelNumberInput
                      step="0.1"
                      value={model.member.lyM}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, lyM: numChange(e.target.value, 4) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>有效長度係數 Ky</label>
                    <SteelNumberInput
                      step="0.05"
                      value={model.member.ky}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, ky: numChange(e.target.value, 1) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>LTB 無側撐長 Lb (m)</label>
                    <SteelNumberInput
                      step="0.1"
                      value={model.member.lbM}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, lbM: numChange(e.target.value, 4) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>彎矩梯度係數 Cb</label>
                    <SteelNumberInput
                      step="0.05"
                      min="1"
                      max="3"
                      value={model.member.cb}
                      disabled={Boolean(model.member.autoCbFromM1M2)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          member: { ...p.member, cb: numChange(e.target.value, 1) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                {/* 台灣 LRFD 第 4～8 章進階參數 */}
                <div className="mt-4 space-y-3 border-t border-slate-100 pt-3 dark:border-[#212c3d]">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        台灣 LRFD 進階參數（第 4～8 章）
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className={LABEL_CLS}>
                            設計扭矩 Tu ({momentUnit})
                          </label>
                          <SteelNumberInput
                            step={model.unitSystem === 'tf-m' ? '0.5' : '5'}
                            min="0"
                            value={toDispForce(model.member.tuKNm ?? 0)}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                member: { ...p.member, tuKNm: Math.max(0, fromDispForce(e.target.value, 0)) },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLS}>加勁板淨距 a (m, 0=無)</label>
                          <SteelNumberInput
                            step="0.1"
                            min="0"
                            value={model.member.stiffenerSpacingM ?? 0}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                member: {
                                  ...p.member,
                                  stiffenerSpacingM: Math.max(0, numChange(e.target.value, 0)),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLS}>端彎矩比 M1/M2 (-1~1)</label>
                          <SteelNumberInput
                            step="0.1"
                            min="-1"
                            max="1"
                            value={model.member.momentRatioM1M2 ?? 0}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                member: {
                                  ...p.member,
                                  momentRatioM1M2: Math.min(1, Math.max(-1, numChange(e.target.value, 0))),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                        <div className="flex items-end pb-1.5">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700 dark:text-[#cbd5e1]">
                            <input
                              type="checkbox"
                              checked={Boolean(model.member.autoCbFromM1M2)}
                              onChange={(e) =>
                                setModel((p) => ({
                                  ...p,
                                  member: { ...p.member, autoCbFromM1M2: e.target.checked },
                                }))
                              }
                              className="rounded border-slate-300"
                            />
                            依 M1/M2 自動算 Cb (§7.2.2)
                          </label>
                        </div>
                      </div>

                      <div className="space-y-2 rounded-[4px] border border-slate-100 bg-slate-50/70 p-2.5 dark:border-[#212c3d] dark:bg-[#0a0d13]">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-[#cbd5e1]">
                          <input
                            type="checkbox"
                            checked={Boolean(model.member.enableSecondOrder)}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                member: { ...p.member, enableSecondOrder: e.target.checked },
                              }))
                            }
                            className="rounded border-slate-300"
                          />
                          啟用二階效應彎矩放大 B1* / B2 (§8.2)
                        </label>
                        {model.member.enableSecondOrder && (
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <div>
                              <label className={LABEL_CLS}>側移放大係數 B2</label>
                              <SteelNumberInput
                                step="0.05"
                                min="1"
                                value={model.member.b2Factor ?? 1.0}
                                onChange={(e) =>
                                  setModel((p) => ({
                                    ...p,
                                    member: {
                                      ...p.member,
                                      b2Factor: Math.max(1, numChange(e.target.value, 1)),
                                    },
                                  }))
                                }
                                className={INPUT_CLS}
                              />
                            </div>
                            <div>
                              <label className={LABEL_CLS}>跨間橫向載重 (§8.2)</label>
                              <select
                                value={model.member.transverseLoadCase ?? 'none'}
                                onChange={(e) =>
                                  setModel((p) => ({
                                    ...p,
                                    member: {
                                      ...p.member,
                                      transverseLoadCase: e.target.value as
                                        | 'none'
                                        | 'restrained'
                                        | 'unrestrained',
                                    },
                                  }))
                                }
                                className={INPUT_CLS}
                              >
                                <option value="none">無（式 8.2-3 B1*）</option>
                                <option value="restrained">有（兩端束制 0.85）</option>
                                <option value="unrestrained">有（兩端無束制 1.0）</option>
                              </select>
                            </div>
                          </div>
                        )}
                      </div>

                      {model.member.puKN < 0 && (
                        <div className="grid grid-cols-2 gap-2.5 rounded-[4px] border border-amber-200/70 bg-amber-50/50 p-2.5 dark:border-amber-500/25 dark:bg-amber-950/15">
                          <div>
                            <label className={LABEL_CLS}>淨面積比 An/Ag (§4.2)</label>
                            <SteelNumberInput
                              step="0.05"
                              min="0.5"
                              max="1"
                              value={model.member.netAreaRatio ?? 1.0}
                              onChange={(e) =>
                                setModel((p) => ({
                                  ...p,
                                  member: {
                                    ...p.member,
                                    netAreaRatio: Math.min(1, Math.max(0.5, numChange(e.target.value, 1))),
                                  },
                                }))
                              }
                              className={INPUT_CLS}
                            />
                          </div>
                          <div>
                            <label className={LABEL_CLS}>剪力遲滯係數 U (§4.3)</label>
                            <SteelNumberInput
                              step="0.05"
                              min="0.5"
                              max="1"
                              value={model.member.shearLagU ?? 1.0}
                              onChange={(e) =>
                                setModel((p) => ({
                                  ...p,
                                  member: {
                                    ...p.member,
                                    shearLagU: Math.min(1, Math.max(0.5, numChange(e.target.value, 1))),
                                  },
                                }))
                              }
                              className={INPUT_CLS}
                            />
                          </div>
                        </div>
                      )}
                </div>
              </div>
            </aside>

            {/* Right Results & CAD Diagrams */}
            <section className="space-y-4 min-w-0">
              {/* 4-Tile KPI Strip */}
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    PMM 雙軸互制比 ({memberRes.pmmFormula})
                  </div>
                  <div
                    className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                      memberRes.pmmRatio <= 1
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {memberRes.pmmRatio.toFixed(3)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    {memberRes.overallPass ? '綜合檢核 PASS' : '存在超限項目 NG'}
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    設計軸向強度 Pc
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-[#f1f5f9]">
                    {formatForce(memberRes.pcKN, model.unitSystem)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    Fcr={formatStress(memberRes.fcrMpa, 0)} · KL/ry={memberRes.klRy.toFixed(1)}
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    強軸抗彎強度 Mcx (LTB)
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-blue-700 dark:text-[#38bdf8]">
                    {formatMoment(memberRes.mcxKNm, model.unitSystem)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    {memberRes.ltbZone} · Lp={memberRes.lpM.toFixed(2)}m
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    斷面分類（翼板 / 腹板）
                  </div>
                  <div className="mt-1 font-mono text-base font-bold text-slate-950 dark:text-[#f1f5f9]">
                    {memberRes.flangeClass} / {memberRes.webClass}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    Ag={(memberRes.section.areaMm2 / 100).toFixed(1)} cm² · Zx={(memberRes.section.zxMm3 / 1e3).toFixed(0)} cm³
                  </div>
                </div>
              </div>

              {/* Interactive CAD Diagrams Row */}
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-[240px_1fr_1fr]">
                <div className="rounded-[6px] border border-slate-200 bg-white p-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
                  <SteelSectionSvg result={memberRes} isDark={isDark} />
                </div>
                <div className="rounded-[6px] border border-slate-200 bg-white p-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
                  <MemberPmChartSvg
                    input={model.member}
                    result={memberRes}
                    unit={model.unitSystem}
                    isDark={isDark}
                  />
                </div>
                <div className="rounded-[6px] border border-slate-200 bg-white p-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
                  <MemberLtbChartSvg
                    input={model.member}
                    result={memberRes}
                    unit={model.unitSystem}
                    isDark={isDark}
                  />
                </div>
              </div>

              {/* Section Properties Compact Bar */}
              <div className="grid grid-cols-3 gap-2 rounded-[6px] border border-slate-200 bg-white p-3 font-mono text-[11px] sm:grid-cols-6 dark:border-[#212c3d] dark:bg-[#0f141c]">
                <div>
                  <span className="text-slate-500 dark:text-[#8494a7]">Ix </span>
                  <strong className="text-slate-900 dark:text-[#f1f5f9]">
                    {(memberRes.section.ixMm4 / 1e4).toFixed(0)} cm⁴
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-[#8494a7]">Iy </span>
                  <strong className="text-slate-900 dark:text-[#f1f5f9]">
                    {(memberRes.section.iyMm4 / 1e4).toFixed(0)} cm⁴
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-[#8494a7]">rx / ry </span>
                  <strong className="text-slate-900 dark:text-[#f1f5f9]">
                    {(memberRes.section.rxMm / 10).toFixed(1)}/{(memberRes.section.ryMm / 10).toFixed(1)} cm
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-[#8494a7]">J </span>
                  <strong className="text-slate-900 dark:text-[#f1f5f9]">
                    {(memberRes.section.jMm4 / 1e4).toFixed(0)} cm⁴
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-[#8494a7]">b/t </span>
                  <strong className="text-slate-900 dark:text-[#f1f5f9]">
                    {memberRes.section.flangeSlenderness.toFixed(1)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-[#8494a7]">h/tw </span>
                  <strong className="text-slate-900 dark:text-[#f1f5f9]">
                    {memberRes.section.webSlenderness.toFixed(1)}
                  </strong>
                </div>
              </div>

              {/* Detailed Checks Table */}
              <CheckTable checks={memberRes.checks} />
              <SteelCalcProcessPanel
                subtitle={`${memberRes.section.name} · ${memberRes.material.id} · ${getSteelDesignCodeShortLabel()} ${model.designMethod}`}
                steps={buildMemberCalcSteps(model.member, memberRes, model.unitSystem)}
              />
            </section>
          </div>
        )}

        {/* ================= TAB 2: BEAM-COLUMN MOMENT CONNECTION (RBS) ================= */}
        {activeTab === 'rbs' && (
          <div className="mx-auto grid max-w-[1520px] grid-cols-1 gap-4 p-4 lg:grid-cols-[360px_1fr]">
            <aside className="space-y-4">
              <div className={CARD_CLS}>
                <div className="mb-3 text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                  梁柱抗彎剛接形式與斷面配置
                </div>
                <div className="mb-3 grid grid-cols-2 gap-1 rounded-[4px] bg-slate-100 p-0.5 dark:bg-[#0a0d13]">
                  {(
                    [
                      ['RBS', 'RBS 削骨式接頭'],
                      ['WUF_W', '全滲透焊接 WUF-W'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        setModel((p) => ({
                          ...p,
                          rbs: { ...p.rbs, connectionType: val },
                        }))
                      }
                      className={`rounded-[3px] py-1.5 text-[11px] font-semibold transition-colors ${
                        model.rbs.connectionType === val
                          ? 'bg-[#2563eb] text-white'
                          : 'text-slate-600 dark:text-[#8494a7]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className={LABEL_CLS}>鋼梁斷面（RH / BH）</label>
                    <select
                      value={model.rbs.beamSectionId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: { ...p.rbs, beamSectionId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {hBeamSections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>鋼梁材質</label>
                    <select
                      value={model.rbs.beamMaterialId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: { ...p.rbs, beamMaterialId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {STEEL_MATERIALS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id} (Fy={formatStress(m.fyMpa, 0)}, Ry={m.ry})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>鋼柱斷面（BOX 箱型柱 / H 型柱）</label>
                    <select
                      value={model.rbs.columnSectionId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: { ...p.rbs, columnSectionId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {STEEL_SECTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>鋼柱材質</label>
                    <select
                      value={model.rbs.columnMaterialId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: { ...p.rbs, columnMaterialId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {STEEL_MATERIALS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id} (Fy={formatStress(m.fyMpa, 0)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {model.rbs.connectionType === 'RBS' && (
                <div className={CARD_CLS}>
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                      RBS 削骨幾何尺寸 (台灣規範 §13.4.5)
                    </span>
                    <button
                      type="button"
                      onClick={handleAutoRbsGeometry}
                      className="rounded-[3px] border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-[#3b82f6]/40 dark:bg-[#2563eb]/15 dark:text-[#38bdf8]"
                    >
                      自動建議
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className={LABEL_CLS}>距離 a (mm)</label>
                      <SteelNumberInput
                        value={model.rbs.rbsAMm}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            rbs: { ...p.rbs, rbsAMm: numChange(e.target.value, 180) },
                          }))
                        }
                        className={INPUT_CLS}
                      />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>削骨長 b (mm)</label>
                      <SteelNumberInput
                        value={model.rbs.rbsBMm}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            rbs: { ...p.rbs, rbsBMm: numChange(e.target.value, 440) },
                          }))
                        }
                        className={INPUT_CLS}
                      />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>削骨深 c (mm)</label>
                      <SteelNumberInput
                        value={model.rbs.rbsCMm}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            rbs: { ...p.rbs, rbsCMm: numChange(e.target.value, 60) },
                          }))
                        }
                        className={INPUT_CLS}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className={CARD_CLS}>
                <div className="mb-3 text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                  構架跨度、載重與接頭區細部
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={LABEL_CLS}>梁淨跨 L_clear (m)</label>
                    <SteelNumberInput
                      step="0.1"
                      value={model.rbs.beamClearSpanM}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: { ...p.rbs, beamClearSpanM: numChange(e.target.value, 8) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>層高 H_story (m)</label>
                    <SteelNumberInput
                      step="0.1"
                      value={model.rbs.storyHeightM}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: { ...p.rbs, storyHeightM: numChange(e.target.value, 4.2) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>接頭位置</label>
                    <select
                      value={model.rbs.jointSide}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: {
                            ...p.rbs,
                            jointSide: e.target.value as 'interior' | 'exterior',
                          },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      <option value="interior">雙側內柱接頭</option>
                      <option value="exterior">單側外柱接頭</option>
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>重力剪力 Vg ({forceUnit})</label>
                    <SteelNumberInput
                      step={model.unitSystem === 'tf-m' ? '1' : '5'}
                      value={toDispForce(model.rbs.vGravityKN)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: { ...p.rbs, vGravityKN: fromDispForce(e.target.value, 180) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>柱軸壓 Pu_col ({forceUnit})</label>
                    <SteelNumberInput
                      step={model.unitSystem === 'tf-m' ? '5' : '50'}
                      value={toDispForce(model.rbs.colAxialPuKN)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: { ...p.rbs, colAxialPuKN: fromDispForce(e.target.value, 4000) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>內橫隔板/連續板厚 (mm)</label>
                    <SteelNumberInput
                      value={model.rbs.continuityPlateThicknessMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: {
                            ...p.rbs,
                            continuityPlateThicknessMm: numChange(e.target.value, 25),
                          },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>腹板補強板厚 (mm)</label>
                    <SteelNumberInput
                      min="0"
                      value={model.rbs.doublerPlateThicknessMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: {
                            ...p.rbs,
                            doublerPlateThicknessMm: numChange(e.target.value, 0),
                          },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>梁腹板接合型式</label>
                    <select
                      value={model.rbs.webConnType}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          rbs: { ...p.rbs, webConnType: e.target.value as 'CJP' | 'BOLTED' },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      <option value="CJP">全滲透焊接 (CJP)</option>
                      <option value="BOLTED">高強度螺栓接合</option>
                    </select>
                  </div>
                </div>
              </div>
            </aside>

            <section className="space-y-4 min-w-0">
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    強柱弱梁比 ΣM*pc / ΣM*pb
                  </div>
                  <div
                    className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                      rbsRes.scwbOk
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {rbsRes.scwbRatio.toFixed(2)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    規範要求 &gt; 1.00 ({rbsRes.scwbOk ? 'PASS' : 'NG'})
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    柱面彎矩比 Mf / φdMpe
                  </div>
                  <div
                    className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                      rbsRes.columnFaceRatio <= 1
                        ? 'text-blue-700 dark:text-[#38bdf8]'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {rbsRes.columnFaceRatio.toFixed(3)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    Mpr={formatMoment(rbsRes.mprKNm, model.unitSystem, 0)}
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    柱接頭區剪力比 (Panel Zone)
                  </div>
                  <div
                    className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                      rbsRes.pzRatio <= 1
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {rbsRes.pzRatio.toFixed(3)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    Vu={formatForce(rbsRes.pzDemandVuKN, model.unitSystem, 0)}
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    塑鉸設計剪力 VRBS
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-[#f1f5f9]">
                    {formatForce(rbsRes.vRbsKN, model.unitSystem)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    腹板接合比 {rbsRes.webConnRatio.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="rounded-[6px] border border-slate-200 bg-white p-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
                <RbsConnectionSvg
                  input={model.rbs}
                  result={rbsRes}
                  unit={model.unitSystem}
                  isDark={isDark}
                />
              </div>

              <CheckTable checks={rbsRes.checks} />
              <SteelCalcProcessPanel
                subtitle={`${rbsRes.beamSection.name} → ${rbsRes.colSection.name} · ${getSteelDesignCodeShortLabel()}`}
                steps={buildRbsCalcSteps(model.rbs, rbsRes, model.unitSystem)}
              />
            </section>
          </div>
        )}

        {/* ================= TAB 3: SHEAR BOLT GROUP & FILLET WELD ================= */}
        {activeTab === 'connection' && (
          <div className="mx-auto grid max-w-[1520px] grid-cols-1 gap-4 p-4 lg:grid-cols-[360px_1fr]">
            <aside className="space-y-4">
              <div className={CARD_CLS}>
                <div className="mb-3 text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                  剪力接合載重與高強度螺栓群
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={LABEL_CLS}>設計剪力 Vu ({forceUnit})</label>
                    <SteelNumberInput
                      step={model.unitSystem === 'tf-m' ? '1' : '10'}
                      value={toDispForce(model.connection.vuKN)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: { ...p.connection, vuKN: fromDispForce(e.target.value, 400) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>軸拉力 Nu ({forceUnit})</label>
                    <SteelNumberInput
                      min="0"
                      step={model.unitSystem === 'tf-m' ? '1' : '5'}
                      value={toDispForce(model.connection.nuKN)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: { ...p.connection, nuKN: fromDispForce(e.target.value, 0) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>偏心距 ex (mm)</label>
                    <SteelNumberInput
                      min="0"
                      value={model.connection.eccentricityMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: {
                            ...p.connection,
                            eccentricityMm: numChange(e.target.value, 75),
                          },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>受剪面數</label>
                    <select
                      value={model.connection.shearPlanes}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: {
                            ...p.connection,
                            shearPlanes: Number(e.target.value) === 2 ? 2 : 1,
                          },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      <option value={1}>單剪 (1 面)</option>
                      <option value={2}>雙剪 (2 面)</option>
                    </select>
                  </div>
                </div>

                <div className="mt-3 space-y-2.5">
                  <div>
                    <label className={LABEL_CLS}>高強度螺栓等級</label>
                    <select
                      value={model.connection.boltGradeId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: { ...p.connection, boltGradeId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {BOLT_GRADES.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Layout Mode Switcher */}
                  <div>
                    <label className={LABEL_CLS}>螺栓排布模式</label>
                    <div className="grid grid-cols-3 gap-1 rounded-[4px] border border-slate-200 bg-slate-100 p-0.5 dark:border-[#212c3d] dark:bg-[#0a0d13]">
                      {(
                        [
                          { id: 'grid', label: '矩形陣列' },
                          { id: 'staggered', label: '交錯梅花' },
                          { id: 'custom', label: '自由自訂' },
                        ] as Array<{ id: BoltLayoutMode; label: string }>
                      ).map((m) => {
                        const active = (model.connection.layoutMode ?? 'grid') === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleSwitchBoltMode(m.id)}
                            className={`h-7 rounded-[3px] text-[11px] font-semibold transition-colors ${
                              active
                                ? 'bg-blue-600 text-white shadow-xs dark:bg-[#2563eb]'
                                : 'text-slate-600 hover:bg-white/70 dark:text-[#94a3b8] dark:hover:bg-[#151c27]'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={LABEL_CLS}>螺栓直徑</label>
                      <select
                        value={model.connection.boltDiaMm}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            connection: { ...p.connection, boltDiaMm: Number(e.target.value) },
                          }))
                        }
                        className={SELECT_CLS}
                      >
                        {BOLT_DIAMETERS_MM.map((d) => (
                          <option key={d} value={d}>
                            M{d}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL_CLS}>螺紋位置</label>
                      <select
                        value={model.connection.boltThreadsInShearPlane ? 'in' : 'out'}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            connection: {
                              ...p.connection,
                              boltThreadsInShearPlane: e.target.value === 'in',
                            },
                          }))
                        }
                        className={SELECT_CLS}
                      >
                        <option value="out">螺紋排除 (X)</option>
                        <option value="in">螺紋含剪面 (N)</option>
                      </select>
                    </div>
                  </div>

                  {(model.connection.layoutMode ?? 'grid') !== 'custom' ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className={LABEL_CLS}>垂直列數</label>
                          <SteelNumberInput
                            min="1"
                            max="12"
                            value={model.connection.boltRows}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                connection: {
                                  ...p.connection,
                                  boltRows: numChange(e.target.value, 4),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLS}>水平行數</label>
                          <SteelNumberInput
                            min="1"
                            max="6"
                            value={model.connection.boltCols}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                connection: {
                                  ...p.connection,
                                  boltCols: numChange(e.target.value, 2),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className={LABEL_CLS}>垂直孔距 p (mm)</label>
                          <SteelNumberInput
                            value={model.connection.pitchMm}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                connection: {
                                  ...p.connection,
                                  pitchMm: numChange(e.target.value, 75),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLS}>水平行距 g (mm)</label>
                          <SteelNumberInput
                            value={model.connection.gageMm}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                connection: {
                                  ...p.connection,
                                  gageMm: numChange(e.target.value, 75),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className={LABEL_CLS}>垂直邊距 ev (mm)</label>
                          <SteelNumberInput
                            min="15"
                            value={model.connection.edgeDistVertMm}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                connection: {
                                  ...p.connection,
                                  edgeDistVertMm: numChange(e.target.value, 45),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLS}>水平邊距 eh (mm)</label>
                          <SteelNumberInput
                            min="15"
                            value={model.connection.edgeDistHorizMm}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                connection: {
                                  ...p.connection,
                                  edgeDistHorizMm: numChange(e.target.value, 45),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                      </div>

                      {model.connection.layoutMode === 'staggered' && (
                        <div className="space-y-2 rounded-[4px] border border-slate-200 bg-slate-50/70 p-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
                          <div className="grid grid-cols-2 items-end gap-2">
                            <div>
                              <label className={LABEL_CLS}>交錯偏移 (mm)</label>
                              <SteelNumberInput
                                value={
                                  model.connection.staggerOffsetMm ??
                                  Math.round(model.connection.pitchMm / 2)
                                }
                                onChange={(e) =>
                                  setModel((p) => ({
                                    ...p,
                                    connection: {
                                      ...p.connection,
                                      staggerOffsetMm: numChange(
                                        e.target.value,
                                        Math.round(p.connection.pitchMm / 2)
                                      ),
                                    },
                                  }))
                                }
                                className={INPUT_CLS}
                              />
                            </div>
                            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 text-[11px] text-slate-700 dark:text-[#cbd5e1]">
                              <input
                                type="checkbox"
                                checked={model.connection.staggerTrimOddCols ?? true}
                                onChange={(e) =>
                                  setModel((p) => ({
                                    ...p,
                                    connection: {
                                      ...p.connection,
                                      staggerTrimOddCols: e.target.checked,
                                    },
                                  }))
                                }
                                className="accent-[#2563eb]"
                              />
                              奇數行減 1 顆
                            </label>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleApplyBoltPreset('from-current')}
                        className="w-full rounded-[4px] border border-dashed border-blue-400/70 bg-blue-50/50 py-1.5 text-[11px] font-medium text-blue-700 transition-colors hover:bg-blue-100/70 dark:border-[#38bdf8]/40 dark:bg-[#38bdf8]/10 dark:text-[#38bdf8] dark:hover:bg-[#38bdf8]/20"
                      >
                        轉為自由座標編輯（可拖曳／增刪單顆螺栓）
                      </button>
                    </>
                  ) : (
                    <div className="space-y-2.5">
                      {/* Quick Templates */}
                      <div>
                        <label className={LABEL_CLS}>快速範本</label>
                        <div className="grid grid-cols-4 gap-1">
                          {(
                            [
                              { id: 'from-current', label: '矩形' },
                              { id: 'staggered', label: '梅花' },
                              { id: 'c-shape', label: 'C型' },
                              { id: 'l-shape', label: 'L型' },
                            ] as const
                          ).map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => handleApplyBoltPreset(preset.id)}
                              className="h-7 rounded-[4px] border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#0f141c] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Explicit Plate Dimensions in Custom Mode */}
                      <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-1.5">
                        <div>
                          <label className={LABEL_CLS}>板寬 W (mm)</label>
                          <SteelNumberInput
                            min="60"
                            step="5"
                            value={Math.round(
                              model.connection.customPlateWidthMm ?? connRes.plateWidthMm
                            )}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                connection: {
                                  ...p.connection,
                                  customPlateWidthMm: numChange(e.target.value, 180),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLS}>板高 H (mm)</label>
                          <SteelNumberInput
                            min="60"
                            step="5"
                            value={Math.round(
                              model.connection.customPlateHeightMm ?? connRes.plateHeightMm
                            )}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                connection: {
                                  ...p.connection,
                                  customPlateHeightMm: numChange(e.target.value, 390),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleAutoFitPlate}
                          title="依據最小邊距自動調整接合板寬高並置中"
                          className="h-8 rounded-[4px] border border-slate-300 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#0f141c] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                        >
                          貼合
                        </button>
                      </div>

                      {/* Per-Bolt Coordinate Editor */}
                      <div className="rounded-[4px] border border-slate-200 dark:border-[#212c3d]">
                        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-2 py-1.5 dark:border-[#212c3d] dark:bg-[#0f141c]">
                          <span className="text-[10.5px] font-semibold text-slate-600 dark:text-[#94a3b8]">
                            各顆螺栓座標 ({connRes.totalBolts} 栓 · 原點為焊道中線)
                          </span>
                          <button
                            type="button"
                            onClick={handleAddBolt}
                            className="inline-flex items-center gap-0.5 rounded-[3px] bg-blue-600 px-1.5 py-0.5 text-[10.5px] font-semibold text-white hover:bg-blue-700 dark:bg-[#2563eb]"
                          >
                            <Plus className="h-3 w-3" />
                            新增
                          </button>
                        </div>
                        <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto dark:divide-[#1a2434]">
                          {connRes.boltForces.map((bf, idx) => {
                            const isSel = selectedBoltIds.includes(bf.id) || bf.id === selectedBoltId;
                            return (
                              <div
                                key={bf.id}
                                onClick={(e) => {
                                  if (e.shiftKey) {
                                    handleSelectBolts(
                                      isSel
                                        ? selectedBoltIds.filter((id) => id !== bf.id)
                                        : [...selectedBoltIds, bf.id]
                                    );
                                  } else {
                                    handleSelectBolts([bf.id]);
                                  }
                                }}
                                className={`grid cursor-pointer grid-cols-[26px_1fr_1fr_44px_22px] items-center gap-1 px-1.5 py-1 text-[11px] transition-colors ${
                                  isSel
                                    ? 'bg-blue-50/90 dark:bg-[#1a283f]'
                                    : 'hover:bg-slate-50 dark:hover:bg-[#111824]'
                                }`}
                              >
                                <span className="font-mono text-[10.5px] font-bold text-slate-500 dark:text-[#8494a7]">
                                  #{idx + 1}
                                </span>
                                <SteelNumberInput
                                  step="5"
                                  aria-label={`螺栓 #${idx + 1} X 座標`}
                                  value={Math.round(bf.plateXMm)}
                                  onChange={(e) => {
                                    const nextX = numChange(e.target.value, bf.plateXMm);
                                    const updated = connRes.boltForces.map((b) => ({
                                      id: b.id,
                                      xMm: b.id === bf.id ? nextX : b.plateXMm,
                                      yMm: b.plateYMm,
                                    }));
                                    handleChangeCustomBolts(
                                      updated,
                                      Math.round(connRes.plateWidthMm),
                                      Math.round(connRes.plateHeightMm)
                                    );
                                  }}
                                  className="h-6 w-full rounded-[3px] border border-slate-200 bg-white px-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-500 focus:outline-none dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                                />
                                <SteelNumberInput
                                  step="5"
                                  aria-label={`螺栓 #${idx + 1} Y 座標`}
                                  value={Math.round(bf.plateYMm)}
                                  onChange={(e) => {
                                    const nextY = numChange(e.target.value, bf.plateYMm);
                                    const updated = connRes.boltForces.map((b) => ({
                                      id: b.id,
                                      xMm: b.plateXMm,
                                      yMm: b.id === bf.id ? nextY : b.plateYMm,
                                    }));
                                    handleChangeCustomBolts(
                                      updated,
                                      Math.round(connRes.plateWidthMm),
                                      Math.round(connRes.plateHeightMm)
                                    );
                                  }}
                                  className="h-6 w-full rounded-[3px] border border-slate-200 bg-white px-1.5 font-mono text-[11px] text-slate-900 focus:border-blue-500 focus:outline-none dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                                />
                                <span
                                  className={`text-right font-mono text-[10px] font-semibold tabular-nums ${
                                    bf.utilization > 1
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-slate-500 dark:text-[#8494a7]'
                                  }`}
                                >
                                  {(bf.utilization * 100).toFixed(0)}%
                                </span>
                                <button
                                  type="button"
                                  disabled={connRes.totalBolts <= 1}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteBolt(bf.id);
                                  }}
                                  title="刪除此顆螺栓"
                                  className="flex h-5 w-5 items-center justify-center rounded-[3px] text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                        <div className="grid grid-cols-[26px_1fr_1fr_44px_22px] gap-1 border-t border-slate-100 bg-slate-50/70 px-1.5 py-0.5 text-[9.5px] text-slate-400 dark:border-[#1a2434] dark:bg-[#0c1118] dark:text-[#64748b]">
                          <span>編號</span>
                          <span>X 距焊線(mm)</span>
                          <span>Y 距中線(mm)</span>
                          <span className="text-right">受力比</span>
                          <span />
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-[#cbd5e1]">
                      <input
                        type="checkbox"
                        checked={model.connection.checkSlipCritical}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            connection: { ...p.connection, checkSlipCritical: e.target.checked },
                          }))
                        }
                        className="accent-[#2563eb]"
                      />
                      檢核摩擦防滑 (Slip-Critical)
                    </label>
                    {model.connection.checkSlipCritical && (
                      <select
                        value={model.connection.fayingSurfaceClass}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            connection: {
                              ...p.connection,
                              fayingSurfaceClass: e.target.value as 'A' | 'B',
                            },
                          }))
                        }
                        className="h-7 rounded-[4px] border border-slate-300 bg-white px-2 text-[11px] dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                      >
                        <option value="A">
                          Class A (μ=0.33)
                        </option>
                        <option value="B">Class B 噴砂 (μ=0.50)</option>
                      </select>
                    )}
                  </div>
                </div>
              </div>

              <div className={CARD_CLS}>
                <div className="mb-3 text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                  剪力接合板與角焊道參數
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={LABEL_CLS}>接合板材質</label>
                    <select
                      value={model.connection.plateMaterialId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: { ...p.connection, plateMaterialId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {STEEL_MATERIALS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>接合板厚 tp (mm)</label>
                    <SteelNumberInput
                      value={model.connection.plateThicknessMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: {
                            ...p.connection,
                            plateThicknessMm: numChange(e.target.value, 16),
                          },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>板緣加工 (§10.3.12)</label>
                    <select
                      value={model.connection.plateEdgeType ?? 'rolled'}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: {
                            ...p.connection,
                            plateEdgeType: e.target.value as 'rolled' | 'sheared',
                          },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      <option value="rolled">軋壓 / 熱切割邊</option>
                      <option value="sheared">剪斷邊 (表10.3-7)</option>
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>構材環境 (§10.3.13)</label>
                    <select
                      value={model.connection.corrosionCondition ?? 'painted'}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: {
                            ...p.connection,
                            corrosionCondition: e.target.value as 'painted' | 'weathering',
                          },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      <option value="painted">塗裝 / 不受腐蝕 (24t, 300)</option>
                      <option value="weathering">未塗裝耐候鋼 (14t, 180)</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className={LABEL_CLS}>焊條規格</label>
                    <select
                      value={model.connection.weldElectrodeId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: { ...p.connection, weldElectrodeId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {WELD_ELECTRODES.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>角焊腳 w (mm)</label>
                    <SteelNumberInput
                      value={model.connection.weldLegMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: { ...p.connection, weldLegMm: numChange(e.target.value, 10) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>焊道長 Lw (mm)</label>
                    <SteelNumberInput
                      value={model.connection.weldLengthMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          connection: {
                            ...p.connection,
                            weldLengthMm: numChange(e.target.value, 360),
                          },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
              </div>
            </aside>

            <section className="space-y-4 min-w-0">
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    接合總控 D/C 比
                  </div>
                  <div
                    className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                      connRes.overallPass
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {connRes.governingRatio.toFixed(3)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    {connRes.overallPass ? '全部檢核 PASS' : '存在超限項目 NG'}
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    最大單栓合剪力
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-blue-700 dark:text-[#38bdf8]">
                    {formatForce(connRes.maxBoltShearKN, model.unitSystem)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    單栓強度 {formatForce(connRes.phiRnBoltEffKN, model.unitSystem)}
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    塊狀剪力強度 (Block Shear)
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-[#f1f5f9]">
                    {formatForce(connRes.blockShearCapKN, model.unitSystem)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    接合板 {connRes.plateHeightMm.toFixed(0)}×{model.connection.plateThicknessMm}mm
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    角焊道強度比
                  </div>
                  <div
                    className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                      connRes.weldRatio <= 1 && connRes.weldLegOk
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {connRes.weldRatio.toFixed(3)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    強度 {formatForce(connRes.weldCapKN, model.unitSystem)}
                  </div>
                </div>
              </div>

              <div className="rounded-[6px] border border-slate-200 bg-white p-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-1 pb-1.5 text-[11px] dark:border-[#1c2636]">
                  <span className="text-slate-500 dark:text-[#8494a7]">
                    互動調整：拖曳板邊／角控點改變接合板尺寸（Shift 微調 1 mm）、拖曳空白處窗選螺栓、拖曳螺栓移動，雙擊板面新增
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="inline-flex items-center gap-1 text-[10.5px] text-slate-500 dark:text-[#8494a7]">
                      格線吸附
                      <select
                        value={boltSnapMm}
                        onChange={(e) => setBoltSnapMm(Number(e.target.value))}
                        className="h-6 rounded-[3px] border border-slate-300 bg-white px-1 font-mono text-[10.5px] text-slate-800 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                      >
                        <option value={1}>1 mm</option>
                        <option value={5}>5 mm</option>
                        <option value={10}>10 mm</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleSelectBolts(connRes.boltForces.map((b) => b.id))}
                      className="h-6 rounded-[3px] border border-slate-300 bg-slate-50 px-2 text-[10.5px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                    >
                      全選螺栓
                    </button>
                    <button
                      type="button"
                      onClick={handleAddBolt}
                      className="inline-flex h-6 items-center gap-0.5 rounded-[3px] border border-slate-300 bg-slate-50 px-2 text-[10.5px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                    >
                      <Plus className="h-3 w-3" />
                      新增螺栓
                    </button>
                    {selectedBoltIds.length > 0 && connRes.totalBolts - selectedBoltIds.length >= 1 && (
                      <button
                        type="button"
                        onClick={handleDeleteSelectedBolts}
                        className="inline-flex h-6 items-center gap-0.5 rounded-[3px] border border-red-300 bg-red-50 px-2 text-[10.5px] font-medium text-red-700 hover:bg-red-100 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-300"
                      >
                        <Trash2 className="h-3 w-3" />
                        刪除選取{selectedBoltIds.length > 1 ? ` (${selectedBoltIds.length})` : ''}
                      </button>
                    )}
                    {connRes.layoutMode === 'custom' && (
                      <button
                        type="button"
                        onClick={handleAutoFitPlate}
                        className="h-6 rounded-[3px] border border-slate-300 bg-slate-50 px-2 text-[10.5px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                      >
                        貼合板尺寸
                      </button>
                    )}
                  </div>
                </div>

                {/* 窗選／選取螺栓群組 X/Y 平移距離控制列 */}
                {selectedBoltIds.length > 0 && (
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-blue-200 bg-blue-50/70 px-2 py-1 text-[10.5px] dark:border-sky-500/30 dark:bg-[#101c2d]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-[3px] bg-blue-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white dark:bg-sky-500 dark:text-slate-950">
                        已選取 {selectedBoltIds.length} 支螺栓
                      </span>
                      <div className="inline-flex items-center gap-1">
                        <span className="font-mono font-semibold text-slate-600 dark:text-[#cbd5e1]">ΔX</span>
                        <SteelNumberInput
                          value={boltShiftXMm}
                          onChange={(e) => setBoltShiftXMm(numChange(e.target.value, 0))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleTranslateSelectedBolts(boltShiftXMm, 0);
                          }}
                          className="h-6 w-14 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono text-[10.5px] text-slate-800 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                        />
                        <span className="font-mono text-[10px] text-slate-400">mm</span>
                        <button
                          type="button"
                          onClick={() => handleTranslateSelectedBolts(-Math.abs(boltShiftXMm), 0)}
                          className="h-6 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                          title="向左平移 (-X)"
                        >
                          ← -X
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTranslateSelectedBolts(Math.abs(boltShiftXMm), 0)}
                          className="h-6 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                          title="向右平移 (+X)"
                        >
                          +X →
                        </button>
                      </div>
                      <div className="inline-flex items-center gap-1">
                        <span className="font-mono font-semibold text-slate-600 dark:text-[#cbd5e1]">ΔY</span>
                        <SteelNumberInput
                          value={boltShiftYMm}
                          onChange={(e) => setBoltShiftYMm(numChange(e.target.value, 0))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleTranslateSelectedBolts(0, boltShiftYMm);
                          }}
                          className="h-6 w-14 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono text-[10.5px] text-slate-800 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                        />
                        <span className="font-mono text-[10px] text-slate-400">mm</span>
                        <button
                          type="button"
                          onClick={() => handleTranslateSelectedBolts(0, -Math.abs(boltShiftYMm))}
                          className="h-6 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                          title="向下平移 (-Y)"
                        >
                          ↓ -Y
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTranslateSelectedBolts(0, Math.abs(boltShiftYMm))}
                          className="h-6 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                          title="向上平移 (+Y)"
                        >
                          +Y ↑
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleTranslateSelectedBolts(boltShiftXMm, boltShiftYMm)}
                        className="h-6 rounded-[3px] bg-blue-600 px-2 font-medium text-white hover:bg-blue-700 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                      >
                        同時平移 (ΔX, ΔY)
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectBolts([])}
                      className="h-6 rounded-[3px] border border-slate-300 bg-white px-2 text-slate-600 hover:text-slate-900 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#94a3b8] dark:hover:text-[#f1f5f9]"
                    >
                      清除選取
                    </button>
                  </div>
                )}

                {/* 破壞斷面路線圖層切換列 */}
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5 px-1 text-[10.5px]">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="font-medium text-slate-500 dark:text-[#8494a7]">
                      破壞斷面路線：
                    </span>
                    {(
                      [
                        { id: 'all', label: '全部路線', dot: 'bg-sky-500' },
                        { id: 'gross', label: 'A-A 剪力降伏', dot: 'bg-emerald-500' },
                        { id: 'net', label: 'B-B 淨斷面撕裂', dot: 'bg-amber-500' },
                        { id: 'block', label: 'C 塊狀剪力撕裂', dot: 'bg-rose-500' },
                        { id: 'none', label: '隱藏', dot: 'bg-slate-400' },
                      ] as const
                    ).map((opt) => {
                      const active = connFailurePathView === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setConnFailurePathView(opt.id)}
                          className={`inline-flex h-6 items-center gap-1 rounded-[3px] border px-2 font-medium transition-colors ${
                            active
                              ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-[#38bdf8] dark:bg-[#38bdf8]/15 dark:text-[#38bdf8]'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#94a3b8] dark:hover:text-[#e2e8f0]'
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${opt.dot}`} />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <span className="font-mono text-[10px] text-slate-500 dark:text-[#8494a7]">
                    控制模式：
                    <span className="font-bold text-slate-800 dark:text-[#f1f5f9]">
                      {connRes.plateFailurePaths.governingMode === 'block'
                        ? 'C 塊狀剪力撕裂'
                        : connRes.plateFailurePaths.governingMode === 'net'
                          ? 'B-B 淨斷面斷裂'
                          : 'A-A 全斷面降伏'}
                    </span>
                  </span>
                </div>

                <BoltConnectionSvg
                  input={model.connection}
                  result={connRes}
                  unit={model.unitSystem}
                  isDark={isDark}
                  interactive
                  snapMm={boltSnapMm}
                  failurePathView={connFailurePathView}
                  selectedBoltId={selectedBoltId}
                  selectedBoltIds={selectedBoltIds}
                  onSelectBolt={(id) => handleSelectBolts(id ? [id] : [])}
                  onSelectBolts={handleSelectBolts}
                  onChangeCustomBolts={handleChangeCustomBolts}
                />
              </div>

              <CheckTable checks={connRes.checks} />
              <SteelCalcProcessPanel
                subtitle={`${connRes.totalBolts}-M${model.connection.boltDiaMm} ${connRes.boltGrade.id} · ${getSteelDesignCodeShortLabel()} ${model.designMethod}`}
                steps={buildConnectionCalcSteps(model.connection, connRes, model.unitSystem)}
              />
            </section>
          </div>
        )}

        {/* ================= TAB 4: COLUMN BASE PLATE & ANCHOR RODS ================= */}
        {activeTab === 'baseplate' && (
          <div className="mx-auto grid max-w-[1520px] grid-cols-1 gap-4 p-4 lg:grid-cols-[360px_1fr]">
            <aside className="space-y-4">
              <div className={CARD_CLS}>
                <div className="mb-3 text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                  柱斷面與柱底載重
                </div>
                <div className="space-y-2.5">
                  <div>
                    <label className={LABEL_CLS}>鋼柱斷面（BOX / RH / BH）</label>
                    <select
                      value={model.baseplate.columnSectionId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: { ...p.baseplate, columnSectionId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {STEEL_SECTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Steel Column X / Y Orientation Switcher */}
                  <div>
                    <label className={LABEL_CLS}>鋼柱配置方向（X / Y 向轉換）</label>
                    <div className="grid grid-cols-2 gap-1 rounded-[4px] bg-slate-100 p-0.5 dark:bg-[#0a0d13]">
                      {(
                        [
                          ['X', 'X 向 0°（強軸沿 N）'],
                          ['Y', 'Y 向 90°（強軸沿 B）'],
                        ] as const
                      ).map(([orient, label]) => (
                        <button
                          key={orient}
                          type="button"
                          onClick={() => handleToggleColumnOrientation(orient)}
                          className={`rounded-[3px] py-1.5 text-[11px] font-semibold transition-colors ${
                            (model.baseplate.columnOrientation ?? 'X') === orient
                              ? 'bg-[#2563eb] text-white'
                              : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className={LABEL_CLS}>軸力 Pu ({forceUnit} · 壓正 / 拉負)</label>
                    <SteelNumberInput
                      step={model.unitSystem === 'tf-m' ? '5' : '50'}
                      value={toDispForce(model.baseplate.puKN)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: { ...p.baseplate, puKN: fromDispForce(e.target.value, 3000) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>

                  {/* Biaxial Bending Moments Mux & Muy (Right-Hand Rule) */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={LABEL_CLS}>繞 X 軸彎矩 Mux ({momentUnit})</label>
                      <SteelNumberInput
                        step={model.unitSystem === 'tf-m' ? '2' : '20'}
                        value={toDispForce(model.baseplate.muKNm)}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            baseplate: { ...p.baseplate, muKNm: fromDispForce(e.target.value, 0) },
                          }))
                        }
                        className={INPUT_CLS}
                      />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>繞 Y 軸彎矩 Muy ({momentUnit})</label>
                      <SteelNumberInput
                        step={model.unitSystem === 'tf-m' ? '2' : '20'}
                        value={toDispForce(model.baseplate.muyKNm ?? 0)}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            baseplate: { ...p.baseplate, muyKNm: fromDispForce(e.target.value, 0) },
                          }))
                        }
                        className={INPUT_CLS}
                      />
                    </div>
                  </div>

                  {/* Biaxial Base Shears Vux & Vuy */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={LABEL_CLS}>X 向剪力 Vux ({forceUnit} · +向右)</label>
                      <SteelNumberInput
                        step={model.unitSystem === 'tf-m' ? '1' : '10'}
                        value={toDispForce(model.baseplate.vuKN)}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            baseplate: { ...p.baseplate, vuKN: fromDispForce(e.target.value, 350) },
                          }))
                        }
                        className={INPUT_CLS}
                      />
                    </div>
                    <div>
                      <label className={LABEL_CLS}>Y 向剪力 Vuy ({forceUnit} · +向上)</label>
                      <SteelNumberInput
                        step={model.unitSystem === 'tf-m' ? '1' : '10'}
                        value={toDispForce(model.baseplate.vuyKN ?? 0)}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            baseplate: { ...p.baseplate, vuyKN: fromDispForce(e.target.value, 0) },
                          }))
                        }
                        className={INPUT_CLS}
                      />
                    </div>
                  </div>

                  <div className="rounded-[4px] border border-slate-200/80 bg-slate-50 px-2 py-1.5 font-mono text-[10px] leading-relaxed text-slate-600 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#8494a7]">
                    右手定則（+X右、+Y上、+Z出紙面）：+Mux 繞 +X 軸（−Y受壓 / +Y受拉）；+Muy 繞 +Y 軸（+X受壓 / −X受拉，−Muy 則 −X受壓 / +X受拉）；與軸力 Pu 共同互制平衡。
                  </div>
                </div>
              </div>

              <div className={CARD_CLS}>
                <div className="mb-3 text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                  柱底板尺寸與基礎墩混凝土
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className={LABEL_CLS}>底板長 N (mm)</label>
                    <SteelNumberInput
                      value={model.baseplate.plateNMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: { ...p.baseplate, plateNMm: numChange(e.target.value, 900) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>底板寬 B (mm)</label>
                    <SteelNumberInput
                      value={model.baseplate.plateBMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: { ...p.baseplate, plateBMm: numChange(e.target.value, 900) },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>底板厚 tp (mm)</label>
                    <SteelNumberInput
                      value={model.baseplate.plateThicknessMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: {
                            ...p.baseplate,
                            plateThicknessMm: numChange(e.target.value, 55),
                          },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  <div>
                    <label className={LABEL_CLS}>基座長 N2 (mm)</label>
                    <SteelNumberInput
                      value={model.baseplate.pedestalNMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: {
                            ...p.baseplate,
                            pedestalNMm: Math.max(p.baseplate.plateNMm, numChange(e.target.value, 1800)),
                          },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>基座寬 B2 (mm)</label>
                    <SteelNumberInput
                      value={model.baseplate.pedestalBMm}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: {
                            ...p.baseplate,
                            pedestalBMm: Math.max(p.baseplate.plateBMm, numChange(e.target.value, 1800)),
                          },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>基座厚 ha (mm)</label>
                    <SteelNumberInput
                      min="150"
                      value={model.baseplate.pedestalHeightMm ?? 1000}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: {
                            ...p.baseplate,
                            pedestalHeightMm: Math.max(150, numChange(e.target.value, 1000)),
                          },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  <div>
                    <label className={LABEL_CLS}>底板鋼材</label>
                    <select
                      value={model.baseplate.plateMaterialId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: { ...p.baseplate, plateMaterialId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {STEEL_MATERIALS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLS}>混凝土 fc' (kgf/cm²)</label>
                    <SteelNumberInput
                      step="10"
                      value={toDispStress(model.baseplate.concreteFcMpa)}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: {
                            ...p.baseplate,
                            concreteFcMpa: fromDispStress(e.target.value, 280),
                          },
                        }))
                      }
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>輕質 λ (§17.2)</label>
                    <select
                      value={model.baseplate.concreteLambda ?? 1.0}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: {
                            ...p.baseplate,
                            concreteLambda: Number(e.target.value),
                          },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      <option value={1.0}>1.00 常重</option>
                      <option value={0.85}>0.85 砂輕質</option>
                      <option value={0.75}>0.75 全輕質</option>
                    </select>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-1 rounded-[4px] border border-slate-200/80 bg-slate-50 px-2.5 py-1.5 font-mono text-[10.5px] text-slate-700 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#cbd5e1]">
                  <span>
                    底板有效強度 ({bpRes.plateMaterial.id}, tp={model.baseplate.plateThicknessMm}mm)
                  </span>
                  <span className="font-semibold text-blue-700 dark:text-[#38bdf8]">
                    Fy={formatStress(bpRes.plateMaterial.fyMpa, 0)} · Fu={formatStress(bpRes.plateMaterial.fuMpa, 0)}
                  </span>
                </div>

                {/* 無收縮水泥層（供抗剪折減 §17.7.1.2.1、剪力榫力臂與圖示使用；承壓面積 A1 採鋼底板 N × B） */}
                {(() => {
                  const activeGroutMm = bpRes.groutThicknessMm;
                  return (
                    <div className="mt-2.5 space-y-2 rounded-lg border border-amber-200/80 bg-amber-50/55 px-2.5 py-2 dark:border-amber-500/25 dark:bg-amber-950/20">
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className={LABEL_CLS}>砂漿層厚 tg (mm)</label>
                          <SteelNumberInput
                            min="0"
                            step="5"
                            value={activeGroutMm}
                            onChange={(e) => {
                              const val = Math.max(0, numChange(e.target.value, 50));
                              setModel((p) => ({
                                ...p,
                                baseplate: {
                                  ...p.baseplate,
                                  groutThicknessMm: val,
                                  ...(val === 0 ? { groutNMm: undefined, groutBMm: undefined } : {}),
                                },
                              }));
                            }}
                            className={INPUT_CLS}
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLS}>砂漿長 Ng (mm)</label>
                          <SteelNumberInput
                            min={model.baseplate.plateNMm}
                            max={model.baseplate.pedestalNMm}
                            step="10"
                            disabled={activeGroutMm <= 0}
                            value={Math.round(bpRes.groutNMm)}
                            onChange={(e) => {
                              const val = Math.max(
                                model.baseplate.plateNMm,
                                Math.min(
                                  model.baseplate.pedestalNMm,
                                  numChange(e.target.value, bpRes.groutNMm)
                                )
                              );
                              setModel((p) => ({
                                ...p,
                                baseplate: {
                                  ...p.baseplate,
                                  groutNMm: val,
                                },
                              }));
                            }}
                            className={INPUT_CLS}
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLS}>砂漿寬 Bg (mm)</label>
                          <SteelNumberInput
                            min={model.baseplate.plateBMm}
                            max={model.baseplate.pedestalBMm}
                            step="10"
                            disabled={activeGroutMm <= 0}
                            value={Math.round(bpRes.groutBMm)}
                            onChange={(e) => {
                              const val = Math.max(
                                model.baseplate.plateBMm,
                                Math.min(
                                  model.baseplate.pedestalBMm,
                                  numChange(e.target.value, bpRes.groutBMm)
                                )
                              );
                              setModel((p) => ({
                                ...p,
                                baseplate: {
                                  ...p.baseplate,
                                  groutBMm: val,
                                },
                              }));
                            }}
                            className={INPUT_CLS}
                          />
                        </div>
                      </div>
                      <div className="text-[10.5px] leading-snug text-amber-900 dark:text-amber-200/90">
                        <div className="font-mono text-[10px]">
                          承壓面積 A1 = {model.baseplate.plateNMm}×{model.baseplate.plateBMm} mm（鋼板接觸面 N×B = {(bpRes.a1Mm2 / 100).toFixed(0)} cm²）
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-amber-700/90 dark:text-amber-300/80">
                          圖 R22.8.3.2 截頭錐 A2 = {bpRes.a2NMm.toFixed(0)}×{bpRes.a2BMm.toFixed(0)} mm (Δ={bpRes.a2SpreadMm.toFixed(0)} mm) · √(A2/A1)={bpRes.sqrtA2A1.toFixed(2)}
                          {activeGroutMm > 0 ? ' · §17.7.1.2.1 抗剪×0.80' : ''}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className={CARD_CLS}>
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                    基礎錨栓配置 (X / Y 向)
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-slate-600 dark:bg-[#151c27] dark:text-[#cbd5e1]">
                    共 {bpRes.totalAnchorCount} 支
                  </span>
                </div>

                {/* Anchor Layout Mode Switcher */}
                <div className="mb-3 grid grid-cols-3 gap-1 rounded-[4px] bg-slate-100 p-0.5 dark:bg-[#0a0d13]">
                  {(
                    [
                      ['two-side', '雙側對稱'],
                      ['perimeter', '四邊環排'],
                      ['custom', '自由自訂'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleSwitchAnchorMode(mode)}
                      className={`rounded-[3px] py-1 text-[11px] font-semibold transition-colors ${
                        bpRes.anchorLayoutMode === mode
                          ? 'bg-[#2563eb] text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className={LABEL_CLS}>錨栓材質等級</label>
                    <select
                      value={model.baseplate.anchorGradeId}
                      onChange={(e) =>
                        setModel((p) => ({
                          ...p,
                          baseplate: { ...p.baseplate, anchorGradeId: e.target.value },
                        }))
                      }
                      className={SELECT_CLS}
                    >
                      {ANCHOR_ROD_GRADES.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.standard})
                        </option>
                      ))}
                    </select>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 rounded-[4px] border border-slate-200/80 bg-slate-50 px-2.5 py-1 font-mono text-[10.5px] text-slate-700 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#cbd5e1]">
                      <span>M{model.baseplate.anchorDiaMm} 有效強度</span>
                      <span className="font-semibold text-blue-700 dark:text-[#38bdf8]">
                        Fy={formatStress(bpRes.anchorGrade.fyMpa, 0)} · Fu={formatStress(bpRes.anchorGrade.fuMpa, 0)} · futa={formatStress(bpRes.concreteCh17.futaMpa, 0)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className={LABEL_CLS}>錨栓直徑</label>
                      <select
                        value={model.baseplate.anchorDiaMm}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            baseplate: { ...p.baseplate, anchorDiaMm: Number(e.target.value) },
                          }))
                        }
                        className={SELECT_CLS}
                      >
                        {ANCHOR_DIAMETERS_MM.map((d) => (
                          <option key={d} value={d}>
                            M{d}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL_CLS}>有效埋深 hef (mm)</label>
                      <SteelNumberInput
                        value={model.baseplate.anchorEmbedmentMm}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            baseplate: {
                              ...p.baseplate,
                              anchorEmbedmentMm: numChange(e.target.value, 650),
                            },
                          }))
                        }
                        className={INPUT_CLS}
                      />
                    </div>
                  </div>

                  {/* Mode 1: Two-side symmetric */}
                  {bpRes.anchorLayoutMode === 'two-side' && (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className={LABEL_CLS}>Y向每側支數</label>
                        <SteelNumberInput
                          min="1"
                          max="10"
                          value={
                            model.baseplate.anchorRowsY ??
                            Math.max(Math.floor(model.baseplate.anchorTotalCount / 2), 1)
                          }
                          onChange={(e) => {
                            const rows = Math.max(1, Math.min(10, Math.round(numChange(e.target.value, 4))));
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                anchorRowsY: rows,
                                anchorTotalCount: rows * 2,
                              },
                            }));
                          }}
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>X向邊距 eX</label>
                        <SteelNumberInput
                          value={model.baseplate.anchorEdgeXMm ?? model.baseplate.anchorEdgeDistMm}
                          onChange={(e) => {
                            const ex = Math.max(20, numChange(e.target.value, 75));
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                anchorEdgeXMm: ex,
                                anchorEdgeDistMm: ex,
                              },
                            }));
                          }}
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>Y向邊距 eY</label>
                        <SteelNumberInput
                          value={model.baseplate.anchorEdgeYMm ?? model.baseplate.anchorEdgeDistMm}
                          onChange={(e) => {
                            const ey = Math.max(20, numChange(e.target.value, 75));
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                anchorEdgeYMm: ey,
                              },
                            }));
                          }}
                          className={INPUT_CLS}
                        />
                      </div>
                    </div>
                  )}

                  {/* Mode 2: Four-side X+Y Perimeter */}
                  {bpRes.anchorLayoutMode === 'perimeter' && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className={LABEL_CLS}>X向每邊支數 (上下排)</label>
                        <SteelNumberInput
                          min="2"
                          max="8"
                          value={model.baseplate.anchorColsX ?? 4}
                          onChange={(e) => {
                            const nx = Math.max(2, Math.min(8, Math.round(numChange(e.target.value, 4))));
                            const ny = Math.max(model.baseplate.anchorRowsY ?? 4, 2);
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                anchorColsX: nx,
                                anchorTotalCount: Math.max(2 * nx + 2 * ny - 4, 4),
                              },
                            }));
                          }}
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>Y向每邊支數 (左右排)</label>
                        <SteelNumberInput
                          min="2"
                          max="8"
                          value={model.baseplate.anchorRowsY ?? 4}
                          onChange={(e) => {
                            const ny = Math.max(2, Math.min(8, Math.round(numChange(e.target.value, 4))));
                            const nx = Math.max(model.baseplate.anchorColsX ?? 4, 2);
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                anchorRowsY: ny,
                                anchorTotalCount: Math.max(2 * nx + 2 * ny - 4, 4),
                              },
                            }));
                          }}
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>X向邊距 eX (mm)</label>
                        <SteelNumberInput
                          value={model.baseplate.anchorEdgeXMm ?? model.baseplate.anchorEdgeDistMm}
                          onChange={(e) => {
                            const ex = Math.max(20, numChange(e.target.value, 75));
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                anchorEdgeXMm: ex,
                                anchorEdgeDistMm: ex,
                              },
                            }));
                          }}
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>Y向邊距 eY (mm)</label>
                        <SteelNumberInput
                          value={model.baseplate.anchorEdgeYMm ?? model.baseplate.anchorEdgeDistMm}
                          onChange={(e) => {
                            const ey = Math.max(20, numChange(e.target.value, 75));
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                anchorEdgeYMm: ey,
                              },
                            }));
                          }}
                          className={INPUT_CLS}
                        />
                      </div>
                    </div>
                  )}

                  {/* Mode 3: Free Custom X/Y Coordinates */}
                  {bpRes.anchorLayoutMode === 'custom' && (
                    <div className="space-y-2 border-t border-slate-100 pt-2.5 dark:border-[#1c2636]">
                      <div>
                        <div className="mb-1 text-[10.5px] font-medium text-slate-500 dark:text-[#8494a7]">
                          快速配置範本（套用後可自由拖曳或改座標）
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {(
                            [
                              ['four-corner', '四角4栓'],
                              ['cross-8', '十字8栓'],
                              ['perimeter', '四邊環排'],
                              ['two-side', '雙側8栓'],
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => handleApplyAnchorPreset(key)}
                              className="rounded-[3px] border border-slate-200 bg-slate-50 py-1 text-[10px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {selectedAnchorId && (
                        <div className="flex flex-wrap items-center gap-1 rounded-[4px] border border-blue-200 bg-blue-50/70 p-1.5 dark:border-blue-500/30 dark:bg-blue-950/30">
                          <span className="text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                            對稱鏡像：
                          </span>
                          <button
                            type="button"
                            onClick={() => handleMirrorSelectedAnchor('y')}
                            className="rounded border border-blue-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-500/40 dark:bg-[#0f141c] dark:text-blue-300"
                          >
                            左右 X 鏡像
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMirrorSelectedAnchor('x')}
                            className="rounded border border-blue-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-500/40 dark:bg-[#0f141c] dark:text-blue-300"
                          >
                            上下 Y 鏡像
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMirrorSelectedAnchor('quad')}
                            className="rounded border border-blue-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-500/40 dark:bg-[#0f141c] dark:text-blue-300"
                          >
                            四象限鏡像
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-medium text-slate-500 dark:text-[#8494a7]">
                          各錨栓中心座標 (mm，底板中心為原點)
                        </span>
                        <button
                          type="button"
                          onClick={handleAddAnchor}
                          className="inline-flex items-center gap-0.5 rounded-[3px] border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1]"
                        >
                          <Plus className="h-3 w-3" />
                          新增
                        </button>
                      </div>

                      <div className="max-h-48 space-y-1 overflow-y-auto pr-0.5">
                        {bpRes.anchors.map((a, idx) => {
                          const isSel = selectedAnchorIds.includes(a.id) || selectedAnchorId === a.id;
                          return (
                            <div
                              key={a.id}
                              onClick={(e) => {
                                if (e.shiftKey) {
                                  handleSelectAnchors(
                                    isSel
                                      ? selectedAnchorIds.filter((id) => id !== a.id)
                                      : [...selectedAnchorIds, a.id]
                                  );
                                } else {
                                  handleSelectAnchors([a.id]);
                                }
                              }}
                              className={`grid grid-cols-[26px_1fr_1fr_24px] items-center gap-1 rounded-[4px] border px-1.5 py-1 text-[11px] ${
                                isSel
                                  ? 'border-blue-400 bg-blue-50/70 dark:border-[#38bdf8] dark:bg-[#152236]'
                                  : 'border-slate-200 bg-slate-50/50 dark:border-[#212c3d] dark:bg-[#0a0d13]'
                              }`}
                            >
                              <span className="font-mono text-[10px] font-bold text-slate-500 dark:text-[#8494a7]">
                                #{idx + 1}
                              </span>
                              <div className="flex items-center gap-1">
                                <span className="font-mono text-[10px] text-slate-400">X</span>
                                <SteelNumberInput
                                  step={anchorSnapMm}
                                  value={a.xMm}
                                  onChange={(e) => {
                                    const val = numChange(e.target.value, a.xMm);
                                    const next = bpRes.anchors.map((item) =>
                                      item.id === a.id ? { ...item, xMm: val } : { ...item }
                                    );
                                    handleChangeCustomAnchors(next);
                                  }}
                                  className="h-6 w-full rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono text-[11px] text-slate-900 dark:border-[#212c3d] dark:bg-[#0f141c] dark:text-[#f1f5f9]"
                                />
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="font-mono text-[10px] text-slate-400">Y</span>
                                <SteelNumberInput
                                  step={anchorSnapMm}
                                  value={a.yMm}
                                  onChange={(e) => {
                                    const val = numChange(e.target.value, a.yMm);
                                    const next = bpRes.anchors.map((item) =>
                                      item.id === a.id ? { ...item, yMm: val } : { ...item }
                                    );
                                    handleChangeCustomAnchors(next);
                                  }}
                                  className="h-6 w-full rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono text-[11px] text-slate-900 dark:border-[#212c3d] dark:bg-[#0f141c] dark:text-[#f1f5f9]"
                                />
                              </div>
                              <button
                                type="button"
                                disabled={bpRes.anchors.length <= 2}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteAnchor(a.id);
                                }}
                                title="刪除此錨栓"
                                className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 台灣規範 §10.10 & 混凝土結構設計規範 第十七章 錨栓專章參數 */}
                  <div className="space-y-2 border-t border-slate-100 pt-2.5 dark:border-[#1c2636]">
                    <div className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-400">
                      混凝土規範 第十七章（錨栓專章）與 §10.10 參數
                    </div>

                    <div>
                      <label className={LABEL_CLS}>錨栓型式 (§17.1.2)</label>
                      <select
                        value={bpRes.concreteCh17.installType}
                        onChange={(e) =>
                          setModel((p) => ({
                            ...p,
                            baseplate: {
                              ...p.baseplate,
                              anchorInstallType: e.target.value as AnchorInstallType,
                            },
                          }))
                        }
                        className={SELECT_CLS}
                      >
                        {ANCHOR_INSTALL_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div
                      className={
                        !bpRes.concreteCh17.isCastIn || bpRes.concreteCh17.installType === 'cast_hook'
                          ? 'grid grid-cols-2 gap-2'
                          : 'grid grid-cols-1 gap-2'
                      }
                    >
                      <div>
                        <label className={LABEL_CLS}>輔助鋼筋 (表17.5.3b/7.2.5)</label>
                        <select
                          value={bpRes.concreteCh17.supplementaryReinf}
                          onChange={(e) =>
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                supplementaryReinf: e.target.value as AnchorSupplementaryReinf,
                              },
                            }))
                          }
                          className={SELECT_CLS}
                        >
                          <option value="none">無輔助鋼筋 (ψc,V=1.0)</option>
                          <option value="d13">D13+邊緣鋼筋 (ψc,V=1.2)</option>
                          <option value="d13_stirrup100">D13+箍筋≤10cm (ψc,V=1.4)</option>
                        </select>
                      </div>
                      {!bpRes.concreteCh17.isCastIn ? (
                        <div>
                          <label className={LABEL_CLS}>後置分類 (表17.5.3b/c)</label>
                          <select
                            value={bpRes.concreteCh17.postInstallCategory}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                baseplate: {
                                  ...p.baseplate,
                                  postInstallCategory: Number(e.target.value) as 1 | 2 | 3,
                                },
                              }))
                            }
                            className={SELECT_CLS}
                          >
                            <option value={1}>分類 1（低敏感/高可靠）</option>
                            <option value={2}>分類 2（中敏感/中可靠）</option>
                            <option value={3}>分類 3（高敏感/低可靠）</option>
                          </select>
                        </div>
                      ) : bpRes.concreteCh17.installType === 'cast_hook' ? (
                        <div>
                          <label className={LABEL_CLS}>彎鉤長 eh (mm, 3~4.5da)</label>
                          <SteelNumberInput
                            value={model.baseplate.anchorHookEhMm ?? model.baseplate.anchorDiaMm * 4}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                baseplate: {
                                  ...p.baseplate,
                                  anchorHookEhMm: Math.max(20, numChange(e.target.value, p.baseplate.anchorDiaMm * 4)),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                      ) : null}
                    </div>

                    {bpRes.concreteCh17.adhesiveApplicable && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className={LABEL_CLS}>黏結環境 (表17.6.5.2.5)</label>
                          <select
                            value={model.baseplate.adhesiveEnv ?? 'indoor_dry'}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                baseplate: {
                                  ...p.baseplate,
                                  adhesiveEnv: e.target.value as AnchorAdhesiveEnv,
                                },
                              }))
                            }
                            className={SELECT_CLS}
                          >
                            <option value="indoor_dry">室內乾燥 (τcr=21.4 kgf/cm²)</option>
                            <option value="outdoor_wet">室外潮濕 (τcr=14.3 kgf/cm²)</option>
                          </select>
                        </div>
                        <div>
                          <label className={LABEL_CLS}>持續拉力比 (§17.5.2.2)</label>
                          <SteelNumberInput
                            step="0.05"
                            min="0"
                            max="1"
                            value={model.baseplate.sustainedTensionRatio ?? 0.3}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                baseplate: {
                                  ...p.baseplate,
                                  sustainedTensionRatio: Math.max(0, Math.min(1, numChange(e.target.value, 0.3))),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 pt-0.5">
                      <label
                        title="勾選＝開裂混凝土（ψc,N=1.00、ψc,P=1.00，設計較保守）；取消勾選＝未開裂混凝土（ψc,N=1.25/1.40、ψc,P=1.40）"
                        className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-700 dark:text-[#cbd5e1]"
                      >
                        <input
                          type="checkbox"
                          checked={bpRes.concreteCh17.concreteCracked}
                          onChange={(e) =>
                            setModel((p) => ({
                              ...p,
                              baseplate: { ...p.baseplate, concreteCracked: e.target.checked },
                            }))
                          }
                          className="rounded border-slate-300"
                        />
                        <span>
                          假設混凝土開裂 (§17.6.2.5)
                          <span
                            className={`ml-1 font-mono text-[10px] font-semibold ${
                              bpRes.concreteCh17.concreteCracked
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            [
                            {bpRes.concreteCh17.concreteCracked
                              ? '已開裂 · ψc,N=1.00'
                              : `未開裂 · ψc,N=${bpRes.concreteCh17.psiCN.toFixed(2)}`}
                            ]
                          </span>
                        </span>
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                        <input
                          type="checkbox"
                          checked={bpRes.concreteCh17.seismicDesign}
                          onChange={(e) =>
                            setModel((p) => ({
                              ...p,
                              baseplate: { ...p.baseplate, seismicDesignCh17: e.target.checked },
                            }))
                          }
                          className="rounded border-slate-300"
                        />
                        耐震設計 (§17.10 ×0.75)
                      </label>
                    </div>

                    <div>
                      <label className={LABEL_CLS}>接觸面條件 (§10.10.2 摩擦係數 μ)</label>
                      <select
                        value={bpRes.contactSurfaceType}
                        onChange={(e) => {
                          const ct = e.target.value as BasePlateContactType;
                          const mu = ct === 'embedded' ? 0.9 : ct === 'flush' ? 0.7 : 0.55;
                          setModel((p) => ({
                            ...p,
                            baseplate: {
                              ...p.baseplate,
                              contactSurfaceType: ct,
                              frictionCoeff: mu,
                              groutThicknessMm: ct === 'grout_above' ? (p.baseplate.groutThicknessMm || 50) : 0,
                            },
                          }));
                        }}
                        className={SELECT_CLS}
                      >
                        <option value="grout_above">無收縮水泥層灌漿面（μ = 0.55 · §17.7.1.2.1 抗剪 ×0.80）</option>
                        <option value="flush">與混凝土表面齊平（μ = 0.70）</option>
                        <option value="embedded">埋置深度大於底板厚（μ = 0.90）</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={LABEL_CLS}>剪力傳遞方式 (§10.10.2/§17.11)</label>
                        <select
                          value={bpRes.shearTransferMode}
                          onChange={(e) =>
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                shearTransferMode: e.target.value as BasePlateShearMode,
                              },
                            }))
                          }
                          className={SELECT_CLS}
                        >
                          <option value="anchor_only">錨栓直接抗剪（不計底板摩擦）</option>
                          <option value="anchor_friction">扣除底板摩擦＋錨栓抗剪</option>
                          <option value="shear_lug">配置剪力榫 (Shear Lug)</option>
                        </select>
                      </div>
                      {bpRes.shearTransferMode === 'shear_lug' ? (
                        <div>
                          <label className={LABEL_CLS}>剪力榫深 hsl (mm)</label>
                          <SteelNumberInput
                            min="50"
                            value={model.baseplate.shearLugDepthMm ?? 150}
                            onChange={(e) =>
                              setModel((p) => ({
                                ...p,
                                baseplate: {
                                  ...p.baseplate,
                                  shearLugDepthMm: Math.max(50, numChange(e.target.value, 150)),
                                },
                              }))
                            }
                            className={INPUT_CLS}
                          />
                        </div>
                      ) : (
                        <div className="flex items-end pb-1">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-700 dark:text-[#cbd5e1]">
                            <input
                              type="checkbox"
                              checked={model.baseplate.anchorThreadsInShearPlane ?? true}
                              onChange={(e) =>
                                setModel((p) => ({
                                  ...p,
                                  baseplate: {
                                    ...p.baseplate,
                                    anchorThreadsInShearPlane: e.target.checked,
                                  },
                                }))
                              }
                              className="rounded border-slate-300"
                            />
                            螺紋在剪力面 (0.40Fu)
                          </label>
                        </div>
                      )}
                    </div>
                    {bpRes.shearTransferMode === 'shear_lug' && (
                      <div>
                        <label className={LABEL_CLS}>剪力榫寬 bsl (mm, §17.11.2)</label>
                        <SteelNumberInput
                          min="80"
                          value={model.baseplate.shearLugWidthMm ?? 300}
                          onChange={(e) =>
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                shearLugWidthMm: Math.max(80, numChange(e.target.value, 300)),
                              },
                            }))
                          }
                          className={INPUT_CLS}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </aside>

            <section className="space-y-4 min-w-0">
              <div className="space-y-1.5 rounded-[6px] border border-sky-200 bg-sky-50/70 px-3.5 py-2 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <span className="inline-block h-2 w-2 rounded-full bg-sky-500" />
                    {bpRes.femSupportMode === 'winkler'
                      ? '計算模式：Winkler 僅受壓彈性基礎（僅受壓地基彈簧＋僅受拉錨栓）＋ 2D 板 FEM 分析'
                      : '計算模式：剛性底板線性彈性接觸（僅受壓混凝土＋僅受拉錨栓）＋ 2D 板 FEM 彎矩分析'}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-sky-700 dark:text-sky-300">
                    {/* Support Mode Toggle: Rigid Contact vs Winkler Elastic Foundation */}
                    <div className="inline-flex items-center overflow-hidden rounded border border-sky-300/80 bg-white/80 dark:border-sky-700/70 dark:bg-[#0f172a]">
                      <span className="px-1.5 py-0.5 font-sans text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                        接觸模式
                      </span>
                      {(
                        [
                          ['rigid_contact', '剛性接觸'],
                          ['winkler', 'Winkler 彈性基礎'],
                        ] as const
                      ).map(([modeId, label]) => {
                        const active = (model.baseplate.femSupportMode ?? 'rigid_contact') === modeId;
                        return (
                          <button
                            key={modeId}
                            type="button"
                            onClick={() =>
                              setModel((p) => ({
                                ...p,
                                baseplate: { ...p.baseplate, femSupportMode: modeId },
                              }))
                            }
                            className={`px-1.5 py-0.5 font-sans text-[10.5px] font-bold transition-colors ${
                              active
                                ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                                : 'text-sky-700 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-sky-900/60'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Winkler Subgrade Modulus ks Input */}
                    {(model.baseplate.femSupportMode ?? 'rigid_contact') === 'winkler' && (
                      <label className="inline-flex items-center gap-1 rounded border border-sky-300/80 bg-white/85 px-1.5 py-0.5 dark:border-sky-700/70 dark:bg-[#0f172a]">
                        <span className="font-sans text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                          ks
                        </span>
                        <input
                          type="number"
                          min={50}
                          max={50000}
                          step={50}
                          value={
                            model.baseplate.femWinklerKsKgfCm3 !== undefined &&
                            model.baseplate.femWinklerKsKgfCm3 > 0
                              ? Math.round(model.baseplate.femWinklerKsKgfCm3)
                              : ''
                          }
                          placeholder={`${Math.round(bpRes.femWinklerKsNPerMm3 * 101.97162)}`}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            setModel((p) => ({
                              ...p,
                              baseplate: {
                                ...p.baseplate,
                                femWinklerKsKgfCm3:
                                  raw === '' ? undefined : Math.max(50, Number(raw) || 0),
                              },
                            }));
                          }}
                          title="混凝土基座反力模數 ks (kgf/cm³)，留空則自動採 Ec / max(ha, 300mm)"
                          className="w-14 bg-transparent text-right font-mono text-[10.5px] font-bold text-slate-900 outline-none placeholder:text-slate-400 dark:text-sky-100 dark:placeholder:text-slate-500"
                        />
                        <span className="text-[9.5px] text-slate-500 dark:text-slate-400">kgf/cm³</span>
                      </label>
                    )}

                    {/* Mesh Type Toggle: Anchor-Conforming Smoothed vs Structured Orthogonal */}
                    <div className="inline-flex items-center overflow-hidden rounded border border-sky-300/80 bg-white/80 dark:border-sky-700/70 dark:bg-[#0f172a]">
                      <span className="px-1.5 py-0.5 font-sans text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                        網格型式
                      </span>
                      {(
                        [
                          ['smoothed_anchor', '錨栓貼合平滑'],
                          ['structured', '正交'],
                        ] as const
                      ).map(([mType, label]) => {
                        const active = (model.baseplate.femMeshType ?? 'smoothed_anchor') === mType;
                        return (
                          <button
                            key={mType}
                            type="button"
                            onClick={() =>
                              setModel((p) => ({
                                ...p,
                                baseplate: { ...p.baseplate, femMeshType: mType },
                              }))
                            }
                            className={`px-1.5 py-0.5 font-sans text-[10.5px] font-bold transition-colors ${
                              active
                                ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                                : 'text-sky-700 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-sky-900/60'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Mesh Density Toggle */}
                    <div className="inline-flex items-center overflow-hidden rounded border border-sky-300/80 bg-white/80 dark:border-sky-700/70 dark:bg-[#0f172a]">
                      <span className="px-1.5 py-0.5 font-sans text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                        密度
                      </span>
                      {([16, 24, 30] as const).map((sz) => {
                        const normalizedMeshSize =
                          model.baseplate.femMeshSize === 16 ||
                          model.baseplate.femMeshSize === 24 ||
                          model.baseplate.femMeshSize === 30
                            ? model.baseplate.femMeshSize
                            : 30;
                        const active = normalizedMeshSize === sz;
                        return (
                          <button
                            key={sz}
                            type="button"
                            onClick={() =>
                              setModel((p) => ({
                                ...p,
                                baseplate: { ...p.baseplate, femMeshSize: sz },
                              }))
                            }
                            className={`px-1.5 py-0.5 text-[10.5px] font-bold transition-colors ${
                              active
                                ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                                : 'text-sky-700 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-sky-900/60'
                            }`}
                          >
                            {sz}×{sz}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sky-200/70 pt-1 font-mono text-[10.5px] text-sky-800 dark:border-sky-900/50 dark:text-sky-300">
                  <span>
                    Mxx={knToTonf(bpRes.femMxxKNmPerM).toFixed(2)} / Myy={knToTonf(bpRes.femMyyKNmPerM).toFixed(2)} tonf·m/m ({bpRes.femMxxKNmPerM.toFixed(1)} / {bpRes.femMyyKNmPerM.toFixed(1)} kN·m/m) · δmax={bpRes.femMaxDeflectionMm.toFixed(2)} mm
                  </span>
                  <span>
                    {bpRes.femSupportMode === 'winkler'
                      ? `Winkler 峰值承壓 q_max=${formatStress(bpRes.femWinklerQMaxMpa, 2)} · ks=${(bpRes.femWinklerKsNPerMm3 * 101.97162).toFixed(0)} kgf/cm³ · 迭代 ${bpRes.femWinklerIterations} 次`
                      : `網格 ${bpRes.femMeshLabel}（${bpRes.femMeshType === 'smoothed_anchor' ? '等參 Q4 錨栓貼合平滑' : '正交 Q4'}）`}
                  </span>
                </div>
              </div>
              <BasePlateAutoDesignPanel
                input={model.baseplate}
                method={model.designMethod}
                unit={model.unitSystem}
                onApply={(nextInput, label) => {
                  setModel((p) => ({ ...p, baseplate: nextInput }));
                  showToast(`已套用自動設計：${label}`);
                }}
              />
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    2D FEM 需求板厚 tp,req
                  </div>
                  <div
                    className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                      bpRes.plateThicknessRatio <= 1
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {bpRes.tpReqMm.toFixed(1)} mm
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    配置 {model.baseplate.plateThicknessMm} mm ({bpRes.plateThicknessRatio.toFixed(2)}) · M={formatUnitMoment(bpRes.femMDesignKNmPerM, 2)}
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    {bpRes.femSupportMode === 'winkler'
                      ? 'Winkler 支承應力 q,max'
                      : '線性彈性支承應力 fp,max'}
                  </div>
                  <div
                    className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                      (bpRes.femSupportMode === 'winkler'
                        ? bpRes.femWinklerQMaxMpa / Math.max(bpRes.fpMaxMpa, 1e-6)
                        : bpRes.bearingRatio) <= 1
                        ? 'text-blue-700 dark:text-[#38bdf8]'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatStress(
                      bpRes.femSupportMode === 'winkler'
                        ? bpRes.femWinklerQMaxMpa
                        : bpRes.bearingStressMpa,
                      1
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    {bpRes.femSupportMode === 'winkler'
                      ? `限值 ${formatStress(bpRes.fpMaxMpa, 1)} · 剛性對照 ${formatStress(bpRes.bearingStressMpa, 1)}`
                      : `限值 ${formatStress(bpRes.fpMaxMpa, 1)} · 受壓 ${(bpRes.compressionAreaRatio * 100).toFixed(0)}% (Y=${bpRes.bearingLengthYMm.toFixed(0)}mm)`}
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    受拉錨栓總拉力 Tu
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-[#f1f5f9]">
                    {formatForce(bpRes.tensionForceTuKN, model.unitSystem)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    單栓最大 {formatForce(bpRes.maxSingleAnchorTensionKN, model.unitSystem, 0)} · {bpRes.ductilityCheckOk ? '§10.10 韌性OK' : '§10.10 韌性不足'}
                  </div>
                </div>

                <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#151c27]">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8494a7]">
                    綜合判定狀態
                  </div>
                  <div
                    className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                      bpRes.overallPass
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {bpRes.governingRatio.toFixed(3)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                    {bpRes.caseLabel}
                  </div>
                </div>
              </div>

              <div className="rounded-[6px] border border-slate-200 bg-white p-2 dark:border-[#212c3d] dark:bg-[#0f141c]">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-1 pb-1.5 text-[11px] dark:border-[#1c2636]">
                  <span className="text-slate-500 dark:text-[#8494a7]">
                    {bpSectionViewMode === '3d'
                      ? '互動調整：左側拖曳空白處窗選錨栓（Shift 加選）、拖曳群組移動／雙擊新增 · 右側拖曳旋轉 3D 剖面'
                      : '互動調整：左側拖曳空白處窗選多支錨栓（Shift 加選）、拖曳同步移動，雙擊底板新增錨栓'}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="inline-flex items-center gap-1 text-[10.5px] text-slate-500 dark:text-[#8494a7]">
                      格線吸附
                      <select
                        value={anchorSnapMm}
                        onChange={(e) => setAnchorSnapMm(Number(e.target.value))}
                        className="h-6 rounded-[3px] border border-slate-300 bg-white px-1 font-mono text-[10.5px] text-slate-800 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                      >
                        <option value={1}>1 mm</option>
                        <option value={5}>5 mm</option>
                        <option value={10}>10 mm</option>
                        <option value={25}>25 mm</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleSelectAnchors(bpRes.anchors.map((a) => a.id))}
                      className="h-6 rounded-[3px] border border-slate-300 bg-slate-50 px-2 text-[10.5px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                    >
                      全選錨栓
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleColumnOrientation()}
                      className="inline-flex h-6 items-center gap-1 rounded-[3px] border border-slate-300 bg-slate-50 px-2 text-[10.5px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                    >
                      <RotateCw className="h-3 w-3" />
                      鋼柱旋轉 ({bpRes.columnOrientation}→{bpRes.columnOrientation === 'X' ? 'Y' : 'X'})
                    </button>
                    <button
                      type="button"
                      onClick={handleAddAnchor}
                      className="inline-flex h-6 items-center gap-0.5 rounded-[3px] border border-slate-300 bg-slate-50 px-2 text-[10.5px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                    >
                      <Plus className="h-3 w-3" />
                      新增錨栓
                    </button>
                    {selectedAnchorIds.length === 1 && selectedAnchorId && (
                      <button
                        type="button"
                        onClick={() => handleMirrorSelectedAnchor('quad')}
                        className="h-6 rounded-[3px] border border-blue-300 bg-blue-50 px-2 text-[10.5px] font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-500/40 dark:bg-blue-950/40 dark:text-blue-300"
                      >
                        四象限鏡像
                      </button>
                    )}
                    {selectedAnchorIds.length > 0 && bpRes.totalAnchorCount - selectedAnchorIds.length >= 2 && (
                      <button
                        type="button"
                        onClick={handleDeleteSelectedAnchors}
                        className="inline-flex h-6 items-center gap-0.5 rounded-[3px] border border-red-300 bg-red-50 px-2 text-[10.5px] font-medium text-red-700 hover:bg-red-100 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-300"
                      >
                        <Trash2 className="h-3 w-3" />
                        刪除選取{selectedAnchorIds.length > 1 ? ` (${selectedAnchorIds.length})` : ''}
                      </button>
                    )}
                  </div>
                </div>

                {/* 窗選／選取錨栓群組 X/Y 平移距離控制列 */}
                {selectedAnchorIds.length > 0 && (
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-blue-200 bg-blue-50/70 px-2 py-1 text-[10.5px] dark:border-sky-500/30 dark:bg-[#101c2d]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-[3px] bg-blue-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white dark:bg-sky-500 dark:text-slate-950">
                        已選取 {selectedAnchorIds.length} 支錨栓
                      </span>
                      <div className="inline-flex items-center gap-1">
                        <span className="font-mono font-semibold text-slate-600 dark:text-[#cbd5e1]">ΔX</span>
                        <SteelNumberInput
                          value={anchorShiftXMm}
                          onChange={(e) => setAnchorShiftXMm(numChange(e.target.value, 0))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleTranslateSelectedAnchors(anchorShiftXMm, 0);
                          }}
                          className="h-6 w-14 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono text-[10.5px] text-slate-800 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                        />
                        <span className="font-mono text-[10px] text-slate-400">mm</span>
                        <button
                          type="button"
                          onClick={() => handleTranslateSelectedAnchors(-Math.abs(anchorShiftXMm), 0)}
                          className="h-6 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                          title="向左平移 (-X)"
                        >
                          ← -X
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTranslateSelectedAnchors(Math.abs(anchorShiftXMm), 0)}
                          className="h-6 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                          title="向右平移 (+X)"
                        >
                          +X →
                        </button>
                      </div>
                      <div className="inline-flex items-center gap-1">
                        <span className="font-mono font-semibold text-slate-600 dark:text-[#cbd5e1]">ΔY</span>
                        <SteelNumberInput
                          value={anchorShiftYMm}
                          onChange={(e) => setAnchorShiftYMm(numChange(e.target.value, 0))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleTranslateSelectedAnchors(0, anchorShiftYMm);
                          }}
                          className="h-6 w-14 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono text-[10.5px] text-slate-800 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                        />
                        <span className="font-mono text-[10px] text-slate-400">mm</span>
                        <button
                          type="button"
                          onClick={() => handleTranslateSelectedAnchors(0, -Math.abs(anchorShiftYMm))}
                          className="h-6 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                          title="向下平移 (-Y)"
                        >
                          ↓ -Y
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTranslateSelectedAnchors(0, Math.abs(anchorShiftYMm))}
                          className="h-6 rounded-[3px] border border-slate-300 bg-white px-1.5 font-mono font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#cbd5e1] dark:hover:border-[#38bdf8] dark:hover:text-[#38bdf8]"
                          title="向上平移 (+Y)"
                        >
                          +Y ↑
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleTranslateSelectedAnchors(anchorShiftXMm, anchorShiftYMm)}
                        className="h-6 rounded-[3px] bg-blue-600 px-2 font-medium text-white hover:bg-blue-700 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
                      >
                        同時平移 (ΔX, ΔY)
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectAnchors([])}
                      className="h-6 rounded-[3px] border border-slate-300 bg-white px-2 text-slate-600 hover:text-slate-900 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#94a3b8] dark:hover:text-[#f1f5f9]"
                    >
                      清除選取
                    </button>
                  </div>
                )}

                {/* 右側剖面視角切換列：2D X-Z 剖面 / 3D 斜視角與快速視角預設 */}
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px]">
                  <div className="inline-flex items-center gap-1.5">
                    <span className="font-medium text-slate-500 dark:text-[#8494a7]">剖面視角</span>
                    <div className="inline-flex rounded-[4px] border border-slate-300 bg-slate-100 p-0.5 dark:border-[#212c3d] dark:bg-[#0a0d13]">
                      <button
                        type="button"
                        onClick={() => setBpSectionViewMode('2d')}
                        className={`inline-flex h-5.5 items-center gap-1 rounded-[3px] px-2 font-medium transition-colors ${
                          bpSectionViewMode === '2d'
                            ? 'bg-white text-blue-700 shadow-xs dark:bg-[#1e2c40] dark:text-[#38bdf8]'
                            : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                        }`}
                      >
                        <Layers className="h-3 w-3" />
                        2D 剖面 (X-Z)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBpSectionViewMode('3d')}
                        className={`inline-flex h-5.5 items-center gap-1 rounded-[3px] px-2 font-medium transition-colors ${
                          bpSectionViewMode === '3d'
                            ? 'bg-white text-blue-700 shadow-xs dark:bg-[#1e2c40] dark:text-[#38bdf8]'
                            : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                        }`}
                      >
                        <Box className="h-3 w-3" />
                        3D 斜視角
                      </button>
                    </div>
                  </div>

                  {bpSectionViewMode === '3d' && (
                    <div className="flex flex-wrap items-center gap-1">
                      {BASE_PLATE_3D_PRESETS.map((preset) => {
                        const isActive =
                          Math.abs(bpCamera3D.yawDeg - preset.yawDeg) <= 2 &&
                          Math.abs(bpCamera3D.pitchDeg - preset.pitchDeg) <= 2;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setBpCamera3D({
                                yawDeg: preset.yawDeg,
                                pitchDeg: preset.pitchDeg,
                              })
                            }
                            className={`h-6 rounded-[3px] border px-2 text-[10.5px] font-medium transition-colors ${
                              isActive
                                ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-[#38bdf8] dark:bg-[#152538] dark:text-[#38bdf8]'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#94a3b8] dark:hover:border-[#38bdf8]/60 dark:hover:text-[#e2e8f0]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <BasePlateSvg
                  input={model.baseplate}
                  result={bpRes}
                  unit={model.unitSystem}
                  isDark={isDark}
                  interactive
                  snapMm={anchorSnapMm}
                  selectedAnchorId={selectedAnchorId}
                  selectedAnchorIds={selectedAnchorIds}
                  onSelectAnchor={(id) => handleSelectAnchors(id ? [id] : [])}
                  onSelectAnchors={handleSelectAnchors}
                  onChangeCustomAnchors={handleChangeCustomAnchors}
                  sectionViewMode={bpSectionViewMode}
                  camera3D={bpCamera3D}
                  onChangeCamera3D={setBpCamera3D}
                />
              </div>

              {/* 2D Plate FEM 底板彎矩圖 (Mxx / Myy) 與剪力圖 (Vxx / Vyy)（同 midas Design+ 風格） */}
              <BasePlateFemContourPanel
                input={model.baseplate}
                result={bpRes}
                isDark={isDark}
              />

              {/* 混凝土結構設計規範 第十七章（錨栓專章）各破壞模式強度檢核總覽 */}
              <div className="rounded-[6px] border border-slate-200 bg-white p-3.5 dark:border-[#212c3d] dark:bg-[#0f141c]">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-[#1c2636]">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-[#f1f5f9]">
                      混凝土結構設計規範 第十七章〈混凝土結構用錨栓〉各種強度檢核總覽（表 17.5.2 &amp; §17.8～§17.11）
                    </div>
                    <div className="mt-0.5 font-mono text-[10.5px] text-slate-500 dark:text-[#8494a7]">
                      基座尺寸 {bpRes.concreteCh17.pedestalNMm}×{bpRes.concreteCh17.pedestalBMm}×ha={bpRes.concreteCh17.pedestalHeightMm} mm ·{' '}
                      {ANCHOR_INSTALL_TYPE_OPTIONS.find((o) => o.id === bpRes.concreteCh17.installType)?.shortLabel} ·{' '}
                      {bpRes.concreteCh17.concreteCracked ? '開裂混凝土' : '未開裂混凝土'} ·{' '}
                      φ拉={bpRes.concreteCh17.phiSteelTens.toFixed(2)}/{bpRes.concreteCh17.phiConcBreakoutTens.toFixed(2)} ·{' '}
                      φ剪={bpRes.concreteCh17.phiSteelShear.toFixed(2)}/{bpRes.concreteCh17.phiConcBreakoutShear.toFixed(2)}
                      {bpRes.concreteCh17.seismicDesign ? ' · 耐震 ×0.75 (§17.10)' : ''}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                      bpRes.concreteCh17.overallPass
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                        : 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-400'
                    }`}
                  >
                    {bpRes.concreteCh17.overallPass ? '第17章全項 PASS' : '第17章檢核 NG'} (最大 D/C{' '}
                    {bpRes.concreteCh17.governingRatio.toFixed(2)})
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {bpRes.concreteCh17.modes.map((m) => {
                    const isTensionBreakoutCard = m.id === 'ch17-conc-breakout-tens';
                    return (
                      <div
                        key={m.id}
                        className={`rounded-[4px] border p-2.5 text-[11px] transition-colors ${
                          !m.applicable
                            ? 'border-slate-100 bg-slate-50/50 opacity-65 dark:border-[#1c2636] dark:bg-[#0a0d13]/50'
                            : isTensionBreakoutCard && showCh17BreakoutDetail
                              ? m.pass
                                ? 'border-sky-400 bg-sky-50/40 ring-1 ring-sky-200 dark:border-sky-500/60 dark:bg-sky-950/20 dark:ring-sky-500/20'
                                : 'border-red-400 bg-red-50/70 ring-1 ring-red-200 dark:border-red-500/60 dark:bg-red-950/30 dark:ring-red-500/20'
                              : m.pass
                                ? 'border-slate-200 bg-slate-50/70 dark:border-[#212c3d] dark:bg-[#151c27]/70'
                                : 'border-red-300 bg-red-50/60 dark:border-red-500/40 dark:bg-red-950/25'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="font-semibold text-slate-900 dark:text-[#f1f5f9] leading-tight">
                            {m.name}
                          </div>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                              !m.applicable
                                ? 'bg-slate-200/70 text-slate-500 dark:bg-[#1e293b] dark:text-[#8494a7]'
                                : m.pass
                                  ? 'bg-emerald-100/80 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                                  : 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-400'
                            }`}
                          >
                            {!m.applicable ? '不適用' : `${m.pass ? 'OK' : 'NG'} ${m.ratio.toFixed(2)}`}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-[#8494a7]">
                          {m.codeRef}
                        </div>
                        <div className="mt-1.5 space-y-0.5 font-mono text-[10.5px]">
                          <div className="text-slate-700 dark:text-[#cbd5e1]">需求：{m.demandLabel}</div>
                          <div className="text-blue-700 dark:text-[#38bdf8]">容量：{m.capacityLabel}</div>
                          {m.note && (
                            <div className="pt-0.5 text-[10px] leading-snug text-slate-500 dark:text-[#8494a7]">
                              {m.note}
                            </div>
                          )}
                        </div>
                        {isTensionBreakoutCard && (
                          <button
                            type="button"
                            onClick={() => setShowCh17BreakoutDetail((v) => !v)}
                            className="mt-2 flex w-full items-center justify-between rounded border border-sky-200 bg-white/90 px-2 py-1 text-[10.5px] font-semibold text-sky-700 transition-colors hover:bg-sky-50 dark:border-sky-500/35 dark:bg-[#0f141c] dark:text-sky-300 dark:hover:bg-sky-950/40"
                          >
                            <span>
                              {showCh17BreakoutDetail ? '收合 §17.6.2 詳細計算核對表' : '展開 §17.6.2 詳細計算核對表'}
                            </span>
                            {showCh17BreakoutDetail ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* §17.6.2 混凝土拉破強度 (φNcbg) 逐項規範核對明細 */}
                {showCh17BreakoutDetail && (() => {
                  const bd = bpRes.concreteCh17.tensionBreakoutDetail;
                  const ch17 = bpRes.concreteCh17;
                  const isCastIn = ch17.installType.startsWith('cast_');
                  const hefInCm = bd.hefInputMm / 10;
                  const hefEffCm = bd.hefEffectiveMm / 10;
                  const critEdgeInCm = 1.5 * hefInCm;
                  const critEdgeEffCm = 1.5 * hefEffCm;
                  const aNcoCm2 = bd.aNcoMm2 / 100;
                  const aNcRawCm2 = bd.aNcRawUnionMm2 / 100;
                  const aNcCapCm2 = bd.aNcCapMm2 / 100;
                  const aNcCm2 = bd.aNcMm2 / 100;
                  const areaRatio = bd.aNcMm2 / Math.max(bd.aNcoMm2, 1);
                  const fcInKgf = mpaToKgfCm2(bd.fcInputMpa);
                  const fcLimKgf = mpaToKgfCm2(bd.fcLimitMpa);
                  const fcEffKgf = mpaToKgfCm2(bd.fcEffMpa);
                  const nbTonf = knToTonf(bd.nbKN);
                  const nbKgf = nbTonf * 1000;
                  const ncbgTonf = knToTonf(bd.ncbgKN);
                  const phiNcbgTonf = knToTonf(bd.phiNcbgKN);
                  const totalTensTonf = knToTonf(bd.totalTensionKN);
                  const caMinCm = bd.caMinTensMm / 10;
                  const eNxCm = bd.eNxMm / 10;
                  const eNyCm = bd.eNyMm / 10;
                  const cacCm = bd.cacMm / 10;
                  const installLabel =
                    ANCHOR_INSTALL_TYPE_OPTIONS.find((o) => o.id === ch17.installType)?.shortLabel ?? ch17.installType;
                  const hasSuppReinf = (model.baseplate.supplementaryReinf ?? 'd13') !== 'none';

                  const detailRows: Array<{
                    idx: string;
                    code: string;
                    title: string;
                    formula: string;
                    calc: string;
                    value: string;
                  }> = [
                    {
                      idx: '1',
                      code: '§17.6.2.1.2',
                      title: '受拉錨栓群與有效埋深 hef 縮減檢核',
                      formula: '若錨栓群有 ≥ 3 個基座邊距 ca < 1.5·hef，則 hef 須縮減為 max(ca,max/1.5, s_max/3)',
                      calc: `${
                        bd.isReferenceGroup
                          ? `目前無淨拉力，以全組 n = ${bd.nTens} 支錨栓計算基準容量`
                          : `受拉錨栓群共 n = ${bd.nTens} 支（總拉力 Nua,g = ${totalTensTonf.toFixed(2)} tonf）`
                      }；原始 hef = ${hefInCm.toFixed(1)} cm（1.5·hef = ${critEdgeInCm.toFixed(1)} cm）；四向基座邊距：左 ${(bd.edgeLeftMm / 10).toFixed(1)} / 右 ${(bd.edgeRightMm / 10).toFixed(1)} / 下 ${(bd.edgeBottomMm / 10).toFixed(1)} / 上 ${(bd.edgeTopMm / 10).toFixed(1)} cm（共 ${bd.tightEdgeCount} 邊 < 1.5·hef）。${
                        bd.hefReducedByEdges
                          ? `達 ≥ 3 邊條件，縮減取 max(${(bd.caMaxTightMm / 10).toFixed(1)}/1.5 = ${(bd.caMaxTightMm / 15).toFixed(2)}, ${(bd.tensMaxSpacingMm / 10).toFixed(1)}/3 = ${(bd.tensMaxSpacingMm / 30).toFixed(2)}) ⇒ hef,eff = ${hefEffCm.toFixed(2)} cm（1.5·hef,eff = ${critEdgeEffCm.toFixed(2)} cm）`
                          : `未達 3 邊小於 1.5·hef，免縮減 ⇒ hef,eff = ${hefEffCm.toFixed(1)} cm（1.5·hef = ${critEdgeEffCm.toFixed(1)} cm）`
                      }`,
                      value: `hef = ${hefEffCm.toFixed(2)} cm`,
                    },
                    {
                      idx: '2',
                      code: '§17.6.2.1.4',
                      title: '單栓標準投影面積 ANco 與受拉群投影面積 ANc',
                      formula: 'ANco = 9·hef²；ANc = 受拉群各栓 ±1.5·hef 投影聯集（受基座 N2×B2 裁切）≤ n·ANco',
                      calc: `ANco = 9 × (${hefEffCm.toFixed(2)})² = ${aNcoCm2.toFixed(1)} cm²；基座尺寸 ${(ch17.pedestalNMm / 10).toFixed(1)}×${(ch17.pedestalBMm / 10).toFixed(1)} cm，受拉群外包投影範圍 ${(bd.projSpanXMm / 10).toFixed(1)}×${(bd.projSpanYMm / 10).toFixed(1)} cm，精確矩形聯集面積 ANc,raw = ${aNcRawCm2.toFixed(1)} cm²；群組上限 n·ANco = ${bd.nTens} × ${aNcoCm2.toFixed(1)} = ${aNcCapCm2.toFixed(1)} cm² ⇒ 取 ANc = ${aNcCm2.toFixed(1)} cm² ⇒ 比值 ANc/ANco = ${aNcCm2.toFixed(1)} / ${aNcoCm2.toFixed(1)} = ${areaRatio.toFixed(3)}`,
                      value: `ANc/ANco = ${areaRatio.toFixed(3)}`,
                    },
                    {
                      idx: '3',
                      code: bd.useDeepCastFormula ? '§17.6.2.2 (式17.6.2.2.3)' : '§17.6.2.2 (式17.6.2.2.1)',
                      title: '單支錨栓混凝土基本拉破強度 Nb（公制 kgf · cm）',
                      formula: bd.useDeepCastFormula
                        ? "預埋擴頭且 28 cm ≤ hef ≤ 63.5 cm：Nb = 5.8 · λa · √fc' · hef^(5/3) (kgf)"
                        : "一般埋深：Nb = kc · λa · √fc' · hef^1.5 (kgf)（預埋式 kc=10，後置式 kc=7）",
                      calc: `§17.3.1 混凝土強度上限：fc' = ${fcInKgf.toFixed(0)} kgf/cm² ≤ ${fcLimKgf.toFixed(0)} kgf/cm² ⇒ 採 fc',eff = ${fcEffKgf.toFixed(0)} kgf/cm²；輕質混凝土係數 λa = ${bd.lambdaA.toFixed(2)}（${installLabel}）。代入：Nb = ${
                        bd.useDeepCastFormula
                          ? `5.8 × ${bd.lambdaA.toFixed(2)} × √${fcEffKgf.toFixed(0)} × (${hefEffCm.toFixed(2)})^(5/3)`
                          : `${bd.kc} × ${bd.lambdaA.toFixed(2)} × √${fcEffKgf.toFixed(0)} × (${hefEffCm.toFixed(2)})^1.5`
                      } = ${nbKgf.toFixed(0)} kgf = ${nbTonf.toFixed(2)} tonf`,
                      value: `Nb = ${nbTonf.toFixed(2)} tonf`,
                    },
                    {
                      idx: '4',
                      code: '§17.6.2.3',
                      title: '拉力偏心修正因數 ψec,N（雙向分別計算相乘）',
                      formula: "ψec,Nx = 1 / [1 + e'Nx / (1.5·hef)] ≤ 1.0；ψec,Ny = 1 / [1 + e'Ny / (1.5·hef)] ≤ 1.0；ψec,N = ψec,Nx · ψec,Ny",
                      calc:
                        bd.nTens <= 1
                          ? '僅 1 支受拉錨栓（單栓無群組拉力合力偏心），直接取 ψec,N = 1.000'
                          : `受拉群拉力合力中心相對幾何形心偏心：e'Nx = ${eNxCm.toFixed(2)} cm ⇒ ψec,Nx = 1 / [1 + ${eNxCm.toFixed(2)} / ${critEdgeEffCm.toFixed(2)}] = ${bd.psiEcNx.toFixed(3)}；e'Ny = ${eNyCm.toFixed(2)} cm ⇒ ψec,Ny = 1 / [1 + ${eNyCm.toFixed(2)} / ${critEdgeEffCm.toFixed(2)}] = ${bd.psiEcNy.toFixed(3)} ⇒ ψec,N = ${bd.psiEcNx.toFixed(3)} × ${bd.psiEcNy.toFixed(3)} = ${bd.psiEcN.toFixed(3)}`,
                      value: `ψec,N = ${bd.psiEcN.toFixed(3)}`,
                    },
                    {
                      idx: '5',
                      code: '§17.6.2.4',
                      title: '邊距效應修正因數 ψed,N',
                      formula: '若 ca,min ≥ 1.5·hef，取 ψed,N = 1.0；若 ca,min < 1.5·hef，取 ψed,N = 0.7 + 0.3·(ca,min / 1.5·hef)',
                      calc:
                        bd.caMinTensMm >= 1.5 * bd.hefEffectiveMm
                          ? `受拉群最小基座邊距 ca,min = ${caMinCm.toFixed(1)} cm ≥ 1.5·hef = ${critEdgeEffCm.toFixed(2)} cm ⇒ ψed,N = 1.000`
                          : `受拉群最小基座邊距 ca,min = ${caMinCm.toFixed(1)} cm < 1.5·hef = ${critEdgeEffCm.toFixed(2)} cm ⇒ ψed,N = 0.7 + 0.3 × (${caMinCm.toFixed(1)} / ${critEdgeEffCm.toFixed(2)}) = ${bd.psiEdN.toFixed(3)}`,
                      value: `ψed,N = ${bd.psiEdN.toFixed(3)}`,
                    },
                    {
                      idx: '6',
                      code: '§17.6.2.5 & §17.6.2.6',
                      title: '混凝土開裂修正 ψc,N 與劈裂修正 ψcp,N',
                      formula: 'ψc,N = 1.0(開裂) / 1.25(未開裂預埋) / 1.40(未開裂後置)；ψcp,N = 1.0(預埋或開裂或具輔助鋼筋) 或 max(ca,min/cac, 1.5·hef/cac) ≤ 1.0',
                      calc: `混凝土狀態為「${ch17.concreteCracked ? '開裂混凝土' : '未開裂混凝土'}」且為${isCastIn ? '預埋式錨栓' : '後置式錨栓'} ⇒ ψc,N = ${bd.psiCN.toFixed(2)}；${
                        isCastIn || ch17.concreteCracked || hasSuppReinf
                          ? `因${isCastIn ? '預埋式錨栓' : ch17.concreteCracked ? '開裂混凝土' : '已配置輔助鋼筋'}，免計無輔助鋼筋劈裂折減 ⇒ ψcp,N = 1.000`
                          : `臨界劈裂邊距 cac = ${cacCm.toFixed(1)} cm，ca,min = ${caMinCm.toFixed(1)} cm ⇒ ψcp,N = ${
                              bd.caMinTensMm >= bd.cacMm
                                ? '1.000 (ca,min ≥ cac)'
                                : `max(${caMinCm.toFixed(1)}/${cacCm.toFixed(1)}, ${critEdgeEffCm.toFixed(2)}/${cacCm.toFixed(1)}) = ${bd.psiCpN.toFixed(3)}`
                            }`
                      }`,
                      value: `ψc,N=${bd.psiCN.toFixed(2)} · ψcp,N=${bd.psiCpN.toFixed(3)}`,
                    },
                    {
                      idx: '7',
                      code: ch17.seismicDesign ? '§17.6.2.1 / 表17.5.3b / §17.10.5.4' : '§17.6.2.1 / 表17.5.3b',
                      title: '標稱拉破強度 Ncbg、設計強度 φNcbg 與 D/C 判定',
                      formula: ch17.seismicDesign
                        ? 'Ncbg = (ANc/ANco)·ψec,N·ψed,N·ψc,N·ψcp,N·Nb；設計強度 φNcbg = 0.75(耐震 §17.10.5.4) × φ × Ncbg'
                        : 'Ncbg = (ANc/ANco)·ψec,N·ψed,N·ψc,N·ψcp,N·Nb；設計強度 φNcbg = φ × Ncbg',
                      calc: `Ncbg = ${areaRatio.toFixed(3)} × ${bd.psiEcN.toFixed(3)} × ${bd.psiEdN.toFixed(3)} × ${bd.psiCN.toFixed(2)} × ${bd.psiCpN.toFixed(3)} × ${nbTonf.toFixed(2)} = ${ncbgTonf.toFixed(2)} tonf；強度折減係數 φ = ${bd.phi.toFixed(2)}（表17.5.3b ${hasSuppReinf ? '條件 A：有輔助鋼筋' : '條件 B：無輔助鋼筋'}）${
                        ch17.seismicDesign
                          ? ` × 耐震係數 ${bd.seismicFactor.toFixed(2)} ⇒ φNcbg = ${bd.seismicFactor.toFixed(2)} × ${bd.phi.toFixed(2)} × ${ncbgTonf.toFixed(2)} = ${phiNcbgTonf.toFixed(2)} tonf`
                          : ` ⇒ φNcbg = ${bd.phi.toFixed(2)} × ${ncbgTonf.toFixed(2)} = ${phiNcbgTonf.toFixed(2)} tonf`
                      }；需求 Nua,g = ${totalTensTonf.toFixed(2)} tonf ⇒ D/C = ${totalTensTonf.toFixed(2)} / ${phiNcbgTonf.toFixed(2)} = ${bd.ratio.toFixed(3)}（${bd.ratio <= 1.0 ? 'OK' : 'NG'}）`,
                      value: `φNcbg = ${phiNcbgTonf.toFixed(2)} tonf`,
                    },
                  ];

                  return (
                    <div className="mt-3 rounded-[5px] border border-sky-200/90 bg-sky-50/30 p-3 dark:border-sky-500/35 dark:bg-[#0b1220]">
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-sky-200/70 pb-2 dark:border-sky-500/25">
                        <div>
                          <div className="text-[11.5px] font-bold text-slate-900 dark:text-[#f1f5f9]">
                            §17.6.2 混凝土拉破強度 (φNcbg) 逐項規範核對明細（台灣 112 年混凝土規範公制 kgf · cm · tonf）
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-slate-600 dark:text-[#94a3b8]">
                            {bd.isReferenceGroup
                              ? `基準容量模式（目前無淨拉力，採全錨栓群 n=${bd.nTens} 檢核）`
                              : `實際受拉錨栓群 n=${bd.nTens} 支 · 總拉力 Nua,g=${totalTensTonf.toFixed(2)} tonf`}
                            {' · '}所有算式皆以 kgf / cm / kgf/cm² / tonf 直接代入，可直接以計算機逐項核對規範條文
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[10.5px] font-bold ${
                              bd.ratio <= 1.0
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300'
                            }`}
                          >
                            φNcbg = {phiNcbgTonf.toFixed(2)} tonf · D/C = {bd.ratio.toFixed(3)} ({bd.ratio <= 1.0 ? 'OK' : 'NG'})
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowCh17BreakoutDetail(false)}
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50 dark:border-[#243247] dark:bg-[#111927] dark:text-[#94a3b8] dark:hover:bg-[#192336]"
                          >
                            收合
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {detailRows.map((row) => (
                          <div
                            key={row.idx}
                            className="rounded-[4px] border border-slate-200/80 bg-white/95 px-2.5 py-2 dark:border-[#1f2d42] dark:bg-[#0f1623]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex h-4.5 w-4.5 items-center justify-center rounded bg-sky-600 font-mono text-[10px] font-bold text-white dark:bg-sky-500">
                                  {row.idx}
                                </span>
                                <span className="text-[11px] font-bold text-slate-900 dark:text-[#f1f5f9]">
                                  {row.title}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-slate-600 dark:bg-[#1b2638] dark:text-[#94a3b8]">
                                  {row.code}
                                </span>
                              </div>
                              <span className="font-mono text-[11px] font-bold text-sky-700 dark:text-sky-300">
                                {row.value}
                              </span>
                            </div>
                            <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-[#8fa3bc]">
                              規範式：{row.formula}
                            </div>
                            <div className="mt-0.5 font-mono text-[10.5px] leading-relaxed text-slate-800 dark:text-[#e2e8f0]">
                              代入計算：{row.calc}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <CheckTable checks={bpRes.checks} />
              <SteelCalcProcessPanel
                subtitle={`${bpRes.colSection.name} · 底板 ${model.baseplate.plateNMm}×${model.baseplate.plateBMm}×${model.baseplate.plateThicknessMm} mm · 基座 ${model.baseplate.pedestalNMm}×${model.baseplate.pedestalBMm}×${bpRes.concreteCh17.pedestalHeightMm} mm · ${getSteelDesignCodeShortLabel()}`}
                steps={buildBasePlateCalcSteps(model.baseplate, bpRes, model.unitSystem)}
              />
            </section>
          </div>
        )}

        {/* ================= TAB 5: LRFD SPECIAL & THEORY GUIDE ================= */}
        {isLrfdSpecialTab && (
          <div className="mb-4 flex flex-wrap items-center gap-1.5 rounded-[6px] border border-emerald-200/80 bg-white p-1.5 shadow-xs dark:border-emerald-500/25 dark:bg-[#0f141c]">
            <span className="px-2 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
              台灣 LRFD 專項：
            </span>
            {lrfdSpecialSubTabs.map((sub) => {
              const subActive = activeTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => handleSelectTab(sub.id)}
                  className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    subActive
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-[#94a3b8] dark:hover:bg-[#151c27] dark:hover:text-[#f1f5f9]'
                  }`}
                >
                  <span>{sub.label}</span>
                  <span
                    className={`rounded px-1 py-0.5 font-mono text-[10px] ${
                      subActive
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 text-slate-500 dark:bg-[#1e293b] dark:text-[#94a3b8]'
                    }`}
                  >
                    {sub.badge}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {activeTab === 'composite' && (
          <TwCompositeTab
            unit={model.unitSystem}
            isDark={isDark}
            onSnapshot={handleCompositeSnapshot}
          />
        )}
        {activeTab === 'concentrated' && (
          <TwConcentratedForceTab
            unit={model.unitSystem}
            isDark={isDark}
            onSnapshot={handleConcentratedSnapshot}
          />
        )}
        {activeTab === 'loadcomb' && (
          <TwLoadCombServiceTab
            unit={model.unitSystem}
            isDark={isDark}
            onSnapshot={handleLoadCombSnapshot}
          />
        )}
        {activeTab === 'conndetail' && (
          <TwConnDetailTab
            unit={model.unitSystem}
            isDark={isDark}
            onSnapshot={handleConnDetailSnapshot}
          />
        )}
        {activeTab === 'theory' && <SteelTheoryGuideView />}

        {/* ================= TAB 6: SAVED PROJECTS ================= */}
        {activeTab === 'saved' && (
          <div className="mx-auto max-w-[1160px] space-y-4 px-4 py-6 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-950 dark:text-[#f1f5f9]">
                  本機已儲存之鋼構設計專案
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8494a7]">
                  所有專案皆儲存於本機瀏覽器，點擊即可快速載入並接續檢核或匯出計算書
                </p>
              </div>
              <button
                type="button"
                onClick={openSaveModal}
                className="inline-flex h-9 items-center gap-1.5 rounded-[5px] bg-[#2563eb] px-3.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                <Save className="h-3.5 w-3.5" />
                儲存目前設計
              </button>
            </div>

            {savedRecords.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-[6px] border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-[#212c3d] dark:bg-[#0f141c]">
                <Database className="h-8 w-8 text-slate-400 dark:text-[#4c5d73]" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-[#f1f5f9]">
                  尚未儲存任何鋼構設計專案
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-[#8494a7]">
                  完成構件或接頭檢核後點擊右上角「儲存專案」即可留存紀錄。
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-[6px] border border-slate-200 bg-white dark:border-[#212c3d] dark:bg-[#0f141c]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                    <tr>
                      <th className="px-4 py-3 font-medium">專案名稱</th>
                      <th className="px-4 py-3 font-medium">斷面 / 接頭摘要</th>
                      <th className="px-4 py-3 font-medium">關鍵指標</th>
                      <th className="px-4 py-3 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                    {savedRecords.map((rec) => (
                      <tr
                        key={rec.id}
                        className="hover:bg-slate-50 dark:hover:bg-[#151c27]"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
                            {rec.name}
                          </div>
                          {rec.notes && (
                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8494a7]">
                              {rec.notes}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600 dark:text-[#cbd5e1]">
                          {rec.summary.sectionLabel} · {getSteelDesignCodeShortLabel()} · {rec.summary.designMethod}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold">
                          <span
                            className={
                              rec.summary.pass
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }
                          >
                            {rec.summary.metricLabel} ({rec.summary.pass ? 'OK' : 'NG'})
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleLoadRecord(rec)}
                              className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-[#3b82f6]/40 dark:bg-[#2563eb]/15 dark:text-[#38bdf8]"
                            >
                              <FolderOpen className="h-3 w-3" />
                              載入
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteRecord(rec.id)}
                              aria-label="刪除專案"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-slate-200 text-red-600 hover:bg-red-50 dark:border-[#212c3d] dark:text-red-400 dark:hover:bg-red-500/15"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed right-0 bottom-0 left-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-sm lg:hidden dark:border-[#212c3d] dark:bg-[#0f141c]/95">
        {(
          [
            { id: 'member', label: '構件', icon: SlidersHorizontal },
            { id: 'rbs', label: 'RBS剛接', icon: GitBranch },
            { id: 'connection', label: '螺栓焊道', icon: Wrench },
            { id: 'baseplate', label: '柱底板及錨栓', icon: Anchor },
            { id: 'saved', label: '專案', icon: Database },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectTab(item.id)}
              className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                active
                  ? 'text-blue-700 dark:text-[#38bdf8]'
                  : 'text-slate-500 dark:text-[#8494a7]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Save Project Modal */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setSaveModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="steel-save-modal-title"
        >
          <div
            className="w-full max-w-md rounded-[8px] border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#212c3d] dark:bg-[#0f141c]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-[#212c3d]">
              <h3
                id="steel-save-modal-title"
                className="text-sm font-bold text-slate-950 dark:text-[#f1f5f9]"
              >
                儲存鋼構造設計專案
              </h3>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-[4px] text-slate-500 hover:bg-slate-100 dark:text-[#8494a7] dark:hover:bg-[#151c27]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className={LABEL_CLS}>專案名稱</label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className={INPUT_CLS}
                  placeholder="例如：信義區商辦 1F BOX 600 柱底板檢核"
                />
              </div>
              <div>
                <label className={LABEL_CLS}>備註（選填）</label>
                <textarea
                  rows={2}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  className="w-full rounded-[4px] border border-slate-300 bg-white p-2 text-xs text-slate-900 focus:border-[#3b82f6] focus:outline-none dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="h-8 rounded-[4px] border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#f1f5f9]"
              >
                取消
              </button>
              {activeRecordId && (
                <button
                  type="button"
                  onClick={() => void handleConfirmSave(true)}
                  className="h-8 rounded-[4px] border border-blue-300 bg-blue-50 px-3 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-[#3b82f6]/50 dark:bg-[#2563eb]/15 dark:text-[#38bdf8]"
                >
                  另存新檔
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleConfirmSave(false)}
                className="h-8 rounded-[4px] bg-[#2563eb] px-3.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                {activeRecordId ? '覆寫儲存' : '確認儲存'}
              </button>
            </div>
          </div>
        </div>
      )}

      <SteelReportPreviewModal
        open={reportPreviewOpen}
        doc={reportPreviewDoc}
        exportingWord={exportingWord}
        exportingPdf={exportingPdf}
        onExportWord={() => void handleExportWord()}
        onExportPdf={() => void handleExportPdf()}
        onClose={() => setReportPreviewOpen(false)}
      />
    </div>
  );
};
