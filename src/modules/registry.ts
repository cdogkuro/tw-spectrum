export type ModuleId = 'seismic';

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
];

export function getModuleById(id: string): PlatformModuleMeta | undefined {
  return PLATFORM_MODULES.find((mod) => mod.id === id);
}
