import React from 'react';

interface FormulaCardProps {
  index: string;
  title: string;
  twStandard: string;
  aiscStandard: string;
  formula: string;
  points: string[];
}

const FormulaCard: React.FC<FormulaCardProps> = ({
  index,
  title,
  twStandard,
  aiscStandard,
  formula,
  points,
}) => (
  <section className="rounded-[6px] border border-slate-200 bg-white p-5 dark:border-[#212c3d] dark:bg-[#0f141c]">
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3 dark:border-[#212c3d]">
      <h3 className="text-sm font-bold text-slate-950 dark:text-[#f1f5f9]">
        {index}. {title}
      </h3>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px]">
        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
          {twStandard}
        </span>
        <span className="text-slate-300 dark:text-[#334155]">|</span>
        <span className="text-blue-700 dark:text-[#38bdf8]">
          {aiscStandard}
        </span>
      </div>
    </div>
    <div className="mt-3 rounded-[4px] border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-xs text-slate-900 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#38bdf8]">
      {formula}
    </div>
    <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-[#8494a7]">
      {points.map((pt, i) => (
        <li key={i} className="flex items-start gap-2">
          <span className="font-mono text-slate-400 dark:text-[#4c5d73]">—</span>
          <span>{pt}</span>
        </li>
      ))}
    </ul>
  </section>
);

const CODE_DIFF_ROWS: Array<{
  item: string;
  twRule: string;
  aiscRule: string;
  chapter: string;
}> = [
  {
    item: '受壓構件強度係數與 ASD 軸壓公式',
    twRule: 'LRFD φc = 0.85；ASD 採 Cc = √(2π²E/Fy) 與變動安全係數 F.S. 計算容許應力 Fa',
    aiscRule: 'LRFD φc = 0.90；ASD 統一採 Ωc = 1.67（由 Fcr/Ωc 計算）',
    chapter: '台灣 §4.2 / AISC Ch. E',
  },
  {
    item: '殘餘應力 Fr 與翼板非結實上限 λr',
    twRule: '熱軋鋼 Fr = 70 MPa、焊接組合鋼 Fr = 115 MPa，FL = max(Fy − Fr, 0.5Fy)，熱軋翼板 λr = 0.83√(E/FL)',
    aiscRule: '統一取 FL = 0.7Fy，熱軋翼板 λr = 1.0√(E/Fy)',
    chapter: '台灣表 2.1, §5.1 / AISC B4.1b',
  },
  {
    item: '構件腹板剪力強度',
    twRule: 'LRFD 統一 φv = 0.90；ASD 容許剪應力 Fv = 0.40Fy（等效 Ωv = 1.50）',
    aiscRule: '熱軋結實腹板 h/tw ≤ 2.24√(E/Fy) 取 φv = 1.00、Ωv = 1.50，其餘 φv = 0.90、Ωv = 1.67',
    chapter: '台灣 §5.2 / AISC Ch. G2',
  },
  {
    item: '耐震高韌性 (SMF) 寬厚比限值',
    twRule: 'H 型鋼翼板 0.30√(E/Fy)、箱型柱 0.64√(E/Fy)，腹板軸力比界限 Ca = 0.125',
    aiscRule: 'H 型鋼翼板 0.32√(E/Fy)、箱型柱 0.65√(E/Fy)，腹板軸力比界限 Ca = 0.114',
    chapter: '台灣表 13.1 / AISC 341 D1.1',
  },
  {
    item: '梁柱接頭區剪力與接合元件剪力降伏',
    twRule: '接頭區 Panel Zone φv = 0.90、梁腹板 CJP 焊道 φv = 0.90（表 10.2-5）、接合板剪力降伏 φ = 0.90（式 10.5-3）',
    aiscRule: '接頭區 φv = 1.00、梁腹板 CJP φv = 1.00、接合板剪力降伏 φ = 1.00',
    chapter: '台灣 LRFD §10.2.4, §10.5.2, §11.1.7, §13.4.4',
  },
  {
    item: '高強度螺栓強度、拉剪互制與摩阻接合',
    twRule: 'F10T 採表 10.3-2（拉力 7.5 / 螺紋外剪力 5.0 / 螺紋內 4.0 tf/cm²）與表 10.3-1 預拉力 Tb；表 10.3-3 線性拉剪互制；Class A μ = 0.33 且摩阻受拉依 §10.3.7 折減；標準孔 d+1.5 mm、最小間距 3d、表 10.3-7 最小邊距',
    aiscRule: 'ASTM A325/A490 採 Table J3.2；Class A μ = 0.30；標準孔 d+2 mm、最小間距 2.67d',
    chapter: '台灣 LRFD §10.3.1～§10.3.13 / AISC J3',
  },
  {
    item: '接合板塊狀撕裂與填角銲道設計強度',
    twRule: '塊狀撕裂依 §10.4 式 (10.4-3)/(10.4-4) 雙分支判別（無 Ubs）；填角銲依表 10.2-5 採 0.6FEXX（φ = 0.75，無方向強度提升）並同核母材剪力面，最大銲腳 t − 1.5 mm（t > 6 mm）',
    aiscRule: '塊狀撕裂採 Eq. J4-5（含 Ubs = 1.0/0.5）；填角銲允許 (1 + 0.50 sin^1.5 θ) 方向強度提升，最大銲腳 t − 2 mm',
    chapter: '台灣 LRFD §10.2.2, §10.2.4, §10.4 / AISC J2, J4',
  },
  {
    item: '柱底板混凝土承壓、摩擦剪力與錨栓抗剪',
    twRule: '混凝土承壓 LRFD §10.9 φc = 0.60（ASD Fp = 0.35fc′√(A2/A1)）；基底摩擦 §10.10.2 式 (10.10-1) μ = 0.55/0.70/0.90；螺牙錨栓剪力表 10.3-2 採 0.40Fu（螺紋內，φ = 0.75）',
    aiscRule: '混凝土承壓 LRFD φc = 0.65、ASD Ωc = 2.31；錨栓剪力採 0.45Fu（螺紋內）',
    chapter: '台灣 LRFD §10.3.1, §10.9, §10.10 / AISC J8, DG1',
  },
];

const TW_MATERIAL_ROWS = [
  {
    grade: 'SN490B',
    standard: 'CNS 13812（建築結構用耐震鋼）',
    fyFu: 'Fy = 325 / Fu = 490 MPa',
    ryE: 'Ry = 1.1 · E = 204,000 MPa',
    usage: '台灣鋼構主梁、耐震抗彎構架 (SMF) 首選，保證降伏比上限與夏比衝擊韌性',
  },
  {
    grade: 'SM570M',
    standard: 'CNS 2947（高強度焊接結構鋼）',
    fyFu: 'Fy = 450 / Fu = 570 MPa',
    ryE: 'Ry = 1.1 · E = 204,000 MPa',
    usage: '台灣中高層建築 BOX 焊接箱型柱主流高強度鋼材，適用重載柱段',
  },
  {
    grade: 'SN400B / SS400',
    standard: 'CNS 13812 / CNS 2473',
    fyFu: 'Fy = 235~245 / Fu = 400 MPa',
    ryE: 'Ry = 1.3 · E = 204,000 MPa',
    usage: '一般結構構件、次梁、加勁板、剪力接合板與柱底板（抗震主構件宜採 SN 級）',
  },
  {
    grade: 'F10T / S10T',
    standard: 'CNS 11328 / CNS 12209（表 10.3-1/2）',
    fyFu: '拉力 7.50 / 剪力 5.00(外)·4.00(內) tf/cm²',
    ryE: '預拉力 Tb: M20=16.5t · M22=19.9t · M24=23.7t',
    usage: '台灣工地最常用六角頭 (F10T) 與扭斷型 (S10T) 高強度螺栓，配合摩阻或承壓接合',
  },
];

export const SteelTheoryGuideView: React.FC = () => {
  return (
    <div className="mx-auto max-w-[1160px] space-y-5 px-4 py-6 sm:px-6">
      {/* Header Overview */}
      <div className="rounded-[6px] border border-slate-200 bg-white p-5 dark:border-[#212c3d] dark:bg-[#0f141c]">
        <h2 className="text-base font-bold text-slate-950 dark:text-[#f1f5f9]">
          鋼構造構件與抗彎接頭設計理論與台灣規範依據
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-[#8494a7]">
          本模組內建雙規範即時切換引擎，主體依據內政部國土管理署頒布之
          <span className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
            《鋼構造建築物鋼結構設計技術規範》
          </span>
          （含極限設計法 LRFD 第 2～11 章與第 10 章接合設計、容許應力設計法 ASD，及第 13 章耐震設計規定），並搭配
          <span className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
            台灣《混凝土結構設計規範》第 17 章（錨栓設計）
          </span>
          與 CNS 13812 / CNS 2947 / CNS 11328 / CNS 12209 國家標準；同時完整對照美國 ANSI/AISC 360-22、ANSI/AISC 341-22、ANSI/AISC 358-22 及 AISC Design Guide 1，可一鍵比對雙規範檢核結果。
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-3 text-xs sm:grid-cols-2 dark:border-[#212c3d]">
          <div className="rounded-[4px] border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 dark:border-emerald-500/25 dark:bg-emerald-950/20">
            <div className="font-mono text-[11px] font-bold text-emerald-800 dark:text-emerald-400">
              台灣現行規範（TW_STEEL）
            </div>
            <p className="mt-0.5 leading-relaxed text-slate-700 dark:text-[#94a3b8]">
              《鋼構造建築物鋼結構設計技術規範》（含 LRFD 第 10 章接合設計 / ASD）、CNS 結構鋼材（SN490B / SM570M / F10T），適用國內建築執照結構計算書審查。
            </p>
          </div>
          <div className="rounded-[4px] border border-blue-200/80 bg-blue-50/60 px-3 py-2 dark:border-[#38bdf8]/25 dark:bg-sky-950/20">
            <div className="font-mono text-[11px] font-bold text-blue-800 dark:text-[#38bdf8]">
              美國現行規範（AISC_360）
            </div>
            <p className="mt-0.5 leading-relaxed text-slate-700 dark:text-[#94a3b8]">
              ANSI/AISC 360-22、341-22、358-22 與 Design Guide 1，提供跨規範比較、國際標案或較新耐震細部條文參照。
            </p>
          </div>
        </div>
      </div>

      {/* Formula Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <FormulaCard
          index="01"
          title="雙軸壓彎互制比 (PMM) 與軸力／剪力設計"
          twStandard="台灣鋼構規範 §3.1, §4.2, §5.2, §7.1"
          aiscStandard="AISC 360-22 H1-1a / H1-1b"
          formula="Pr/Pc ≥ 0.2 ⇒ Pr/Pc + (8/9)·(Mrx/Mcx + Mry/Mcy) ≤ 1.0  |  Pr/Pc < 0.2 ⇒ Pr/(2Pc) + (Mrx/Mcx + Mry/Mcy) ≤ 1.0"
          points={[
            '台灣規範 §7.1（式 7.1-1a / 7.1-1b）與 AISC H1-1 互制式形式相同；但台灣規範 LRFD §4.2 受壓折減係數採 φc = 0.85（AISC 360 為 0.90），受彎 φb = 0.90、受剪 §5.2 統一 φv = 0.90。',
            '台灣規範 ASD §4.2 軸壓容許應力 Fa 依細長比 KL/r 與臨界細長比 Cc = √(2π²E/Fy) 計算變動安全係數 F.S. = 5/3 + 3(KL/r)/(8Cc) − (KL/r)³/(8Cc³)；剪力容許應力 Fv = 0.40Fy。',
            '軸壓挫屈同步檢核強軸撓曲 (Fex)、弱軸撓曲 (Fey) 與扭轉挫屈 (Fez)，並對細長肢材自動折減有效面積 Ae。',
          ]}
        />

        <FormulaCard
          index="02"
          title="側向扭轉挫屈 (LTB)、殘餘應力與耐震寬厚比"
          twStandard="台灣鋼構規範 表2.1, §5.1, 表13.1"
          aiscStandard="AISC 360 F2/F7 & 341 D1.1"
          formula="Lp = 1.76·ry·√(E/Fy)  |  FL = Fy − Fr (台灣)  |  Mn = Cb·[Mp − (Mp − FL·Sx)·(Lb − Lp)/(Lr − Lp)] ≤ Mp"
          points={[
            '台灣規範 §5.1 與表 2.1 明確區分殘餘應力 Fr：熱軋型鋼 (RH) 取 Fr = 70 MPa、焊接組合型鋼 (BH) 取 Fr = 115 MPa，使 FL = Fy − Fr 與翼板非結實上限 λr = 0.83√(E/FL) 更貼近國內製程。',
            '無側撐長度 Lb ≤ Lp 發揮全塑性彎矩 Mp；Lp < Lb ≤ Lr 屬非彈性 LTB；Lb > Lr 進入彈性 LTB；BOX 焊接箱型柱因閉合抗扭常數 J 極大，不易發生 LTB，主控為寬厚比與局部挫屈。',
            '台灣規範第 13 章表 13.1 規定特殊抗彎構架 (SMF) 高韌性寬厚比：H 型鋼翼板 bf/(2tf) ≤ 0.30√(E/Fy)、箱型柱 b/t ≤ 0.64√(E/Fy)，腹板則依軸力比 Ca ≤ 0.125 分段檢核。',
          ]}
        />

        <FormulaCard
          index="03"
          title="RBS 削骨式抗彎接頭、強柱弱梁與接頭區"
          twStandard="台灣鋼構規範 §13.4.3～§13.4.5, LRFD §11.1.7"
          aiscStandard="AISC 358-22 Ch.5 & 341 E3.4a"
          formula="Mpr = Cpr·Ry·Fy·ZRBS  |  Mf = Mpr + VRBS·(a + b/2) ≤ φd·Mpe  |  ΣM*pc / ΣM*pb ≥ 1.0"
          points={[
            '依台灣規範 §13.4.5（對應 AISC 358），RBS 削骨尺寸須滿足 0.5bf ≤ a ≤ 0.75bf、0.65d ≤ b ≤ 0.85d、0.10bf ≤ c ≤ 0.25bf，將塑鉸外移至梁身遠離柱面全滲透焊道 (CJP)。',
            '台灣規範 §13.4.3 強柱弱梁檢核須計入柱軸力折減 ΣZ_c(F_yc − P_uc/A_g) 與梁預期降伏強度超強因子 Ry（SN490B 與 SM570M 取 1.1、SN400B 取 1.3）。',
            '台灣高層鋼構以 BOX 箱型柱搭配內橫隔板 (Internal Diaphragm) 為主，接頭區 (Panel Zone) 依台灣規範 §13.4.4 / LRFD §11.1.7 由雙側腹板承剪並採 φv = 0.90；梁腹板 CJP 剪力依表 10.2-5 採 φ = 0.90。',
          ]}
        />

        <FormulaCard
          index="04"
          title="高強度螺栓群、角焊道與柱底板錨栓"
          twStandard="台灣 LRFD 第10章 (§10.2～§10.10) / 混凝土 Ch.17"
          aiscStandard="AISC 360 Ch.J & DG1"
          formula="Rstr = 1.13·μ·Tb·Nb·Ns·(1 − Tu/(1.13TbNb))  |  台灣 §10.9: φc·0.85fc′A1√(A2/A1) (φc=0.60)"
          points={[
            '台灣 LRFD §10.3 規定 F10T/S10T 採表 10.3-2 標稱強度（拉力 7.5 / 螺紋外剪力 5.0 / 螺紋內 4.0 tf/cm²）與表 10.3-1 最小預拉力 Tb；承壓拉剪採表 10.3-3 線性互制，摩阻型受拉依 §10.3.7 乘 (1 − Tu/1.13TbNb) 折減；標準孔 d+1.5 mm（表 10.3-5）、最小間距 3d（§10.3.11）、表 10.3-7 最小邊距與 §10.3.13 最大間距/邊距。',
            '接合板剪力降伏與斷裂依 §10.5.2 式 (10.5-3)/(10.5-4)（φ = 0.90/0.75），塊狀撕裂依 §10.4 式 (10.4-3)/(10.4-4) 雙分支判別；填角銲依表 10.2-4/10.2-5 採 0.6FEXX（φ = 0.75，無方向強度提升）並同步檢核母材剪力面。',
            '柱底板依台灣 LRFD §10.9 檢核混凝土承壓（φc = 0.60，ASD Fp = 0.35fc′√(A2/A1)）、§10.10.2 式 (10.10-1) 基底摩擦（μ = 0.55 灌漿面 / 0.70 齊平 / 0.90 埋置）與表 10.3-2 螺牙錨栓抗拉 0.75Fu / 抗剪 0.40Fu，並結合混凝土規範第 17 章檢核錐體拉拔破壞。',
          ]}
        />
      </div>

      {/* Taiwan Code vs AISC 360 Detailed Comparison Table */}
      <section className="rounded-[6px] border border-slate-200 bg-white p-5 dark:border-[#212c3d] dark:bg-[#0f141c]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3 dark:border-[#212c3d]">
          <h3 className="text-sm font-bold text-slate-950 dark:text-[#f1f5f9]">
            05. 台灣鋼構造規範與 AISC 360 / 341 核心設計差異對照表
          </h3>
          <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
            與本模組計算引擎實作完全同步
          </span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#94a3b8]">
                <th className="px-3 py-2">檢核項目</th>
                <th className="px-3 py-2 text-emerald-800 dark:text-emerald-400">
                  台灣《鋼構造建築物鋼結構設計技術規範》
                </th>
                <th className="px-3 py-2 text-blue-800 dark:text-[#38bdf8]">
                  美國 ANSI/AISC 360-22 & 341-22
                </th>
                <th className="px-3 py-2 font-mono">對應條文</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#212c3d]">
              {CODE_DIFF_ROWS.map((row, idx) => (
                <tr key={idx} className="align-top">
                  <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#f1f5f9]">
                    {row.item}
                  </td>
                  <td className="px-3 py-2.5 leading-relaxed text-slate-700 dark:text-[#cbd5e1]">
                    {row.twRule}
                  </td>
                  <td className="px-3 py-2.5 leading-relaxed text-slate-600 dark:text-[#8494a7]">
                    {row.aiscRule}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] whitespace-nowrap text-slate-500 dark:text-[#64748b]">
                    {row.chapter}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Taiwan CNS Steel & Fastener Reference */}
      <section className="rounded-[6px] border border-slate-200 bg-white p-5 dark:border-[#212c3d] dark:bg-[#0f141c]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3 dark:border-[#212c3d]">
          <h3 className="text-sm font-bold text-slate-950 dark:text-[#f1f5f9]">
            06. 台灣常用鋼結構材料與高強度螺栓 CNS 規範參數速查
          </h3>
          <span className="font-mono text-[11px] text-blue-700 dark:text-[#38bdf8]">
            CNS 13812 · CNS 2947 · CNS 2473 · CNS 11328 · CNS 12209
          </span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#94a3b8]">
                <th className="px-3 py-2">鋼種／螺栓</th>
                <th className="px-3 py-2">台灣 CNS 國家標準</th>
                <th className="px-3 py-2 font-mono">標稱強度</th>
                <th className="px-3 py-2 font-mono">超強係數／預拉力</th>
                <th className="px-3 py-2">台灣工程實務用途</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#212c3d]">
              {TW_MATERIAL_ROWS.map((row, idx) => (
                <tr key={idx} className="align-top">
                  <td className="px-3 py-2.5 font-mono font-bold text-slate-950 dark:text-[#f1f5f9]">
                    {row.grade}
                  </td>
                  <td className="px-3 py-2.5 text-slate-700 dark:text-[#cbd5e1]">
                    {row.standard}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-800 dark:text-[#38bdf8]">
                    {row.fyFu}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 dark:text-[#94a3b8]">
                    {row.ryE}
                  </td>
                  <td className="px-3 py-2.5 leading-relaxed text-slate-600 dark:text-[#8494a7]">
                    {row.usage}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
