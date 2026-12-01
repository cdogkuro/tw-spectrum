export interface VersionHistoryEntry {
  version: string;
  date: string;
  summary: string;
  changes: string[];
}

export interface VersionInfoContent {
  currentVersion: string;
  releaseDate: string;
  author: string;
  semverTitle: string;
  semverDescription: string;
  changelog: VersionHistoryEntry[];
}

/** 系統語意化版本號（SemVer：主版本.次版本.修訂號），進版時請與 package.json 同步更新 */
export const APP_VERSION_NUMBER = '1.0.0';
export const APP_VERSION = `v${APP_VERSION_NUMBER}`;
export const APP_RELEASE_DATE = '2026-11-30';
export const APP_AUTHOR = '黃鴻祥';

/** 版本演進與更新紀錄（最新進版請置於陣列最上方） */
export const APP_CHANGELOG: VersionHistoryEntry[] = [
  {
    version: 'v1.0.0',
    date: '2026-11-30',
    summary: '正式版建立版本控管架構，完整涵蓋台灣耐震規範靜力分析、圖表視覺化與多格式計算書匯出。',
    changes: [
      '建立統一版本編號（v1.0.0）與版本紀錄視窗，同步標註於介面標頭、PDF／Word／純文字計算書及使用說明書。',
      '完成「左輸入、右輸出」雙欄作業版面，整合樓層數與自訂各層層高／層重輸入於左側面板。',
      '依規範 2.18 節解說自動區分一般工址、臺北盆地與近斷層工址，計算柱垂直地震力單位長度係數。',
      '依規範 2.16.2 節核算建築物之間隔檢核係數（0.6 × 1.4 × αy × Ra），並提供詳細參數匯總表。',
      '支援四欄立面與正規化疊合曲線 SVG 樓層地震力分佈圖、高解析度多頁 A4 PDF／Word 計算書匯出，以及離線 PWA 安裝與使用說明書 Word 匯出。',
    ],
  },
];

export const DEFAULT_VERSION_INFO_CONTENT: VersionInfoContent = {
  currentVersion: APP_VERSION,
  releaseDate: APP_RELEASE_DATE,
  author: APP_AUTHOR,
  semverTitle: '版號編碼規則（SemVer：v主版本.次版本.修訂號）',
  semverDescription:
    '主版本 (Major)：規範大幅改版或架構升級；次版本 (Minor)：新增分析模組或報表功能；修訂號 (Patch)：公式修正、介面微調或錯誤修復。本版本號亦會自動印記於匯出的 PDF、Word 計算書與使用說明書中，便於專案留存追溯。',
  changelog: APP_CHANGELOG,
};
