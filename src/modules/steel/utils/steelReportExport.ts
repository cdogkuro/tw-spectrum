import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { APP_VERSION } from '../../../config/version';
import {
  buildEngineeringCoverPage,
  buildEngineeringFigureFrame,
  buildEngineeringFooter,
  buildEngineeringHeader,
  buildEngineeringSectionProps,
  buildFormulaDerivationCard,
  type CoverKpiItem,
} from '../../../utils/engineeringDocxEngine';
import {
  EngineeringPdfComposer,
  escapeXml,
  sanitizeFileName,
  svgStringToHiResPng,
  triggerFileDownload,
  type HiResImageAsset,
  type PdfCellAlign,
  type PdfKpiItem,
} from '../../../utils/hiresReportEngine';
import {
  buildBasePlateCalcSteps,
  buildCompositeCalcSteps,
  buildConcentratedCalcSteps,
  buildConnDetailCalcSteps,
  buildConnectionCalcSteps,
  buildLoadCombServiceCalcSteps,
  buildMemberCalcSteps,
  buildRbsCalcSteps,
  type CalcStepItem,
} from '../components/SteelCalcProcessPanel';
import {
  formatDistLoad,
  formatForce,
  formatModulus,
  formatMoment,
  formatStress,
  formatUnitMoment,
  getSteelDesignCodeLabel,
  getSteelDesignCodeShortLabel,
  KN_PER_TF,
  knToTonf,
} from '../engine/steelDesignEngine';
import type {
  TwCompositeInput,
  TwCompositeResult,
  TwConcentratedForceInput,
  TwConcentratedForceResult,
  TwConnDetailInput,
  TwConnDetailResult,
  TwLoadCombServiceInput,
  TwLoadCombServiceResult,
} from '../engine/twLrfdExtendedEngine';
import type {
  AnchorInstallType,
  AnchorSupplementaryReinf,
  BasePlateContactType,
  BasePlateShearMode,
  SteelBasePlateResult,
  SteelCheckItem,
  SteelConnectionResult,
  SteelDesignModel,
  SteelMemberResult,
  SteelRbsResult,
} from '../types/steel';
import {
  buildBasePlateFemContourReportSvg,
  buildBasePlateReportSvg,
  buildConnectionReportSvg,
  buildMemberReportSvg,
  buildRbsReportSvg,
  type BasePlateReportViewOptions,
} from './steelReportCharts';

export type SteelReportTargetTab =
  | 'member'
  | 'rbs'
  | 'connection'
  | 'baseplate'
  | 'composite'
  | 'concentrated'
  | 'loadcomb'
  | 'conndetail';

export interface SteelReportViewOptions {
  baseplate?: BasePlateReportViewOptions;
}

export interface SteelLrfdSpecialSnapshot {
  composite?: { input: TwCompositeInput; res: TwCompositeResult };
  concentrated?: { input: TwConcentratedForceInput; res: TwConcentratedForceResult };
  loadcomb?: { input: TwLoadCombServiceInput; res: TwLoadCombServiceResult };
  conndetail?: { input: TwConnDetailInput; res: TwConnDetailResult };
}

export function getSteelReportTabLabel(tab: SteelReportTargetTab): string {
  switch (tab) {
    case 'member':
      return '構件設計';
    case 'rbs':
      return '梁柱剛接';
    case 'connection':
      return '螺栓焊道';
    case 'baseplate':
      return '柱底板及錨栓';
    case 'composite':
      return '合成構材 (LRFD Ch.9)';
    case 'concentrated':
      return '集中力檢核 (§11.2)';
    case 'loadcomb':
      return '載重組合與使用性';
    case 'conndetail':
      return '接合細部（撬力／樞接）';
  }
}

const FONT = 'Microsoft JhengHei';
const MONO = 'Consolas';
const HIRES_SCALE = 4; // 4x HiDPI (~384–400 DPI crisp vector-to-PNG)

// ============================================================================
// Label Formatters
// ============================================================================
function getAnchorInstallTypeLabel(t: AnchorInstallType): string {
  const map: Record<AnchorInstallType, string> = {
    cast_headed: '預埋帶頭錨栓 (Cast-in Headed)',
    cast_hook: '預埋彎鉤錨栓 (Cast-in J/L Hook)',
    cast_stud: '預埋帶頭剪力釘 (Cast-in Stud)',
    post_expansion_torque: '後置扭力控制膨脹錨栓',
    post_expansion_disp: '後置位移控制膨脹錨栓',
    post_undercut: '後置擴底式錨栓 (Undercut)',
    post_screw: '後置混凝土螺絲錨栓',
    post_adhesive: '後置黏結式化學錨栓 (Adhesive)',
  };
  return map[t] ?? t;
}

function getSuppReinfLabel(r: AnchorSupplementaryReinf): string {
  if (r === 'd13_stirrup100') return '含 D13 輔助鋼筋＋間距 ≤100mm 閉合箍筋 (Condition A)';
  if (r === 'd13') return '含 D13 以上輔助鋼筋 (Condition A)';
  return '無輔助鋼筋 (Condition B)';
}

function getContactTypeLabel(c: BasePlateContactType): string {
  if (c === 'embedded') return '埋置於混凝土內 (μ=0.90)';
  if (c === 'flush') return '平貼硬化混凝土面 (μ=0.70)';
  return '無收縮水泥砂漿灌漿層上 (μ=0.55)';
}

function getShearModeLabel(m: BasePlateShearMode): string {
  if (m === 'shear_lug') return '配置剪力榫抗剪 (§17.11)';
  if (m === 'anchor_friction') return '底板摩擦＋錨栓共同抗剪 (§10.10.2)';
  return '全由錨栓直接抗剪（不計底板摩擦）';
}

function getSeismicDuctilityLabel(s: 'none' | 'md' | 'hd'): string {
  if (s === 'hd') return '高韌性構材 (HD · 特殊抗彎構架 SMF)';
  if (s === 'md') return '中韌性構材 (MD · 中間抗彎構架 IMF)';
  return '一般非耐震寬厚比檢核';
}

function formatDateZh(): string {
  return new Date().toLocaleDateString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

// ============================================================================
// Structured Parameter & Detail Table Builders (Shared by Word & PDF)
// ============================================================================
function buildMemberParamRows(model: SteelDesignModel, res: SteelMemberResult): string[][] {
  const m = model.member;
  const sec = res.section;
  const mat = res.material;
  const u = model.unitSystem;
  const fyTf = mat.fyMpa / (KN_PER_TF * 10);

  return [
    ['構件斷面規格', `${sec.name} (${sec.category})`, '鋼材等級與規範', `${mat.id} (${mat.standard})`],
    [
      '材料強度 Fy / Fu',
      `${formatStress(mat.fyMpa, 0)} / ${formatStress(mat.fuMpa, 0)} (${fyTf.toFixed(2)} tonf/cm²)`,
      '彈性模數 E / G',
      `${formatModulus(mat.eMpa, 0)} / ${formatModulus(mat.gMpa, 0)}`,
    ],
    [
      '斷面尺寸 d × bf',
      `${sec.dMm} × ${sec.bfMm} mm`,
      '板厚 tw / tf / r',
      `${sec.twMm} / ${sec.tfMm} / ${sec.rMm} mm`,
    ],
    [
      '全斷面積 Ag / 單位重',
      `${(sec.areaMm2 / 100).toFixed(2)} cm² / ${sec.weightKgPerM.toFixed(1)} kg/m`,
      '扭轉與翹曲常數 J / Cw',
      `${(sec.jMm4 / 1e4).toFixed(1)} cm⁴ / ${(sec.cwMm6 / 1e6).toFixed(0)} cm⁶`,
    ],
    [
      '慣性矩 Ix / Iy',
      `${(sec.ixMm4 / 1e4).toFixed(0)} / ${(sec.iyMm4 / 1e4).toFixed(0)} cm⁴`,
      '迴轉半徑 rx / ry',
      `${(sec.rxMm / 10).toFixed(2)} / ${(sec.ryMm / 10).toFixed(2)} cm`,
    ],
    [
      '彈性模數 Sx / Sy',
      `${(sec.sxMm3 / 1e3).toFixed(0)} / ${(sec.syMm3 / 1e3).toFixed(0)} cm³`,
      '塑性模數 Zx / Zy',
      `${(sec.zxMm3 / 1e3).toFixed(0)} / ${(sec.zyMm3 / 1e3).toFixed(0)} cm³`,
    ],
    [
      '翼板寬厚比 λf (λp/λr)',
      `${sec.flangeSlenderness.toFixed(2)} (${res.flangeLambdaP.toFixed(1)} / ${res.flangeLambdaR.toFixed(1)}) [${res.flangeClass}]`,
      '腹板寬厚比 λw (λp/λr)',
      `${sec.webSlenderness.toFixed(2)} (${res.webLambdaP.toFixed(1)} / ${res.webLambdaR.toFixed(1)}) [${res.webClass}]`,
    ],
    [
      '設計軸力 Pu',
      `${formatForce(m.puKN, u)} (${m.puKN >= 0 ? '受壓' : '受拉'})`,
      '設計剪力 Vux / Vuy',
      `${formatForce(m.vuxKN, u)} / ${formatForce(m.vuyKN, u)}`,
    ],
    [
      '設計彎矩 Mux / Muy',
      `${formatMoment(m.muxKNm, u)} / ${formatMoment(m.muyKNm, u)}`,
      '設計扭力 Tu / 二階放大',
      `${formatMoment(m.tuKNm ?? 0, u)} / ${m.enableSecondOrder ? `B1x=${(res.b1x ?? 1).toFixed(2)}, B2=${(m.b2Factor ?? 1).toFixed(2)}` : '未啟用'}`,
    ],
    [
      '有效長度 KxLx / KyLy',
      `${m.kx.toFixed(2)}×${m.lxM.toFixed(2)}m / ${m.ky.toFixed(2)}×${m.lyM.toFixed(2)}m`,
      '扭轉長 Lz / 無側撐 Lb',
      `Lz=${m.lzM.toFixed(2)}m / Lb=${m.lbM.toFixed(2)}m (Cb=${(res.effectiveCb ?? m.cb).toFixed(2)})`,
    ],
    [
      'LTB 臨界長 Lp / Lr',
      `${res.lpM.toFixed(2)} m / ${res.lrM.toFixed(2)} m (${res.ltbZone})`,
      '耐震寬厚比等級',
      getSeismicDuctilityLabel(m.seismicDuctility),
    ],
  ];
}

function buildRbsParamRows(model: SteelDesignModel, res: SteelRbsResult): string[][] {
  const r = model.rbs;
  const u = model.unitSystem;
  return [
    [
      '抗彎接頭型式',
      r.connectionType === 'RBS' ? 'RBS 削骨式抗彎剛接 (§13.4.5)' : 'WUF-W 全滲透焊接剛接',
      '接頭配置型式',
      r.jointSide === 'interior' ? '雙側內柱接頭 (Interior)' : '單側外柱接頭 (Exterior)',
    ],
    [
      '鋼梁斷面與材質',
      `${res.beamSection.name} · ${res.beamMaterial.id} (Fy=${formatStress(res.beamMaterial.fyMpa, 0)}, Ry=${res.beamMaterial.ry})`,
      '鋼柱斷面與材質',
      `${res.colSection.name} · ${res.colMaterial.id} (Fy=${formatStress(res.colMaterial.fyMpa, 0)}, Ry=${res.colMaterial.ry})`,
    ],
    [
      '梁淨跨距 Lclear / Lh',
      `${r.beamClearSpanM.toFixed(2)} m / Lh=${res.lhM.toFixed(2)} m`,
      '平均層高 Hstory',
      `${r.storyHeightM.toFixed(2)} m`,
    ],
    [
      '柱軸壓載重 Pu,col',
      formatForce(r.colAxialPuKN, u),
      '塑鉸重力剪力 Vg',
      formatForce(r.vGravityKN, u),
    ],
    [
      'RBS 削骨幾何 a / b / c',
      `${r.rbsAMm} / ${r.rbsBMm} / ${r.rbsCMm} mm`,
      '規範限值 a / b / c',
      `[${res.aMinMm.toFixed(0)}~${res.aMaxMm.toFixed(0)}] / [${res.bMinMm.toFixed(0)}~${res.bMaxMm.toFixed(0)}] / [${res.cMinMm.toFixed(0)}~${res.cMaxMm.toFixed(0)}] mm`,
    ],
    [
      '塑鉸距 sh / 削骨半徑 R',
      `sh=${res.shMm.toFixed(1)} mm / R=${res.cutRadiusMm.toFixed(1)} mm`,
      '削骨模數 ZRBS / 原 Zx',
      `${(res.zRbsMm3 / 1e3).toFixed(0)} cm³ / ${(res.beamSection.zxMm3 / 1e3).toFixed(0)} cm³`,
    ],
    [
      '應變硬化係數 Cpr / Mpr',
      `Cpr=${res.cpr.toFixed(3)} / Mpr=${formatMoment(res.mprKNm, u)}`,
      '柱面彎矩 Mf / 塑鉸剪力 VRBS',
      `Mf=${formatMoment(res.mfKNm, u)} / VRBS=${formatForce(res.vRbsKN, u)}`,
    ],
    [
      '連續板厚 tcp / 需求最小',
      `${r.continuityPlateThicknessMm} mm / ≥ ${res.minContinuityPlateMm.toFixed(1)} mm`,
      '柱腹板補強板厚 tdp',
      `${r.doublerPlateThicknessMm} mm`,
    ],
    [
      '梁腹板抗剪接合型式',
      r.webConnType === 'CJP'
        ? '全滲透對接焊 (CJP)'
        : `高強度螺栓 ${r.webBoltCount}-M${r.webBoltDiaMm} (${r.webBoltGradeId})`,
      '強柱弱梁 SCWB / 接頭區 PZ',
      `SCWB=${res.scwbRatio.toFixed(3)} / PZ=${res.pzRatio.toFixed(3)}`,
    ],
  ];
}

function buildConnectionParamRows(model: SteelDesignModel, res: SteelConnectionResult): string[][] {
  const c = model.connection;
  const u = model.unitSystem;
  const layoutLabel =
    res.layoutMode === 'custom'
      ? '自訂座標排列 (Custom)'
      : res.layoutMode === 'staggered'
        ? '梅花錯列 (Staggered)'
        : `矩形陣列 (${c.boltRows}排 × ${c.boltCols}列)`;
  return [
    [
      '設計剪力 Vu / 軸拉力 Nu',
      `${formatForce(c.vuKN, u)} / ${formatForce(c.nuKN, u)}`,
      '剪力偏心距 ex / 偏心彎矩 M',
      `${c.eccentricityMm} mm / ${formatMoment((c.vuKN * c.eccentricityMm) / 1000, u)}`,
    ],
    [
      '高強度螺栓規格',
      `${res.totalBolts}-M${c.boltDiaMm} ${res.boltGrade.id} (Ab=${res.abMm2.toFixed(0)} mm²)`,
      '剪力面數 / 螺紋狀態',
      `${c.shearPlanes} 剪面 / ${c.boltThreadsInShearPlane ? '螺紋在剪力面內 (N)' : '螺紋不在剪力面內 (X)'}`,
    ],
    [
      '螺栓排列方式',
      layoutLabel,
      '摩阻防滑檢核',
      c.checkSlipCritical ? `啟用（Class ${c.fayingSurfaceClass}）` : '承壓型（未啟用防滑）',
    ],
    [
      '螺栓群形心 CG (x̄, ȳ)',
      `(${res.centroidXMm.toFixed(1)}, ${res.centroidYMm.toFixed(1)}) mm`,
      '極慣性矩 Σr²',
      `${(res.sumR2Mm2 / 100).toFixed(1)} cm²`,
    ],
    [
      '孔距實測 / 規範限值',
      `${res.totalBolts > 1 ? `${res.minActualSpacingMm.toFixed(0)}~${res.maxActualSpacingMm.toFixed(0)}` : '—'} mm / [${res.minPitchMm}~${res.maxPitchMm}] mm`,
      '四向邊距 左/右/上/下',
      `${res.edgeLeftMm.toFixed(0)} / ${res.edgeRightMm.toFixed(0)} / ${res.edgeTopMm.toFixed(0)} / ${res.edgeBottomMm.toFixed(0)} mm (限 [${res.minEdgeMm}~${res.maxEdgeMm}])`,
    ],
    [
      '接合板尺寸 W × H × t',
      `${res.plateWidthMm} × ${res.plateHeightMm} × ${c.plateThicknessMm} mm`,
      '接合板材質與條件',
      `${res.plateMaterial.id} (Fy=${formatStress(res.plateMaterial.fyMpa, 0)}, Fu=${formatStress(res.plateMaterial.fuMpa, 0)}) · ${c.plateEdgeType === 'sheared' ? '剪斷邊' : '軋壓/熱切邊'}`,
    ],
    [
      '角焊道焊條與焊腳',
      `${res.weldElectrode.id} (FEXX=${formatStress(res.weldElectrode.fexxMpa, 0)}) · w=${c.weldLegMm} mm × ${c.weldSides} 面`,
      '有效喉厚 te / 焊道長度 Lw',
      `te=${res.weldEffectiveThroatMm.toFixed(2)} mm / Lw=${c.weldLengthMm} mm (角 ${c.weldLoadAngleDeg}°)`,
    ],
  ];
}

function buildBoltForceRows(model: SteelDesignModel, res: SteelConnectionResult): string[][] {
  const u = model.unitSystem;
  const sorted = [...res.boltForces];
  const limit = 24;
  const shown =
    sorted.length > limit
      ? [...sorted].sort((a, b) => b.utilization - a.utilization).slice(0, limit)
      : sorted;

  return shown.map((b, idx) => [
    `#${idx + 1} (${b.id})`,
    `(${b.plateXMm.toFixed(0)}, ${b.plateYMm.toFixed(0)})`,
    `(${b.xMm.toFixed(1)}, ${b.yMm.toFixed(1)})`,
    formatForce(b.vxKN, u, 1),
    formatForce(b.vyKN, u, 1),
    formatForce(b.resultantKN, u, 1),
    b.utilization.toFixed(3),
    b.utilization <= 1.0 ? 'OK' : 'NG',
  ]);
}

function buildBasePlateParamRows(model: SteelDesignModel, res: SteelBasePlateResult): string[][] {
  const b = model.baseplate;
  const ch17 = res.concreteCh17;
  const u = model.unitSystem;
  const layoutLabel =
    res.anchorLayoutMode === 'custom'
      ? '自由點位自訂 (Custom)'
      : res.anchorLayoutMode === 'perimeter'
        ? `四周環佈 (${b.anchorColsX ?? 2}×${b.anchorRowsY ?? 2})`
        : `兩側對稱 (${b.anchorRowsY ?? Math.max(2, Math.round(res.totalAnchorCount / 2))}支/側)`;
  const ecMpa = 4700 * Math.sqrt(Math.max(b.concreteFcMpa, 15));
  const modularN = 200000 / Math.max(ecMpa, 10000);
  const threadsLabel = (b.anchorThreadsInShearPlane ?? true) ? '螺紋在剪力面 (0.40Fu)' : '螺紋不在剪力面 (0.50Fu)';

  const rows: string[][] = [
    [
      '鋼柱斷面與配置方向',
      `${res.colSection.name} (${res.columnOrientation} 向 · d=${res.colSection.dMm}, bf=${res.colSection.bfMm} mm)`,
      '接觸應力狀態',
      `${res.caseLabel}${res.isBiaxialMoment ? ' · 雙向壓彎' : ''}`,
    ],
    [
      '設計軸力 Pu / 合成剪力 Vu',
      `${formatForce(b.puKN, u)} / ${formatForce(res.vuResultantKN, u)}`,
      '雙向彎矩 Mux / Muy',
      `${formatMoment(res.muXKNm, u)} / ${formatMoment(res.muYKNm, u)}`,
    ],
    [
      '雙向剪力 Vux / Vuy',
      `${formatForce(res.vuXKN, u)} / ${formatForce(res.vuYKN, u)}`,
      '等值偏心距 ex / ey',
      `ex=${res.eccentricityMm.toFixed(1)} mm / ey=${res.eccentricityYMm.toFixed(1)} mm`,
    ],
    [
      '柱底板尺寸 N × B × tp',
      `${b.plateNMm} × ${b.plateBMm} × ${b.plateThicknessMm} mm`,
      '底板材質與有效強度',
      `${res.plateMaterial.id} (Fy=${formatStress(res.plateMaterial.fyMpa, 0)}, Fu=${formatStress(res.plateMaterial.fuMpa, 0)})`,
    ],
    [
      'RC 基座尺寸 N2 × B2 × ha',
      `${b.pedestalNMm} × ${b.pedestalBMm} × ${ch17.pedestalHeightMm} mm`,
      '混凝土強度 fc\' / λ / 狀態',
      `${formatStress(b.concreteFcMpa, 0)} / λ=${ch17.lambda.toFixed(2)} / ${ch17.concreteCracked ? '開裂混凝土' : '未開裂混凝土'}`,
    ],
    [
      '承壓面積 A1 ＆ 砂漿層 tg',
      res.groutThicknessMm > 0
        ? `A1=${b.plateNMm}×${b.plateBMm} mm (${(res.a1Mm2 / 100).toFixed(0)} cm²) · 砂漿 tg=${res.groutThicknessMm.toFixed(0)} mm`
        : `A1=${b.plateNMm}×${b.plateBMm} mm (${(res.a1Mm2 / 100).toFixed(0)} cm²) · 無灌漿層 (tg=0)`,
      '圖 R22.8.3.2 截頭錐 A2 / fp,allow',
      `A2=${res.a2NMm.toFixed(0)}×${res.a2BMm.toFixed(0)} mm (Δ=${res.a2SpreadMm.toFixed(0)}) · √(A2/A1)=${res.sqrtA2A1.toFixed(2)} / ${formatStress(res.fpMaxMpa, 1)}`,
    ],
    [
      '底板接觸面與剪力傳遞機制',
      `${getContactTypeLabel(res.contactSurfaceType)} · ${getShearModeLabel(res.shearTransferMode)}`,
      '剪力榫尺寸 bsl × hsl',
      ch17.shearLugApplicable ? `${b.shearLugWidthMm ?? 300} × ${b.shearLugDepthMm ?? 120} mm` : '未配置',
    ],
    [
      '錨栓型式 (§17.1.2)',
      getAnchorInstallTypeLabel(ch17.installType),
      '錨栓規格、支數與埋深',
      `${res.totalAnchorCount}-M${b.anchorDiaMm} ${res.anchorGrade.id} (Fy=${formatStress(res.anchorGrade.fyMpa, 0)}, Fu=${formatStress(res.anchorGrade.fuMpa, 0)}) · hef=${ch17.hefInputMm} (有效 ${ch17.hefEffectiveMm.toFixed(0)}) mm`,
    ],
    [
      '單栓面積 Ab / At ＆ 模數比 n',
      `Ab=${res.anchorAreaMm2.toFixed(0)} mm², At=${res.anchorTensionAreaAtMm2.toFixed(0)} mm² · n=Es/Ec=${modularN.toFixed(2)}`,
      '螺紋剪力面 ＆ 排列邊距',
      `${threadsLabel} · ${layoutLabel} (ca,min=${ch17.caMinMm.toFixed(0)} mm)`,
    ],
    [
      '輔助鋼筋與耐震設計 (§17.10)',
      `${getSuppReinfLabel(ch17.supplementaryReinf)} · ${ch17.seismicDesign ? '啟用耐震設計 (×0.75)' : '一般設計'}`,
      '2D Plate FEM 模型與網格',
      `Mindlin-Reissner 等參 Q4 (${res.femMeshLabel} · ${res.femMeshType === 'smoothed_anchor' ? '錨栓貼合平滑' : '正交'}) · ${res.femSupportMode === 'winkler' ? `Winkler 彈性基礎 ks=${(res.femWinklerKsNPerMm3 * 101.97162).toFixed(0)} kgf/cm³` : '剛性線性接觸'}`,
    ],
  ];

  if (ch17.installType === 'cast_hook' || ch17.adhesiveApplicable || ch17.installType.startsWith('post_')) {
    rows.push([
      ch17.installType === 'cast_hook' ? 'J/L 彎鉤水平投影 eh' : '後置錨栓可靠度類別',
      ch17.installType === 'cast_hook'
        ? `eh = ${b.anchorHookEhMm ?? b.anchorDiaMm * 4} mm`
        : `Category ${b.postInstallCategory ?? 1}`,
      ch17.adhesiveApplicable ? '化學錨栓環境 ＆ 長期拉力比' : '混凝土與鋼材設計法',
      ch17.adhesiveApplicable
        ? `${b.adhesiveEnv ?? 'indoor_dry'} · Nua,s/Nua=${(b.sustainedTensionRatio ?? 0.3).toFixed(2)}`
        : `${model.designMethod}（${res.femSupportMode === 'winkler' ? 'Winkler 彈性接觸' : '剛性線性接觸'} ＋ 2D Plate FEM ＋ Ch.17）`,
    ]);
  }

  return rows;
}

function buildBasePlateFemRows(model: SteelDesignModel, res: SteelBasePlateResult): string[][] {
  const u = model.unitSystem;
  const meshDesc = res.femMeshType === 'smoothed_anchor' ? '錨栓貼合平滑 Q4' : '正交 Q4';
  const supportDesc =
    res.femSupportMode === 'winkler'
      ? `Winkler 僅受壓彈簧 (ks=${(res.femWinklerKsNPerMm3 * 101.97162).toFixed(0)} kgf/cm³, ${res.femWinklerIterations}次迭代)`
      : '剛性底板線性接觸';
  return [
    [
      res.femSupportMode === 'winkler'
        ? 'Winkler / 剛性承壓應力'
        : '線性接觸最大承壓 fp,max / fp,allow',
      res.femSupportMode === 'winkler'
        ? `Winkler ${formatStress(res.femWinklerQMaxMpa, 2)} · 剛性 ${formatStress(res.bearingStressMpa, 1)} / 限值 ${formatStress(res.fpMaxMpa, 1)}`
        : `${formatStress(res.bearingStressMpa, 1)} / ${formatStress(res.fpMaxMpa, 1)} (D/C=${res.bearingRatio.toFixed(3)})`,
      '受壓面積比 / 受壓區長 Y',
      `${(res.compressionAreaRatio * 100).toFixed(1)}% / Y=${res.bearingLengthYMm.toFixed(0)} mm`,
    ],
    [
      '錨栓總拉力 Tu / 單栓最大拉力',
      `${formatForce(res.tensionForceTuKN, u, 1)} / ${formatForce(res.maxSingleAnchorTensionKN, u, 1)}`,
      '底板摩擦 / 錨栓剩餘剪力',
      `${formatForce(res.frictionShearCapKN, u, 1)} / ${formatForce(res.residualShearKN, u, 1)}`,
    ],
    [
      'FEM 元素網格與接觸模式',
      `${meshDesc} (${res.femMeshLabel}) · ${supportDesc}`,
      '底板最大彈性撓度 δmax',
      `${res.femMaxDeflectionMm.toFixed(3)} mm`,
    ],
    [
      '板內最大彎矩 Mxx / Myy',
      `${knToTonf(res.femMxxKNmPerM).toFixed(2)} / ${knToTonf(res.femMyyKNmPerM).toFixed(2)} tonf·m/m (${res.femMxxKNmPerM.toFixed(1)} / ${res.femMyyKNmPerM.toFixed(1)} kN·m/m)`,
      '扭轉彎矩 Mxy / 最大主彎矩',
      `${knToTonf(res.femMxyKNmPerM).toFixed(2)} / ${knToTonf(res.femMPrincipalKNmPerM).toFixed(2)} tonf·m/m`,
    ],
    [
      '板內最大剪力 Vxx / Vyy',
      `${knToTonf(res.femVxxKNPerM).toFixed(1)} / ${knToTonf(res.femVyyKNPerM).toFixed(1)} tonf/m (${res.femVxxKNPerM.toFixed(0)} / ${res.femVyyKNPerM.toFixed(0)} kN/m)`,
      '設計控制彎矩 M_FEM',
      `${formatUnitMoment(res.femMDesignKNmPerM, 2)} (φMn=${formatUnitMoment(res.femPlateCapKNmPerM, 2)})`,
    ],
    [
      '壓側需求板厚 / 拉側需求板厚',
      `${res.tpCompReqMm.toFixed(1)} mm / ${res.tpTensReqMm.toFixed(1)} mm`,
      '控制需求板厚 tp,req vs 配置 tp',
      `${res.tpReqMm.toFixed(1)} mm vs ${model.baseplate.plateThicknessMm} mm (D/C = ${res.plateThicknessRatio.toFixed(3)})`,
    ],
  ];
}

function buildCh17FactorRows(model: SteelDesignModel, res: SteelBasePlateResult): string[][] {
  const ch17 = res.concreteCh17;
  const u = model.unitSystem;
  return [
    [
      '鋼材折減 φsteel,N / φsteel,V',
      `${ch17.phiSteelTens.toFixed(2)} / ${ch17.phiSteelShear.toFixed(2)} (${ch17.isDuctileSteel ? '延性鋼材' : '非延性鋼材'})`,
      '混凝土折減 φc,N / φc,V / φp / φcp',
      `${ch17.phiConcBreakoutTens.toFixed(2)} / ${ch17.phiConcBreakoutShear.toFixed(2)} / ${ch17.phiPullout.toFixed(2)} / ${ch17.phiPryout.toFixed(2)}`,
    ],
    [
      '拉力投影面積 ANc / ANco',
      `${(ch17.aNcMm2 / 100).toFixed(0)} / ${(ch17.aNcoMm2 / 100).toFixed(0)} cm² (比 ${(ch17.aNcMm2 / Math.max(ch17.aNcoMm2, 1)).toFixed(2)})`,
      '基本拉破強度 Nb',
      `${formatForce(ch17.nbKN, u)} (futa=${formatStress(ch17.futaMpa, 0)}, Abrg=${ch17.abrgMm2.toFixed(0)} mm²)`,
    ],
    [
      '拉力修正 ψec,N / ψed,N',
      `${ch17.psiEcN.toFixed(3)} / ${ch17.psiEdN.toFixed(3)}`,
      '開裂/劈裂修正 ψc,N / ψcp,N / ψc,P',
      `${ch17.psiCN.toFixed(2)} / ${ch17.psiCpN.toFixed(2)} / ${ch17.psiCP.toFixed(2)}`,
    ],
    [
      '剪力投影面積 X向 AVc / AVco',
      `${(ch17.aVcXMm2 / 100).toFixed(0)} / ${(ch17.aVcoXMm2 / 100).toFixed(0)} cm² (ca1,X=${ch17.ca1XMm.toFixed(0)} mm)`,
      '剪力投影面積 Y向 AVc / AVco',
      `${(ch17.aVcYMm2 / 100).toFixed(0)} / ${(ch17.aVcoYMm2 / 100).toFixed(0)} cm² (ca1,Y=${ch17.ca1YMm.toFixed(0)} mm)`,
    ],
    [
      '剪力修正 ψed,V / ψc,V / ψh,V',
      `${ch17.psiEdV.toFixed(3)} / ${ch17.psiCV.toFixed(2)} / ${ch17.psiHV.toFixed(3)}`,
      '撬破係數 kcp / 注漿係數 / 耐震折減',
      `kcp=${ch17.kcp.toFixed(1)} / 注漿=${ch17.groutShearFactor.toFixed(2)} / 耐震=${ch17.seismicTensionFactor.toFixed(2)}`,
    ],
    [
      '控制拉力比 RN / 剪力比 RV',
      `RN=${ch17.governingTensionRatio.toFixed(3)} (${ch17.governingTensionMode}) / RV=${ch17.governingShearRatio.toFixed(3)}`,
      '§17.8 拉剪互制 RN + RV',
      `${ch17.interactionSum.toFixed(3)} ${ch17.interactionIgnored ? '(≤0.2 互制免計)' : '≤ 1.20'} (D/C=${ch17.interactionRatio.toFixed(3)})`,
    ],
  ];
}

function buildCh17ModeRows(res: SteelBasePlateResult): string[][] {
  const catLabel: Record<string, string> = {
    tension: '拉力 §17.6',
    shear: '剪力 §17.7',
    interaction: '互制 §17.8',
    geometry: '幾何 §17.9',
    seismic: '耐震 §17.10',
    shearlug: '剪力榫 §17.11',
  };
  return res.concreteCh17.modes
    .filter((m) => m.applicable)
    .map((m) => [
      catLabel[m.category] ?? m.category,
      `${m.name} (${m.codeRef})`,
      m.phi > 0 ? m.phi.toFixed(2) : '—',
      m.demandLabel,
      m.capacityLabel,
      m.ratio.toFixed(3),
      m.pass ? 'OK' : 'NG',
    ]);
}

function buildAnchorForceRows(model: SteelDesignModel, res: SteelBasePlateResult): string[][] {
  const u = model.unitSystem;
  const list = res.anchorForces;
  const abMm2 = Math.max(res.anchorAreaMm2, 1);
  const limit = 24;
  const shown =
    list.length > limit
      ? [...list].sort((a, b) => b.steelInteractionRatio - a.steelInteractionRatio).slice(0, limit)
      : list;

  return shown.map((a, idx) => {
    const ftMpa = (a.tensionKN * 1000) / abMm2;
    const fvMpa = (a.shearResultantKN * 1000) / abMm2;
    return [
      `#${idx + 1} (${a.id})`,
      `${a.xMm.toFixed(0)}, ${a.yMm.toFixed(0)}`,
      a.tensionKN > 0.01 ? formatForce(a.tensionKN, u, 1) : '0 (壓區)',
      formatForce(a.shearResultantKN, u, 1),
      a.tensionKN > 0.01 ? formatStress(ftMpa, 0) : '0',
      fvMpa > 0.01 ? formatStress(fvMpa, 0) : '0',
      a.steelInteractionRatio.toFixed(3),
      a.steelInteractionRatio <= 1.0 ? 'OK' : 'NG',
    ];
  });
}

function buildCompositeParamRows(
  input: TwCompositeInput,
  res: TwCompositeResult,
  unit: SteelDesignModel['unitSystem']
): string[][] {
  const modeLabel =
    input.mode === 'beam'
      ? '合成梁 (Composite Beam)'
      : input.mode === 'cft'
        ? '鋼管混凝土柱 (CFT)'
        : '包覆型鋼骨鋼筋混凝土柱 (SRC)';
  if (input.mode === 'beam') {
    return [
      ['合成構材類型', modeLabel, '鋼梁斷面與材質', `${res.sectionName} (${res.materialName})`],
      ['梁跨度 L / 梁間距 s', `${input.lengthM.toFixed(2)} m / ${input.beamSpacingM.toFixed(2)} m`, '混凝土強度 fc\'', formatStress(input.fcMpa, 0)],
      ['樓版總厚 tc / 肋高 hr', `${input.slabThicknessMm} mm / ${input.deckRibHeightMm} mm`, '有效翼寬 beff', `${(res.beffMm ?? 0).toFixed(0)} mm`],
      ['剪力釘規格與半跨支數', `${input.studCountHalfSpan}-φ${input.studDiaMm} (Fu=${formatStress(input.studFuMpa, 0)})`, '設計正彎矩 Mu', formatMoment(input.muKNm, unit)],
    ];
  }
  return [
    ['合成構材類型', modeLabel, '鋼柱斷面與材質', `${res.sectionName} (${res.materialName})`],
    ['無側撐長 L / 有效係數 K', `${input.lengthM.toFixed(2)} m / K=${input.colK.toFixed(2)}`, '混凝土強度 fc\'', formatStress(input.fcMpa, 0)],
    ['含鋼率 As/Ag', `${(res.steelRatioPct ?? 0).toFixed(2)}%`, '設計軸壓力 Pu', formatForce(input.puKN, unit)],
    [
      '等效強度 Fmy / 模數 Em',
      `${formatStress(res.fmyMpa ?? 0, 0)} / ${formatModulus(res.emMpa ?? 0, 0)}`,
      input.mode === 'src' ? 'SRC 外包尺寸 / 主筋 Ar' : '細長參數 λc',
      input.mode === 'src'
        ? `${input.srcWidthMm}×${input.srcDepthMm} mm / ${input.rebarAreaCm2} cm²`
        : `${(res.lambdaC ?? 0).toFixed(3)}`,
    ],
  ];
}

function buildConcentratedParamRows(
  input: TwConcentratedForceInput,
  res: TwConcentratedForceResult,
  unit: SteelDesignModel['unitSystem']
): string[][] {
  return [
    ['構材斷面與材質', `${res.sectionName} (${res.materialName})`, '集中設計載重 Ru', formatForce(input.ruKN, unit)],
    ['承壓支承長度 N', `${input.bearingLengthMm} mm`, '載重作用位置', input.location === 'end' ? '端部（距端 < d/2）' : '中段（距端 ≥ d）'],
    ['雙側相對壓力', input.doubleSidedCompression ? '是（檢核 §11.2.6）' : '否', '拉力集中載重', input.isTensionLoad ? '是（檢核 §11.2.2）' : '否'],
  ];
}

function buildLoadCombParamRows(
  input: TwLoadCombServiceInput,
  res: TwLoadCombServiceResult,
  _unit: SteelDesignModel['unitSystem']
): string[][] {
  return [
    ['靜載重 D / 活載重 L', `${input.deadLoad} / ${input.liveLoad}`, '風力 W / 地震力 E', `${input.windLoad} / ${input.seismicLoad}`],
    ['活載係數條件', input.highLiveLoadFactor ? '1.0（車庫／公眾場所）' : '0.5（一般建築）', '檢核梁跨度 L', `${input.spanM.toFixed(2)} m (${input.sectionId})`],
    ['均佈載重 wD / wL', `${formatDistLoad(input.wDeadKNPerM, 2)} / ${formatDistLoad(input.wLiveKNPerM, 2)}`, '撓度限值 活載 / 總載', `L/${input.liveDeflLimitDenom} / L/${input.totalDeflLimitDenom}`],
    ['最大控制組合', `${res.maxGoverning.eqRef} = ${res.maxGoverning.value.toFixed(2)}`, '基本自然頻率 fn', `${res.naturalFreqHz.toFixed(2)} Hz`],
  ];
}

function buildConnDetailParamRows(
  input: TwConnDetailInput,
  unit: SteelDesignModel['unitSystem']
): string[][] {
  if (input.mode === 'prying') {
    return [
      ['檢核類型', '端板受拉螺栓撬力效應 (Ch.10)', '板件鋼材等級', input.materialId],
      ['單栓外拉力 Tu / 螺栓規格', `${formatForce(input.boltTensionKN, unit)} / M${input.boltDiaMm} (Fnt=${formatStress(input.boltFntMpa, 0)})`, '端板厚度 tp / 有效寬 p', `${input.plateThicknessMm} mm / ${input.tributaryWidthMm} mm`],
      ['內距 b / 邊距 a', `${input.distBMm} mm / ${input.distAMm} mm`, '設計方法', '台灣鋼構造 LRFD'],
    ];
  }
  return [
    ['檢核類型', '樞接受拉構材 (§5.4)', '板件鋼材等級', input.materialId],
    ['設計軸拉力 Tu / 樞梢直徑 d', `${formatForce(input.pinTensionKN, unit)} / φ${input.pinDiaMm} mm`, '樞接板厚 t / 板寬 w', `${input.pinPlateThicknessMm} mm / ${input.pinPlateWidthMm} mm`],
    ['孔邊至板端淨距 a', `${input.pinEndDistMm} mm`, '設計方法', '台灣鋼構造 LRFD'],
  ];
}

function checksToRows(checks: SteelCheckItem[]): string[][] {
  return checks.map((ck) => [
    ck.title,
    ck.codeRef,
    `${ck.demand} / ${ck.capacity}`,
    ck.ratio.toFixed(3),
    ck.pass ? 'OK' : 'NG',
  ]);
}

// ============================================================================
// Render ONLY the Active Tab's High-Resolution (400 DPI) Engineering Diagram
// ============================================================================
async function renderTabChart(
  targetTab: SteelReportTargetTab,
  model: SteelDesignModel,
  memberRes: SteelMemberResult,
  rbsRes: SteelRbsResult,
  connRes: SteelConnectionResult,
  bpRes: SteelBasePlateResult,
  viewOptions?: SteelReportViewOptions
): Promise<HiResImageAsset | null> {
  if (targetTab === 'member') {
    const f = buildMemberReportSvg(model, memberRes, '圖 1');
    return svgStringToHiResPng(f.svg, {
      title: `圖 1：${memberRes.section.name} 斷面詳圖、P-Mx 壓彎互制包絡圖與 LTB 側向扭轉挫屈曲線`,
      logicalWidth: f.width,
      logicalHeight: f.height,
      displayWidth: 556,
      scale: HIRES_SCALE,
      backgroundColor: '#FFFFFF',
    });
  }
  if (targetTab === 'rbs') {
    const f = buildRbsReportSvg(model, rbsRes, '圖 1');
    return svgStringToHiResPng(f.svg, {
      title: `圖 1：${model.rbs.connectionType} 梁柱抗彎剛接工程詳圖（立面圖＋梁上翼板俯視圖）`,
      logicalWidth: f.width,
      logicalHeight: f.height,
      displayWidth: 556,
      scale: HIRES_SCALE,
      backgroundColor: '#FFFFFF',
    });
  }
  if (targetTab === 'connection') {
    const f = buildConnectionReportSvg(model, connRes, '圖 1');
    return svgStringToHiResPng(f.svg, {
      title: '圖 1：剪力接合板、偏心高強度螺栓群向量受力與角焊道工程詳圖',
      logicalWidth: f.width,
      logicalHeight: f.height,
      displayWidth: 556,
      scale: HIRES_SCALE,
      backgroundColor: '#FFFFFF',
    });
  }
  if (targetTab === 'baseplate') {
    const bpView = viewOptions?.baseplate;
    const is3D = bpView?.sectionViewMode === '3d';
    const f = buildBasePlateReportSvg(model, bpRes, '圖 1', bpView);
    return svgStringToHiResPng(f.svg, {
      title: `圖 1：柱底板及錨栓雙向線性接觸應力分佈、傾斜中性軸與配置圖（平面圖＋${is3D ? '3D 斜視圖' : 'X-Z 剖面圖'}）`,
      logicalWidth: f.width,
      logicalHeight: f.height,
      displayWidth: 556,
      scale: HIRES_SCALE,
      backgroundColor: '#FFFFFF',
    });
  }
  return null;
}

// ============================================================================
// Active-Tab Report Spec (Header, KPIs, Filename suffix)
// ============================================================================
interface TabReportMeta {
  reportHeading: string;
  englishBadge: string;
  codeBasis: string;
  subHeader: string;
  overallPass: boolean;
  kpis: PdfKpiItem[];
}

function getTabReportMeta(
  targetTab: SteelReportTargetTab,
  model: SteelDesignModel,
  memberRes: SteelMemberResult,
  rbsRes: SteelRbsResult,
  connRes: SteelConnectionResult,
  bpRes: SteelBasePlateResult,
  lrfdSpecial?: SteelLrfdSpecialSnapshot
): TabReportMeta {
  const u = model.unitSystem;
  switch (targetTab) {
    case 'member':
      return {
        reportHeading: '鋼構造構件壓彎 (PMM) 與側向扭轉挫屈 (LTB) 設計計算書',
        englishBadge: 'TAIWAN STEEL MEMBER PMM & LTB DESIGN CALCULATION REPORT',
        codeBasis: `${getSteelDesignCodeLabel(model.designCode)}（§2–§8）`,
        subHeader: `斷面：${memberRes.section.name} (${memberRes.material.id}) · 設計法：${model.designMethod} · 單位制：${u}`,
        overallPass: memberRes.overallPass,
        kpis: [
          {
            label: '軸力檢核比 Pr/Pc',
            value: memberRes.axialRatio.toFixed(3),
            sub: memberRes.governingBucklingMode,
            accent: memberRes.axialRatio <= 1 ? 'blue' : 'rose',
          },
          {
            label: '強軸抗彎比 Mrx/Mcx',
            value: memberRes.flexXRatio.toFixed(3),
            sub: `${memberRes.ltbZone} (Lb=${model.member.lbM.toFixed(2)}m)`,
            accent: memberRes.flexXRatio <= 1 ? 'navy' : 'rose',
          },
          {
            label: 'PMM 壓彎互制比',
            value: `${memberRes.pmmRatio.toFixed(3)}`,
            sub: memberRes.pmmFormula,
            accent: memberRes.pmmRatio <= 1 ? 'emerald' : 'rose',
          },
          {
            label: '構件綜合判定',
            value: memberRes.overallPass ? 'PASS' : 'NG',
            sub: `主控比 ${memberRes.governingRatio.toFixed(3)}`,
            accent: memberRes.overallPass ? 'emerald' : 'rose',
          },
        ],
      };

    case 'rbs':
      return {
        reportHeading: `鋼構造梁柱抗彎剛接（${model.rbs.connectionType === 'RBS' ? 'RBS 削骨式' : 'WUF-W'}）設計計算書`,
        englishBadge: 'TAIWAN STEEL BEAM-COLUMN MOMENT CONNECTION CALCULATION REPORT',
        codeBasis: `${getSteelDesignCodeLabel(model.designCode)}（§13.4 ＆ §11.2.7）`,
        subHeader: `梁 ${rbsRes.beamSection.name} (${rbsRes.beamMaterial.id}) / 柱 ${rbsRes.colSection.name} (${rbsRes.colMaterial.id}) · 單位制：${u}`,
        overallPass: rbsRes.overallPass,
        kpis: [
          {
            label: '強柱弱梁 SCWB',
            value: `${rbsRes.scwbRatio.toFixed(3)}`,
            sub: rbsRes.scwbOk ? '≥ 1.00 符合' : '< 1.00 不符',
            accent: rbsRes.scwbOk ? 'emerald' : 'rose',
          },
          {
            label: '接頭區剪力 PZ D/C',
            value: rbsRes.pzRatio.toFixed(3),
            sub: `Vu=${formatForce(rbsRes.pzDemandVuKN, u, 0)}`,
            accent: rbsRes.pzRatio <= 1 ? 'blue' : 'rose',
          },
          {
            label: '柱面彎矩比 Mf/φMpe',
            value: rbsRes.columnFaceRatio.toFixed(3),
            sub: `Mf=${formatMoment(rbsRes.mfKNm, u, 0)}`,
            accent: rbsRes.columnFaceRatio <= 1 ? 'navy' : 'rose',
          },
          {
            label: '接頭綜合判定',
            value: rbsRes.overallPass ? 'PASS' : 'NG',
            sub: `腹板接合 D/C ${rbsRes.webConnRatio.toFixed(3)}`,
            accent: rbsRes.overallPass ? 'emerald' : 'rose',
          },
        ],
      };

    case 'connection':
      return {
        reportHeading: '鋼構造剪力接合、高強度螺栓群與角焊道設計計算書',
        englishBadge: 'TAIWAN STEEL SHEAR CONNECTION, BOLT GROUP & FILLET WELD REPORT',
        codeBasis: `${getSteelDesignCodeLabel(model.designCode)}（第 10 章 §10.2–§10.5）`,
        subHeader: `${connRes.totalBolts}-M${model.connection.boltDiaMm} ${connRes.boltGrade.id} · PL ${connRes.plateWidthMm}×${connRes.plateHeightMm}×${model.connection.plateThicknessMm}mm · ${model.designMethod}`,
        overallPass: connRes.overallPass,
        kpis: [
          {
            label: '螺栓拉剪互制比',
            value: connRes.boltInteractionRatio.toFixed(3),
            sub: `Rmax=${formatForce(connRes.maxBoltShearKN, u, 1)}`,
            accent: connRes.boltInteractionRatio <= 1 ? 'blue' : 'rose',
          },
          {
            label: '角焊道設計比',
            value: connRes.weldRatio.toFixed(3),
            sub: `${connRes.weldElectrode.id} w=${model.connection.weldLegMm}×${model.connection.weldSides}面`,
            accent: connRes.weldRatio <= 1 ? 'navy' : 'rose',
          },
          {
            label: '孔距／邊距幾何比',
            value: connRes.geomRatio.toFixed(3),
            sub: connRes.geometryOk ? '符合表 10.3-7' : '超出規範限值',
            accent: connRes.geometryOk ? 'emerald' : 'rose',
          },
          {
            label: '接合綜合判定',
            value: connRes.overallPass ? 'PASS' : 'NG',
            sub: `主控比 ${connRes.governingRatio.toFixed(3)}`,
            accent: connRes.overallPass ? 'emerald' : 'rose',
          },
        ],
      };

    case 'baseplate':
      return {
        reportHeading: '鋼構造柱底板及錨栓（2D Plate FEM ＆ 混凝土第 17 章）設計計算書',
        englishBadge: 'COLUMN BASE PLATE (2D FEM) & CONCRETE CH. 17 ANCHOR DESIGN REPORT',
        codeBasis: '台灣鋼構規範 §10.9–§10.10 ＆ 112 混凝土規範 第 17 章 ＆ 圖 R22.8.3.2 ＆ 2D Plate FEM',
        subHeader: `鋼柱 ${bpRes.colSection.name} (${bpRes.columnOrientation}向) · 底板 ${model.baseplate.plateNMm}×${model.baseplate.plateBMm}×${model.baseplate.plateThicknessMm}mm · 承壓 A1=${model.baseplate.plateNMm}×${model.baseplate.plateBMm}mm · ${bpRes.totalAnchorCount}-M${model.baseplate.anchorDiaMm}`,
        overallPass: bpRes.overallPass,
        kpis: [
          {
            label: '底板 2D FEM 需求厚度',
            value: `${bpRes.tpReqMm.toFixed(1)} / ${model.baseplate.plateThicknessMm} mm`,
            sub: `D/C=${bpRes.plateThicknessRatio.toFixed(3)} · M=${knToTonf(bpRes.femMDesignKNmPerM).toFixed(2)} t·m/m`,
            accent: bpRes.plateThicknessRatio <= 1 ? 'blue' : 'rose',
          },
          {
            label: '混凝土最大承壓 fp',
            value: formatStress(bpRes.bearingStressMpa, 1),
            sub: `容許 ${formatStress(bpRes.fpMaxMpa, 1)} · √(A2/A1)=${bpRes.sqrtA2A1.toFixed(2)}`,
            accent: bpRes.bearingRatio <= 1 ? 'navy' : 'rose',
          },
          {
            label: 'Ch.17 錨栓主控比',
            value: bpRes.concreteCh17.governingRatio.toFixed(3),
            sub: `總拉力 Tu=${formatForce(bpRes.tensionForceTuKN, u, 1)}`,
            accent: bpRes.concreteCh17.overallPass ? 'emerald' : 'rose',
          },
          {
            label: '柱底板及錨栓總評',
            value: bpRes.overallPass ? 'PASS' : 'NG',
            sub: bpRes.caseLabel,
            accent: bpRes.overallPass ? 'emerald' : 'rose',
          },
        ],
      };

    case 'composite': {
      const snap = lrfdSpecial?.composite;
      const pass = snap?.res.overallPass ?? true;
      return {
        reportHeading: '台灣鋼構造 LRFD 第九章：合成構材設計計算書',
        englishBadge: 'TAIWAN LRFD CH. 9 COMPOSITE MEMBER DESIGN REPORT',
        codeBasis: `${getSteelDesignCodeLabel(model.designCode)}（第九章 合成構材）`,
        subHeader: snap ? `${snap.res.sectionName} (${snap.res.materialName}) · fc'=${formatStress(snap.input.fcMpa, 0)}` : '合成構材檢核',
        overallPass: pass,
        kpis: [
          { label: '檢核模式', value: snap?.input.mode.toUpperCase() ?? 'BEAM', sub: 'LRFD Ch.9', accent: 'blue' },
          { label: '主控應力比', value: (snap?.res.governingRatio ?? 0).toFixed(3), sub: '需求 / 容量', accent: pass ? 'emerald' : 'rose' },
          { label: '混凝土強度', value: formatStress(snap?.input.fcMpa ?? 27.4586, 0), sub: `L=${snap?.input.lengthM ?? 0} m`, accent: 'navy' },
          { label: '綜合判定', value: pass ? 'PASS' : 'NG', sub: model.designMethod, accent: pass ? 'emerald' : 'rose' },
        ],
      };
    }

    case 'concentrated': {
      const snap = lrfdSpecial?.concentrated;
      const pass = snap?.res.overallPass ?? true;
      return {
        reportHeading: '台灣鋼構造 LRFD §11.2：集中力翼板與腹板檢核計算書',
        englishBadge: 'TAIWAN LRFD §11.2 CONCENTRATED FORCE DESIGN REPORT',
        codeBasis: `${getSteelDesignCodeLabel(model.designCode)}（§11.2 集中載重）`,
        subHeader: snap ? `${snap.res.sectionName} (${snap.res.materialName}) · Ru=${formatForce(snap.input.ruKN, u)}` : '集中力檢核',
        overallPass: pass,
        kpis: [
          { label: '集中載重 Ru', value: formatForce(snap?.input.ruKN ?? 0, u, 0), sub: `支承長 N=${snap?.input.bearingLengthMm ?? 0} mm`, accent: 'blue' },
          { label: '作用位置', value: snap?.input.location === 'end' ? '端部' : '中段', sub: '§11.2.2–§11.2.6', accent: 'navy' },
          { label: '主控 D/C 比', value: (snap?.res.governingRatio ?? 0).toFixed(3), sub: '最大控制項目', accent: pass ? 'emerald' : 'rose' },
          { label: '綜合判定', value: pass ? 'PASS' : 'NG', sub: pass ? '免加勁板' : '須設加勁板', accent: pass ? 'emerald' : 'rose' },
        ],
      };
    }

    case 'loadcomb': {
      const snap = lrfdSpecial?.loadcomb;
      const pass = snap?.res.servicePass ?? true;
      return {
        reportHeading: '台灣鋼構造 LRFD 載重組合 (§2.2) 與使用性檢核計算書',
        englishBadge: 'TAIWAN LRFD LOAD COMBINATION & SERVICEABILITY REPORT',
        codeBasis: `${getSteelDesignCodeLabel(model.designCode)}（第 2 章 §2.2 ＆ 第 11 章使用性）`,
        subHeader: snap ? `斷面 ${snap.input.sectionId} · 跨度 L=${snap.input.spanM} m` : '載重組合與使用性',
        overallPass: pass,
        kpis: [
          { label: '最大正值組合', value: (snap?.res.maxGoverning.value ?? 0).toFixed(1), sub: snap?.res.maxGoverning.eqRef ?? '', accent: 'blue' },
          { label: '最小／反向組合', value: (snap?.res.minGoverning.value ?? 0).toFixed(1), sub: snap?.res.minGoverning.eqRef ?? '', accent: 'navy' },
          { label: '基本自然頻率', value: `${(snap?.res.naturalFreqHz ?? 0).toFixed(2)} Hz`, sub: '建議 ≥ 4.0 Hz', accent: (snap?.res.naturalFreqHz ?? 0) >= 4 ? 'emerald' : 'amber' },
          { label: '使用性判定', value: pass ? 'PASS' : 'NG', sub: `ΔL=${(snap?.res.deltaLiveMm ?? 0).toFixed(1)}mm`, accent: pass ? 'emerald' : 'rose' },
        ],
      };
    }

    case 'conndetail': {
      const snap = lrfdSpecial?.conndetail;
      const pass = snap?.res.overallPass ?? true;
      return {
        reportHeading: `台灣鋼構造 LRFD 接合細部（${snap?.input.mode === 'pin' ? '樞接構材 §5.4' : '端板受拉撬力'}）設計計算書`,
        englishBadge: 'TAIWAN LRFD CONNECTION DETAIL (PRYING / PIN) REPORT',
        codeBasis: `${getSteelDesignCodeLabel(model.designCode)}（§5.4 ＆ 第 10 章）`,
        subHeader: `鋼材 ${snap?.input.materialId ?? 'SN490B'} · ${snap?.input.mode === 'pin' ? '樞接構材' : '端板受拉螺栓撬力'}`,
        overallPass: pass,
        kpis: [
          { label: '檢核類型', value: snap?.input.mode === 'pin' ? '樞接 §5.4' : '撬力效應', sub: snap?.input.materialId ?? '', accent: 'blue' },
          { label: '主控 D/C 比', value: (snap?.res.governingRatio ?? 0).toFixed(3), sub: '設計需求 / 容量', accent: pass ? 'emerald' : 'rose' },
          { label: '檢核項數', value: `${snap?.res.checks.length ?? 0} 項`, sub: '細部強度檢核', accent: 'navy' },
          { label: '綜合判定', value: pass ? 'PASS' : 'NG', sub: model.designMethod, accent: pass ? 'emerald' : 'rose' },
        ],
      };
    }
  }
}

// ============================================================================
// WORD (.docx) Helper Builders
// ============================================================================
const DOCX_BORDER = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: 'CBD5E1',
};

const DOCX_CELL_MARGINS = {
  top: 70,
  bottom: 70,
  left: 100,
  right: 100,
};

function makeDocxChapterBanner(text: string): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            shading: { type: ShadingType.SOLID, color: '1E3A8A', fill: '1E3A8A' },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: '1E3A8A' },
              bottom: { style: BorderStyle.SINGLE, size: 12, color: '38BDF8' },
              left: { style: BorderStyle.SINGLE, size: 6, color: '1E3A8A' },
              right: { style: BorderStyle.SINGLE, size: 6, color: '1E3A8A' },
            },
            margins: { top: 100, bottom: 100, left: 160, right: 160 },
            children: [
              new Paragraph({
                keepNext: true,
                children: [
                  new TextRun({
                    text,
                    bold: true,
                    color: 'FFFFFF',
                    size: 23,
                    font: FONT,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function makeDocxSubHeading(text: string): Paragraph {
  return new Paragraph({
    spacing: { before: 170, after: 80 },
    keepNext: true,
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BFDBFE' },
    },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 20,
        color: '1D4ED8',
        font: FONT,
      }),
    ],
  });
}

function makeDocxParamTable(rows: string[][]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map(
      (r) =>
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: 21, type: WidthType.PERCENTAGE },
              shading: { type: ShadingType.SOLID, color: 'F1F5F9', fill: 'F1F5F9' },
              borders: { top: DOCX_BORDER, bottom: DOCX_BORDER, left: DOCX_BORDER, right: DOCX_BORDER },
              margins: DOCX_CELL_MARGINS,
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: r[0] ?? '', bold: true, size: 17, color: '334155', font: FONT }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 29, type: WidthType.PERCENTAGE },
              borders: { top: DOCX_BORDER, bottom: DOCX_BORDER, left: DOCX_BORDER, right: DOCX_BORDER },
              margins: DOCX_CELL_MARGINS,
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: r[1] ?? '', size: 17, color: '0F172A', font: MONO }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 21, type: WidthType.PERCENTAGE },
              shading: { type: ShadingType.SOLID, color: 'F1F5F9', fill: 'F1F5F9' },
              borders: { top: DOCX_BORDER, bottom: DOCX_BORDER, left: DOCX_BORDER, right: DOCX_BORDER },
              margins: DOCX_CELL_MARGINS,
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: r[2] ?? '', bold: true, size: 17, color: '334155', font: FONT }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 29, type: WidthType.PERCENTAGE },
              borders: { top: DOCX_BORDER, bottom: DOCX_BORDER, left: DOCX_BORDER, right: DOCX_BORDER },
              margins: DOCX_CELL_MARGINS,
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: r[3] ?? '', size: 17, color: '0F172A', font: MONO }),
                  ],
                }),
              ],
            }),
          ],
        })
    ),
  });
}

function makeDocxDataTable(
  headers: string[],
  rows: string[][],
  colWidthsPct?: number[],
  monoCols: number[] = [],
  centerCols: number[] = []
): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headers.map(
      (text, idx) =>
        new TableCell({
          width: colWidthsPct ? { size: colWidthsPct[idx], type: WidthType.PERCENTAGE } : undefined,
          shading: { type: ShadingType.SOLID, color: '0F172A', fill: '0F172A' },
          borders: { top: DOCX_BORDER, bottom: DOCX_BORDER, left: DOCX_BORDER, right: DOCX_BORDER },
          margins: DOCX_CELL_MARGINS,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({ text, bold: true, color: 'FFFFFF', size: 17, font: FONT }),
              ],
            }),
          ],
        })
    ),
  });

  const dataRows = rows.map(
    (cells, rIdx) =>
      new TableRow({
        cantSplit: true,
        children: cells.map((val, cIdx) => {
          const isStatus = val === 'OK' || val === 'NG';
          const isMono = monoCols.includes(cIdx);
          const align =
            isStatus || centerCols.includes(cIdx)
              ? AlignmentType.CENTER
              : isMono
                ? AlignmentType.RIGHT
                : AlignmentType.LEFT;
          const cellShade =
            val === 'NG'
              ? { type: ShadingType.SOLID, color: 'FEF2F2', fill: 'FEF2F2' }
              : val === 'OK'
                ? { type: ShadingType.SOLID, color: 'ECFDF5', fill: 'ECFDF5' }
                : rIdx % 2 === 1
                  ? { type: ShadingType.SOLID, color: 'F8FAFC', fill: 'F8FAFC' }
                  : undefined;
          return new TableCell({
            width: colWidthsPct ? { size: colWidthsPct[cIdx], type: WidthType.PERCENTAGE } : undefined,
            shading: cellShade,
            borders: { top: DOCX_BORDER, bottom: DOCX_BORDER, left: DOCX_BORDER, right: DOCX_BORDER },
            margins: DOCX_CELL_MARGINS,
            children: [
              new Paragraph({
                alignment: align,
                children: [
                  new TextRun({
                    text: val,
                    size: 16.5,
                    font: isMono || isStatus ? MONO : FONT,
                    bold: isStatus,
                    color: val === 'NG' ? 'DC2626' : val === 'OK' ? '059669' : '1E293B',
                  }),
                ],
              }),
            ],
          });
        }),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...dataRows],
  });
}

function makeDocxCalcStepCard(s: CalcStepItem): Table {
  return buildFormulaDerivationCard({
    stepBadge: s.step,
    title: s.title,
    codeRef: s.codeRef,
    formula: s.formula,
    substitution: s.substitution,
    result: s.result,
    pass: s.pass,
  });
}

function makeDocxFigureBlock(asset: HiResImageAsset | null, caption: string): Array<Paragraph | Table> {
  return buildEngineeringFigureFrame(asset, caption, '400 DPI 高解析工程向量圖', 560);
}

function buildSteelChecksBarChartSvg(
  chartTitle: string,
  checks: Array<{ title?: string; name?: string; codeRef: string; ratio: number; pass: boolean }>,
): { svg: string; width: number; height: number } {
  const items = checks.slice(0, 12);
  const rowH = 34;
  const W = 840;
  const H = Math.max(190, 96 + items.length * rowH);
  const barX = 300;
  const barW = 420;
  const maxR = Math.max(1.2, ...items.map((c) => (Number.isFinite(c.ratio) ? c.ratio : 0))) * 1.08;
  const xOne = barX + (1.0 / maxR) * barW;

  const rowsSvg = items
    .map((c, i) => {
      const y = 64 + i * rowH;
      const ratio = Number.isFinite(c.ratio) ? Math.max(0, c.ratio) : 0;
      const w = Math.min(barW, (ratio / maxR) * barW);
      const fill = !c.pass ? '#DC2626' : ratio > 0.85 ? '#D97706' : '#0284C7';
      const labelText = c.title ?? c.name ?? '';
      return `
        <rect x="16" y="${y - 4}" width="${W - 32}" height="${rowH - 4}" rx="4" fill="${i % 2 === 0 ? '#F8FAFC' : '#FFFFFF'}"/>
        <text x="26" y="${y + 12}" font-size="11.5" font-weight="600" fill="#0F172A">${escapeXml(labelText.slice(0, 24))}</text>
        <text x="26" y="${y + 24}" font-size="9.5" fill="#64748B">${escapeXml(c.codeRef)}</text>
        <rect x="${barX}" y="${y + 4}" width="${barW}" height="16" rx="3" fill="#E2E8F0"/>
        <rect x="${barX}" y="${y + 4}" width="${Math.max(2, w).toFixed(1)}" height="16" rx="3" fill="${fill}"/>
        <text x="${barX + barW + 10}" y="${y + 16}" font-size="11.5" font-weight="700" fill="${fill}">${ratio.toFixed(3)}  ${c.pass ? 'OK' : 'NG'}</text>
      `;
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Microsoft JhengHei, PingFang TC, Arial, sans-serif">
    <rect width="${W}" height="${H}" fill="#FFFFFF"/>
    <rect x="0" y="0" width="${W}" height="44" fill="#0F172A"/>
    <text x="20" y="27" font-size="14" font-weight="700" fill="#FFFFFF">${escapeXml(chartTitle)}</text>
    <text x="${W - 20}" y="27" text-anchor="end" font-size="10.5" fill="#7DD3FC">D/C Utilization Ratio Summary</text>
    ${rowsSvg}
    <line x1="${xOne.toFixed(1)}" y1="54" x2="${xOne.toFixed(1)}" y2="${H - 22}" stroke="#DC2626" stroke-width="1.6" stroke-dasharray="5,3"/>
    <text x="${xOne.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="10" font-weight="700" fill="#DC2626">D/C = 1.00 限值線</text>
  </svg>`;
  return { svg, width: W, height: H };
}

function mapPdfKpiToCoverKpi(kpi: PdfKpiItem): CoverKpiItem {
  const tone: CoverKpiItem['tone'] =
    kpi.accent === 'emerald'
      ? 'pass'
      : kpi.accent === 'rose'
        ? 'fail'
        : kpi.accent === 'amber'
          ? 'warn'
          : kpi.accent === 'blue' || kpi.accent === 'violet'
            ? 'sky'
            : 'navy';
  return {
    label: kpi.label,
    value: kpi.value,
    subtext: kpi.sub,
    tone,
  };
}

function makeDocxSpacer(pt = 80): Paragraph {
  return new Paragraph({ spacing: { before: pt, after: 0 }, children: [] });
}

// ============================================================================
// EXPORT 1: Microsoft Word (.docx) Calculation Report (Active Tab Only)
// ============================================================================
export async function exportSteelWordReport(
  model: SteelDesignModel,
  memberRes: SteelMemberResult,
  rbsRes: SteelRbsResult,
  connRes: SteelConnectionResult,
  bpRes: SteelBasePlateResult,
  projectName: string,
  targetTab: SteelReportTargetTab = model.subTab,
  lrfdSpecial?: SteelLrfdSpecialSnapshot,
  viewOptions?: SteelReportViewOptions
): Promise<void> {
  const tabLabel = getSteelReportTabLabel(targetTab);
  const title = (projectName || model.title || `鋼構造${tabLabel}設計計算書`).trim();
  const dateStr = formatDateZh();
  const chartAsset = await renderTabChart(
    targetTab,
    model,
    memberRes,
    rbsRes,
    connRes,
    bpRes,
    viewOptions
  );
  const bpFemContourAsset =
    targetTab === 'baseplate'
      ? await (async () => {
          const f2 = buildBasePlateFemContourReportSvg(model, bpRes, '圖 2');
          return svgStringToHiResPng(f2.svg, {
            title: '圖 2：2D Plate FEM 底板彎矩圖 (Mxx / Myy) 與剪力圖 (Vxx / Vyy)',
            logicalWidth: f2.width,
            logicalHeight: f2.height,
            displayWidth: 556,
            scale: HIRES_SCALE,
            backgroundColor: '#FFFFFF',
          });
        })()
      : null;
  const meta = getTabReportMeta(targetTab, model, memberRes, rbsRes, connRes, bpRes, lrfdSpecial);

  // Generate 400-DPI D/C summary diagram for the 4 extended LRFD tabs that lack a custom geometry SVG
  const extendedChartAsset =
    targetTab === 'composite' && lrfdSpecial?.composite
      ? await (async () => {
          const fig = buildSteelChecksBarChartSvg(`合成構材設計 D/C 檢核圖 (${lrfdSpecial.composite!.res.sectionName})`, lrfdSpecial.composite!.res.checks);
          return svgStringToHiResPng(fig.svg, { title: '圖 1：合成構材設計強度 D/C 檢核比較圖', logicalWidth: fig.width, logicalHeight: fig.height, displayWidth: 556, scale: HIRES_SCALE, backgroundColor: '#FFFFFF' });
        })()
      : targetTab === 'concentrated' && lrfdSpecial?.concentrated
        ? await (async () => {
            const fig = buildSteelChecksBarChartSvg(`集中力翼板與腹板 D/C 檢核圖 (${lrfdSpecial.concentrated!.res.sectionName})`, lrfdSpecial.concentrated!.res.checks);
            return svgStringToHiResPng(fig.svg, { title: '圖 1：集中力局部強度 D/C 檢核比較圖', logicalWidth: fig.width, logicalHeight: fig.height, displayWidth: 556, scale: HIRES_SCALE, backgroundColor: '#FFFFFF' });
          })()
        : targetTab === 'loadcomb' && lrfdSpecial?.loadcomb
          ? await (async () => {
              const fig = buildSteelChecksBarChartSvg('LRFD 載重組合與使用性 D/C 檢核圖', lrfdSpecial.loadcomb!.res.checks);
              return svgStringToHiResPng(fig.svg, { title: '圖 1：使用性限值 D/C 檢核比較圖', logicalWidth: fig.width, logicalHeight: fig.height, displayWidth: 556, scale: HIRES_SCALE, backgroundColor: '#FFFFFF' });
            })()
          : targetTab === 'conndetail' && lrfdSpecial?.conndetail
            ? await (async () => {
                const fig = buildSteelChecksBarChartSvg('接合細部強度 D/C 檢核圖', lrfdSpecial.conndetail!.res.checks);
                return svgStringToHiResPng(fig.svg, { title: '圖 1：接合細部強度 D/C 檢核比較圖', logicalWidth: fig.width, logicalHeight: fig.height, displayWidth: 556, scale: HIRES_SCALE, backgroundColor: '#FFFFFF' });
              })()
            : null;

  const coverChapters: Array<{ no: string; title: string; detail: string }> =
    targetTab === 'baseplate'
      ? [
          { no: 'CH 01', title: '柱底板、混凝土基座與錨栓配置參數', detail: '幾何尺寸、材料性質與雙向偏心載重輸入' },
          { no: 'CH 02', title: '雙向線性接觸與 2D Plate FEM 分析', detail: '底板彎矩 Mxx/Myy 與剪力 Vxx/Vyy 雲圖及應力分佈' },
          { no: 'CH 03', title: '詳細公式推導與數值代入過程', detail: '原生 Word 數學方程式逐步檢核推導' },
          { no: 'CH 04', title: 'ACI 318 / 規範第十七章錨栓全模式強度', detail: '鋼材、拔出、拉破、側爆與剪力撬破檢核' },
          { no: 'CH 05', title: '單支錨栓明細與綜合檢核總表', detail: '各單支錨栓拉剪合應力與總判定結果' },
        ]
      : [
          { no: 'CH 01', title: '設計輸入參數與工程圖說', detail: '斷面幾何、材料性質、載重輸入與 400 DPI 工程向量圖' },
          { no: 'CH 02', title: '詳細公式推導與數值代入過程', detail: '各檢核步驟規範方程式 (OMML) 與完整數值代入' },
          { no: 'CH 03', title: '設計強度檢核總表與判定結論', detail: '需求強度、設計強度、D/C 檢核比與 OK/NG 綜合結論' },
        ];

  const coverFigures =
    targetTab === 'baseplate'
      ? ['圖 1：柱底板雙向接觸應力與配置圖', '圖 2：2D Plate FEM 底板彎矩 (Mxx/Myy) 與剪力 (Vxx/Vyy) 雲圖']
      : [`圖 1：${tabLabel}高解析工程向量圖`];

  const children: Array<Paragraph | Table> = [
    ...buildEngineeringCoverPage({
      classificationBadge: `${meta.englishBadge} · 鋼構造計算書`,
      documentCode: `STEEL-${targetTab.toUpperCase()}-${model.designMethod}`,
      projectName: title,
      title: meta.reportHeading,
      subtitle: `${tabLabel} Structural Design Calculation Book (${model.designMethod} · Metric Units)`,
      designCode: meta.codeBasis,
      overallStatus: meta.overallPass ? 'PASS' : 'NG',
      dateStr,
      kpis: meta.kpis.slice(0, 4).map(mapPdfKpiToCoverKpi),
      metadata: [
        { label: '專案名稱', value: title },
        { label: '設計分頁項目', value: tabLabel },
        { label: '設計方法', value: `${model.designMethod} (${getSteelDesignCodeShortLabel(model.designCode)})` },
        { label: '採用單位制', value: '公制 (tonf, kgf/cm², mm, cm, m)' },
        { label: '檢核摘要', value: meta.subHeader },
        { label: '軟體版本', value: APP_VERSION },
      ],
      chapters: coverChapters,
      figures: coverFigures,
    }),
  ];

  // Append ONLY the selected tab's complete sections
  if (targetTab === 'member') {
    const steps = buildMemberCalcSteps(model.member, memberRes, model.unitSystem);
    children.push(
      makeDocxChapterBanner(
        `構件壓彎雙軸互制 (PMM) 與側向扭轉挫屈 (LTB) 設計（${memberRes.section.name} · ${memberRes.material.id}）`
      ),
      makeDocxSubHeading('一、斷面幾何性質、材料性質與設計載重輸入參數'),
      makeDocxParamTable(buildMemberParamRows(model, memberRes)),
      ...makeDocxFigureBlock(
        chartAsset,
        `圖 1　${memberRes.section.name} 斷面詳圖、P-Mx 壓彎互制包絡圖與 LTB 側向扭轉挫屈曲線`
      ),
      makeDocxSubHeading('二、詳細計算步驟、規範公式與數值代入過程'),
      ...steps.flatMap((s) => [makeDocxCalcStepCard(s), makeDocxSpacer(70)]),
      makeDocxSubHeading('三、構件設計強度檢核總表'),
      makeDocxDataTable(
        ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
        checksToRows(memberRes.checks),
        [26, 18, 38, 10, 8],
        [3],
        [4]
      )
    );
  } else if (targetTab === 'rbs') {
    const steps = buildRbsCalcSteps(model.rbs, rbsRes, model.unitSystem);
    children.push(
      makeDocxChapterBanner(
        `梁柱抗彎剛接設計（${model.rbs.connectionType === 'RBS' ? 'RBS 削骨式' : 'WUF-W'}：梁 ${rbsRes.beamSection.name} / 柱 ${rbsRes.colSection.name}）`
      ),
      makeDocxSubHeading('一、梁柱斷面、接頭幾何與設計載重輸入參數'),
      makeDocxParamTable(buildRbsParamRows(model, rbsRes)),
      ...makeDocxFigureBlock(
        chartAsset,
        `圖 1　${model.rbs.connectionType} 梁柱抗彎剛接工程詳圖（立面圖＋梁上翼板俯視圖）`
      ),
      makeDocxSubHeading('二、詳細計算步驟、規範公式與數值代入過程'),
      ...steps.flatMap((s) => [makeDocxCalcStepCard(s), makeDocxSpacer(70)]),
      makeDocxSubHeading('三、梁柱抗彎剛接檢核總表'),
      makeDocxDataTable(
        ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
        checksToRows(rbsRes.checks),
        [26, 18, 38, 10, 8],
        [3],
        [4]
      )
    );
  } else if (targetTab === 'connection') {
    const steps = buildConnectionCalcSteps(model.connection, connRes, model.unitSystem);
    children.push(
      makeDocxChapterBanner(
        `剪力接合、高強度螺栓群與角焊道設計（${connRes.totalBolts}-M${model.connection.boltDiaMm} ${connRes.boltGrade.id}）`
      ),
      makeDocxSubHeading('一、螺栓規格、接合板幾何與角焊道輸入參數'),
      makeDocxParamTable(buildConnectionParamRows(model, connRes)),
      ...makeDocxFigureBlock(
        chartAsset,
        '圖 1　剪力接合板、偏心高強度螺栓群向量受力與角焊道工程詳圖'
      ),
      makeDocxSubHeading('二、詳細計算步驟、規範公式與數值代入過程'),
      ...steps.flatMap((s) => [makeDocxCalcStepCard(s), makeDocxSpacer(70)]),
      makeDocxSubHeading(
        `三、偏心螺栓群各單栓座標與向量剪力明細表（共 ${connRes.boltForces.length} 支${connRes.boltForces.length > 24 ? '，列出最不利前 24 支' : ''}）`
      ),
      makeDocxDataTable(
        ['螺栓編號', '板座標 (X,Y) mm', '形心距 (dx,dy) mm', '水平 Vx', '垂直 Vy', '合成 R_i', '剪力 D/C', '判定'],
        buildBoltForceRows(model, connRes),
        [13, 15, 16, 12, 12, 13, 11, 8],
        [1, 2, 3, 4, 5, 6],
        [0, 7]
      ),
      makeDocxSubHeading('四、剪力接合、螺栓群與角焊道檢核總表'),
      makeDocxDataTable(
        ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
        checksToRows(connRes.checks),
        [26, 18, 38, 10, 8],
        [3],
        [4]
      )
    );
  } else if (targetTab === 'baseplate') {
    const steps = buildBasePlateCalcSteps(model.baseplate, bpRes, model.unitSystem);
    children.push(
      makeDocxChapterBanner(
        `柱底板及錨栓設計（${bpRes.colSection.name} · ${model.baseplate.plateNMm}×${model.baseplate.plateBMm}×${model.baseplate.plateThicknessMm}mm · ${bpRes.totalAnchorCount}-M${model.baseplate.anchorDiaMm}）`
      ),
      makeDocxSubHeading('一、柱底板、混凝土基座、雙向載重與錨栓配置輸入參數'),
      makeDocxParamTable(buildBasePlateParamRows(model, bpRes)),
      ...makeDocxFigureBlock(
        chartAsset,
        '圖 1　柱底板及錨栓雙向線性接觸應力分佈、傾斜中性軸與配置圖（平面圖＋X-Z 剖面圖）'
      ),
      makeDocxSubHeading('二、線性彈性接觸與 2D Plate FEM 板有限元素抗彎分析摘要'),
      makeDocxParamTable(buildBasePlateFemRows(model, bpRes)),
      ...makeDocxFigureBlock(
        bpFemContourAsset,
        '圖 2　2D Plate FEM 底板彎矩圖 (Mxx / Myy) 與剪力圖 (Vxx / Vyy)（未提供依結點平均之單元內力值）'
      ),
      makeDocxSubHeading('三、詳細計算步驟、規範公式與數值代入過程'),
      ...steps.flatMap((s) => [makeDocxCalcStepCard(s), makeDocxSpacer(70)]),
      makeDocxSubHeading('四、混凝土結構設計規範 第十七章 (§17.6～§17.11) 修正係數與全模式強度明細'),
      makeDocxParamTable(buildCh17FactorRows(model, bpRes)),
      makeDocxSpacer(80),
      makeDocxDataTable(
        ['類別', '破壞模式與規範條文', 'φ', '設計需求', '設計強度', 'D/C', '判定'],
        buildCh17ModeRows(bpRes),
        [12, 31, 6, 18, 18, 8, 7],
        [2, 5],
        [0, 2, 6]
      ),
      makeDocxSubHeading(
        `五、各單支基礎錨栓座標、拉力、剪力、鋼材應力 (ft / fv) 與合應力明細表（共 ${bpRes.anchorForces.length} 支${bpRes.anchorForces.length > 24 ? '，列出最不利前 24 支' : ''}）`
      ),
      makeDocxDataTable(
        ['錨栓編號', '座標 (X,Y) mm', '拉力 Ti', '合剪力 Vi', '拉應力 ft', '剪應力 fv', '合應力 D/C', '判定'],
        buildAnchorForceRows(model, bpRes),
        [13, 14, 13, 13, 14, 14, 11, 8],
        [1, 2, 3, 4, 5, 6],
        [0, 7]
      ),
      makeDocxSubHeading('六、柱底板及錨栓設計總合檢核表'),
      makeDocxDataTable(
        ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
        checksToRows(bpRes.checks),
        [26, 18, 38, 10, 8],
        [3],
        [4]
      )
    );
  } else if (targetTab === 'composite' && lrfdSpecial?.composite) {
    const { input, res } = lrfdSpecial.composite;
    const steps = buildCompositeCalcSteps(input, res, model.unitSystem);
    children.push(
      makeDocxChapterBanner(`合成構材設計（${res.sectionName} · ${res.materialName}）`),
      makeDocxSubHeading('一、合成構材輸入參數'),
      makeDocxParamTable(buildCompositeParamRows(input, res, model.unitSystem)),
      ...makeDocxFigureBlock(extendedChartAsset, '圖 1　合成構材各項設計強度 D/C 檢核比較圖'),
      makeDocxSubHeading('二、詳細計算步驟與規範公式'),
      ...steps.flatMap((s) => [makeDocxCalcStepCard(s), makeDocxSpacer(70)]),
      makeDocxSubHeading('三、合成構材設計強度檢核總表'),
      makeDocxDataTable(
        ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
        checksToRows(res.checks),
        [26, 18, 38, 10, 8],
        [3],
        [4]
      )
    );
  } else if (targetTab === 'concentrated' && lrfdSpecial?.concentrated) {
    const { input, res } = lrfdSpecial.concentrated;
    const steps = buildConcentratedCalcSteps(input, res, model.unitSystem);
    children.push(
      makeDocxChapterBanner(`集中力翼板與腹板檢核（${res.sectionName} · ${res.materialName}）`),
      makeDocxSubHeading('一、集中力檢核輸入參數'),
      makeDocxParamTable(buildConcentratedParamRows(input, res, model.unitSystem)),
      ...makeDocxFigureBlock(extendedChartAsset, '圖 1　集中力翼板與腹板局部強度 D/C 檢核比較圖'),
      makeDocxSubHeading('二、詳細計算步驟與規範公式'),
      ...steps.flatMap((s) => [makeDocxCalcStepCard(s), makeDocxSpacer(70)]),
      makeDocxSubHeading('三、集中力局部強度檢核總表'),
      makeDocxDataTable(
        ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
        checksToRows(res.checks),
        [26, 18, 38, 10, 8],
        [3],
        [4]
      )
    );
  } else if (targetTab === 'loadcomb' && lrfdSpecial?.loadcomb) {
    const { input, res } = lrfdSpecial.loadcomb;
    const steps = buildLoadCombServiceCalcSteps(input, res, model.unitSystem);
    children.push(
      makeDocxChapterBanner('LRFD 載重組合 (§2.2) 與簡支梁使用性檢核'),
      makeDocxSubHeading('一、載重與使用性檢核輸入參數'),
      makeDocxParamTable(buildLoadCombParamRows(input, res, model.unitSystem)),
      ...makeDocxFigureBlock(extendedChartAsset, '圖 1　簡支梁使用性限值 D/C 檢核比較圖'),
      makeDocxSubHeading('二、第二章 §2.2 LRFD 載重組合包絡明細表'),
      makeDocxDataTable(
        ['規範式號', '載重組合公式', '組合設計值', '控制狀態'],
        res.combinations.map((c) => [
          c.eqRef,
          c.formula,
          c.value.toFixed(2),
          c.isMaxGoverning ? '最大正值控制' : c.isMinGoverning ? '最小／反向控制' : '—',
        ]),
        [20, 40, 18, 22],
        [2],
        [0, 3]
      ),
      makeDocxSubHeading('三、詳細計算步驟與規範公式'),
      ...steps.flatMap((s) => [makeDocxCalcStepCard(s), makeDocxSpacer(70)]),
      makeDocxSubHeading('四、使用性檢核總表'),
      makeDocxDataTable(
        ['檢核項目', '規範依據', '設計需求 / 設計限值', 'D/C 比', '判定'],
        checksToRows(res.checks),
        [26, 18, 38, 10, 8],
        [3],
        [4]
      )
    );
  } else if (targetTab === 'conndetail' && lrfdSpecial?.conndetail) {
    const { input, res } = lrfdSpecial.conndetail;
    const steps = buildConnDetailCalcSteps(input, res, model.unitSystem);
    children.push(
      makeDocxChapterBanner(
        `接合細部檢核（${input.mode === 'pin' ? '樞接構材 §5.4' : '端板受拉螺栓撬力'}）`
      ),
      makeDocxSubHeading('一、接合細部輸入參數'),
      makeDocxParamTable(buildConnDetailParamRows(input, model.unitSystem)),
      ...makeDocxFigureBlock(extendedChartAsset, '圖 1　接合細部強度 D/C 檢核比較圖'),
      makeDocxSubHeading('二、詳細計算步驟與規範公式'),
      ...steps.flatMap((s) => [makeDocxCalcStepCard(s), makeDocxSpacer(70)]),
      makeDocxSubHeading('三、接合細部強度檢核總表'),
      makeDocxDataTable(
        ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C 比', '判定'],
        checksToRows(res.checks),
        [26, 18, 38, 10, 8],
        [3],
        [4]
      )
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: buildEngineeringSectionProps({ marginTwip: 960, titlePage: true }),
        headers: {
          default: buildEngineeringHeader(
            `${title} — ${tabLabel}設計計算書`,
            `${model.designMethod} · ${getSteelDesignCodeShortLabel(model.designCode)}`,
          ),
        },
        footers: {
          default: buildEngineeringFooter(`${tabLabel} · ${meta.codeBasis} · ${APP_VERSION}`),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerFileDownload(
    blob,
    `${sanitizeFileName(title, '鋼構造設計計算書')}_${sanitizeFileName(tabLabel)}_${model.designMethod}.docx`
  );
}

// ============================================================================
// PDF Helper: Render Calc Steps & 4-Column Parameter Tables cleanly
// ============================================================================
function drawPdfParamTable(composer: EngineeringPdfComposer, rows: string[][]): void {
  composer.drawTable(['參數項目', '數值／設定', '參數項目', '數值／設定'], rows, {
    colWidths: [1.85, 2.75, 1.85, 2.75],
    alignments: ['left', 'left', 'left', 'left'],
    monoCols: [1, 3],
    compact: true,
  });
}

function drawPdfCalcSteps(composer: EngineeringPdfComposer, steps: CalcStepItem[]): void {
  for (const s of steps) {
    const verdict = s.pass === undefined ? '' : s.pass ? '  [OK]' : '  [NG]';
    const label = `${s.step}　${s.title}　(${s.codeRef})${verdict}`;
    const body = `公式：${s.formula}\n代入：${s.substitution}\n⇒ 結果：${s.result}`;
    composer.drawFormulaBox(body, label);
  }
}

// ============================================================================
// EXPORT 2: High-Resolution Engineering PDF Calculation Report (Active Tab Only)
// ============================================================================
export async function exportSteelPdfReport(
  model: SteelDesignModel,
  memberRes: SteelMemberResult,
  rbsRes: SteelRbsResult,
  connRes: SteelConnectionResult,
  bpRes: SteelBasePlateResult,
  projectName: string,
  targetTab: SteelReportTargetTab = model.subTab,
  lrfdSpecial?: SteelLrfdSpecialSnapshot,
  viewOptions?: SteelReportViewOptions
): Promise<void> {
  await EngineeringPdfComposer.waitForFonts();
  const tabLabel = getSteelReportTabLabel(targetTab);
  const title = (projectName || model.title || `鋼構造${tabLabel}設計計算書`).trim();
  const chartAsset = await renderTabChart(
    targetTab,
    model,
    memberRes,
    rbsRes,
    connRes,
    bpRes,
    viewOptions
  );
  const bpFemContourAsset =
    targetTab === 'baseplate'
      ? await (async () => {
          const f2 = buildBasePlateFemContourReportSvg(model, bpRes, '圖 2');
          return svgStringToHiResPng(f2.svg, {
            title: '圖 2：2D Plate FEM 底板彎矩圖 (Mxx / Myy) 與剪力圖 (Vxx / Vyy)',
            logicalWidth: f2.width,
            logicalHeight: f2.height,
            displayWidth: 556,
            scale: HIRES_SCALE,
            backgroundColor: '#FFFFFF',
          });
        })()
      : null;
  const meta = getTabReportMeta(targetTab, model, memberRes, rbsRes, connRes, bpRes, lrfdSpecial);

  const composer = new EngineeringPdfComposer({
    docTitle: title,
    headerRightText: `${tabLabel}設計計算書（${model.designMethod}）`,
    footerLeftText: `模組 07 ${tabLabel} · ${getSteelDesignCodeShortLabel(model.designCode)}`,
    appVersion: APP_VERSION,
  });

  composer.drawCoverHeader(
    meta.reportHeading,
    `專案：${title} · ${meta.subHeader}`,
    meta.kpis,
    meta.englishBadge
  );

  const checkAlign: PdfCellAlign[] = ['left', 'left', 'left', 'right', 'center'];
  const checkWidths = [2.2, 1.35, 3.0, 0.72, 0.58];

  if (targetTab === 'member') {
    const steps = buildMemberCalcSteps(model.member, memberRes, model.unitSystem);
    composer.drawSectionTitle(
      `構件壓彎互制 (PMM) 與側向扭轉挫屈 (LTB) — ${memberRes.section.name} (${memberRes.material.id})`
    );
    composer.drawSubTitle('一、斷面幾何性質、材料性質與設計載重輸入參數');
    drawPdfParamTable(composer, buildMemberParamRows(model, memberRes));

    if (chartAsset) {
      await composer.drawChartImage(
        chartAsset,
        `圖 1：${memberRes.section.name} 斷面詳圖、P-Mx 壓彎互制包絡圖與 LTB 側向扭轉挫屈曲線`,
        '400 DPI 工程向量圖 · 包含斷面幾何尺寸、Pr/Pc=0.20 折點包絡線與 Lp / Lr / Lb 挫屈分區',
        310
      );
    }

    composer.drawSubTitle('二、詳細計算步驟、規範公式與數值代入過程');
    drawPdfCalcSteps(composer, steps);

    composer.drawSubTitle('三、構件設計強度檢核總表');
    composer.drawTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
      checksToRows(memberRes.checks),
      { alignments: checkAlign, colWidths: checkWidths, monoCols: [3], compact: true }
    );
  } else if (targetTab === 'rbs') {
    const steps = buildRbsCalcSteps(model.rbs, rbsRes, model.unitSystem);
    composer.drawSectionTitle(
      `梁柱抗彎剛接 (${model.rbs.connectionType}) — 梁 ${rbsRes.beamSection.name} / 柱 ${rbsRes.colSection.name}`
    );
    composer.drawSubTitle('一、梁柱斷面、接頭幾何與設計載重輸入參數');
    drawPdfParamTable(composer, buildRbsParamRows(model, rbsRes));

    if (chartAsset) {
      await composer.drawChartImage(
        chartAsset,
        `圖 1：${model.rbs.connectionType} 梁柱抗彎剛接工程詳圖（立面圖＋上翼板俯視圖）`,
        '400 DPI 工程向量圖 · 含 RBS 削骨圓弧半徑 R、塑鉸中心 sh、柱腹板接頭區 PZ 與 SCWB 檢核摘要',
        325
      );
    }

    composer.drawSubTitle('二、詳細計算步驟、規範公式與數值代入過程');
    drawPdfCalcSteps(composer, steps);

    composer.drawSubTitle('三、梁柱抗彎剛接檢核總表');
    composer.drawTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
      checksToRows(rbsRes.checks),
      { alignments: checkAlign, colWidths: checkWidths, monoCols: [3], compact: true }
    );
  } else if (targetTab === 'connection') {
    const steps = buildConnectionCalcSteps(model.connection, connRes, model.unitSystem);
    composer.drawSectionTitle(
      `剪力接合、高強度螺栓群與角焊道 (${connRes.totalBolts}-M${model.connection.boltDiaMm} ${connRes.boltGrade.id})`
    );
    composer.drawSubTitle('一、螺栓規格、接合板幾何與角焊道輸入參數');
    drawPdfParamTable(composer, buildConnectionParamRows(model, connRes));

    if (chartAsset) {
      await composer.drawChartImage(
        chartAsset,
        '圖 1：剪力接合板、偏心高強度螺栓群向量受力與角焊道工程詳圖',
        '400 DPI 工程向量圖 · 含螺栓群形心 CG、偏心距 ex、單栓合成剪力向量與 9 階 D/C 色階標示',
        335
      );
    }

    composer.drawSubTitle('二、詳細計算步驟、規範公式與數值代入過程');
    drawPdfCalcSteps(composer, steps);

    composer.drawSubTitle(
      `三、偏心螺栓群各單栓座標與向量剪力明細表（共 ${connRes.boltForces.length} 支${connRes.boltForces.length > 24 ? '，列出最不利前 24 支' : ''}）`
    );
    composer.drawTable(
      ['編號', '板座標(X,Y)', '形心距(dx,dy)', 'Vx', 'Vy', '合成 R_i', 'D/C', '判定'],
      buildBoltForceRows(model, connRes),
      {
        colWidths: [1.1, 1.3, 1.35, 1.0, 1.0, 1.05, 0.72, 0.55],
        alignments: ['center', 'right', 'right', 'right', 'right', 'right', 'right', 'center'],
        monoCols: [1, 2, 3, 4, 5, 6],
        compact: true,
      }
    );

    composer.drawSubTitle('四、剪力接合、螺栓群與角焊道檢核總表');
    composer.drawTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
      checksToRows(connRes.checks),
      { alignments: checkAlign, colWidths: checkWidths, monoCols: [3], compact: true }
    );
  } else if (targetTab === 'baseplate') {
    const steps = buildBasePlateCalcSteps(model.baseplate, bpRes, model.unitSystem);
    composer.drawSectionTitle(
      `柱底板及錨栓設計 (${bpRes.colSection.name} · ${model.baseplate.plateNMm}×${model.baseplate.plateBMm}×${model.baseplate.plateThicknessMm}mm)`
    );
    composer.drawSubTitle('一、柱底板、混凝土基座、雙向載重與錨栓配置輸入參數');
    drawPdfParamTable(composer, buildBasePlateParamRows(model, bpRes));

    if (chartAsset) {
      await composer.drawChartImage(
        chartAsset,
        '圖 1：柱底板及錨栓雙向線性接觸應力分佈、傾斜中性軸與配置圖（平面圖＋X-Z 剖面圖）',
        '400 DPI 工程向量圖 · 依右手定則呈現底板受壓 C+ / 受拉 T− 應力色階、傾斜中性軸 N.A. 與錨栓 D/C 色階',
        370
      );
    }

    composer.drawSubTitle('二、線性彈性接觸與 2D Plate FEM 板有限元素抗彎分析摘要');
    drawPdfParamTable(composer, buildBasePlateFemRows(model, bpRes));
    if (bpFemContourAsset) {
      await composer.drawChartImage(
        bpFemContourAsset,
        '圖 2：2D Plate FEM 底板彎矩圖 (Mxx / Myy) 與剪力圖 (Vxx / Vyy)',
        '400 DPI 工程向量圖 · 同 midas Design+ 12 階離散彩虹色階、未依節點平均之單元內力值與極值標註',
        420
      );
    }

    composer.drawSubTitle('三、詳細計算步驟、規範公式與數值代入過程');
    drawPdfCalcSteps(composer, steps);

    composer.drawSubTitle('四、混凝土結構設計規範 第十七章 (§17.6～§17.11) 修正係數與全模式強度明細');
    drawPdfParamTable(composer, buildCh17FactorRows(model, bpRes));
    composer.drawTable(
      ['類別', '破壞模式與規範條文', 'φ', '設計需求', '設計強度', 'D/C', '判定'],
      buildCh17ModeRows(bpRes),
      {
        colWidths: [0.95, 2.55, 0.45, 1.45, 1.45, 0.65, 0.52],
        alignments: ['center', 'left', 'center', 'left', 'left', 'right', 'center'],
        monoCols: [2, 5],
        compact: true,
      }
    );

    composer.drawSubTitle(
      `五、各單支基礎錨栓座標、拉力、剪力、鋼材應力 (ft / fv) 與合應力明細表（共 ${bpRes.anchorForces.length} 支${bpRes.anchorForces.length > 24 ? '，列出最不利前 24 支' : ''}）`
    );
    composer.drawTable(
      ['編號', '座標 (X,Y)', '拉力 Ti', '合剪力 Vi', '拉應力 ft', '剪應力 fv', '合應力D/C', '判定'],
      buildAnchorForceRows(model, bpRes),
      {
        colWidths: [0.95, 1.05, 1.05, 1.0, 1.1, 1.1, 0.85, 0.52],
        alignments: ['center', 'right', 'right', 'right', 'right', 'right', 'right', 'center'],
        monoCols: [1, 2, 3, 4, 5, 6],
        compact: true,
      }
    );

    composer.drawSubTitle('六、柱底板及錨栓設計總合檢核表');
    composer.drawTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
      checksToRows(bpRes.checks),
      { alignments: checkAlign, colWidths: checkWidths, monoCols: [3], compact: true }
    );
  } else if (targetTab === 'composite' && lrfdSpecial?.composite) {
    const { input, res } = lrfdSpecial.composite;
    composer.drawSectionTitle(`合成構材設計 — ${res.sectionName} (${res.materialName})`);
    composer.drawSubTitle('一、合成構材輸入參數');
    drawPdfParamTable(composer, buildCompositeParamRows(input, res, model.unitSystem));
    composer.drawSubTitle('二、詳細計算步驟與規範公式');
    drawPdfCalcSteps(composer, buildCompositeCalcSteps(input, res, model.unitSystem));
    composer.drawSubTitle('三、合成構材設計強度檢核總表');
    composer.drawTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
      checksToRows(res.checks),
      { alignments: checkAlign, colWidths: checkWidths, monoCols: [3], compact: true }
    );
  } else if (targetTab === 'concentrated' && lrfdSpecial?.concentrated) {
    const { input, res } = lrfdSpecial.concentrated;
    composer.drawSectionTitle(`集中力翼板與腹板檢核 — ${res.sectionName} (${res.materialName})`);
    composer.drawSubTitle('一、集中力檢核輸入參數');
    drawPdfParamTable(composer, buildConcentratedParamRows(input, res, model.unitSystem));
    composer.drawSubTitle('二、詳細計算步驟與規範公式');
    drawPdfCalcSteps(composer, buildConcentratedCalcSteps(input, res, model.unitSystem));
    composer.drawSubTitle('三、集中力局部強度檢核總表');
    composer.drawTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
      checksToRows(res.checks),
      { alignments: checkAlign, colWidths: checkWidths, monoCols: [3], compact: true }
    );
  } else if (targetTab === 'loadcomb' && lrfdSpecial?.loadcomb) {
    const { input, res } = lrfdSpecial.loadcomb;
    composer.drawSectionTitle('LRFD 載重組合 (§2.2) 與簡支梁使用性檢核');
    composer.drawSubTitle('一、載重與使用性檢核輸入參數');
    drawPdfParamTable(composer, buildLoadCombParamRows(input, res, model.unitSystem));
    composer.drawSubTitle('二、第二章 §2.2 LRFD 載重組合包絡明細表');
    composer.drawTable(
      ['規範式號', '載重組合公式', '組合設計值', '控制狀態'],
      res.combinations.map((c) => [
        c.eqRef,
        c.formula,
        c.value.toFixed(2),
        c.isMaxGoverning ? '最大正值控制' : c.isMinGoverning ? '最小／反向控制' : '—',
      ]),
      {
        colWidths: [1.4, 3.0, 1.3, 1.7],
        alignments: ['center', 'left', 'right', 'center'],
        monoCols: [2],
        compact: true,
      }
    );
    composer.drawSubTitle('三、詳細計算步驟與規範公式');
    drawPdfCalcSteps(composer, buildLoadCombServiceCalcSteps(input, res, model.unitSystem));
    composer.drawSubTitle('四、使用性檢核總表');
    composer.drawTable(
      ['檢核項目', '規範依據', '設計需求 / 設計限值', 'D/C', '判定'],
      checksToRows(res.checks),
      { alignments: checkAlign, colWidths: checkWidths, monoCols: [3], compact: true }
    );
  } else if (targetTab === 'conndetail' && lrfdSpecial?.conndetail) {
    const { input, res } = lrfdSpecial.conndetail;
    composer.drawSectionTitle(
      `接合細部檢核 — ${input.mode === 'pin' ? '樞接構材 (§5.4)' : '端板受拉螺栓撬力'}`
    );
    composer.drawSubTitle('一、接合細部輸入參數');
    drawPdfParamTable(composer, buildConnDetailParamRows(input, model.unitSystem));
    composer.drawSubTitle('二、詳細計算步驟與規範公式');
    drawPdfCalcSteps(composer, buildConnDetailCalcSteps(input, res, model.unitSystem));
    composer.drawSubTitle('三、接合細部強度檢核總表');
    composer.drawTable(
      ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
      checksToRows(res.checks),
      { alignments: checkAlign, colWidths: checkWidths, monoCols: [3], compact: true }
    );
  }

  composer.save(
    `${sanitizeFileName(title, '鋼構造設計計算書')}_${sanitizeFileName(tabLabel)}_${model.designMethod}.pdf`
  );
}

// ============================================================================
// PREVIEW MODEL: 100% Synced with Word (.docx) & PDF (.pdf) Export Builders
// ============================================================================
export type SteelReportPreviewBlock =
  | {
      kind: 'paramTable';
      rows: string[][];
    }
  | {
      kind: 'svgChart';
      svg: string;
      width: number;
      height: number;
      caption: string;
      subCaption: string;
    }
  | {
      kind: 'calcSteps';
      steps: CalcStepItem[];
    }
  | {
      kind: 'dataTable';
      headers: string[];
      rows: string[][];
      alignments: PdfCellAlign[];
      monoCols?: number[];
    };

export interface SteelReportPreviewSection {
  id: string;
  title: string;
  blocks: SteelReportPreviewBlock[];
}

export interface SteelReportPreviewDocument {
  targetTab: SteelReportTargetTab;
  tabLabel: string;
  projectName: string;
  dateStr: string;
  appVersion: string;
  designMethod: SteelDesignModel['designMethod'];
  reportHeading: string;
  englishBadge: string;
  codeBasis: string;
  subHeader: string;
  overallPass: boolean;
  kpis: PdfKpiItem[];
  sectionBannerTitle: string;
  fileNameBase: string;
  sections: SteelReportPreviewSection[];
}

export function buildSteelReportPreview(
  model: SteelDesignModel,
  memberRes: SteelMemberResult,
  rbsRes: SteelRbsResult,
  connRes: SteelConnectionResult,
  bpRes: SteelBasePlateResult,
  projectName: string,
  targetTab: SteelReportTargetTab = model.subTab,
  lrfdSpecial?: SteelLrfdSpecialSnapshot,
  viewOptions?: SteelReportViewOptions
): SteelReportPreviewDocument {
  const tabLabel = getSteelReportTabLabel(targetTab);
  const title = (projectName || model.title || `鋼構造${tabLabel}設計計算書`).trim();
  const dateStr = formatDateZh();
  const meta = getTabReportMeta(targetTab, model, memberRes, rbsRes, connRes, bpRes, lrfdSpecial);
  const checkAlign: PdfCellAlign[] = ['left', 'left', 'left', 'right', 'center'];

  let sectionBannerTitle = `${tabLabel} 設計計算書`;
  const sections: SteelReportPreviewSection[] = [];

  if (targetTab === 'member') {
    const steps = buildMemberCalcSteps(model.member, memberRes, model.unitSystem);
    const fig = buildMemberReportSvg(model, memberRes, '圖 1');
    sectionBannerTitle = `構件壓彎互制 (PMM) 與側向扭轉挫屈 (LTB) — ${memberRes.section.name} (${memberRes.material.id})`;
    sections.push(
      {
        id: 'sec-1',
        title: '一、斷面幾何性質、材料性質與設計載重輸入參數',
        blocks: [
          { kind: 'paramTable', rows: buildMemberParamRows(model, memberRes) },
          {
            kind: 'svgChart',
            svg: fig.svg,
            width: fig.width,
            height: fig.height,
            caption: `圖 1：${memberRes.section.name} 斷面詳圖、P-Mx 壓彎互制包絡圖與 LTB 側向扭轉挫屈曲線`,
            subCaption: '工程向量圖 · 包含斷面幾何尺寸、Pr/Pc=0.20 折點包絡線與 Lp / Lr / Lb 挫屈分區',
          },
        ],
      },
      {
        id: 'sec-2',
        title: '二、詳細計算步驟、規範公式與數值代入過程',
        blocks: [{ kind: 'calcSteps', steps }],
      },
      {
        id: 'sec-3',
        title: '三、構件設計強度檢核總表',
        blocks: [
          {
            kind: 'dataTable',
            headers: ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
            rows: checksToRows(memberRes.checks),
            alignments: checkAlign,
            monoCols: [3],
          },
        ],
      }
    );
  } else if (targetTab === 'rbs') {
    const steps = buildRbsCalcSteps(model.rbs, rbsRes, model.unitSystem);
    const fig = buildRbsReportSvg(model, rbsRes, '圖 1');
    sectionBannerTitle = `梁柱抗彎剛接 (${model.rbs.connectionType}) — 梁 ${rbsRes.beamSection.name} / 柱 ${rbsRes.colSection.name}`;
    sections.push(
      {
        id: 'sec-1',
        title: '一、梁柱斷面、接頭幾何與設計載重輸入參數',
        blocks: [
          { kind: 'paramTable', rows: buildRbsParamRows(model, rbsRes) },
          {
            kind: 'svgChart',
            svg: fig.svg,
            width: fig.width,
            height: fig.height,
            caption: `圖 1：${model.rbs.connectionType} 梁柱抗彎剛接工程詳圖（立面圖＋上翼板俯視圖）`,
            subCaption: '工程向量圖 · 含 RBS 削骨圓弧半徑 R、塑鉸中心 sh、柱腹板接頭區 PZ 與 SCWB 檢核摘要',
          },
        ],
      },
      {
        id: 'sec-2',
        title: '二、詳細計算步驟、規範公式與數值代入過程',
        blocks: [{ kind: 'calcSteps', steps }],
      },
      {
        id: 'sec-3',
        title: '三、梁柱抗彎剛接檢核總表',
        blocks: [
          {
            kind: 'dataTable',
            headers: ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
            rows: checksToRows(rbsRes.checks),
            alignments: checkAlign,
            monoCols: [3],
          },
        ],
      }
    );
  } else if (targetTab === 'connection') {
    const steps = buildConnectionCalcSteps(model.connection, connRes, model.unitSystem);
    const fig = buildConnectionReportSvg(model, connRes, '圖 1');
    sectionBannerTitle = `剪力接合、高強度螺栓群與角焊道 (${connRes.totalBolts}-M${model.connection.boltDiaMm} ${connRes.boltGrade.id})`;
    sections.push(
      {
        id: 'sec-1',
        title: '一、螺栓規格、接合板幾何與角焊道輸入參數',
        blocks: [
          { kind: 'paramTable', rows: buildConnectionParamRows(model, connRes) },
          {
            kind: 'svgChart',
            svg: fig.svg,
            width: fig.width,
            height: fig.height,
            caption: '圖 1：剪力接合板、偏心高強度螺栓群向量受力與角焊道工程詳圖',
            subCaption: '工程向量圖 · 含螺栓群形心 CG、偏心距 ex、單栓合成剪力向量與 9 階 D/C 色階標示',
          },
        ],
      },
      {
        id: 'sec-2',
        title: '二、詳細計算步驟、規範公式與數值代入過程',
        blocks: [{ kind: 'calcSteps', steps }],
      },
      {
        id: 'sec-3',
        title: `三、偏心螺栓群各單栓座標與向量剪力明細表（共 ${connRes.boltForces.length} 支${connRes.boltForces.length > 24 ? '，列出最不利前 24 支' : ''}）`,
        blocks: [
          {
            kind: 'dataTable',
            headers: ['編號', '板座標(X,Y)', '形心距(dx,dy)', 'Vx', 'Vy', '合成 R_i', 'D/C', '判定'],
            rows: buildBoltForceRows(model, connRes),
            alignments: ['center', 'right', 'right', 'right', 'right', 'right', 'right', 'center'],
            monoCols: [1, 2, 3, 4, 5, 6],
          },
        ],
      },
      {
        id: 'sec-4',
        title: '四、剪力接合、螺栓群與角焊道檢核總表',
        blocks: [
          {
            kind: 'dataTable',
            headers: ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
            rows: checksToRows(connRes.checks),
            alignments: checkAlign,
            monoCols: [3],
          },
        ],
      }
    );
  } else if (targetTab === 'baseplate') {
    const steps = buildBasePlateCalcSteps(model.baseplate, bpRes, model.unitSystem);
    const bpView = viewOptions?.baseplate;
    const is3D = bpView?.sectionViewMode === '3d';
    const fig = buildBasePlateReportSvg(model, bpRes, '圖 1', bpView);
    sectionBannerTitle = `柱底板及錨栓設計 (${bpRes.colSection.name} · ${model.baseplate.plateNMm}×${model.baseplate.plateBMm}×${model.baseplate.plateThicknessMm}mm)`;
    sections.push(
      {
        id: 'sec-1',
        title: '一、柱底板、混凝土基座、雙向載重與錨栓配置輸入參數',
        blocks: [
          { kind: 'paramTable', rows: buildBasePlateParamRows(model, bpRes) },
          {
            kind: 'svgChart',
            svg: fig.svg,
            width: fig.width,
            height: fig.height,
            caption: `圖 1：柱底板及錨栓雙向線性接觸應力分佈、傾斜中性軸與配置圖（平面圖＋${is3D ? '3D 斜視圖' : 'X-Z 剖面圖'}）`,
            subCaption: is3D
              ? `工程向量圖 · 依目前 3D 視角（方位 ${bpView?.camera3D?.yawDeg ?? -34}°、仰角 ${bpView?.camera3D?.pitchDeg ?? 24}°）與右手定則呈現應力色階、中性軸 N.A. 與錨栓 D/C`
              : '工程向量圖 · 依右手定則呈現底板受壓 C+ / 受拉 T− 應力色階、傾斜中性軸 N.A. 與 X-Z 剖面承壓分佈',
          },
        ],
      },
      {
        id: 'sec-2',
        title: '二、線性彈性接觸與 2D Plate FEM 板有限元素抗彎分析摘要',
        blocks: [
          { kind: 'paramTable', rows: buildBasePlateFemRows(model, bpRes) },
          (() => {
            const fig2 = buildBasePlateFemContourReportSvg(model, bpRes, '圖 2');
            return {
              kind: 'svgChart' as const,
              svg: fig2.svg,
              width: fig2.width,
              height: fig2.height,
              caption: '圖 2：2D Plate FEM 底板彎矩圖 (Mxx / Myy) 與剪力圖 (Vxx / Vyy)',
              subCaption: '工程向量圖 · 同 midas Design+ 12 階離散彩虹色階、未依節點平均之單元內力值與極值標註',
            };
          })(),
        ],
      },
      {
        id: 'sec-3',
        title: '三、詳細計算步驟、規範公式與數值代入過程',
        blocks: [{ kind: 'calcSteps', steps }],
      },
      {
        id: 'sec-4',
        title: '四、混凝土結構設計規範 第十七章 (§17.6～§17.11) 修正係數與全模式強度明細',
        blocks: [
          { kind: 'paramTable', rows: buildCh17FactorRows(model, bpRes) },
          {
            kind: 'dataTable',
            headers: ['類別', '破壞模式與規範條文', 'φ', '設計需求', '設計強度', 'D/C', '判定'],
            rows: buildCh17ModeRows(bpRes),
            alignments: ['center', 'left', 'center', 'left', 'left', 'right', 'center'],
            monoCols: [2, 5],
          },
        ],
      },
      {
        id: 'sec-5',
        title: `五、各單支基礎錨栓座標、拉力、剪力、鋼材應力 (ft / fv) 與合應力明細表（共 ${bpRes.anchorForces.length} 支${bpRes.anchorForces.length > 24 ? '，列出最不利前 24 支' : ''}）`,
        blocks: [
          {
            kind: 'dataTable',
            headers: ['編號', '座標 (X,Y)', '拉力 Ti', '合剪力 Vi', '拉應力 ft', '剪應力 fv', '合應力D/C', '判定'],
            rows: buildAnchorForceRows(model, bpRes),
            alignments: ['center', 'right', 'right', 'right', 'right', 'right', 'right', 'center'],
            monoCols: [1, 2, 3, 4, 5, 6],
          },
        ],
      },
      {
        id: 'sec-6',
        title: '六、柱底板及錨栓設計總合檢核表',
        blocks: [
          {
            kind: 'dataTable',
            headers: ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
            rows: checksToRows(bpRes.checks),
            alignments: checkAlign,
            monoCols: [3],
          },
        ],
      }
    );
  } else if (targetTab === 'composite' && lrfdSpecial?.composite) {
    const { input, res } = lrfdSpecial.composite;
    sectionBannerTitle = `合成構材設計 — ${res.sectionName} (${res.materialName})`;
    sections.push(
      {
        id: 'sec-1',
        title: '一、合成構材輸入參數',
        blocks: [{ kind: 'paramTable', rows: buildCompositeParamRows(input, res, model.unitSystem) }],
      },
      {
        id: 'sec-2',
        title: '二、詳細計算步驟與規範公式',
        blocks: [{ kind: 'calcSteps', steps: buildCompositeCalcSteps(input, res, model.unitSystem) }],
      },
      {
        id: 'sec-3',
        title: '三、合成構材設計強度檢核總表',
        blocks: [
          {
            kind: 'dataTable',
            headers: ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
            rows: checksToRows(res.checks),
            alignments: checkAlign,
            monoCols: [3],
          },
        ],
      }
    );
  } else if (targetTab === 'concentrated' && lrfdSpecial?.concentrated) {
    const { input, res } = lrfdSpecial.concentrated;
    sectionBannerTitle = `集中力翼板與腹板檢核 — ${res.sectionName} (${res.materialName})`;
    sections.push(
      {
        id: 'sec-1',
        title: '一、集中力檢核輸入參數',
        blocks: [{ kind: 'paramTable', rows: buildConcentratedParamRows(input, res, model.unitSystem) }],
      },
      {
        id: 'sec-2',
        title: '二、詳細計算步驟與規範公式',
        blocks: [{ kind: 'calcSteps', steps: buildConcentratedCalcSteps(input, res, model.unitSystem) }],
      },
      {
        id: 'sec-3',
        title: '三、集中力局部強度檢核總表',
        blocks: [
          {
            kind: 'dataTable',
            headers: ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
            rows: checksToRows(res.checks),
            alignments: checkAlign,
            monoCols: [3],
          },
        ],
      }
    );
  } else if (targetTab === 'loadcomb' && lrfdSpecial?.loadcomb) {
    const { input, res } = lrfdSpecial.loadcomb;
    sectionBannerTitle = 'LRFD 載重組合 (§2.2) 與簡支梁使用性檢核';
    sections.push(
      {
        id: 'sec-1',
        title: '一、載重與使用性檢核輸入參數',
        blocks: [{ kind: 'paramTable', rows: buildLoadCombParamRows(input, res, model.unitSystem) }],
      },
      {
        id: 'sec-2',
        title: '二、第二章 §2.2 LRFD 載重組合包絡明細表',
        blocks: [
          {
            kind: 'dataTable',
            headers: ['規範式號', '載重組合公式', '組合設計值', '控制狀態'],
            rows: res.combinations.map((c) => [
              c.eqRef,
              c.formula,
              c.value.toFixed(2),
              c.isMaxGoverning ? '最大正值控制' : c.isMinGoverning ? '最小／反向控制' : '—',
            ]),
            alignments: ['center', 'left', 'right', 'center'],
            monoCols: [2],
          },
        ],
      },
      {
        id: 'sec-3',
        title: '三、詳細計算步驟與規範公式',
        blocks: [{ kind: 'calcSteps', steps: buildLoadCombServiceCalcSteps(input, res, model.unitSystem) }],
      },
      {
        id: 'sec-4',
        title: '四、使用性檢核總表',
        blocks: [
          {
            kind: 'dataTable',
            headers: ['檢核項目', '規範依據', '設計需求 / 設計限值', 'D/C', '判定'],
            rows: checksToRows(res.checks),
            alignments: checkAlign,
            monoCols: [3],
          },
        ],
      }
    );
  } else if (targetTab === 'conndetail' && lrfdSpecial?.conndetail) {
    const { input, res } = lrfdSpecial.conndetail;
    sectionBannerTitle = `接合細部檢核 — ${input.mode === 'pin' ? '樞接構材 (§5.4)' : '端板受拉螺栓撬力'}`;
    sections.push(
      {
        id: 'sec-1',
        title: '一、接合細部輸入參數',
        blocks: [{ kind: 'paramTable', rows: buildConnDetailParamRows(input, model.unitSystem) }],
      },
      {
        id: 'sec-2',
        title: '二、詳細計算步驟與規範公式',
        blocks: [{ kind: 'calcSteps', steps: buildConnDetailCalcSteps(input, res, model.unitSystem) }],
      },
      {
        id: 'sec-3',
        title: '三、接合細部強度檢核總表',
        blocks: [
          {
            kind: 'dataTable',
            headers: ['檢核項目', '規範依據', '設計需求 / 設計強度', 'D/C', '判定'],
            rows: checksToRows(res.checks),
            alignments: checkAlign,
            monoCols: [3],
          },
        ],
      }
    );
  }

  return {
    targetTab,
    tabLabel,
    projectName: title,
    dateStr,
    appVersion: APP_VERSION,
    designMethod: model.designMethod,
    reportHeading: meta.reportHeading,
    englishBadge: meta.englishBadge,
    codeBasis: meta.codeBasis,
    subHeader: meta.subHeader,
    overallPass: meta.overallPass,
    kpis: meta.kpis,
    sectionBannerTitle,
    fileNameBase: `${sanitizeFileName(title, '鋼構造設計計算書')}_${sanitizeFileName(tabLabel)}_${model.designMethod}`,
    sections,
  };
}
