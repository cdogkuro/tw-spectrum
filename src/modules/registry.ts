export type ModuleId = 'seismic' | 'wind' | 'frame';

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
];

export function getModuleById(id: string): PlatformModuleMeta | undefined {
  return PLATFORM_MODULES.find((mod) => mod.id === id);
}
