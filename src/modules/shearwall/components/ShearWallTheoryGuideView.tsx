import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Columns3,
  Layers,
  Sigma,
} from 'lucide-react';
import type {
  DeepBeamResult,
  ShearWallSystemResult,
} from '../engine/shearWallDeepBeamSolver';
import type { ShearWallDeepBeamModel } from '../types/shearwall';
import { MathBlock, MathInline } from './MathFormula';

interface ShearWallTheoryGuideViewProps {
  model: ShearWallDeepBeamModel;
  wallResult: ShearWallSystemResult;
  beamResult: DeepBeamResult;
  onJumpToMode: (mode: 'shear_wall' | 'deep_beam') => void;
}

type TheorySectionFilter = 'all' | 'shear_wall' | 'deep_beam';

function fmt(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '0';
  const cleaned = Math.abs(n) < 1e-9 ? 0 : n;
  return cleaned.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export const ShearWallTheoryGuideView: React.FC<ShearWallTheoryGuideViewProps> = ({
  model,
  wallResult,
  beamResult,
  onJumpToMode,
}) => {
  const [filter, setFilter] = useState<TheorySectionFilter>('all');

  const showWall = filter === 'all' || filter === 'shear_wall';
  const showBeam = filter === 'all' || filter === 'deep_beam';

  const forceUnit = wallResult.forceUnit;
  const momentUnit = wallResult.momentUnit;
  const stiffnessUnit = wallResult.stiffnessUnit;

  const beamStmPass =
    beamResult.stm.angleOk &&
    beamResult.stm.strutOk &&
    beamResult.stm.bearingOk &&
    beamResult.stm.shearLimitOk;

  return (
    <div className="space-y-5">
      {/* Top Filter & Overview Banner */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-sky-400">
              <BookOpen className="h-4 w-4" />
              <span>模組 06 理論手冊與計算公式推導</span>
            </div>
            <h1 className="text-base font-bold tracking-tight text-slate-950 sm:text-lg dark:text-white">
              剪力牆側向力分配與深樑（Timoshenko / STM）計算原理
            </h1>
            <p className="max-w-3xl text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              本說明完整收錄本模組求解引擎所採用之材料力學、剛性樓板扭轉理論、台灣建築物耐震設計規範 ±5% 意外偏心規定，以及
              ACI 318-19／台灣混凝土結構設計規範深樑壓拉桿模式（Strut-and-Tie Model, STM）詳細公式與檢核準則。
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
            {(
              [
                { id: 'all', label: '全部章節' },
                { id: 'shear_wall', label: '一、剪力牆理論' },
                { id: 'deep_beam', label: '二、深樑與 STM' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  filter === opt.id
                    ? 'bg-blue-600 text-white dark:bg-sky-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* PART 1: SHEAR WALL LATERAL LOAD & TORSION DISTRIBUTION                */}
      {/* ===================================================================== */}
      {showWall && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-400">
                <Columns3 className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-950 sm:text-base dark:text-white">
                  一、剪力牆受力分析與剛性樓板側向載重分配原理
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Rigid Diaphragm · 撓曲＋剪力複合側向勁度 · 剛心 CR · 直接剪力與扭轉剪力疊加
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onJumpToMode('shear_wall')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 cursor-pointer"
            >
              <span>返回剪力牆試算</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 1.1 Basic Assumptions & Wall Classification */}
            <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                1.1 基本假設與牆體力學行為分類
              </h3>
              <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                <li>
                  • <strong>剛性樓板假設（Rigid Diaphragm）：</strong>
                  樓板在自身平面內剛度無限大，變形後保持剛體平面運動，僅具 3 個自由度：剛心平動{' '}
                  <MathInline tex="(u_R,\, v_R)" /> 與平面轉角 <MathInline tex="\theta_z" />（逆時針 CCW 為正）。
                </li>
                <li>
                  • <strong>強軸抵抗假設：</strong>
                  每片剪力牆僅計入其平面內強軸勁度（X 向牆抵抗 <MathInline tex="V_x" />，Y 向牆抵抗{' '}
                  <MathInline tex="V_y" />），忽略出平面弱軸勁度。
                </li>
                <li>
                  • <strong>矩形斷面剪力形狀係數：</strong>
                  依彈性力學剪應力拋物線分佈，矩形牆體取 <MathInline tex="\kappa = 6/5 = 1.2" />。
                </li>
              </ul>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 dark:bg-slate-950 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2">高寬比 <MathInline tex="H/L_w" /></th>
                      <th className="px-3 py-2">牆體分類</th>
                      <th className="px-3 py-2">主控變形與破壞機制</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                    <tr>
                      <td className="px-3 py-1.5 font-mono">H / Lw ≤ 1.5</td>
                      <td className="px-3 py-1.5 font-semibold text-amber-700 dark:text-amber-400">矮牆 (Squat)</td>
                      <td className="px-3 py-1.5">剪力變形顯著（常佔 50% 以上），以斜拉裂縫剪力行為主控</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-1.5 font-mono">1.5 &lt; H / Lw ≤ 2.5</td>
                      <td className="px-3 py-1.5 font-semibold text-blue-700 dark:text-sky-400">中庸牆 (Intermediate)</td>
                      <td className="px-3 py-1.5">撓曲與剪力變形並重，須同時考慮兩者柔度疊加</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-1.5 font-mono">H / Lw &gt; 2.5</td>
                      <td className="px-3 py-1.5 font-semibold text-emerald-700 dark:text-emerald-400">細長牆 (Slender)</td>
                      <td className="px-3 py-1.5">撓曲變形主控，近似懸臂梁彎矩行為</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </article>

            {/* 1.2 Composite Lateral Stiffness */}
            <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                1.2 單片剪力牆複合側向勁度（撓曲＋剪力變形）
              </h3>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                斷面性質與剪力彈性模數：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="A_i = t_w L_w, \qquad I_i = \frac{t_w L_w^3}{12}, \qquad G = \frac{E}{2(1+\nu)}" />
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                單位水平側力作用下，牆頂總側移（柔度）為撓曲柔度 <MathInline tex="\delta_f" /> 與剪力柔度{' '}
                <MathInline tex="\delta_v" /> 之總和，再乘以有效開裂／開孔折減係數{' '}
                <MathInline tex="\alpha_{\text{eff}}" /> 得側向勁度 <MathInline tex="K_i" />：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="\delta_f = \frac{H^3}{c\,E I_i}, \qquad \delta_v = \frac{1.2\,H}{G A_i}, \qquad c = \begin{cases} 3 & \text{懸臂牆（頂部自由轉動）} \\ 12 & \text{兩端固定（雙曲率反曲點於中點）} \end{cases}" />
                <MathBlock tex="K_i = \frac{\alpha_{\text{eff}}}{\delta_f + \delta_v} = \alpha_{\text{eff}}\left(\frac{H^3}{c\,E I_i} + \frac{1.2\,H}{G A_i}\right)^{-1}, \qquad \eta_v = \frac{\delta_v}{\delta_f + \delta_v}\times 100\%" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                ※ 單位換算：<MathInline tex="E\,[\text{kN/m}^2] = E_{\text{GPa}}\times 10^6" />；若選用{' '}
                <code className="font-mono">tf-m</code> 單位制則除以 <MathInline tex="9.80665" />。
              </p>
            </article>

            {/* 1.3 Center of Rigidity & Torsional Stiffness */}
            <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                1.3 樓層剛心 CR 與抗扭剛度 <MathInline tex="J_R" />
              </h3>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                剛心 <MathInline tex="CR\,(x_R,\, y_R)" /> 為各方向剪力牆勁度之加權形心；當側向力通過剛心時，樓板僅產生純平移而不發生扭轉：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="\sum K_x = \sum_{i \in X} K_{xi}, \qquad \sum K_y = \sum_{j \in Y} K_{yj}" />
                <MathBlock tex="x_R = \frac{\sum_{j \in Y} K_{yj}\,x_j}{\sum K_y}, \qquad y_R = \frac{\sum_{i \in X} K_{xi}\,y_i}{\sum K_x}" />
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                各牆相對剛心之垂直力臂 <MathInline tex="d_i" />（X 向牆為 <MathInline tex="y_i - y_R" />；Y 向牆為{' '}
                <MathInline tex="x_j - x_R" />），全樓層抗扭極慣性勁度 <MathInline tex="J_R" /> 為：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="J_R = \sum_{i \in X} K_{xi}(y_i - y_R)^2 + \sum_{j \in Y} K_{yj}(x_j - x_R)^2" />
              </div>
            </article>

            {/* 1.4 Eccentricity & Accidental Torsion */}
            <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                1.4 靜力偏心距、自然扭矩與 ±5% 意外扭矩
              </h3>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                設外力作用點（質心 <MathInline tex="CM" />）位於 <MathInline tex="(x_{CM},\,y_{CM})" />，相對剛心之偏心距為：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="e_x = x_{CM} - x_R, \qquad e_y = y_{CM} - y_R" />
                <MathBlock tex="T_{\text{nat}} = (\mathbf{r} \times \mathbf{V})_z + T_{\text{ext}} = e_x V_y - e_y V_x + T_{\text{ext}} \quad (\text{CCW 逆時針為正})" />
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                依台灣建築物耐震設計規範，須另計 ±5% 建築平面尺寸 <MathInline tex="(B_x,\, B_y)" /> 引起之意外偏心扭矩：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="T_{\text{acc}} = \pm\left(|V_y|\cdot 0.05 B_x + |V_x|\cdot 0.05 B_y\right), \qquad T_{\text{total}} = T_{\text{nat}} + T_{\text{acc}}" />
              </div>
            </article>

            {/* 1.5 Direct + Torsional Shear Distribution */}
            <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                1.5 剛性樓板變位與各牆剪力分配（直接＋扭轉）
              </h3>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                剛心平動位移與樓板扭轉角為：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="u_R = \frac{V_x}{\sum K_x}, \qquad v_R = \frac{V_y}{\sum K_y}, \qquad \theta_z = \frac{T_{\text{total}}}{J_R}" />
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                由幾何諧合 <MathInline tex="u_i = u_R - \theta_z(y_i - y_R)" />、
                <MathInline tex="v_j = v_R + \theta_z(x_j - x_R)" /> 乘以各牆勁度，得直接剪力與扭轉剪力疊加公式：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="V_{xi} = \underbrace{V_x \frac{K_{xi}}{\sum K_x}}_{V_{\text{direct}}} \underbrace{- T_{\text{total}} \frac{K_{xi}(y_i - y_R)}{J_R}}_{V_{\text{torsion}}}" />
                <MathBlock tex="V_{yj} = \underbrace{V_y \frac{K_{yj}}{\sum K_y}}_{V_{\text{direct}}} \underbrace{+ T_{\text{total}} \frac{K_{yj}(x_j - x_R)}{J_R}}_{V_{\text{torsion}}}" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                正負號物理意義：當樓板受逆時針扭矩（<MathInline tex="\theta_z > 0" />）時，位於剛心北側（
                <MathInline tex="y_i > y_R" />）之 X 牆向左（<MathInline tex="-X" />）移動，故取負號；位於剛心東側（
                <MathInline tex="x_j > x_R" />）之 Y 牆向上（<MathInline tex="+Y" />）移動，故取正號。
              </p>
            </article>

            {/* 1.6 Base Moment, Shear Stress, Drift & Equilibrium */}
            <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                1.6 牆底傾倒彎矩、剪應力、層間變位角與靜力平衡檢核
              </h3>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="M_{\text{base},i} = \begin{cases} |V_i|\,H & \text{(懸臂牆)} \\ \frac{1}{2}|V_i|\,H & \text{(兩端固定)} \end{cases}, \qquad \tau_{\text{avg}} = \frac{|V_i|}{t_w L_w}" />
                <MathBlock tex="\delta_i = \frac{V_i}{K_i}, \qquad \text{Drift Ratio} = \frac{|\delta_i|}{H} \le 0.005\; (5‰)" />
                <MathBlock tex="\sum V_{xi} = V_x, \quad \sum V_{yj} = V_y, \quad \sum (x_j - x_R)V_{yj} - \sum (y_i - y_R)V_{xi} = T_{\text{total}}" />
              </div>

              {/* Live Current Model Snapshot */}
              <div className="rounded-lg border border-blue-200/80 bg-blue-50/50 p-3 dark:border-sky-800/70 dark:bg-sky-950/30">
                <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-blue-900 dark:text-sky-200">
                  <span className="flex items-center gap-1.5">
                    <Sigma className="h-3.5 w-3.5" />
                    目前剪力牆模型即時數值對照（{model.wallState.walls.length} 片牆）
                  </span>
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {wallResult.equilibrium.passed ? '靜力平衡吻合' : '需檢核平衡'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-700 sm:grid-cols-3 dark:text-slate-300">
                  <div>
                    <span className="text-slate-500">ΣKx = </span>
                    <strong>{fmt(wallResult.sumKx, 0)}</strong> {stiffnessUnit}
                  </div>
                  <div>
                    <span className="text-slate-500">ΣKy = </span>
                    <strong>{fmt(wallResult.sumKy, 0)}</strong> {stiffnessUnit}
                  </div>
                  <div>
                    <span className="text-slate-500">CR = </span>
                    <strong>({fmt(wallResult.xR, 2)}, {fmt(wallResult.yR, 2)})</strong> m
                  </div>
                  <div>
                    <span className="text-slate-500">e = </span>
                    <strong>({fmt(wallResult.ex, 2)}, {fmt(wallResult.ey, 2)})</strong> m
                  </div>
                  <div>
                    <span className="text-slate-500">T_total = </span>
                    <strong>{fmt(wallResult.T_total, 1)}</strong> {momentUnit}
                  </div>
                  <div>
                    <span className="text-slate-500">θz = </span>
                    <strong>{fmt(wallResult.thetaZ_mrad, 3)}</strong> mrad
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* PART 2: DEEP BEAM TIMOSHENKO & STRUT-AND-TIE MODEL (STM)              */}
      {/* ===================================================================== */}
      {showBeam && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-400">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-950 sm:text-base dark:text-white">
                  二、深樑 Timoshenko 含剪力變形與壓拉桿模式（STM）原理
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  ACI 318-19 §9.9 &amp; Ch. 23 · 台灣混凝土結構設計規範 · Timoshenko 剪力變形疊加 · 壓拉桿檢核
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onJumpToMode('deep_beam')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 cursor-pointer"
            >
              <span>返回深樑 STM 試算</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 2.1 Deep Beam Code Definition */}
            <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                2.1 深樑規範判定與 D 區力學特性（ACI 318-19 §9.9.1.1）
              </h3>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                當構件一面受壓載重、對面受支承反力，且符合以下任一條件時，整個跨度屬於應變非線性分佈之不連續區（D-Region），稱為深樑：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="\frac{l_n}{h} \le 4.0 \quad (l_n = L - l_b) \qquad \text{或} \qquad a_{\text{clear}} = a - \frac{l_b}{2} \le 2h" />
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                <li>
                  • 傳統 Euler-Bernoulli 梁理論之「平截面保持平面」假設不再成立，剪力變形對總撓度貢獻大幅提高。
                </li>
                <li>
                  • 載重主要透過直接「斜向受壓拱效應（Arch Action）」傳遞至支承，底部主筋全跨接近均勻受拉，須以壓拉桿模式（STM）設計與錨定。
                </li>
              </ul>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="E_c = 4700\sqrt{f'_c}\;\text{(MPa)}, \qquad G = \frac{E_c}{2(1+\nu)}, \qquad A = b_w h, \qquad I = \frac{b_w h^3}{12}" />
              </div>
            </article>

            {/* 2.2 Timoshenko Deflection */}
            <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                2.2 Timoshenko 含剪力變形理論（與純彎曲對照）
              </h3>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                利用單位力法（虛功原理）疊加彎曲應變能與剪力應變能（矩形斷面 <MathInline tex="\kappa = 1.2" />）：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="\Delta_{\text{total}} = \Delta_b + \Delta_s = \int_0^L \frac{M(x)\bar{m}(x)}{E_c I}\,dx + \int_0^L \frac{1.2\,V(x)\bar{v}(x)}{G A}\,dx" />
              </div>
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 dark:bg-slate-950 dark:text-slate-300">
                    <tr>
                      <th className="px-2.5 py-2">載重型態</th>
                      <th className="px-2.5 py-2">撓曲變位 <MathInline tex="\Delta_b" /></th>
                      <th className="px-2.5 py-2">剪力變位 <MathInline tex="\Delta_s" /></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                    <tr>
                      <td className="px-2.5 py-2 font-medium whitespace-nowrap">單點集中 P<br /><span className="text-[10px] text-slate-500">距左 a、距右 b</span></td>
                      <td className="px-2.5 py-2"><MathInline tex="\dfrac{P a^2 b^2}{3 E_c I L}" /></td>
                      <td className="px-2.5 py-2"><MathInline tex="\dfrac{1.2\,P a b}{G A L}" /></td>
                    </tr>
                    <tr>
                      <td className="px-2.5 py-2 font-medium whitespace-nowrap">對稱雙點 P<br /><span className="text-[10px] text-slate-500">跨中 x=L/2</span></td>
                      <td className="px-2.5 py-2"><MathInline tex="\dfrac{P a(3L^2 - 4a^2)}{24 E_c I}" /></td>
                      <td className="px-2.5 py-2"><MathInline tex="\dfrac{1.2\,P a}{G A}" /></td>
                    </tr>
                    <tr>
                      <td className="px-2.5 py-2 font-medium whitespace-nowrap">全跨均佈 w<br /><span className="text-[10px] text-slate-500">跨中 x=L/2</span></td>
                      <td className="px-2.5 py-2"><MathInline tex="\dfrac{5 w L^4}{384 E_c I}" /></td>
                      <td className="px-2.5 py-2"><MathInline tex="\dfrac{1.2\,w L^2}{8 G A}" /></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                全跨變位曲線同步由分段積分求得，並計算剪力變形佔比{' '}
                <MathInline tex="\Delta_s/\Delta_{\text{total}}" /> 與 Timoshenko 放大倍率{' '}
                <MathInline tex="\Delta_{\text{total}}/\Delta_b" />。
              </p>
            </article>

            {/* 2.3 STM Geometry & Forces */}
            <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                2.3 壓拉桿模式（STM）桁架幾何與內力計算
              </h3>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                考慮底部主筋保護層中心 <MathInline tex="c_b" />（有效深度 <MathInline tex="d = h - c_b" />）與頂部壓桿重心{' '}
                <MathInline tex="c_t" />，幾何內力臂 <MathInline tex="z_{\text{geom}} = h - c_b - c_t" />。當{' '}
                <MathInline tex="L/h \le 2.0" /> 時納入深樑拱效應內力臂折減上限：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="z = \begin{cases} \min(z_{\text{geom}},\; 0.6 L) & L/h < 1.0 \\ \min(z_{\text{geom}},\; 0.2(L + 2h)) & 1.0 \le L/h \le 2.0 \\ z_{\text{geom}} & L/h > 2.0 \end{cases}" />
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                設左、右斜壓桿水平投影為 <MathInline tex="a_L,\,a_R" />（均佈載重等值雙拱取半跨合力位置{' '}
                <MathInline tex="a_L = a_R = L/4" />），斜壓桿傾角與桁架軸力為：
              </p>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <MathBlock tex="\theta_L = \tan^{-1}\!\left(\frac{z}{a_L}\right), \quad \theta_R = \tan^{-1}\!\left(\frac{z}{a_R}\right), \quad \min(\theta_L,\theta_R) \ge 25^\circ\;\text{(§23.2.7)}" />
                <MathBlock tex="F_{sL} = \frac{R_A}{\sin\theta_L}, \qquad F_{sR} = \frac{R_B}{\sin\theta_R}, \qquad F_t = \max\!\left(\frac{R_A}{\tan\theta_L},\;\frac{R_B}{\tan\theta_R}\right)" />
              </div>
            </article>

            {/* 2.4 ACI 318 STM Strength Checks & Reinforcement */}
            <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                2.4 規範強度檢核與鋼筋設計（ACI 318-19, <MathInline tex="\phi = 0.75" />）
              </h3>
              <div className="space-y-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950/70">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  ① 底部主拉力鋼筋（Tie）：
                </div>
                <MathBlock tex="A_{s,\text{req}} = \frac{F_t}{\phi f_y}, \qquad \phi = 0.75\;\text{(Table 21.2.1)}" />

                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  ② 瓶狀斜壓桿承壓檢核（含最小腹筋 <MathInline tex="\beta_s = 0.75" />）：
                </div>
                <MathBlock tex="w_t = 2c_b, \quad w_s = w_t\cos\theta + l_b\sin\theta, \quad f_{ce,s} = 0.85\beta_s f'_c" />
                <MathBlock tex="\phi F_{ns} = \phi f_{ce,s} b_w w_s \ge F_{s,\max}" />

                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  ③ CCT 支承節點區承壓檢核（<MathInline tex="\beta_n = 0.80" />）與 §9.9.2.1 斷面剪力上限：
                </div>
                <MathBlock tex="f_{ce,n} = 0.85\beta_n f'_c, \qquad \phi F_{nn} = \phi f_{ce,n} b_w l_b \ge V_{\max}" />
                <MathBlock tex="\phi V_{n,\max} = \phi \cdot 0.83\sqrt{f'_c}\,b_w d \ge V_{\max}" />

                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  ④ 最小雙向分佈腹筋（§9.9.3.1，<MathInline tex="\rho \ge 0.0025" />）：
                </div>
                <MathBlock tex="A_{s,\text{web}} = 0.0025\,b_w \times 100\;\text{cm}^2/\text{m}, \qquad s_{\max} = \min\!\left(\frac{d}{5},\; 300\;\text{mm}\right)" />
              </div>

              {/* Live Current Deep Beam Snapshot */}
              <div className="rounded-lg border border-blue-200/80 bg-blue-50/50 p-3 dark:border-sky-800/70 dark:bg-sky-950/30">
                <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-blue-900 dark:text-sky-200">
                  <span className="flex items-center gap-1.5">
                    <Sigma className="h-3.5 w-3.5" />
                    目前深樑模型即時數值對照（ln/h = {fmt(beamResult.clearSpanToDepthRatio, 2)}）
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 ${
                      beamStmPass
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    STM {beamStmPass ? '全部 OK' : '有項未通過'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-700 sm:grid-cols-3 dark:text-slate-300">
                  <div>
                    <span className="text-slate-500">Δtotal = </span>
                    <strong>{fmt(beamResult.deltaTotalMm, 3)}</strong> mm
                  </div>
                  <div>
                    <span className="text-slate-500">剪力佔比 = </span>
                    <strong>{fmt(beamResult.shearDeflectionPct, 1)}%</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">z = </span>
                    <strong>{fmt(beamResult.stm.leverArmZ, 3)}</strong> m
                  </div>
                  <div>
                    <span className="text-slate-500">θ_min = </span>
                    <strong>{fmt(beamResult.stm.minThetaDeg, 1)}°</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Ft = </span>
                    <strong>{fmt(beamResult.stm.Ft, 1)}</strong> {forceUnit}
                  </div>
                  <div>
                    <span className="text-slate-500">As,req = </span>
                    <strong>{fmt(beamResult.stm.AsReqCm2, 2)}</strong> cm²
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>
      )}
    </div>
  );
};
