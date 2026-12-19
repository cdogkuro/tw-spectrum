import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  Check,
  Copy,
  Search,
  X,
} from 'lucide-react';
import {
  ANCHOR_ROD_GRADES,
  BOLT_GRADES,
  CNS_CONCRETE_GRADES,
  CNS_REBAR_GRADES,
  CNS_REBAR_SIZES,
  KG_CM2_PER_MPA,
  REBAR_E_KGF_CM2,
  REBAR_E_MPA,
  STEEL_CATEGORY_LABELS,
  STEEL_MATERIALS,
  STEEL_SECTION_ROWS,
  WELD_ELECTRODES,
  computeConcreteProperties,
  type LookupUnitSystem,
  type MaterialApplyPayload,
} from '../data/engineeringMaterialsCatalog';
import type { SteelSectionCategory } from '../modules/steel/types/steel';

type LookupTab = 'rebar-grade' | 'rebar-area' | 'concrete' | 'steel-grade' | 'steel-section';

export interface MaterialLookupModalProps {
  open: boolean;
  onClose: () => void;
  onApplyToModule: (target: 'shearwall' | 'steel', payload: MaterialApplyPayload) => void;
  onNotify: (msg: string) => void;
  initialTab?: LookupTab;
}

const TAB_ITEMS: { id: LookupTab; label: string }[] = [
  { id: 'rebar-grade', label: '鋼筋強度 (CNS 560)' },
  { id: 'rebar-area', label: '鋼筋面積與配筋表' },
  { id: 'concrete', label: '混凝土強度 (fc\' / Ec)' },
  { id: 'steel-grade', label: '結構鋼材與螺栓' },
  { id: 'steel-section', label: '型鋼斷面性質' },
];

const BAR_COUNTS = [1, 2, 3, 4, 5, 6, 8, 10] as const;

export const MaterialLookupModal: React.FC<MaterialLookupModalProps> = ({
  open,
  onClose,
  onApplyToModule,
  onNotify,
  initialTab = 'rebar-grade',
}) => {
  const [activeTab, setActiveTab] = useState<LookupTab>(initialTab);
  const [unit, setUnit] = useState<LookupUnitSystem>('tw');
  const [query, setQuery] = useState('');
  const [sectionCategory, setSectionCategory] = useState<'ALL' | SteelSectionCategory>('ALL');
  const [customFcKgf, setCustomFcKgf] = useState<string>('280');
  const [requiredAsCm2, setRequiredAsCm2] = useState<string>('20');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const normalizedQuery = query.trim().toLowerCase();

  const handleCopy = async (id: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for restricted iframe clipboard permissions
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
      } catch {
        // ignore fallback failure
      }
      document.body.removeChild(area);
    }
    setCopiedId(id);
    onNotify(`已複製：${label}`);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1600);
  };

  const filteredRebarGrades = useMemo(
    () =>
      !normalizedQuery
        ? CNS_REBAR_GRADES
        : CNS_REBAR_GRADES.filter((r) =>
            `${r.label} ${r.standard} ${r.usage} ${r.note} ${r.fyMpa} ${r.fyKgfCm2}`
              .toLowerCase()
              .includes(normalizedQuery)
          ),
    [normalizedQuery]
  );

  const filteredRebarSizes = useMemo(
    () =>
      !normalizedQuery
        ? CNS_REBAR_SIZES
        : CNS_REBAR_SIZES.filter((b) =>
            `${b.cnsName} ${b.usName} ${b.diameterMm}`.toLowerCase().includes(normalizedQuery)
          ),
    [normalizedQuery]
  );

  const filteredConcrete = useMemo(
    () =>
      !normalizedQuery
        ? CNS_CONCRETE_GRADES
        : CNS_CONCRETE_GRADES.filter((c) =>
            `${c.label} ${c.psiApprox} ${c.fcKgfCm2} ${c.fcMpa.toFixed(1)} ${c.usage}`
              .toLowerCase()
              .includes(normalizedQuery)
          ),
    [normalizedQuery]
  );

  const filteredSteelMaterials = useMemo(
    () =>
      !normalizedQuery
        ? STEEL_MATERIALS
        : STEEL_MATERIALS.filter((s) =>
            `${s.id} ${s.name} ${s.standard} ${s.fyMpa}`.toLowerCase().includes(normalizedQuery)
          ),
    [normalizedQuery]
  );

  const filteredSections = useMemo(
    () =>
      STEEL_SECTION_ROWS.filter((row) => {
        if (sectionCategory !== 'ALL' && row.category !== sectionCategory) return false;
        if (!normalizedQuery) return true;
        return `${row.id} ${row.name} ${row.category} ${row.props.dMm}x${row.props.bfMm}`
          .toLowerCase()
          .includes(normalizedQuery);
      }),
    [sectionCategory, normalizedQuery]
  );

  const customConcrete = useMemo(() => {
    const val = Number(customFcKgf);
    if (!Number.isFinite(val) || val <= 0) return null;
    const fcKgf = unit === 'tw' ? Math.max(70, Math.min(1200, val)) : Math.max(7, Math.min(120, val)) * KG_CM2_PER_MPA;
    return computeConcreteProperties(fcKgf, {
      id: 'CUSTOM-FC',
      label: unit === 'tw' ? `自訂 ${val} kgf/cm²` : `自訂 ${val} MPa`,
      usage: '自訂即時試算',
    });
  }, [customFcKgf, unit]);

  const parsedRequiredAs = useMemo(() => {
    const n = Number(requiredAsCm2);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [requiredAsCm2]);

  if (!open) return null;

  const isTw = unit === 'tw';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="material-lookup-modal-title"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-[8px] border border-slate-200 bg-white shadow-2xl dark:border-[#212c3d] dark:bg-[#0f141c]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-[#212c3d]">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] border border-blue-200 bg-blue-50 text-blue-700 dark:border-[#3b82f6]/40 dark:bg-[#2563eb]/15 dark:text-[#38bdf8]">
              <BookMarked className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2
                id="material-lookup-modal-title"
                className="text-base font-bold text-slate-950 dark:text-[#f1f5f9]"
              >
                工程材料與斷面性質速查表
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-[#8494a7]">
                CNS 560 鋼筋 · 台灣混凝土規範 fc&#39;/Ec · 結構鋼材／螺栓 · 型鋼幾何性質（支援一鍵複製與帶入計算模組）
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Unit Toggle */}
            <div
              role="group"
              aria-label="顯示單位制切換"
              className="inline-flex overflow-hidden rounded-[5px] border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold dark:border-[#212c3d] dark:bg-[#0b0f15]"
            >
              <button
                type="button"
                onClick={() => {
                  if (unit !== 'tw') {
                    const num = Number(customFcKgf);
                    if (Number.isFinite(num) && num > 0) {
                      setCustomFcKgf(String(Math.round(num * KG_CM2_PER_MPA)));
                    }
                    setUnit('tw');
                  }
                }}
                className={`rounded-[3px] px-2.5 py-1 transition-colors whitespace-nowrap ${
                  isTw
                    ? 'bg-white text-blue-700 shadow-xs dark:bg-[#2563eb] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                台灣工程 (kgf/cm² · cm)
              </button>
              <button
                type="button"
                onClick={() => {
                  if (unit !== 'si') {
                    const num = Number(customFcKgf);
                    if (Number.isFinite(num) && num > 0) {
                      setCustomFcKgf(String(Number((num / KG_CM2_PER_MPA).toFixed(1))));
                    }
                    setUnit('si');
                  }
                }}
                className={`rounded-[3px] px-2.5 py-1 transition-colors whitespace-nowrap ${
                  !isTw
                    ? 'bg-white text-blue-700 shadow-xs dark:bg-[#2563eb] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                SI (MPa · mm)
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="關閉材料查詢視窗"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs & Search */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50/70 px-5 py-2.5 dark:border-[#212c3d] dark:bg-[#0b0f15]">
          <div className="flex items-center gap-1 overflow-x-auto">
            {TAB_ITEMS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-[4px] border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'border-blue-600 bg-blue-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-300 dark:hover:border-[#3b82f6]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[200px] flex-1 sm:max-w-[260px]">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜尋牌號、號數或斷面（如 D25, 280, RH 588）"
              className="h-8 w-full rounded-[5px] border border-slate-300 bg-white pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-[#212c3d] dark:bg-[#0f141c] dark:text-[#f1f5f9]"
            />
          </div>
        </div>

        {/* Body */}
        <div className="min-h-[300px] flex-1 overflow-auto p-4 sm:p-5">
          {/* TAB 1: CNS 560 Rebar Grades */}
          {activeTab === 'rebar-grade' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-[#8494a7]">
                <span>
                  彈性模數參考值：
                  <strong className="ml-1 font-mono text-slate-900 dark:text-[#38bdf8]">
                    Es = {isTw ? `${REBAR_E_KGF_CM2.toLocaleString()} kgf/cm²` : `${REBAR_E_MPA.toLocaleString()} MPa`}
                  </strong>
                </span>
                <span>1 MPa = {KG_CM2_PER_MPA.toFixed(3)} kgf/cm²</span>
              </div>

              <div className="overflow-x-auto rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">牌號 / 規範</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">
                        降伏強度 fy ({isTw ? 'kgf/cm²' : 'MPa'})
                      </th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">
                        抗拉強度 fu ({isTw ? 'kgf/cm²' : 'MPa'})
                      </th>
                      <th className="hidden px-3.5 py-2.5 text-right font-semibold sm:table-cell">
                        最小伸長率
                      </th>
                      <th className="px-3.5 py-2.5 text-center font-semibold">可銲性</th>
                      <th className="hidden px-3.5 py-2.5 font-semibold lg:table-cell">
                        常用部位與備註
                      </th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                    {filteredRebarGrades.map((g) => {
                      const fyDisplay = isTw ? g.fyKgfCm2.toLocaleString() : g.fyMpa;
                      const fuDisplay = isTw ? g.fuMinKgfCm2.toLocaleString() : g.fuMinMpa;
                      const copyText = `${g.label} (fy=${g.fyMpa} MPa / ${g.fyKgfCm2} kgf/cm², fu=${g.fuMinMpa} MPa, Es=200000 MPa)`;
                      return (
                        <tr
                          key={g.id}
                          className="transition-colors hover:bg-slate-50 dark:hover:bg-[#151c27]/70"
                        >
                          <td className="px-3.5 py-2.5">
                            <div className="font-mono font-bold text-slate-950 dark:text-[#f1f5f9]">
                              {g.label}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-[#8494a7]">
                              {g.standard}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-[#38bdf8]">
                            {fyDisplay}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                            {fuDisplay}
                          </td>
                          <td className="hidden px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-600 sm:table-cell dark:text-slate-300">
                            {g.elongationMinPct}%
                          </td>
                          <td className="px-3.5 py-2.5 text-center">
                            <span
                              className={`inline-flex rounded-[3px] border px-1.5 py-0.5 text-[10px] font-semibold ${
                                g.weldable
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                                  : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                              }`}
                            >
                              {g.weldable ? '可銲' : '一般'}
                            </span>
                          </td>
                          <td className="hidden px-3.5 py-2.5 text-[11px] text-slate-600 lg:table-cell dark:text-slate-300">
                            <div>{g.usage}</div>
                            <div className="text-slate-400 dark:text-[#8494a7]">{g.note}</div>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleCopy(g.id, copyText, g.label)}
                                className="inline-flex items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-200 dark:hover:border-[#3b82f6]"
                              >
                                {copiedId === g.id ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                <span>複製</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onApplyToModule('shearwall', {
                                    kind: 'rebar-grade',
                                    fyMpa: g.fyMpa,
                                    rebarGradeId: g.id,
                                    label: `${g.label} (fy=${g.fyMpa} MPa)`,
                                  });
                                  onClose();
                                }}
                                title="帶入模組 06 深樑設計 fy"
                                className="inline-flex items-center gap-1 rounded-[4px] bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:bg-[#2563eb]/20 dark:text-[#38bdf8] whitespace-nowrap"
                              >
                                <span>帶入深樑</span>
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: CNS 560 Rebar Sizes & Area Matrix */}
          {activeTab === 'rebar-area' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-[#212c3d] dark:bg-[#0b0f15]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    需求鋼筋面積速算：As,req =
                  </span>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    value={requiredAsCm2}
                    onChange={(e) => setRequiredAsCm2(e.target.value)}
                    className="h-7 w-20 rounded-[4px] border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-[#212c3d] dark:bg-[#0f141c] dark:text-[#f1f5f9]"
                  />
                  <span className="font-mono text-slate-500 dark:text-[#8494a7]">cm²</span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-[#8494a7]">
                  右側欄位顯示各號數滿足需求所需最少支數，矩陣單位為 cm²
                </span>
              </div>

              <div className="overflow-x-auto rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
                <table className="w-full border-collapse text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                    <tr>
                      <th className="sticky left-0 bg-slate-50 px-3 py-2.5 text-left font-semibold dark:bg-[#0b0f15]">
                        號數
                      </th>
                      <th className="px-2.5 py-2.5 font-semibold">db (mm)</th>
                      <th className="px-2.5 py-2.5 font-semibold">kg/m</th>
                      <th className="px-2.5 py-2.5 font-semibold text-blue-700 dark:text-[#38bdf8]">
                        {isTw ? 'Ab (cm²)' : 'Ab (mm²)'}
                      </th>
                      {BAR_COUNTS.map((n) => (
                        <th key={n} className="px-2 py-2.5 font-mono font-medium">
                          {n}支
                        </th>
                      ))}
                      <th className="px-3 py-2.5 font-semibold text-emerald-700 dark:text-emerald-400">
                        建議支數
                      </th>
                      <th className="px-2.5 py-2.5 font-semibold">複製</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono tabular-nums dark:divide-[#212c3d]">
                    {filteredRebarSizes.map((b) => {
                      const reqCount = parsedRequiredAs
                        ? Math.ceil(parsedRequiredAs / b.areaCm2)
                        : null;
                      const summaryText = reqCount
                        ? `${reqCount}-${b.cnsName}(${b.usName}) As=${(reqCount * b.areaCm2).toFixed(2)} cm²`
                        : `${b.cnsName}(${b.usName}) db=${b.diameterMm}mm Ab=${b.areaCm2} cm² (${b.weightKgPerM} kg/m)`;
                      return (
                        <tr
                          key={b.id}
                          className="transition-colors hover:bg-slate-50 dark:hover:bg-[#151c27]/70"
                        >
                          <td className="sticky left-0 bg-white px-3 py-2 text-left font-bold text-slate-950 dark:bg-[#0f141c] dark:text-[#f1f5f9]">
                            <span>{b.cnsName}</span>
                            <span className="ml-1 font-normal text-slate-400">({b.usName})</span>
                          </td>
                          <td className="px-2.5 py-2 text-slate-600 dark:text-slate-300">
                            {b.diameterMm.toFixed(2)}
                          </td>
                          <td className="px-2.5 py-2 text-slate-600 dark:text-slate-300">
                            {b.weightKgPerM.toFixed(3)}
                          </td>
                          <td className="px-2.5 py-2 font-bold text-blue-700 dark:text-[#38bdf8]">
                            {isTw ? b.areaCm2.toFixed(3) : b.areaMm2.toFixed(1)}
                          </td>
                          {BAR_COUNTS.map((n) => (
                            <td
                              key={n}
                              className={`px-2 py-2 ${
                                reqCount === n
                                  ? 'bg-emerald-50 font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {(n * b.areaCm2).toFixed(2)}
                            </td>
                          ))}
                          <td className="px-3 py-2 font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                            {reqCount
                              ? `${reqCount}-${b.cnsName} (${(reqCount * b.areaCm2).toFixed(1)})`
                              : '—'}
                          </td>
                          <td className="px-2.5 py-2">
                            <button
                              type="button"
                              onClick={() => void handleCopy(b.id, summaryText, b.cnsName)}
                              title={`複製 ${summaryText}`}
                              className="inline-flex items-center justify-center rounded-[4px] border border-slate-200 bg-white p-1 text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-300"
                            >
                              {copiedId === b.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: Concrete Strength Grades */}
          {activeTab === 'concrete' && (
            <div className="space-y-3">
              {/* Custom fc' Calculator */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-blue-200/80 bg-blue-50/60 px-3.5 py-2.5 text-xs dark:border-[#3b82f6]/35 dark:bg-[#2563eb]/10">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-blue-900 dark:text-[#38bdf8]">
                    自訂 fc&#39; 試算：
                  </span>
                  <input
                    type="number"
                    min={isTw ? 70 : 7}
                    step={isTw ? 10 : 1}
                    value={customFcKgf}
                    onChange={(e) => setCustomFcKgf(e.target.value)}
                    className="h-7 w-20 rounded-[4px] border border-blue-300 bg-white px-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-[#3b82f6]/50 dark:bg-[#0f141c] dark:text-[#f1f5f9]"
                  />
                  <span className="font-mono text-blue-800 dark:text-sky-200">
                    {isTw ? 'kgf/cm²' : 'MPa'}
                  </span>
                  {customConcrete && (
                    <span className="ml-1 font-mono text-slate-700 dark:text-slate-200">
                      → fc&#39;={isTw ? `${customConcrete.fcMpa.toFixed(1)} MPa` : `${customConcrete.fcKgfCm2.toFixed(0)} kgf/cm²`} · Ec=
                      {isTw
                        ? `${Math.round(customConcrete.ecKgfCm2).toLocaleString()} kgf/cm²`
                        : `${Math.round(customConcrete.ecMpa).toLocaleString()} MPa`}
                      · β1={customConcrete.beta1.toFixed(3)} · n={customConcrete.modularRatioN.toFixed(2)}
                    </span>
                  )}
                </div>
                {customConcrete && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onApplyToModule('shearwall', {
                          kind: 'concrete',
                          fcMpa: Number(customConcrete.fcMpa.toFixed(1)),
                          fcKgfCm2: Math.round(customConcrete.fcKgfCm2),
                          label: `fc'=${Math.round(customConcrete.fcKgfCm2)} kgf/cm² (${customConcrete.fcMpa.toFixed(1)} MPa)`,
                        });
                        onClose();
                      }}
                      className="rounded-[4px] bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 whitespace-nowrap"
                    >
                      帶入深樑
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onApplyToModule('steel', {
                          kind: 'concrete',
                          fcMpa: Number(customConcrete.fcMpa.toFixed(1)),
                          fcKgfCm2: Math.round(customConcrete.fcKgfCm2),
                          label: `fc'=${Math.round(customConcrete.fcKgfCm2)} kgf/cm² (${customConcrete.fcMpa.toFixed(1)} MPa)`,
                        });
                        onClose();
                      }}
                      className="rounded-[4px] border border-blue-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 dark:border-[#3b82f6]/50 dark:bg-[#151c27] dark:text-[#38bdf8] whitespace-nowrap"
                    >
                      帶入柱底板
                    </button>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">等級 / psi</th>
                      <th className="px-3 py-2.5 text-right font-semibold">
                        fc&#39; ({isTw ? 'kgf/cm²' : 'MPa'})
                      </th>
                      <th className="px-3 py-2.5 text-right font-semibold">
                        {isTw ? '對應 MPa' : '對應 kgf/cm²'}
                      </th>
                      <th className="px-3 py-2.5 text-right font-semibold text-blue-700 dark:text-[#38bdf8]">
                        Ec ({isTw ? 'kgf/cm²' : 'MPa'})
                      </th>
                      <th className="hidden px-3 py-2.5 text-right font-semibold md:table-cell">
                        fr ({isTw ? 'kgf/cm²' : 'MPa'})
                      </th>
                      <th className="px-3 py-2.5 text-right font-semibold">β1</th>
                      <th className="hidden px-3 py-2.5 text-right font-semibold sm:table-cell">
                        n=Es/Ec
                      </th>
                      <th className="hidden px-3 py-2.5 font-semibold lg:table-cell">適用範圍</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                    {filteredConcrete.map((c) => {
                      const copyText = `fc'=${c.fcKgfCm2} kgf/cm² (${c.fcMpa.toFixed(1)} MPa), Ec=${Math.round(c.ecMpa)} MPa (${Math.round(c.ecKgfCm2)} kgf/cm²), β1=${c.beta1.toFixed(3)}, n=${c.modularRatioN.toFixed(2)}`;
                      return (
                        <tr
                          key={c.id}
                          className="transition-colors hover:bg-slate-50 dark:hover:bg-[#151c27]/70"
                        >
                          <td className="px-3.5 py-2.5">
                            <div className="font-mono font-bold text-slate-950 dark:text-[#f1f5f9]">
                              {c.label}
                            </div>
                            <div className="text-[11px] text-slate-400">{c.psiApprox}</div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-[#f1f5f9]">
                            {isTw ? c.fcKgfCm2 : c.fcMpa.toFixed(1)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {isTw ? c.fcMpa.toFixed(1) : c.fcKgfCm2}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-[#38bdf8]">
                            {isTw
                              ? Math.round(c.ecKgfCm2).toLocaleString()
                              : Math.round(c.ecMpa).toLocaleString()}
                          </td>
                          <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 md:table-cell dark:text-slate-300">
                            {isTw ? c.frKgfCm2.toFixed(1) : c.frMpa.toFixed(2)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                            {c.beta1.toFixed(3)}
                          </td>
                          <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 sm:table-cell dark:text-slate-300">
                            {c.modularRatioN.toFixed(2)}
                          </td>
                          <td className="hidden px-3 py-2.5 text-[11px] text-slate-600 lg:table-cell dark:text-slate-300">
                            {c.usage}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => void handleCopy(c.id, copyText, c.label)}
                                className="inline-flex items-center rounded-[4px] border border-slate-200 bg-white p-1 text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-300"
                                title="複製混凝土參數"
                              >
                                {copiedId === c.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onApplyToModule('shearwall', {
                                    kind: 'concrete',
                                    fcMpa: Number(c.fcMpa.toFixed(1)),
                                    fcKgfCm2: c.fcKgfCm2,
                                    label: c.label,
                                  });
                                  onClose();
                                }}
                                className="rounded-[4px] bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:bg-[#2563eb]/20 dark:text-[#38bdf8] whitespace-nowrap"
                                title="帶入模組 06 深樑 fc'"
                              >
                                深樑
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onApplyToModule('steel', {
                                    kind: 'concrete',
                                    fcMpa: Number(c.fcMpa.toFixed(1)),
                                    fcKgfCm2: c.fcKgfCm2,
                                    label: c.label,
                                  });
                                  onClose();
                                }}
                                className="rounded-[4px] bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:bg-[#2563eb]/20 dark:text-[#38bdf8] whitespace-nowrap"
                                title="帶入模組 07 柱底板 fc'"
                              >
                                柱底板
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#8494a7]">
                註：常重混凝土（wc = 2.4 tf/m³）依台灣《混凝土結構設計規範》：Ec = 15,000√fc&#39; (kgf/cm²) = 4,700√fc&#39; (MPa)；fr = 2.0√fc&#39; (kgf/cm²) = 0.62√fc&#39; (MPa)；ν = 0.2。
              </p>
            </div>
          )}

          {/* TAB 4: Structural Steel Grades, Bolts, Welds & Anchors */}
          {activeTab === 'steel-grade' && (
            <div className="space-y-5">
              <div>
                <h3 className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                  結構鋼材強度表（CNS 13812 / CNS 2947 / CNS 2473 / ASTM）
                </h3>
                <div className="overflow-x-auto rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                      <tr>
                        <th className="px-3.5 py-2 font-semibold">鋼材牌號</th>
                        <th className="px-3 py-2 text-right font-semibold">
                          Fy ({isTw ? 'kgf/cm²' : 'MPa'})
                        </th>
                        <th className="px-3 py-2 text-right font-semibold">
                          Fu ({isTw ? 'kgf/cm²' : 'MPa'})
                        </th>
                        <th className="px-3 py-2 text-right font-semibold">Ry / Rt</th>
                        <th className="hidden px-3 py-2 font-semibold md:table-cell">規範與板厚說明</th>
                        <th className="px-3.5 py-2 text-right font-semibold">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                      {filteredSteelMaterials.map((s) => {
                        const fyVal = isTw
                          ? Math.round(s.fyMpa * KG_CM2_PER_MPA).toLocaleString()
                          : s.fyMpa.toFixed(0);
                        const fuVal = isTw
                          ? Math.round(s.fuMpa * KG_CM2_PER_MPA).toLocaleString()
                          : s.fuMpa.toFixed(0);
                        const copyText = `${s.id} Fy=${s.fyMpa} MPa (${Math.round(s.fyMpa * KG_CM2_PER_MPA)} kgf/cm²), Fu=${s.fuMpa} MPa, Ry=${s.ry}, E=2040 tf/cm²`;
                        return (
                          <tr
                            key={s.id}
                            className="transition-colors hover:bg-slate-50 dark:hover:bg-[#151c27]/70"
                          >
                            <td className="px-3.5 py-2">
                              <div className="font-mono font-bold text-slate-950 dark:text-[#f1f5f9]">
                                {s.id}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-[#8494a7]">
                                {s.name}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-[#38bdf8]">
                              {fyVal}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                              {fuVal}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              {s.ry} / {s.rt}
                            </td>
                            <td className="hidden px-3 py-2 text-[11px] text-slate-600 md:table-cell dark:text-slate-300">
                              {s.standard}
                            </td>
                            <td className="px-3.5 py-2">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(s.id, copyText, s.id)}
                                  className="inline-flex items-center rounded-[4px] border border-slate-200 bg-white p-1 text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-300"
                                >
                                  {copiedId === s.id ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onApplyToModule('steel', {
                                      kind: 'steel-grade',
                                      steelMaterialId: s.id,
                                      label: s.name,
                                    });
                                    onClose();
                                  }}
                                  className="inline-flex items-center gap-1 rounded-[4px] bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:bg-[#2563eb]/20 dark:text-[#38bdf8] whitespace-nowrap"
                                >
                                  <span>帶入鋼構</span>
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                    高強度螺栓強度（台灣鋼構規範表 10.3-2）
                  </h3>
                  <div className="overflow-x-auto rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                        <tr>
                          <th className="px-3 py-2 font-semibold">等級</th>
                          <th className="px-2.5 py-2 text-right font-semibold">
                            Fnt ({isTw ? 'kgf/cm²' : 'MPa'})
                          </th>
                          <th className="px-2.5 py-2 text-right font-semibold">
                            Fnv 螺紋外
                          </th>
                          <th className="px-2.5 py-2 text-right font-semibold">
                            Fnv 螺紋內
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                        {BOLT_GRADES.map((b) => (
                          <tr key={b.id}>
                            <td className="px-3 py-2">
                              <div className="font-mono font-bold text-slate-900 dark:text-[#f1f5f9]">
                                {b.id}
                              </div>
                              <div className="text-[10px] text-slate-500">{b.standard}</div>
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono tabular-nums text-blue-700 dark:text-[#38bdf8]">
                              {isTw ? Math.round(b.fntMpa * KG_CM2_PER_MPA).toLocaleString() : b.fntMpa.toFixed(0)}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                              {isTw ? Math.round(b.fnvMpa * KG_CM2_PER_MPA).toLocaleString() : b.fnvMpa.toFixed(0)}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              {isTw
                                ? Math.round(b.fnvThreadsInMpa * KG_CM2_PER_MPA).toLocaleString()
                                : b.fnvThreadsInMpa.toFixed(0)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <h3 className="mt-4 mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                    常用銲條強度（台灣鋼構規範表 10.2-5）
                  </h3>
                  <div className="overflow-x-auto rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
                    <table className="w-full border-collapse text-left text-xs">
                      <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                        {WELD_ELECTRODES.map((w) => (
                          <tr key={w.id}>
                            <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">
                              {w.name}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-blue-700 dark:text-[#38bdf8]">
                              FEXX = {isTw ? `${Math.round(w.fexxMpa * KG_CM2_PER_MPA)} kgf/cm²` : `${w.fexxMpa.toFixed(0)} MPa`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                    基礎錨栓鋼材強度（ASTM / JIS / CNS）
                  </h3>
                  <div className="overflow-x-auto rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                        <tr>
                          <th className="px-3 py-2 font-semibold">錨栓規格</th>
                          <th className="px-2.5 py-2 text-right font-semibold">
                            Fy ({isTw ? 'kgf/cm²' : 'MPa'})
                          </th>
                          <th className="px-2.5 py-2 text-right font-semibold">
                            Fu ({isTw ? 'kgf/cm²' : 'MPa'})
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-[#212c3d]">
                        {ANCHOR_ROD_GRADES.map((a) => (
                          <tr key={a.id}>
                            <td className="px-3 py-1.5">
                              <div className="font-mono font-bold text-slate-900 dark:text-[#f1f5f9]">
                                {a.id}
                              </div>
                              <div className="text-[10px] text-slate-500">{a.standard}</div>
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-blue-700 dark:text-[#38bdf8]">
                              {isTw ? Math.round(a.fyMpa * KG_CM2_PER_MPA).toLocaleString() : a.fyMpa.toFixed(0)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                              {isTw ? Math.round(a.fuMpa * KG_CM2_PER_MPA).toLocaleString() : a.fuMpa.toFixed(0)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: Steel Section Properties */}
          {activeTab === 'steel-section' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', 'RH', 'BH', 'BOX', 'PIPE', 'C', 'L', 'WT'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSectionCategory(cat)}
                    className={`rounded-[4px] border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      sectionCategory === cat
                        ? 'border-blue-600 bg-blue-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-300'
                    }`}
                  >
                    {STEEL_CATEGORY_LABELS[cat]}
                  </button>
                ))}
                <span className="ml-auto font-mono text-[11px] text-slate-500 dark:text-[#8494a7]">
                  共 {filteredSections.length} 筆斷面
                </span>
              </div>

              <div className="overflow-x-auto rounded-[6px] border border-slate-200 dark:border-[#212c3d]">
                <table className="w-full border-collapse text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-[#212c3d] dark:bg-[#0b0f15] dark:text-[#8494a7]">
                    <tr>
                      <th className="sticky left-0 bg-slate-50 px-3 py-2 text-left font-semibold dark:bg-[#0b0f15]">
                        斷面名稱
                      </th>
                      <th className="px-2 py-2 font-semibold">kg/m</th>
                      <th className="px-2 py-2 font-semibold text-blue-700 dark:text-[#38bdf8]">
                        A ({isTw ? 'cm²' : 'mm²'})
                      </th>
                      <th className="px-2 py-2 font-semibold">
                        Ix ({isTw ? 'cm⁴' : '10⁶mm⁴'})
                      </th>
                      <th className="px-2 py-2 font-semibold">
                        Iy ({isTw ? 'cm⁴' : '10⁶mm⁴'})
                      </th>
                      <th className="px-2 py-2 font-semibold">
                        Sx ({isTw ? 'cm³' : '10³mm³'})
                      </th>
                      <th className="px-2 py-2 font-semibold">
                        Zx ({isTw ? 'cm³' : '10³mm³'})
                      </th>
                      <th className="px-2 py-2 font-semibold">
                        rx ({isTw ? 'cm' : 'mm'})
                      </th>
                      <th className="px-2 py-2 font-semibold">
                        ry ({isTw ? 'cm' : 'mm'})
                      </th>
                      <th className="hidden px-2 py-2 font-semibold xl:table-cell">
                        J ({isTw ? 'cm⁴' : '10³mm⁴'})
                      </th>
                      <th className="px-3 py-2 font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono tabular-nums dark:divide-[#212c3d]">
                    {filteredSections.map((row) => {
                      const p = row.props;
                      const areaCm2 = p.areaMm2 / 100;
                      const ixCm4 = p.ixMm4 / 1e4;
                      const iyCm4 = p.iyMm4 / 1e4;
                      const sxCm3 = p.sxMm3 / 1e3;
                      const zxCm3 = p.zxMm3 / 1e3;
                      const rxCm = p.rxMm / 10;
                      const ryCm = p.ryMm / 10;
                      const jCm4 = p.jMm4 / 1e4;
                      const copyText = `${row.name} | w=${p.weightKgPerM.toFixed(1)} kg/m | A=${areaCm2.toFixed(1)} cm² | Ix=${ixCm4.toFixed(0)} cm⁴ | Iy=${iyCm4.toFixed(0)} cm⁴ | Sx=${sxCm3.toFixed(0)} cm³ | Zx=${zxCm3.toFixed(0)} cm³ | rx=${rxCm.toFixed(2)} cm | ry=${ryCm.toFixed(2)} cm`;
                      return (
                        <tr
                          key={row.id}
                          className="transition-colors hover:bg-slate-50 dark:hover:bg-[#151c27]/70"
                        >
                          <td className="sticky left-0 bg-white px-3 py-2 text-left font-bold text-slate-950 whitespace-nowrap dark:bg-[#0f141c] dark:text-[#f1f5f9]">
                            {row.name}
                          </td>
                          <td className="px-2 py-2 text-slate-600 dark:text-slate-300">
                            {p.weightKgPerM.toFixed(1)}
                          </td>
                          <td className="px-2 py-2 font-bold text-blue-700 dark:text-[#38bdf8]">
                            {isTw ? areaCm2.toFixed(1) : Math.round(p.areaMm2).toLocaleString()}
                          </td>
                          <td className="px-2 py-2 text-slate-700 dark:text-slate-200">
                            {isTw
                              ? Math.round(ixCm4).toLocaleString()
                              : (p.ixMm4 / 1e6).toFixed(1)}
                          </td>
                          <td className="px-2 py-2 text-slate-700 dark:text-slate-200">
                            {isTw
                              ? Math.round(iyCm4).toLocaleString()
                              : (p.iyMm4 / 1e6).toFixed(1)}
                          </td>
                          <td className="px-2 py-2 text-slate-600 dark:text-slate-300">
                            {isTw
                              ? Math.round(sxCm3).toLocaleString()
                              : Math.round(p.sxMm3 / 1e3).toLocaleString()}
                          </td>
                          <td className="px-2 py-2 text-slate-600 dark:text-slate-300">
                            {isTw
                              ? Math.round(zxCm3).toLocaleString()
                              : Math.round(p.zxMm3 / 1e3).toLocaleString()}
                          </td>
                          <td className="px-2 py-2 text-slate-600 dark:text-slate-300">
                            {isTw ? rxCm.toFixed(2) : p.rxMm.toFixed(1)}
                          </td>
                          <td className="px-2 py-2 text-slate-600 dark:text-slate-300">
                            {isTw ? ryCm.toFixed(2) : p.ryMm.toFixed(1)}
                          </td>
                          <td className="hidden px-2 py-2 text-slate-500 xl:table-cell dark:text-slate-400">
                            {isTw
                              ? jCm4.toFixed(1)
                              : (p.jMm4 / 1e3).toFixed(0)}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleCopy(row.id, copyText, row.name)}
                                className="inline-flex items-center rounded-[4px] border border-slate-200 bg-white p-1 text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-slate-300"
                                title="複製斷面性質"
                              >
                                {copiedId === row.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onApplyToModule('steel', {
                                    kind: 'steel-section',
                                    steelSectionId: row.id,
                                    label: row.name,
                                  });
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 rounded-[4px] bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:bg-[#2563eb]/20 dark:text-[#38bdf8] whitespace-nowrap"
                                title="帶入模組 07 鋼構造斷面"
                              >
                                <span>帶入</span>
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-2.5 text-[11px] text-slate-500 dark:border-[#212c3d] dark:text-[#8494a7]">
          <span>
            快捷鍵：<kbd className="rounded border border-slate-300 bg-slate-100 px-1 py-0.5 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">Alt+M</kbd> 隨時開啟速查表 · 數值依 CNS / 台灣設計規範計算
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[34px] rounded-[5px] bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-[#2563eb] dark:hover:bg-blue-500"
          >
            關閉
          </button>
        </div>
      </div>
    </div>
  );
};
