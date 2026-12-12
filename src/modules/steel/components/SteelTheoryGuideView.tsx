import React from 'react';

interface FormulaCardProps {
  index: string;
  title: string;
  standard: string;
  formula: string;
  points: string[];
}

const FormulaCard: React.FC<FormulaCardProps> = ({
  index,
  title,
  standard,
  formula,
  points,
}) => (
  <section className="rounded-[6px] border border-slate-200 bg-white p-5 dark:border-[#212c3d] dark:bg-[#0f141c]">
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-3 dark:border-[#212c3d]">
      <h3 className="text-sm font-bold text-slate-950 dark:text-[#f1f5f9]">
        {index}. {title}
      </h3>
      <span className="font-mono text-[11px] text-blue-700 dark:text-[#38bdf8]">
        {standard}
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

export const SteelTheoryGuideView: React.FC = () => {
  return (
    <div className="mx-auto max-w-[1160px] space-y-5 px-4 py-6 sm:px-6">
      <div className="rounded-[6px] border border-slate-200 bg-white p-5 dark:border-[#212c3d] dark:bg-[#0f141c]">
        <h2 className="text-base font-bold text-slate-950 dark:text-[#f1f5f9]">
          鋼構造構件與抗彎接頭設計理論依據
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-[#8494a7]">
          本模組依據《建築物鋼構造設計技術規範》（內政部營建署）、ANSI/AISC 360-22（鋼結構建築規範）、ANSI/AISC 341-22（耐震設計規定）、ANSI/AISC 358-22（特殊抗彎構架預先驗證接頭）及 AISC Design Guide 1 建置，支援 LRFD（極限強度設計法）與 ASD（容許應力設計法）雙設計法即時檢核。
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <FormulaCard
          index="01"
          title="雙軸壓彎互制比 (PMM Interaction)"
          standard="AISC 360-22 H1-1a / H1-1b"
          formula="Pr/Pc ≥ 0.2 ⇒ Pr/Pc + (8/9)·(Mrx/Mcx + Mry/Mcy) ≤ 1.0  |  Pr/Pc < 0.2 ⇒ Pr/(2Pc) + (Mrx/Mcx + Mry/Mcy) ≤ 1.0"
          points={[
            'LRFD 採 φc = 0.90、φb = 0.90、φv = 0.90（熱軋 H 型鋼腹板 h/tw ≤ 2.24√(E/Fy) 取 φv = 1.00）。',
            'ASD 採 Ωc = 1.67、Ωb = 1.67、Ωv = 1.67（結實熱軋腹板取 Ωv = 1.50）。',
            '軸壓挫屈同步檢核強軸撓曲 (Fex)、弱軸撓曲 (Fey) 與扭轉挫屈 (Fez)，並自動折減細長斷面有效面積 Ae。',
          ]}
        />

        <FormulaCard
          index="02"
          title="側向扭轉挫屈 (LTB) 與耐震寬厚比"
          standard="AISC 360 Ch. F2/F7 & AISC 341 Table D1.1"
          formula="Lp = 1.76·ry·√(E/Fy)  |  Mn = Cb·[Mp − (Mp − 0.7FySx)·(Lb − Lp)/(Lr − Lp)] ≤ Mp"
          points={[
            '無側撐長度 Lb ≤ Lp 時發揮全塑性彎矩 Mp；Lp < Lb ≤ Lr 屬非彈性 LTB；Lb > Lr 進入彈性 LTB 區域。',
            '箱型柱 (BOX) 具高閉合抗扭常數 J，依 AISC F7 檢核翼板/腹板局部挫屈與閉合斷面 LTB。',
            '耐震構件可開啟 AISC 341 高韌性 (λhd，SMF) 或中韌性 (λmd，IMF) 寬厚比檢核。',
          ]}
        />

        <FormulaCard
          index="03"
          title="RBS 削骨式抗彎接頭與強柱弱梁 (SCWB)"
          standard="AISC 358-22 Ch. 5 & AISC 341 E3.4a"
          formula="Mpr = Cpr·Ry·Fy·ZRBS  |  Mf = Mpr + VRBS·(a + b/2) ≤ φd·Mpe  |  ΣM*pc / ΣM*pb > 1.0"
          points={[
            'RBS 削骨幾何須同時滿足 0.5bf ≤ a ≤ 0.75bf、0.65d ≤ b ≤ 0.85d、0.10bf ≤ c ≤ 0.25bf，引導塑鉸遠離柱面全滲透焊道。',
            '台灣高層鋼構廣泛採用 BOX 焊接箱型柱搭配內橫隔板 (Internal Diaphragm)，接頭區 (Panel Zone) 由雙側腹板共同承剪。',
            '強柱弱梁檢核依柱軸力折減柱塑性彎矩 Zc·(Fyc − Puc/Ag)，確保形成梁端降伏之韌性耗能機制。',
          ]}
        />

        <FormulaCard
          index="04"
          title="高強度螺栓群、角焊道與柱底板錨栓"
          standard="AISC 360 Ch. J & AISC Design Guide 1"
          formula="Rmax = √[(Vu/n + M·x/Σr²)² + (M·y/Σr²)²]  |  tp,req = √[4·Mpl / (φb·Fy)]"
          points={[
            '台灣高強度螺栓以 F10T / S10T 為主，同步檢核單栓抗剪、孔壁承壓撕裂、防滑摩擦力 (Class A/B) 與接合板塊狀剪力 (Block Shear)。',
            '角焊道檢核最小/最大焊腳尺寸限制與方向強度提升係數 (1 + 0.50·sin^1.5 θ)。',
            '柱底板自動判定同心受壓、小偏心受壓或大偏心壓彎（求解承壓區長度 Y 與受拉錨栓力 Tu），並檢核混凝土支承與錐體拉拔破壞。',
          ]}
        />
      </div>
    </div>
  );
};
