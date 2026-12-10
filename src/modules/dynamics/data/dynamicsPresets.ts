import type {
  ColumnEndCondition,
  DynamicsSpectrumConfig,
  ShearBuildingModel,
  StoryDynamicsInput,
} from '../types/dynamics';

export function computeColumnStoryStiffnessKNm(
  columnCount: number,
  columnE_MPa: number,
  columnI_cm4: number,
  heightM: number,
  endCondition: ColumnEndCondition
): number {
  const E_kPa = Math.max(100, columnE_MPa) * 1000; // MPa -> kN/m²
  const I_m4 = Math.max(1, columnI_cm4) * 1e-8; // cm⁴ -> m⁴
  const h = Math.max(0.5, heightM);
  const coeff = endCondition === 'fixed-pinned' ? 3 : 12;
  return Math.max(1, columnCount) * ((coeff * E_kPa * I_m4) / Math.pow(h, 3));
}

export function createDefaultSpectrumConfig(): DynamicsSpectrumConfig {
  return {
    city: '臺中市',
    district: '西屯區',
    village: '',
    soilType: 2,
    customSsD: 0.7,
    customS1D: 0.4,
    customSsM: 0.9,
    customS1M: 0.5,
    nearFaultEnabled: false,
    faultSelections: [],
    buildingClass: '第四類',
    structuralSystemId: 'mf_1_2', // RC 特殊抗彎矩構架 R=4.8
    customR: 4.8,
    alphaY: 1.5,
    dampingPct: 5,
    periodMethod: 'concrete',
    isRegularBuilding: true,
    includeModesCount: 3,
    normalizeMode: 'top_one',
    combinationMethod: 'CQC',
  };
}

export interface DynamicsPreset {
  id: string;
  name: string;
  badge: string;
  description: string;
  createModel: () => ShearBuildingModel;
}

function makeStory(
  idx: number,
  total: number,
  heightM: number,
  weightKN: number,
  stiffnessKNm: number,
  columnCount = 4,
  columnE_MPa = 24700,
  columnI_cm4 = 675000,
  endCondition: ColumnEndCondition = 'fixed-fixed'
): StoryDynamicsInput {
  return {
    id: `S${idx + 1}`,
    label: idx === total - 1 ? `${idx + 1}F (RF)` : `${idx + 1}F`,
    heightM,
    weightKN,
    stiffnessKNm,
    columnCount,
    columnE_MPa,
    columnI_cm4,
    endCondition,
  };
}

export const DYNAMICS_PRESETS: DynamicsPreset[] = [
  {
    id: 'textbook_3f_shear',
    name: '經典 3F 均勻剪力屋架（結構動力學考題標準）',
    badge: '3F · 經典考題',
    description:
      '三層均勻剪力屋架（W = 1,200 kN/層、k = 120,000 kN/m），便於對照手算 [M]、[K] 特徵值、振形正交性與台灣反應譜 SRSS／CQC 組合。',
    createModel: () => ({
      title: '經典 3F 均勻剪力屋架（台中西屯）',
      description: '3 層規則 RC 剪力屋架，對照動力特徵值與規範 §3.3 總橫力標定（規則 ≥ 90% Vd）。',
      unitSystem: 'kN-m',
      stiffnessInputMode: 'direct',
      stories: [
        makeStory(0, 3, 3.6, 1200, 140000, 4, 24700, 675000),
        makeStory(1, 3, 3.3, 1200, 120000, 4, 24700, 540000),
        makeStory(2, 3, 3.3, 980, 100000, 4, 24700, 450000),
      ],
      spectrumConfig: {
        ...createDefaultSpectrumConfig(),
        city: '臺中市',
        district: '西屯區',
        includeModesCount: 3,
      },
      sourceLink: { fromModule: 'preset', sourceName: '經典 3F 均勻剪力屋架' },
    }),
  },
  {
    id: 'soft_first_story_5f',
    name: '5F 軟弱底層騎樓 RC 建築（不規則勁度突變）',
    badge: '5F · 軟弱底層',
    description:
      '1F 挑高 4.5m 且柱勁度偏弱（軟弱層效應），展示第 1 振態變形集中於 1F 與 §3.3 不規則建築 100% Vd 動力標定差異。',
    createModel: () => ({
      title: '5F 軟弱底層 RC 建築（台北信義）',
      description: '1F 挑高騎樓導致層勁度僅為 2F 之 55%，示範軟弱層層間變位角檢核。',
      unitSystem: 'tf-m',
      stiffnessInputMode: 'column',
      stories: [
        makeStory(
          0,
          5,
          4.5,
          2400,
          computeColumnStoryStiffnessKNm(6, 24700, 1080000, 4.5, 'fixed-fixed'),
          6,
          24700,
          1080000
        ),
        makeStory(
          1,
          5,
          3.4,
          2200,
          computeColumnStoryStiffnessKNm(6, 24700, 1080000, 3.4, 'fixed-fixed'),
          6,
          24700,
          1080000
        ),
        makeStory(
          2,
          5,
          3.4,
          2100,
          computeColumnStoryStiffnessKNm(6, 24700, 810000, 3.4, 'fixed-fixed'),
          6,
          24700,
          810000
        ),
        makeStory(
          3,
          5,
          3.4,
          2000,
          computeColumnStoryStiffnessKNm(6, 24700, 675000, 3.4, 'fixed-fixed'),
          6,
          24700,
          675000
        ),
        makeStory(
          4,
          5,
          3.4,
          1650,
          computeColumnStoryStiffnessKNm(6, 24700, 540000, 3.4, 'fixed-fixed'),
          6,
          24700,
          540000
        ),
      ],
      spectrumConfig: {
        ...createDefaultSpectrumConfig(),
        city: '臺北市',
        district: '信義區',
        soilType: 2,
        isRegularBuilding: false,
        includeModesCount: 5,
      },
      sourceLink: { fromModule: 'preset', sourceName: '5F 軟弱底層 RC 建築' },
    }),
  },
  {
    id: 'steel_8f_office',
    name: '8F 鋼構辦公大樓（高階模態鞭梢效應）',
    badge: '8F · 鋼構高樓',
    description:
      '8 層柔韌鋼構架（T1 ≈ 1.0 s），清晰觀察第 2、第 3 階高階振態對高樓層剪力貢獻與 90% 有效模態質量檢核。',
    createModel: () => ({
      title: '8F 鋼構辦公大樓（高雄鼓山）',
      description: '8 層鋼構造特殊抗彎矩構架，比較高階振態 CQC 組合與靜力豎向分配差異。',
      unitSystem: 'kN-m',
      stiffnessInputMode: 'direct',
      stories: [
        makeStory(0, 8, 4.2, 3200, 260000, 8, 200000, 95000),
        makeStory(1, 8, 3.6, 3000, 240000, 8, 200000, 85000),
        makeStory(2, 8, 3.6, 3000, 220000, 8, 200000, 80000),
        makeStory(3, 8, 3.6, 2850, 200000, 8, 200000, 72000),
        makeStory(4, 8, 3.6, 2850, 175000, 8, 200000, 64000),
        makeStory(5, 8, 3.6, 2700, 150000, 8, 200000, 56000),
        makeStory(6, 8, 3.6, 2700, 125000, 8, 200000, 48000),
        makeStory(7, 8, 3.6, 2200, 95000, 8, 200000, 38000),
      ],
      spectrumConfig: {
        ...createDefaultSpectrumConfig(),
        city: '高雄市',
        district: '鼓山區',
        soilType: 3,
        structuralSystemId: 'mf_1_1',
        alphaY: 1.2,
        periodMethod: 'steel',
        dampingPct: 3,
        includeModesCount: 6,
      },
      sourceLink: { fromModule: 'preset', sourceName: '8F 鋼構辦公大樓' },
    }),
  },
  {
    id: 'close_modes_2f_appendage',
    name: '2F＋屋頂突出物（相近頻率 CQC vs SRSS 差異示範）',
    badge: '3F · 相近頻率',
    description:
      '頂層水塔／突出物質量輕且頻率接近主結構第 1 振態，刻意凸顯 CQC 相關係數 ρ_12 顯著大於 0 時與 SRSS 的差異。',
    createModel: () => ({
      title: '2F 主結構＋輕質屋頂突出物（頻率耦合）',
      description: '主結構與屋頂突出物頻率調諧接近，示範 CQC 交叉相關項之重要性。',
      unitSystem: 'kN-m',
      stiffnessInputMode: 'direct',
      stories: [
        makeStory(0, 3, 3.8, 1800, 120000, 4, 24700, 650000),
        makeStory(1, 3, 3.5, 1600, 95000, 4, 24700, 520000),
        makeStory(2, 3, 3.0, 120, 3600, 2, 200000, 4200),
      ],
      spectrumConfig: {
        ...createDefaultSpectrumConfig(),
        city: '花蓮縣',
        district: '花蓮市',
        soilType: 2,
        dampingPct: 5,
        isRegularBuilding: false,
        includeModesCount: 3,
      },
      sourceLink: { fromModule: 'preset', sourceName: '屋頂突出物相近頻率模型' },
    }),
  },
];

export const DEFAULT_DYNAMICS_MODEL: ShearBuildingModel = DYNAMICS_PRESETS[0].createModel();
