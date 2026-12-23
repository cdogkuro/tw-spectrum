export type ModuleId = 'seismic' | 'wind' | 'frame' | 'fem3d' | 'dynamics' | 'shearwall' | 'steel' | 'pipe' | 'postcad';

export interface PlatformModuleMeta {
  id: ModuleId;
  code: string;
  name: string;
  shortName: string;
  codeStandard: string;
  folderPath: string;
  description: string;
  capabilities: string[];
  status: 'active';
}

/**
 * 工程計算平台模組註冊表
 * 未來新增模組時：
 * 1. 於 src/modules/<模組代號>/ 建立獨立模組資料夾（含專屬 components / engine / data / storage / types / utils）
 * 2. 在此陣列註冊模組中繼資料並於 src/App.tsx 掛載對應進入點元件
 * 所有註冊模組將自動共用 Firebase Google 登入、白名單權限控管、深淺色主題與 PWA 離線外殼。
 */
export const PLATFORM_MODULES: PlatformModuleMeta[] = [
  {
    id: 'seismic',
    code: '01',
    name: '台灣耐震設計反應譜及地震力計算系統',
    shortName: '耐震反應譜計算',
    codeStandard: '建築物耐震設計規範及解說（靜力分析法）',
    folderPath: 'src/modules/seismic/',
    description:
      '整合全臺鄉鎮市區震區係數（表 2-1）、臺北盆地微分區（表 2-6）、活動斷層近斷層包絡譜、Vs30 土層剪力波速判定（式 2-5a/b/c）、三水準水平與垂直地震力檢核、樓層豎向分配，以及十二章節 PDF／Word 完整計算書匯出。',
    capabilities: [
      '全臺震區、臺北盆地與近斷層包絡反應譜繪製',
      'Vs30 多層土層剪力波速與地盤分類計算',
      'V / V* / Vm 地震力檢核、地下室與垂直地震力計算',
      '樓層豎向分配、層剪力與傾倒力矩分析',
      '十二章節完整計算書（PDF / Word / CSV / PNG）匯出',
    ],
    status: 'active',
  },
  {
    id: 'wind',
    code: '02',
    name: '台灣建築物耐風設計風力計算系統',
    shortName: '耐風設計風力',
    codeStandard: '建築物耐風設計規範及解說（第 1～2 章）',
    folderPath: 'src/modules/wind/',
    description:
      '依據建築物耐風設計規範第 1～2 章，整合全臺本島縣市行政區與外島基本設計風速 V10(C)、地況與特殊地形係數 Kzt（表 2.3）、普通／柔性陣風反應因子 G/Gf、2.2 節解說公式與式 (2.1)/(2.2) 逐表面法、橫風與扭轉風力（2.10～2.11 節）、低矮建築物簡化法（2.13 節）以及 Word／CSV 報告匯出。',
    capabilities: [
      '本島各縣市行政區與外島 V10(C) 查詢、用途係數與地況參數',
      '一般法（2.2 解說公式／式 2.1-2.2 逐表面法／開放式結構）雙路徑檢核',
      '特殊地形加速 Kzt(z)、自訂各層樓高半半分配與女兒牆風力計算',
      'X／Y 正交來風順風、橫風、扭轉風力與第 2.12 節組合試算',
      '低矮建築物簡化法（h < 18 m）、互動風壓／風力圖表與 Word／CSV 匯出',
    ],
    status: 'active',
  },
  {
    id: 'frame',
    code: '03',
    name: '平面結構學解題系統',
    shortName: '平面結構學解題系統',
    codeStandard: '結構學（位移法・力法・能量法考題詳解）',
    folderPath: 'src/modules/frame/',
    description:
      '專為結構學教學與考試詳解設計之平面剛架分析引擎，支援任意節點、多跨多層剛架與連續梁、固定／鉸／滾支承、內鉸接與各式載重，即時輸出彎矩圖（BMD）、剪力圖（SFD）、軸力圖（AFD）、變形曲線與七大經典解法逐步推導。',
    capabilities: [
      '傾角變位法：固端彎矩、獨立側移模態、平衡方程式與聯立求解',
      '綜合彎矩分配法：遠端鉸修正、Hardy Cross 分配表與側移疊加',
      '結構矩陣法（直接勁度法）：局部／整體勁度矩陣、等值力與桿端力',
      '諧合變位法與最小功法：自動選取靜定基本結構、解析積分與贅力求解',
      '單位力法與卡氏第二定理：即時指定任意節點位移／轉角推導與交叉檢核',
    ],
    status: 'active',
  },
  {
    id: 'fem3d',
    code: '04',
    name: '3D 空間結構有限元素與反應譜分析系統',
    shortName: '3D 有限元素分析',
    codeStandard: '3D 空間剛架 FEM・模態特徵值・台灣耐震反應譜 (§3.6)',
    folderPath: 'src/modules/fem3d/',
    description:
      '採用 3D 空間 6 自由度梁柱有限元素、Guyan 動力靜力縮聚與 Jacobi 特徵值求解器，直接串接台灣耐震設計反應譜執行 CQC／SRSS 模態組合、100%+30% 正交地震力組合與規範 §3.6 動力基底剪力標定，並提供互動式 3D 振形動畫與內力色階雲圖。',
    capabilities: [
      '3D 參數化多層鋼構／RC 建築建模與偏心斜撐、退縮不規則範本庫',
      '6-DOF 空間梁柱有限元素剛度組裝與 Guyan 動力縮聚模態特徵值分析',
      '無縫串接台灣全臺震區、臺北盆地與地盤分類設計反應譜 (CQC / SRSS)',
      '耐震規範 §3.6 動力基底剪力標定 (0.8V / 0.9V)、90% 有效質量與 5‰ 層間變位檢核',
      '互動式 Three.js 3D 結構視窗：振形動態播放、變形雲圖、點選檢視 6 軸桿端內力',
    ],
    status: 'active',
  },
  {
    id: 'dynamics',
    code: '05',
    name: '結構動力學與振態反應譜分析系統',
    shortName: '結構動力與反應譜',
    codeStandard: '結構動力學・多層剪力屋架 [M]/[K]・串聯 01＋03 模組',
    folderPath: 'src/modules/dynamics/',
    description:
      '專為多層剪力屋架設計之結構動力學與振態疊加分析引擎，支援直接匯入 03 號模組剛架勁度與 01 號模組台灣耐震反應譜，自動組裝質量矩陣 [M] 與勁度矩陣 [K]、求解自然頻率、互動振形動畫、振態參與係數 Γ_n、正交性驗證及 SRSS／CQC 動力地震力組合。',
    capabilities: [
      '即時串聯 01 號模組台灣耐震反應譜參數與 03 號模組平面剛架凝聚勁度',
      '自動組裝 N×N 質量矩陣 [M] 與三對角勁度矩陣 [K]（支援直接 k_i 與柱 12EI/h³）',
      '精確特徵值分解：自然頻率、週期、振形正交性 [Φ]ᵀ[M][Φ] 與 KaTeX 矩陣詳解',
      '互動式單階／多階並排振形動畫，即時觀察軟弱層與高階鞭梢振動行為',
      'Der Kiureghian CQC 相關係數矩陣 [ρ_ij]、SRSS／CQC／01 靜力法與規範 §3.6 檢核',
    ],
    status: 'active',
  },
  {
    id: 'shearwall',
    code: '06',
    name: '剪力牆與深樑受力分析系統',
    shortName: '剪力牆與深樑',
    codeStandard: '剛性樓板剪力牆分配・Timoshenko 剪力變形・ACI 318 壓拉桿 (STM)',
    folderPath: 'src/modules/shearwall/',
    description:
      '獨立整合「剪力牆側向載重與扭轉分配」與「深樑 Timoshenko 變形及壓拉桿模式（STM）」兩大專題，支援多片正交剪力牆剛心 CR 計算、±5% 意外偏心扭矩分配、開裂有效勁度折減，以及深樑壓桿、拉桿、節點區強度檢核與互動 SVG 力學圖解。',
    capabilities: [
      '剛性樓板多片 X／Y 向剪力牆複合勁度（撓曲＋剪力）與剛心 CR 自動計算',
      '直接剪力與偏心／±5% 意外扭矩分配、傾倒彎矩、平均剪應力與層間變位角檢核',
      '互動式剪力牆平面配置圖：即時標示質心 CM、剛心 CR、偏心距與各牆剪力方向',
      'Timoshenko 含剪力變形深樑撓度計算與純彎曲（Euler-Bernoulli）對照分析',
      'ACI 318 / 台灣混凝土規範壓拉桿模式（STM）幾何桁架、壓桿／拉桿／節點區檢核與配筋估算',
    ],
    status: 'active',
  },
  {
    id: 'steel',
    code: '07',
    name: '鋼構造構件與抗彎接頭檢核系統',
    shortName: '鋼構造與接頭',
    codeStandard: '台灣鋼構造設計技術規範（LRFD）・混凝土規範 Ch.17',
    folderPath: 'src/modules/steel/',
    description:
      '內建台灣常用 H 型鋼（RH/BH）與箱型柱（BOX）斷面庫，支援 LRFD 壓彎雙軸互制比（PMM D/C Ratio）與側向扭轉挫屈（LTB）檢核，並整合梁柱抗彎剛接（含 RBS 削骨式接頭）、剪力接合、高強度螺栓群、焊道與柱底板（Base Plate）錨栓設計。',
    capabilities: [
      '台灣常用 RH／BH 型鋼與 BOX 箱型柱斷面庫（支援 SN490B／SM570M／A572Gr50 與自訂斷面）',
      'LRFD 雙軸壓彎互制（式 8.2-1a/b PMM）與側向扭轉挫屈（LTB）曲線、P-Mx 包絡線繪製',
      '梁柱剛接與 RBS 削骨式抗彎接頭檢核：塑性鉸 Mpr、強柱弱梁（SCWB）、柱腹板剪力區（Panel Zone）',
      '剪力板接合、偏心高強度螺栓群（F10T／A325／A490）向量法與角焊道（E70XX／E80XX）檢核',
      '柱底板（Base Plate）承壓應力、偏心拉拔錨栓設計與 Word／PDF 完整計算書匯出',
    ],
    status: 'active',
  },
  {
    id: 'pipe',
    code: '08',
    name: '埋地鋼管雙工況變形與結構檢核系統',
    shortName: '埋地鋼管變形檢核',
    codeStandard: 'AWWA M11・AASHTO LRFD（施工夯實／完工通車雙工況）',
    folderPath: 'src/modules/pipe/',
    description:
      '依據 AWWA M11 與 AASHTO LRFD 規範，整合明挖埋地鋼管「施工回填夯實階段」與「完工通車車輛經過階段」雙工況分析，同步完成修正愛荷華徑向變形率（Δx/D）、管壁環向壓應力、環向挫屈穩定（含地下水位浮力折減）、薄壁隆起（Peaking）評估與最小安全覆土厚度 Hmin 反算。',
    capabilities: [
      '雙工況同步檢核：施工夯實階段（靜壓／振動壓路機）與完工通車階段（HS20-44 / HL-93 及重車）',
      '修正愛荷華公式（Modified Iowa）：自動區分短期 DL1 與長期 DL2（僅乘覆土靜載重）',
      'AASHTO LRFD 衝擊係數 IM、應力擴散 LLDF 與同軸左右輪重疊自動合併判定',
      'AWWA M11 環向挫屈檢核（含地下水位浮力係數 Rw）、內建 Howard 回填土反力模數 E\' 互動查表',
      'Peaking 隆起風險警示（D/t > 120）、最小安全覆土 Hmin 反算、覆土敏感度曲線與 Word／CSV 匯出',
    ],
    status: 'active',
  },
  {
    id: 'postcad',
    code: '09',
    name: '結構配筋後處理與 CAD 繪圖系統 (POST-CAD)',
    shortName: '配筋後處理 CAD',
    codeStandard: '台灣混凝土結構設計規範（RC 梁柱配筋・ETABS / Midas Gen・DXF 出圖）',
    folderPath: 'src/modules/postcad/',
    description:
      '整合 FrameScope 結構配筋後處理工作台，支援 ETABS（.mdb/.accdb/.xlsx）與 Midas Gen（.mgt/.xlsx）模型及內力匯入、互動式 3D 結構視圖、台灣混凝土規範 RC 梁柱配筋檢核、RC05 梁柱配筋標準圖面預覽，以及 AutoCAD DXF 配筋圖與工程專案檔匯出。',
    capabilities: [
      'ETABS（.mdb/.accdb/.xlsx）與 Midas Gen（.mgt/.xlsx）結構模型、內力與配筋結果直接匯入',
      '互動式 Three.js 3D 結構視圖：樓層篩選、構件點選檢視彎矩／剪力／軸力包絡圖並快速定位配筋',
      '依台灣混凝土結構設計規範執行 RC 梁柱撓曲、剪力與耐震細部配筋重算（或切換 Midas 原配筋）',
      '即時預覽 RC05 梁柱配筋詳圖與鋼筋表，一鍵匯出標準圖層 AutoCAD DXF 配筋圖檔',
      '本機 IndexedDB 工程專案存檔管理、.fsp.json 專案檔匯入匯出與平台雲端同步整合',
    ],
    status: 'active',
  },
];

export function getModuleById(id: string): PlatformModuleMeta | undefined {
  return PLATFORM_MODULES.find((mod) => mod.id === id);
}
