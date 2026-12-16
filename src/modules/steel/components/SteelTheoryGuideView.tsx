import React from 'react';

interface FormulaCardProps {
  index: string;
  title: string;
  twStandard: string;
  formula: string;
  points: string[];
}

const FormulaCard: React.FC<FormulaCardProps> = ({
  index,
  title,
  twStandard,
  formula,
  points,
}) => (
  <section className="rounded-[6px] border border-slate-200 bg-white p-5 dark:border-[#212c3d] dark:bg-[#0f141c]">
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3 dark:border-[#212c3d]">
      <h3 className="text-sm font-bold text-slate-950 dark:text-[#f1f5f9]">
        {index}. {title}
      </h3>
      <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
        {twStandard}
      </span>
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

const TW_CODE_SUMMARY_ROWS: Array<{
  item: string;
  twRule: string;
  chapter: string;
}> = [
  {
    item: '受壓構材強度公式（含銲接箱型柱）與長細比',
    twRule: 'LRFD §6.2 φc = 0.85，一般柱 Fcr = exp(−0.419λc²)Fy / 0.877Fy/λc²；§6.6 銲接箱型柱採專屬迴歸式 (0.211λc³ − 0.57λc² − 0.06λc + 1)Fy / 0.764Fy/λc²；§4.4 受壓 KL/r ≤ 200、受拉 L/r ≤ 300；ASD 採 Cc 與變動 F.S. 計算 Fa',
    chapter: '台灣 LRFD §4.4, §6.2, §6.6 / ASD §4.2',
  },
  {
    item: '殘餘應力 Fr、寬厚比表 4.5-1 與 LTB 界限',
    twRule: 'LRFD 表 4.5-1（Fy 採 tonf/cm²）：熱軋 Fr = 0.7、銲接 Fr = 1.16 tonf/cm²；翼板 λp = 17/√Fy、λr = 37/√FL（熱軋）或 28/√FL（銲接），箱型柱 50/√Fy、63/√Fy；§7.2.2～§7.2.3 採 X1/X2 與 Lp = 80ry/√Fy（箱型 260ry√JA/Mp）；弱軸 §7.2.6 上限 1.5My',
    chapter: '台灣 LRFD 表 4.5-1, §7.2',
  },
  {
    item: '構件腹板剪力強度',
    twRule: 'LRFD §7.3.2 統一 φv = 0.90、未加勁 kv = 5.0，依 h/tw 分三段：50√(kv/Fy) 與 62√(kv/Fy)（彈性挫屈式 7.3-3：1860kvAw/(h/tw)²）；ASD 容許剪應力 Fv = 0.40Fy',
    chapter: '台灣 LRFD §7.3.2, §7.4 / ASD §5.2',
  },
  {
    item: '耐震高韌性 (SMF) 寬厚比限值',
    twRule: 'H 型鋼翼板 0.30√(E/Fy)、箱型柱 0.64√(E/Fy)，腹板軸力比界限 Ca = 0.125 分段檢核',
    chapter: '台灣鋼構規範 表 13.1',
  },
  {
    item: '梁柱接頭區剪力與接合元件剪力降伏',
    twRule: '接頭區 Panel Zone φv = 0.90、梁腹板 CJP 焊道 φv = 0.90（表 10.2-5）、接合板剪力降伏 φ = 0.90（式 10.5-3）',
    chapter: '台灣 LRFD §10.2.4, §10.5.2, §11.2.7, §13.4.4',
  },
  {
    item: '高強度螺栓強度、拉剪互制與摩阻接合',
    twRule: 'F10T 採表 10.3-2（拉力 7.5 / 螺紋外剪力 5.0 / 螺紋內 4.0 tonf/cm²）與表 10.3-1 預拉力 Tb；表 10.3-3 線性拉剪互制；Class A μ = 0.33 且摩阻受拉依 §10.3.7 折減；標準孔 d+1.5 mm、最小間距 3d、表 10.3-7 最小邊距',
    chapter: '台灣 LRFD §10.3.1～§10.3.13',
  },
  {
    item: '接合板塊狀撕裂與填角銲道設計強度',
    twRule: '塊狀撕裂依 §10.4 式 (10.4-3)/(10.4-4) 雙分支判別；填角銲依表 10.2-5 採 0.6FEXX（φ = 0.75，無方向強度提升）並同核母材剪力面，最大銲腳 t − 1.5 mm（t > 6 mm）',
    chapter: '台灣 LRFD §10.2.2, §10.2.4, §10.4',
  },
  {
    item: '柱底板混凝土承壓、摩擦剪力與基礎錨栓專章',
    twRule: '混凝土承壓 LRFD §10.9 φc = 0.60（ASD Fp = 0.35fc′√(A2/A1)）；基底摩擦 §10.10.2 式 (10.10-1) μ = 0.55/0.70/0.90；螺牙錨栓剪力表 10.3-2 採 0.40Fu（螺紋內）；並同步依 112 年混凝土結構設計規範第 17 章檢核全破壞模式',
    chapter: '台灣 LRFD §10.9, §10.10 / 混凝土 §17.1～§17.11',
  },
];

const TW_MATERIAL_ROWS = [
  {
    grade: 'SN490B',
    standard: 'CNS 13812（建築結構用耐震鋼）',
    fyFu: 'Fy = 3,314 / Fu = 4,997 kgf/cm² (3.31 / 5.00 tonf/cm²)',
    ryE: 'Ry = 1.1 · E = 2,040 tonf/cm²',
    usage: '台灣鋼構主梁、耐震抗彎構架 (SMF) 首選，保證降伏比上限與夏比衝擊韌性',
  },
  {
    grade: 'SM570M',
    standard: 'CNS 2947（高強度焊接結構鋼）',
    fyFu: 'Fy = 4,589 / Fu = 5,812 kgf/cm² (4.59 / 5.81 tonf/cm²)',
    ryE: 'Ry = 1.1 · E = 2,040 tonf/cm²',
    usage: '台灣中高層建築 BOX 焊接箱型柱主流高強度鋼材，適用重載柱段',
  },
  {
    grade: 'SN400B / SS400',
    standard: 'CNS 13812 / CNS 2473',
    fyFu: 'Fy = 2,396~2,498 / Fu = 4,079 kgf/cm²',
    ryE: 'Ry = 1.3 · E = 2,040 tonf/cm²',
    usage: '一般結構構件、次梁、加勁板、剪力接合板與柱底板（抗震主構件宜採 SN 級）',
  },
  {
    grade: 'F10T / S10T',
    standard: 'CNS 11328 / CNS 12209（表 10.3-1/2）',
    fyFu: '拉力 7.50 / 剪力 5.00(外)·4.00(內) tonf/cm²',
    ryE: '預拉力 Tb: M20=16.5 tonf · M22=19.9 tonf · M24=23.7 tonf',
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
          本模組依據內政部國土管理署頒布之
          <span className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
            《鋼構造建築物鋼結構設計技術規範》
          </span>
          （含極限設計法 LRFD 第 2～11 章與第 10 章接合設計、容許應力設計法 ASD，及第 13 章耐震設計規定），並完整整合 112 年
          <span className="font-semibold text-slate-900 dark:text-[#f1f5f9]">
            《混凝土結構設計規範》第十七章〈混凝土結構用錨栓〉
          </span>
          與 CNS 13812 / CNS 2947 / CNS 11328 / CNS 12209 國家標準，適用國內建築結構分析與執照審查計算。
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-3 text-xs sm:grid-cols-2 dark:border-[#212c3d]">
          <div className="rounded-[4px] border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 dark:border-emerald-500/25 dark:bg-emerald-950/20">
            <div className="font-mono text-[11px] font-bold text-emerald-800 dark:text-emerald-400">
              鋼構造建築物鋼結構設計技術規範（LRFD / ASD）
            </div>
            <p className="mt-0.5 leading-relaxed text-slate-700 dark:text-[#94a3b8]">
              涵蓋構件壓彎剪扭（第 4～8 章）、合成構材（第 9 章）、螺栓銲接與柱底板接合（第 10 章）、集中力與使用性（第 11 章）及耐震設計（第 13 章）。
            </p>
          </div>
          <div className="rounded-[4px] border border-blue-200/80 bg-blue-50/60 px-3 py-2 dark:border-[#38bdf8]/25 dark:bg-sky-950/20">
            <div className="font-mono text-[11px] font-bold text-blue-800 dark:text-[#38bdf8]">
              112 年混凝土結構設計規範 第十七章（錨栓專章）
            </div>
            <p className="mt-0.5 leading-relaxed text-slate-700 dark:text-[#94a3b8]">
              完整檢核 §17.1～§17.11 錨栓拉／剪鋼材強度、混凝土拉破／剪破／拔出／側向爆裂／撬開／黏結握裹、拉剪互制、防劈裂幾何、耐震折減與剪力榫。
            </p>
          </div>
        </div>
      </div>

      {/* Formula Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <FormulaCard
          index="01"
          title="雙軸壓彎互制比 (PMM) 與軸力／剪力設計"
          twStandard="台灣 LRFD §4.4, §5.2, §6.2, §6.6, §7.3.2, §8.2"
          formula="Pr/Pc ≥ 0.2 ⇒ Pr/Pc + (8/9)·(Mrx/Mcx + Mry/Mcy) ≤ 1.0  |  Pr/Pc < 0.2 ⇒ Pr/(2Pc) + (Mrx/Mcx + Mry/Mcy) ≤ 1.0"
          points={[
            '台灣 LRFD §8.2（式 8.2-1a / 8.2-1b）檢核雙軸壓彎互制並支援 B1*/B2 二階放大；受拉 §5.2 φt = 0.90（淨斷面斷裂 0.75），受壓 §6.2 / §6.6 φc = 0.85（銲接箱型柱採 §6.6 式 6.6-2/3 專屬公式），受彎 §7.2.1 φb = 0.90，受剪 §7.3.2 統一 φv = 0.90（kv = 5.0 三段式）。',
            '台灣 LRFD §4.4 規定受壓構材長細比 KL/r 不宜超過 200、受拉構材 L/r 不宜超過 300；ASD 則依 §4.2 採 Cc 與變動 F.S. 計算容許軸壓應力 Fa。',
            '軸壓挫屈同步檢核強軸撓曲 (Fex)、弱軸撓曲 (Fey) 與扭轉挫屈 (Fez)，並對細長肢材自動折減有效面積 Ae。',
          ]}
        />

        <FormulaCard
          index="02"
          title="側向扭轉挫屈 (LTB)、殘餘應力與耐震寬厚比"
          twStandard="台灣 LRFD 表4.5-1, §7.2.2～§7.2.6, 表13.1"
          formula="Lp = 80ry/√Fy (I型) · 260ry√(JA)/Mp (箱型)  |  FL = Fy − Fr  |  Mn = Cb·[Mp − (Mp − Mr)·(Lb − Lp)/(Lr − Lp)] ≤ Mp"
          points={[
            '台灣 LRFD 表 4.5-1 與 §7.2.2 明確區分殘餘應力 Fr：熱軋型鋼 (RH) 取 0.7 tonf/cm²、銲接組合型鋼 (BH) 取 1.16 tonf/cm²；寬厚比依表 4.5-1（Fy 以 tonf/cm² 計）判別結實／半結實／細長斷面，並計入腹板軸壓比折減。',
            'I 型梁 LTB 依 §7.2.2 式 (7.2-4)～(7.2-7) 計算 X1、X2 與 Lr，彈性 LTB 依 §7.2.3 式 (7.2-11)；箱型斷面依式 (7.2-3)/(7.2-8)/(7.2-12)；弱軸受彎依 §7.2.6 上限為 1.5My。',
            '台灣規範第 13 章表 13.1 規定特殊抗彎構架 (SMF) 高韌性寬厚比：H 型鋼翼板 bf/(2tf) ≤ 0.30√(E/Fy)、箱型柱 b/t ≤ 0.64√(E/Fy)，腹板則依軸力比 Ca ≤ 0.125 分段檢核。',
          ]}
        />

        <FormulaCard
          index="03"
          title="RBS 削骨式抗彎接頭、強柱弱梁與接頭區"
          twStandard="台灣鋼構規範 §13.4.3～§13.4.5, LRFD §11.2.7"
          formula="Mpr = Cpr·Ry·Fy·ZRBS  |  Mf = Mpr + VRBS·(a + b/2) ≤ φd·Mpe  |  ΣM*pc / ΣM*pb ≥ 1.0"
          points={[
            '依台灣鋼構規範 §13.4.5，RBS 削骨尺寸須滿足 0.5bf ≤ a ≤ 0.75bf、0.65d ≤ b ≤ 0.85d、0.10bf ≤ c ≤ 0.25bf，將塑鉸外移至梁身遠離柱面全滲透焊道 (CJP)。',
            '台灣規範 §13.4.3 強柱弱梁檢核須計入柱軸力折減 ΣZ_c(F_yc − P_uc/A_g) 與梁預期降伏強度超強因子 Ry（SN490B 與 SM570M 取 1.1、SN400B 取 1.3）。',
            '台灣高層鋼構以 BOX 箱型柱搭配內橫隔板 (Internal Diaphragm) 為主，接頭區 (Panel Zone) 依台灣規範 §13.4.4 / LRFD §11.2.7 由雙側腹板承剪並採 φv = 0.90；梁腹板 CJP 剪力依表 10.2-5 採 φ = 0.90。',
          ]}
        />

        <FormulaCard
          index="04"
          title="高強度螺栓群、角焊道與柱底板錨栓"
          twStandard="台灣 LRFD 第10章 (§10.2～§10.10) / 混凝土 Ch.17"
          formula="Rstr = 1.13·μ·Tb·Nb·Ns·(1 − Tu/(1.13TbNb))  |  台灣 §10.9: φc·0.85fc′A1√(A2/A1) (φc=0.60)"
          points={[
            '台灣 LRFD §10.3 規定 F10T/S10T 採表 10.3-2 標稱強度（拉力 7.5 / 螺紋外剪力 5.0 / 螺紋內 4.0 tonf/cm²）與表 10.3-1 最小預拉力 Tb；承壓拉剪採表 10.3-3 線性互制，摩阻型受拉依 §10.3.7 乘 (1 − Tu/1.13TbNb) 折減；標準孔 d+1.5 mm（表 10.3-5）、最小間距 3d（§10.3.11）、表 10.3-7 最小邊距與 §10.3.13 最大間距/邊距。',
            '接合板剪力降伏與斷裂依 §10.5.2 式 (10.5-3)/(10.5-4)（φ = 0.90/0.75），塊狀撕裂依 §10.4 式 (10.4-3)/(10.4-4) 雙分支判別；填角銲依表 10.2-4/10.2-5 採 0.6FEXX（φ = 0.75，無方向強度提升）並同步檢核母材剪力面。',
            '柱底板依台灣 LRFD §10.9 檢核混凝土承壓（φc = 0.60，ASD Fp = 0.35fc′√(A2/A1)）、§10.10.2 式 (10.10-1) 基底摩擦（μ = 0.55 灌漿面 / 0.70 齊平 / 0.90 埋置）與表 10.3-2 螺牙錨栓抗拉 0.75Fu / 抗剪 0.40Fu，並結合 112 年混凝土結構設計規範第 17 章檢核全破壞模式。',
          ]}
        />
      </div>

      {/* Taiwan Code Core Design Provisions Table */}
      <section className="rounded-[6px] border border-slate-200 bg-white p-5 dark:border-[#212c3d] dark:bg-[#0f141c]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3 dark:border-[#212c3d]">
          <h3 className="text-sm font-bold text-slate-950 dark:text-[#f1f5f9]">
            05. 台灣鋼構造設計技術規範核心檢核條文與係數總覽
          </h3>
          <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
            與本模組計算引擎實作完全同步
          </span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#94a3b8]">
                <th className="px-3 py-2">檢核項目</th>
                <th className="px-3 py-2 text-emerald-800 dark:text-emerald-400">
                  台灣《鋼構造建築物鋼結構設計技術規範》核心規定
                </th>
                <th className="px-3 py-2 font-mono">對應條文</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#212c3d]">
              {TW_CODE_SUMMARY_ROWS.map((row, idx) => (
                <tr key={idx} className="align-top">
                  <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#f1f5f9]">
                    {row.item}
                  </td>
                  <td className="px-3 py-2.5 leading-relaxed text-slate-700 dark:text-[#cbd5e1]">
                    {row.twRule}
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
