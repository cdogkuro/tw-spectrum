import React from 'react';
import { BookOpen } from 'lucide-react';

const SECTIONS: Array<{
  title: string;
  intro?: string;
  rows?: Array<[string, string]>;
}> = [
  {
    title: '二、計算方法、基本風速與幾何參數',
    rows: [
      [
        '計算方法',
        '分為「一般法（2.1～2.12 節）」與「低矮建築物簡化法（2.13 節）」。若任一 2.13 節必要條件未滿足，低矮簡化法按鈕將自動停用；於簡化法模式下調整參數致條件不符時，系統會自動切回一般法。',
      ],
      [
        '基本設計風速 V₁₀(C)',
        '地況 C、離地 10 m、50 年回歸期之 10 分鐘平均風速（m/s）。支援「縣市查詢」、「外島」與「手動輸入」三種模式（2.4 節）。',
      ],
      [
        '用途係數 I',
        '依 2.5 節建築物重要性分類選取：第一類（災後維持機能）、第二類（危險物品）、第三類（供公眾使用）為 1.1；第四類（臨時性／低危害）為 0.9；第五類（一般建築物）為 1.0。',
      ],
      [
        '地況種類（A／B／C）',
        '2.3 節與表 2.2：地況 A（市中心）、B（市郊／小市鎮）、C（平坦開闊地），決定 α、梯度高度 zg、紊流參數及表 2.23 之 λ 值。',
      ],
      ['建築物高度 h (m)', '屋頂基準高度（不含女兒牆高度）；在「自訂各層樓高」模式下會由各層樓高加總自動回填。'],
      ['迎風面寬度 B / 深度 L', '以 X 向為主來風方向時，B 為迎風面寬度、L 為平行風向深度；計算正交 Y 向來風時系統自動互換 B 與 L。'],
      [
        '均分樓高 / 自訂各層樓高',
        '均分模式以 h / n 建立等樓高；自訂模式由下往上以逗號分隔輸入各層樓高，筆數自動作為分層數 n，總和自動回填為 h。樓層受風高度採上下層各半分擔，頂層僅取下方間距的一半。',
      ],
      ['女兒牆高度 (hₚ − h)', '女兒牆自身高度（m），0 表示無女兒牆；女兒牆頂端高程為 hₚ = h + 女兒牆高度，供式 (2.3) 與式 (2.28) 計算風速壓與地形係數。'],
    ],
  },
  {
    title: '三、地形係數 Kzt 與一般法動力參數',
    rows: [
      [
        '平地 / 特殊地形 Kzt',
        '平地採 Kzt = 1.0；特殊地形（山脊／懸崖／山丘）依表 2.3(a)(b)(c) 與式 (2.8) 逐層計算 K₁、K₂、K₃。',
      ],
      [
        '地形高度 H / Lh / x',
        '地形高度 H、上風坡半高水平尺度 Lh 及建築物距地形頂端水平距離 x（上風側為負、下風側為正）；K₃ 隨建築高度 z 遞減並逐層計算。',
      ],
      [
        '2.6 節地形條件確認',
        '須勾選確認地形高度突出、上風側 100H／3.22 km 隔離與最陡坡來風條件，且符合 H > 4.5 m（地況 C）或 18 m（地況 A/B）與 H/Lh ≥ 0.2 時，系統才會套用 Kzt。',
      ],
      [
        'X 向 / Y 向自然頻率',
        '分別輸入 X 向與 Y 向來風之順風 fₙ、橫風 fₐ、扭轉 fₜ 基本自然頻率（Hz）。留白時依 2.7 節解說採經驗式 fₙ, fₐ = 22.86/h、fₜ = 1.3fₙ；若 h ≥ 122 m，兩向均應輸入動力分析結果。',
      ],
      [
        '結構阻尼比 β',
        '結構基本振態阻尼比（如 0.02 = 2%），供柔性建築物 Gf、橫風向式 (2.22) 及扭轉向式 (2.24) 共振反應計算；規範 2.7 節解說建議鋼構造取 0.01、RC／SRC 構造取 0.02。',
      ],
    ],
  },
  {
    title: '四、封閉型式、內風壓與開放式參數',
    rows: [
      ['封閉式（enclosed）', '依表 2.17 採用內風壓係數 ±(GCpi) = ±0.375，內風速壓 qᵢ 取 q(h)。'],
      ['部分封閉式（partial）', '依表 2.17 採用基本值 ±(GCpi) = ±1.146；正、負內壓須視為兩個完整載重案例分別檢核。'],
      ['Vi / A0g（式 2.20）', '部分封閉式專屬：大型無隔間區域內部體積 Vi (m³) 與總開口面積 A0g (m²)，均大於 0 時自動計算內風壓折減係數 Rᵢ ≤ 1.0。'],
      ['正內壓開口高度 zh0', '部分封閉式專屬：影響正內壓之最高開口高度（m）；輸入 0 代表自動採用建築高度 h（即 qᵢ = q(h)）。'],
      ['開放式（open）', '一般法依式 (2.4) F = q(zAc)·G·Cf·Ac 計算，須輸入風力係數 Cf（表 2.9～2.16）、特徵面積 Ac (m²) 及形心高度 zAc (m)。開放式建築不適用 2.13 節低矮簡化法。'],
    ],
  },
  {
    title: '五、屋頂參數、建築物構造條件與 2.13 節低矮簡化法',
    rows: [
      [
        '屋頂型式 / 屋頂角度 θ',
        '可選平屋頂或斜屋頂（θ 為屋面與水平面夾角）。一般法斜屋頂依表 2.5 對 (h/L, θ) 雙線性內插（θ ≥ 60° 採 0.01θ）；低矮簡化法斜屋頂依表 2.24 對 θ（0°～50°）線性內插。',
      ],
      [
        '建築物構造條件（3 項）',
        '包含「近似規則矩形柱體」、「剛性樓版」及「相對迎、背風面面積相近」。一般法與低矮簡化法共用此三項狀態：一般法未勾選仍可計算（但會停用 2.2 解說公式或式 2.21～2.24），低矮簡化法則須全部勾選。',
      ],
      [
        'λ 與 Cpc1～Cpc3',
        '2.13 節低矮建築物專用：λ 依表 2.23 按高度 h 與地況內插；斜屋頂 Cpc1（垂直屋脊水平）、Cpc2（垂直屋脊鉛直）、Cpc3（平行屋脊鉛直 = −1.41）依表 2.24 決定。',
      ],
      [
        '2.13 節必要條件',
        '須同時滿足：h < 18 m、h/√(BL) < 3、0.2 ≤ L/B ≤ 5、封閉式或部分封閉式、近似矩形斷面、剛性樓版、相對迎背風面面積相近，且斜屋頂 θ ≤ 50°。設計時須按 2.12 節組合並依第 4.2 節檢核層間變位角。',
      ],
    ],
  },
  {
    title: '六、一般法牆面計算路徑與逐表面表格編輯器',
    intro:
      '非開放式一般法提供「自動判斷」、「2.2 解說公式」與「逐表面法」三種路徑。「自動判斷」在剛性樓版且相對迎、背風面面積相近時採用 2.2 節解說公式，否則自動切換為式 (2.1)/(2.2) 逐表面法。逐表面法提供視覺化表格編輯器（並保留進階 CSV 批次貼上／匯出相容性）：',
    rows: [
      [
        '自動建立 / 帶入矩形',
        '未自訂表面時，系統自動依 h×B×L 與樓層設定建立 X／Y 兩向基準迎風、背風與側牆；亦可於編輯器中一鍵「依幾何帶入預設表」再針對退縮層或斜牆微調。',
      ],
      ['來風方向 / 表面名稱', '逐表面法須同時包含 X 向（primary）與 Y 向（orthogonal）資料，並可透過工具列快速新增迎風牆、背風牆、側牆與女兒牆。'],
      ['作用高度 z / q 高度', 'z 為表面合力作用高度（供彙整樓層力與傾倒彎矩）；q 高度為風速壓取值高度（迎風面通常取 =z，背風面／側牆／屋頂通常取 =h）。'],
      [
        '內法向量 (nD, nL, nV)',
        '朝建築物內部的單位法向量（長度須為 1）。可直接選取預設方向（迎風 +D、背風 −D、側牆 ±L、屋頂向下 +V、底面向上 −V），或於「自訂向量」輸入斜牆分量並按「單位化」。',
      ],
      ['壓力模式（cp / net）', '外壓+內壓 (cp) 依 q·G·Cp − qᵢ·(GCpi) 計算；淨風壓 (net) 用於已含陣風且不計內壓之淨係數 GCpn（如式 2.3 女兒牆 +1.8 / −1.1）。'],
    ],
  },
  {
    title: '七、第 2.12 節設計風力組合與互動試算器',
    rows: [
      [
        '兩正交向取大值',
        '依 2.12 節分別建立載重組合 1（X 向：{W_Dx, W_Lx, W_Tx} → W₁）與載重組合 2（Y 向：{W_Dy, W_Ly, W_Ty} → W₂），構件設計效應取 W = max{W₁, W₂}。',
      ],
      [
        '精確 SRSS / 線性化式',
        '試算器支援切換 X 向（G_X／Gf,X）與 Y 向（G_Y／Gf,Y；低矮簡化法採 2.7 節保守值 G = 1.88），並自動列出兩向線性化組合係數供結構軟體輸入。',
      ],
      [
        '線性化適用警示與原則',
        '當順風動態效應 |Ŵ_D − W̄_D| 與 |Ŵ_L + Ŵ_T| 相差較大、或線性化結果低於精確 SRSS／單向 Ŵ_D 時，系統會即時提示偏不保守風險。本規範風載重不含質心與勁度中心偏心效應，合力應通過斷面幾何中心施加。',
      ],
    ],
  },
];

export const WindHelpGuideView: React.FC = () => {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-950 dark:text-white">
          <BookOpen className="h-4 w-4 text-blue-600 dark:text-sky-400" />
          <span>風力分析參數說明與使用方法</span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          本模組依據《建築物耐風設計規範及解說》第 2 章（2.1～2.13 節）建置，涵蓋一般法（2.1～2.12 節）、逐表面法（式 2.1/2.2）、開放式結構（式 2.4）與低矮建築物簡化法（2.13 節）。
        </p>

        {/* Plan & Elevation SVG Diagram */}
        <div className="mt-4">
          <h4 className="mb-2 text-xs font-bold text-slate-900 dark:text-slate-100">
            一、幾何、風向與局部座標定義
          </h4>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <svg viewBox="0 0 760 290" className="mx-auto w-full max-w-[740px]">
              {/* Plan View */}
              <text x="20" y="24" fontSize="13" fontWeight="700" fill="#1d4ed8">
                平面圖（Plan）
              </text>
              <rect x="120" y="60" width="210" height="140" fill="#dbeafe" stroke="#1e3a8a" strokeWidth="2" />
              <line x1="25" y1="130" x2="108" y2="130" stroke="#ea580c" strokeWidth="4" />
              <polygon points="108,130 96,123 96,137" fill="#ea580c" />
              <text x="30" y="114" fontSize="12" fontWeight="700" fill="#ea580c">
                來風 D
              </text>
              <line x1="120" y1="220" x2="330" y2="220" stroke="#64748b" strokeWidth="1.2" />
              <text x="225" y="238" textAnchor="middle" fontSize="11" fill="#475569">
                L（平行風向深度）
              </text>
              <line x1="344" y1="60" x2="344" y2="200" stroke="#64748b" strokeWidth="1.2" />
              <text x="352" y="134" fontSize="11" fill="#475569">
                B（迎風面寬）
              </text>
              {/* Local D / L axes */}
              <line x1="225" y1="130" x2="285" y2="130" stroke="#2563eb" strokeWidth="2" />
              <polygon points="285,130 277,125 277,135" fill="#2563eb" />
              <text x="290" y="134" fontSize="11" fontWeight="700" fill="#2563eb">
                +D
              </text>
              <line x1="225" y1="130" x2="225" y2="82" stroke="#2563eb" strokeWidth="2" />
              <polygon points="225,82 220,90 230,90" fill="#2563eb" />
              <text x="232" y="88" fontSize="11" fontWeight="700" fill="#2563eb">
                +L
              </text>

              {/* Elevation View */}
              <text x="445" y="24" fontSize="13" fontWeight="700" fill="#1d4ed8">
                立面圖（Elevation）
              </text>
              <rect x="515" y="68" width="160" height="162" fill="#dbeafe" stroke="#1e3a8a" strokeWidth="2" />
              <rect x="515" y="50" width="160" height="18" fill="#bfdbfe" stroke="#1e3a8a" strokeWidth="2" />
              <line x1="495" y1="68" x2="495" y2="230" stroke="#64748b" strokeWidth="1.2" />
              <text x="486" y="152" textAnchor="end" fontSize="11" fontWeight="700" fill="#475569">
                h
              </text>
              <line x1="688" y1="50" x2="688" y2="68" stroke="#64748b" strokeWidth="1.2" />
              <text x="695" y="63" fontSize="11" fill="#475569">
                女兒牆 (hₚ−h)
              </text>
              <line x1="420" y1="175" x2="505" y2="175" stroke="#ea580c" strokeWidth="4" />
              <polygon points="505,175 493,168 493,182" fill="#ea580c" />
              <text x="435" y="162" fontSize="11" fontWeight="700" fill="#ea580c">
                q(z)
              </text>
              <line x1="595" y1="125" x2="595" y2="175" stroke="#2563eb" strokeWidth="2" />
              <polygon points="595,175 590,167 600,167" fill="#2563eb" />
              <text x="604" y="155" fontSize="11" fontWeight="700" fill="#2563eb">
                +V 向下
              </text>
              <line x1="425" y1="230" x2="720" y2="230" stroke="#475569" strokeWidth="2" />
              <text x="380" y="270" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#1e3a8a">
                逐表面法：各表面風力 p·A 沿朝建築內部之單位法向量 (nD, nL, nV) 分解為 F_D、F_L、F_V
              </text>
            </svg>
          </div>
        </div>
      </div>

      {SECTIONS.map((sec) => (
        <section
          key={sec.title}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h4 className="mb-2 text-xs font-bold text-slate-950 dark:text-white">{sec.title}</h4>
          {sec.intro && (
            <p className="mb-3 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {sec.intro}
            </p>
          )}
          {sec.rows && (
            <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {sec.rows.map(([k, desc]) => (
                <div key={k} className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[175px_1fr]">
                  <div className="font-mono font-semibold text-blue-700 dark:text-sky-400">{k}</div>
                  <div className="text-slate-700 dark:text-slate-300">{desc}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
};
