import React from 'react';
import { BookOpen } from 'lucide-react';

const SECTIONS: Array<{
  title: string;
  intro?: string;
  rows?: Array<[string, string]>;
  note?: string;
}> = [
  {
    title: '二、基本設計與幾何參數',
    rows: [
      ['V10(C)', '地況 C、離地 10 m、50 年回歸期的基本設計風速，依所在地或附表選取，單位 m/s。'],
      ['I', '用途係數；依建築物重要性及用途分類選取（第一～三類 1.1、第四類 0.9、第五類 1.0）。'],
      ['terrain', '地況 A／B／C，控制 α、梯度高度 zg、紊流強度及風速垂直分布。'],
      ['h', '建築物高度；不含女兒牆高度。'],
      ['B', '垂直於目前來風方向的迎風面寬度。'],
      ['L', '平行於目前來風方向的建築深度。'],
      ['n_levels', '均分模式下的樓層數；程式以 h / n_levels 建立等樓高。'],
      [
        '自訂各層樓高',
        '由最下層往最高層依序輸入，各層以逗號分隔。筆數自動作為樓層數，樓高總和自動回填為 h；受風高度採上下樓層各半分擔，最高樓層僅取下方間距的一半。',
      ],
      ['parapet_height', '女兒牆高度；女兒牆頂端高度 hp = h + parapet_height。'],
    ],
  },
  {
    title: '三、動力與地形參數',
    rows: [
      ['X 向 fn / fa / ft', 'X 向來風的順風、橫風及扭轉向基本自然頻率。fn、fa 留白採經驗式 22.86/h；ft 留白採 1.3fn。'],
      ['Y 向 fn / fa / ft', 'Y 向來風之基本自然頻率；當 h ≥ 122 m 時應輸入動力分析值。'],
      ['beta (β)', '結構基本振態阻尼比，例如 0.02 代表 2%。'],
      ['H / Lh / x', '特殊地形高度、上風坡水平尺度及建築物距地形頂端距離；x 在上風側為負。'],
      ['地形條件確認', '只有確認 2.6 節突出、隔離（100H／3.22 km）及最陡坡來風條件後，程式才套用 Kzt。'],
    ],
  },
  {
    title: '四、封閉型式與內風壓',
    rows: [
      ['enclosed', '封閉式建築物，採表 2.17 的 ±(GCpi) = ±0.375。'],
      ['partial', '部分封閉式（±1.146）；正、負內壓須分成兩個完整載重案例。'],
      ['Vi / A0g', '大型無隔間區域內部體積與總開口面積，供式 (2.20) 計算內風壓折減係數 Ri。'],
      ['zh0', '影響正內壓的最高開口高度；正內壓 qi 可取 q(zh0)。'],
      ['open', '開放式建築物依式 (2.4) 輸入 Cf、Ac 與 zAc，不使用封閉牆面 Cp 路徑。'],
    ],
  },
  {
    title: '五、屋頂、低矮建築與開放式參數',
    rows: [
      ['roof_type / theta', '選擇平屋頂或斜屋頂；theta 為屋面與水平面夾角，供表 2.5 或表 2.24 雙線性內插。'],
      ['lambda (λ)', '低矮建築物高度與地況調整係數，由表 2.23 依 h 及地況內插。'],
      ['Cpc1～Cpc3', '低矮斜屋頂組合風壓係數，由表 2.24 依屋頂角度與來風方向選取。'],
      ['2.13 適用條件', '須同時滿足 h < 18 m、h/√(BL) < 3、0.2 ≤ L/B ≤ 5、近似矩形、封閉或部分封閉、剛性樓版及相對面積相近。'],
    ],
  },
  {
    title: '六、一般法計算路徑與逐表面 CSV 格式',
    intro:
      '「自動判斷」會在剛性樓版且相對迎、背風面面積相近時採用 2.2 節解說公式；否則自動改採式 (2.1)/(2.2) 逐表面法。逐表面每列格式：方向,名稱,z作用高度,q取值高度,面積,Cp,nD,nL,nV[,cp|net]',
    rows: [
      ['z作用高度', '表面合力的作用高度，用於彙整樓層力與傾倒彎矩。'],
      ['q取值高度', '迎風面通常取該表面頂端高度；背風面、側面與屋頂通常取 h。'],
      ['nD, nL, nV', '朝建築物內部的單位法向量，向量長度必須為 1。'],
      ['cp / net', '預設 cp 計算 q·G·Cp − qi·(GCpi)；net 用於已含陣風且不計內壓之淨係數 GCpn（如式 2.3 女兒牆）。'],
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
          本模組完整移植自「建築物耐風設計規範及解說」第 1～2 章之一般法（2.1～2.12 節）、逐表面法（式 2.1/2.2）、開放式結構（式 2.4）與低矮建築物簡化法（2.13 節）。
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
                女兒牆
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
                <div key={k} className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[170px_1fr]">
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
