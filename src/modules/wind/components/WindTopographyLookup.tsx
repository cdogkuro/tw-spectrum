import React, { useEffect, useMemo, useState } from 'react';
import { Image as ImageIcon, Maximize2, X } from 'lucide-react';
import {
  TABLE_23A,
  TABLE_23B,
  TABLE_23C,
  TOPO_FEATURE_NAMES,
} from '../data/windCodeData';
import type { TerrainCategory, TopoFeature } from '../types/wind';

type RefTab = 'diagram' | 'k1' | 'k2' | 'k3';

const TOPO_IMAGES: Record<RefTab, { src: string; alt: string; title: string; caption: string }> = {
  diagram: {
    src: '/assets/aistudio/image_8d29cf94.png',
    alt: '懸崖與山脊及山丘特殊地形示意圖（定義 H、H/2、Lh、x<0 上風側、x>0 下風側與局部加速）',
    title: '特殊地形定義示意圖（懸崖／山脊及山丘）',
    caption: '圖示定義 H、H/2、Lh 與距頂端距離 x（上風側 x<0、下風側 x>0）及局部加速剖面。',
  },
  k1: {
    src: '/assets/aistudio/image_2c8034be.png',
    alt: '表 2.3(a) 計算 Kzt 所用之 K1 值規範原表',
    title: '表 2.3(a) 計算 Kzt 所用之 K₁ 值',
    caption: '註：若 H/Lh > 0.5，則計算 K₁ 時採用 H/Lh = 0.5。（本引擎地況 A/B 懸崖 H/Lh=0.40 採線性一致值 0.30；原書掃描印刷為 0.33）',
  },
  k2: {
    src: '/assets/aistudio/image_d84a3c03.png',
    alt: '表 2.3(b) 計算 Kzt 所用之 K2 值規範原表',
    title: '表 2.3(b) 計算 Kzt 所用之 K₂ 值',
    caption: '註：若 H/Lh > 0.5，則計算 K₂ 時採用 Lh = 2H。',
  },
  k3: {
    src: '/assets/aistudio/image_b2074e49.png',
    alt: '表 2.3(c) 計算 Kzt 所用之 K3 值規範原表',
    title: '表 2.3(c) 計算 Kzt 所用之 K₃ 值',
    caption: '註：若 H/Lh > 0.5，則計算 K₃ 時採用 Lh = 2H。',
  },
};

export interface WindTopographyLookupProps {
  terrain: TerrainCategory;
  feature: TopoFeature;
  topoH: number;
  topoLh: number;
  topoX: number;
  buildingH: number;
  k1Current: number;
  k2Current: number;
  onSelectHLRatio: (ratio: number) => void;
  onSelectXLRatio: (ratio: number) => void;
}

const selectCls =
  'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 shadow-2xs transition-colors focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-sky-400';

const labelCls = 'block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1';

function matchDiscreteValue(raw: number, options: number[], tol = 0.005): string {
  const hit = options.find((opt) => Math.abs(opt - raw) <= tol);
  return hit !== undefined ? String(hit) : 'custom';
}

export const WindTopographyLookup: React.FC<WindTopographyLookupProps> = ({
  terrain,
  feature,
  topoH,
  topoLh,
  topoX,
  buildingH,
  k1Current,
  k2Current,
  onSelectHLRatio,
  onSelectXLRatio,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [activeRefTab, setActiveRefTab] = useState<RefTab>('diagram');

  const terrKey: 'AB' | 'C' = terrain === 'C' ? 'C' : 'AB';
  const k2Key: 'cliff' | 'other' = feature === 'cliff' ? 'cliff' : 'other';

  const hlRaw = topoLh > 0 ? topoH / topoLh : 0;
  const hlCapped = hlRaw > 0.5;
  const lhEff = hlCapped ? 2 * topoH : topoLh;
  const xlRaw = lhEff > 0 ? topoX / lhEff : 0;
  const zlBuildingRaw = lhEff > 0 ? buildingH / lhEff : 0;

  const k1Rows = TABLE_23A[feature][terrKey];
  const k2Rows = TABLE_23B[k2Key];
  const k3Rows = TABLE_23C[feature];

  const [selectedZL, setSelectedZL] = useState<number>(() => {
    const firstMatch = k3Rows.find(([r]) => Math.abs(r - zlBuildingRaw) <= 0.05);
    return firstMatch ? firstMatch[0] : 0.1;
  });

  useEffect(() => {
    if (!modalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modalOpen]);

  const hlSelectVal = matchDiscreteValue(
    hlRaw,
    k1Rows.map(([r]) => r)
  );
  const xlSelectVal = matchDiscreteValue(
    xlRaw,
    k2Rows.map(([r]) => r),
    0.015
  );

  const selectedK3Entry = useMemo(
    () => k3Rows.find(([r]) => Math.abs(r - selectedZL) < 0.001) ?? k3Rows[0],
    [k3Rows, selectedZL]
  );

  const previewKzt = Math.pow(1 + k1Current * k2Current * selectedK3Entry[1], 2);

  const openRef = (tab: RefTab) => {
    setActiveRefTab(tab);
    setModalOpen(true);
  };

  const currentImg = TOPO_IMAGES[activeRefTab];

  return (
    <div className="space-y-2.5">
      {/* 表 2.3(a)(b)(c) 快速下拉選單 */}
      <div className="rounded-lg border border-blue-200/80 bg-blue-50/40 p-2.5 dark:border-sky-900/60 dark:bg-sky-950/20">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-blue-900 dark:text-sky-200">
            表 2.3 參數下拉速選（連動 H / Lh / x）
          </span>
          <button
            type="button"
            onClick={() => openRef('k1')}
            className="text-[10.5px] font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-900 dark:text-sky-300 dark:hover:text-sky-100"
          >
            檢視原表
          </button>
        </div>

        <div className="space-y-2">
          {/* 表 2.3(a) H/Lh -> K1 */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                H / Lh（表 2.3(a) 查 K₁ · 地況 {terrKey === 'C' ? 'C' : 'A/B'}）
              </label>
              <button
                type="button"
                onClick={() => openRef('k1')}
                className="font-mono text-[10px] text-blue-600 hover:underline dark:text-sky-400"
              >
                表2.3(a)
              </button>
            </div>
            <select
              value={hlSelectVal}
              onChange={(e) => {
                if (e.target.value !== 'custom') {
                  onSelectHLRatio(Number(e.target.value));
                }
              }}
              className={selectCls}
            >
              {hlSelectVal === 'custom' && (
                <option value="custom">
                  目前自訂：H/Lh = {hlRaw.toFixed(2)}
                  {hlCapped ? '（>0.5 採 0.50）' : ''} → K₁ = {k1Current.toFixed(3)}
                </option>
              )}
              {k1Rows.map(([ratio, k1Val]) => (
                <option key={ratio} value={String(ratio)}>
                  H/Lh = {ratio.toFixed(2)} → K₁ = {k1Val.toFixed(2)}（{TOPO_FEATURE_NAMES[feature]}）
                </option>
              ))}
            </select>
          </div>

          {/* 表 2.3(b) x/Lh -> K2 */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                x / Lh（表 2.3(b) 查 K₂ · {feature === 'cliff' ? '懸崖' : '山脊或山丘'}）
              </label>
              <button
                type="button"
                onClick={() => openRef('k2')}
                className="font-mono text-[10px] text-blue-600 hover:underline dark:text-sky-400"
              >
                表2.3(b)
              </button>
            </div>
            <select
              value={xlSelectVal}
              onChange={(e) => {
                if (e.target.value !== 'custom') {
                  onSelectXLRatio(Number(e.target.value));
                }
              }}
              className={selectCls}
            >
              {xlSelectVal === 'custom' && (
                <option value="custom">
                  目前自訂：x/Lh = {xlRaw.toFixed(2)} → K₂ = {k2Current.toFixed(3)}
                </option>
              )}
              {k2Rows.map(([ratio, k2Val]) => {
                const side = ratio < 0 ? '上風側' : ratio > 0 ? '下風側' : '頂端';
                return (
                  <option key={ratio} value={String(ratio)}>
                    x/Lh = {ratio > 0 ? `+${ratio.toFixed(2)}` : ratio.toFixed(2)}（{side}）→ K₂ = {k2Val.toFixed(2)}
                  </option>
                );
              })}
            </select>
          </div>

          {/* 表 2.3(c) z/Lh -> K3 */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className={labelCls.replace(' mb-1', '')}>
                z / Lh（表 2.3(c) 查 K₃ 參考試算 · {TOPO_FEATURE_NAMES[feature]}）
              </label>
              <button
                type="button"
                onClick={() => openRef('k3')}
                className="font-mono text-[10px] text-blue-600 hover:underline dark:text-sky-400"
              >
                表2.3(c)
              </button>
            </div>
            <select
              value={String(selectedZL)}
              onChange={(e) => setSelectedZL(Number(e.target.value))}
              className={selectCls}
            >
              {k3Rows.map(([ratio, k3Val]) => (
                <option key={ratio} value={String(ratio)}>
                  z/Lh = {ratio.toFixed(2)}（z ≈ {(ratio * lhEff).toFixed(1)} m）→ K₃ = {k3Val.toFixed(2)}
                </option>
              ))}
            </select>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-slate-600 dark:text-slate-300">
              <span>
                試算 K₃ = {selectedK3Entry[1].toFixed(2)} → Kzt = {previewKzt.toFixed(3)}
              </span>
              <span className="font-sans text-slate-500 dark:text-slate-400">
                （屋頂 h/Lh,eff = {zlBuildingRaw.toFixed(2)}）
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 内嵌特殊地形示意圖（附白底確保深色模式清晰） */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700">
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/70">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            <ImageIcon className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
            <span>懸崖／山脊及山丘示意圖</span>
          </span>
          <button
            type="button"
            onClick={() => openRef('diagram')}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-blue-700 hover:bg-blue-50 dark:text-sky-300 dark:hover:bg-slate-700"
            title="放大檢視示意圖與表 2.3(a)(b)(c) 規範原圖"
          >
            <Maximize2 className="h-3 w-3" />
            <span>放大／查表</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => openRef('diagram')}
          className="block w-full bg-white p-2 transition-opacity hover:opacity-95"
          title="點擊放大檢視"
        >
          <img
            src="/assets/aistudio/image_8d29cf94.png"
            alt="懸崖與山脊及山丘特殊地形示意圖"
            className="mx-auto max-h-[260px] w-full object-contain"
          />
        </button>
      </div>

      {/* 放大檢視規範圖與表 2.3(a)(b)(c) Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-xs sm:p-5"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="wind-topo-ref-title"
        >
          <div
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div>
                <h3
                  id="wind-topo-ref-title"
                  className="text-sm font-bold text-slate-950 sm:text-base dark:text-white"
                >
                  {currentImg.title}
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {currentImg.caption}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="關閉地形規範圖視窗"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-800 dark:bg-slate-950">
              {(
                [
                  { id: 'diagram', label: '地形示意圖' },
                  { id: 'k1', label: '表 2.3(a) K₁' },
                  { id: 'k2', label: '表 2.3(b) K₂' },
                  { id: 'k3', label: '表 2.3(c) K₃' },
                ] as { id: RefTab; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveRefTab(t.id)}
                  className={`rounded-md border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeRefTab === t.id
                      ? 'border-blue-600 bg-blue-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-auto p-4">
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white p-3">
                <img
                  src={currentImg.src}
                  alt={currentImg.alt}
                  className="mx-auto max-h-[65vh] w-auto object-contain"
                />
              </div>

              {activeRefTab === 'k1' && (
                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                  <table className="w-full border-collapse text-center font-mono text-xs tabular-nums">
                    <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <tr>
                        <th className="px-2.5 py-2">H/Lh</th>
                        <th className="px-2.5 py-2">A/B 山脊</th>
                        <th className="px-2.5 py-2">A/B 懸崖</th>
                        <th className="px-2.5 py-2">A/B 山丘</th>
                        <th className="px-2.5 py-2">C 山脊</th>
                        <th className="px-2.5 py-2">C 懸崖</th>
                        <th className="px-2.5 py-2">C 山丘</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                      {TABLE_23A.ridge.AB.map(([ratio], idx) => {
                        const isActive = Math.abs(ratio - Math.min(0.5, hlRaw)) <= 0.025;
                        return (
                          <tr
                            key={ratio}
                            onClick={() => {
                              onSelectHLRatio(ratio);
                              setModalOpen(false);
                            }}
                            className={`cursor-pointer transition-colors hover:bg-blue-50 dark:hover:bg-sky-950/40 ${
                              isActive ? 'bg-blue-50/90 font-bold text-blue-800 dark:bg-sky-950/50 dark:text-sky-300' : ''
                            }`}
                          >
                            <td className="px-2.5 py-1.5">{ratio.toFixed(2)}</td>
                            <td className="px-2.5 py-1.5">{TABLE_23A.ridge.AB[idx][1].toFixed(2)}</td>
                            <td className="px-2.5 py-1.5">{TABLE_23A.cliff.AB[idx][1].toFixed(2)}</td>
                            <td className="px-2.5 py-1.5">{TABLE_23A.hill.AB[idx][1].toFixed(2)}</td>
                            <td className="px-2.5 py-1.5">{TABLE_23A.ridge.C[idx][1].toFixed(2)}</td>
                            <td className="px-2.5 py-1.5">{TABLE_23A.cliff.C[idx][1].toFixed(2)}</td>
                            <td className="px-2.5 py-1.5">{TABLE_23A.hill.C[idx][1].toFixed(2)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {activeRefTab === 'k2' && (
                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                  <table className="w-full border-collapse text-center font-mono text-xs tabular-nums">
                    <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">x/Lh</th>
                        <th className="px-3 py-2">懸崖 K₂</th>
                        <th className="px-3 py-2">山脊或山丘 K₂</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                      {TABLE_23B.cliff.map(([ratio, cliffVal], idx) => {
                        const isActive = Math.abs(ratio - xlRaw) <= 0.1;
                        return (
                          <tr
                            key={ratio}
                            onClick={() => {
                              onSelectXLRatio(ratio);
                              setModalOpen(false);
                            }}
                            className={`cursor-pointer transition-colors hover:bg-blue-50 dark:hover:bg-sky-950/40 ${
                              isActive ? 'bg-blue-50/90 font-bold text-blue-800 dark:bg-sky-950/50 dark:text-sky-300' : ''
                            }`}
                          >
                            <td className="px-3 py-1.5">{ratio.toFixed(2)}</td>
                            <td className="px-3 py-1.5">{cliffVal.toFixed(2)}</td>
                            <td className="px-3 py-1.5">{TABLE_23B.other[idx][1].toFixed(2)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {activeRefTab === 'k3' && (
                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                  <table className="w-full border-collapse text-center font-mono text-xs tabular-nums">
                    <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">z/Lh</th>
                        <th className="px-3 py-2">山脊 K₃</th>
                        <th className="px-3 py-2">懸崖 K₃</th>
                        <th className="px-3 py-2">山丘 K₃</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                      {TABLE_23C.ridge.map(([ratio, rVal], idx) => {
                        const isActive = Math.abs(ratio - selectedZL) < 0.001;
                        return (
                          <tr
                            key={ratio}
                            onClick={() => {
                              setSelectedZL(ratio);
                              setModalOpen(false);
                            }}
                            className={`cursor-pointer transition-colors hover:bg-blue-50 dark:hover:bg-sky-950/40 ${
                              isActive ? 'bg-blue-50/90 font-bold text-blue-800 dark:bg-sky-950/50 dark:text-sky-300' : ''
                            }`}
                          >
                            <td className="px-3 py-1.5">{ratio.toFixed(2)}</td>
                            <td className="px-3 py-1.5">{rVal.toFixed(2)}</td>
                            <td className="px-3 py-1.5">{TABLE_23C.cliff[idx][1].toFixed(2)}</td>
                            <td className="px-3 py-1.5">{TABLE_23C.hill[idx][1].toFixed(2)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>點擊表 2.3(a)(b) 任一列即可直接套用對應比值並更新 Lh / x</span>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                關閉
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
