import type { FrameMember, FrameModel, FrameNode, MemberLoad, NodalLoad, SupportType } from '../types/frame';

export interface FramePresetItem {
  id: string;
  name: string;
  subtitle: string;
  examTag: string;
  model: FrameModel;
}

export const FRAME_PRESETS: FramePresetItem[] = [
  {
    id: 'symmetric-portal',
    name: '對稱門型剛架（無側移）',
    subtitle: '固定端支承・梁受均佈載重・3次靜不定',
    examTag: '經典入門',
    model: {
      title: '對稱門型剛架（無側移）',
      description: '柱高 4 m（I）、梁跨 6 m（2I），A、D 為固定端，橫梁 BC 受均佈載重 w = 24 kN/m。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 2000000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'fixed' },
        { id: 'B', x: 0, y: 4, support: 'free' },
        { id: 'C', x: 6, y: 4, support: 'free' },
        { id: 'D', x: 6, y: 0, support: 'fixed' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
        { id: 'BC', startNodeId: 'B', endNodeId: 'C', iRel: 2, aRel: 1 },
        { id: 'CD', startNodeId: 'C', endNodeId: 'D', iRel: 1, aRel: 1 },
      ],
      nodalLoads: [],
      memberLoads: [
        { id: 'ml-1', memberId: 'BC', type: 'udl', direction: 'global_y', w: 24 },
      ],
      displacementQuery: { nodeId: 'B', dof: 'theta' },
    },
  },
  {
    id: 'sway-portal-mixed',
    name: '有側移門型剛架（固定＋鉸支）',
    subtitle: '側向集中力＋梁均佈載重・2次靜不定',
    examTag: '國考高頻',
    model: {
      title: '有側移門型剛架（固定端＋鉸支承）',
      description: '柱高 4 m、梁跨 6 m，A 為固定端、D 為鉸支承；B 點受水平力 30 kN，BC 梁受均佈載重 18 kN/m。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 2000000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'fixed' },
        { id: 'B', x: 0, y: 4, support: 'free' },
        { id: 'C', x: 6, y: 4, support: 'free' },
        { id: 'D', x: 6, y: 0, support: 'pin' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
        { id: 'BC', startNodeId: 'B', endNodeId: 'C', iRel: 1.5, aRel: 1 },
        { id: 'CD', startNodeId: 'C', endNodeId: 'D', iRel: 1, aRel: 1 },
      ],
      nodalLoads: [
        { id: 'nl-1', nodeId: 'B', fx: 30, fy: 0, mz: 0 },
      ],
      memberLoads: [
        { id: 'ml-1', memberId: 'BC', type: 'udl', direction: 'global_y', w: 18 },
      ],
      displacementQuery: { nodeId: 'B', dof: 'ux' },
    },
  },
  {
    id: 'two-span-beam',
    name: '兩跨連續梁（固定＋雙滾支）',
    subtitle: '跨中集中力＋均佈載重・2次靜不定',
    examTag: '彎矩分配',
    model: {
      title: '兩跨連續梁',
      description: 'AB 跨長 6 m（I）受中點集中力 60 kN，BC 跨長 8 m（2I）受均佈載重 20 kN/m，A 固定端，B、C 滾支承。',
      unitSystem: 'kN-m',
      baseEI: 25000,
      baseEA: 2500000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'fixed_y' },
        { id: 'B', x: 6, y: 0, support: 'roller_x' },
        { id: 'C', x: 14, y: 0, support: 'roller_x' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
        { id: 'BC', startNodeId: 'B', endNodeId: 'C', iRel: 2, aRel: 1 },
      ],
      nodalLoads: [],
      memberLoads: [
        { id: 'ml-1', memberId: 'AB', type: 'point', direction: 'global_y', w: 60, a: 3 },
        { id: 'ml-2', memberId: 'BC', type: 'udl', direction: 'global_y', w: 20 },
      ],
      displacementQuery: { nodeId: 'B', dof: 'theta' },
    },
  },
  {
    id: 'unequal-leg-frame',
    name: '不等高腳門型剛架（雙鉸支承）',
    subtitle: '左柱 4m、右柱 6m・1次靜不定有側移',
    examTag: '研究所題',
    model: {
      title: '不等高腳門型剛架（雙鉸支承）',
      description: '左柱 AB 高 4 m，右柱 CD 高 6 m，橫梁 BC 長 6 m（2I）受偏心集中力 50 kN（距 B 點 2 m）。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 2000000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 2, support: 'pin' },
        { id: 'B', x: 0, y: 6, support: 'free' },
        { id: 'C', x: 6, y: 6, support: 'free' },
        { id: 'D', x: 6, y: 0, support: 'pin' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
        { id: 'BC', startNodeId: 'B', endNodeId: 'C', iRel: 2, aRel: 1 },
        { id: 'CD', startNodeId: 'C', endNodeId: 'D', iRel: 1, aRel: 1 },
      ],
      nodalLoads: [],
      memberLoads: [
        { id: 'ml-1', memberId: 'BC', type: 'point', direction: 'global_y', w: 50, a: 2 },
      ],
      displacementQuery: { nodeId: 'C', dof: 'ux' },
    },
  },
  {
    id: 'two-bay-frame',
    name: '兩跨單層剛架（側力＋均佈載重）',
    subtitle: '三固定柱・多跨綜合彎矩分配與側移',
    examTag: '多跨剛架',
    model: {
      title: '兩跨單層平面剛架',
      description: '兩跨各 5 m、柱高 4 m，底端固定支承；頂部受水平側力 40 kN 與左跨均佈載重 20 kN/m。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 2000000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'fixed' },
        { id: 'B', x: 5, y: 0, support: 'fixed' },
        { id: 'C', x: 10, y: 0, support: 'fixed' },
        { id: 'D', x: 0, y: 4, support: 'free' },
        { id: 'E', x: 5, y: 4, support: 'free' },
        { id: 'F', x: 10, y: 4, support: 'free' },
      ],
      members: [
        { id: 'AD', startNodeId: 'A', endNodeId: 'D', iRel: 1, aRel: 1 },
        { id: 'BE', startNodeId: 'B', endNodeId: 'E', iRel: 1.5, aRel: 1 },
        { id: 'CF', startNodeId: 'C', endNodeId: 'F', iRel: 1, aRel: 1 },
        { id: 'DE', startNodeId: 'D', endNodeId: 'E', iRel: 2, aRel: 1 },
        { id: 'EF', startNodeId: 'E', endNodeId: 'F', iRel: 2, aRel: 1 },
      ],
      nodalLoads: [
        { id: 'nl-1', nodeId: 'D', fx: 40, fy: 0, mz: 0 },
      ],
      memberLoads: [
        { id: 'ml-1', memberId: 'DE', type: 'udl', direction: 'global_y', w: 20 },
        { id: 'ml-2', memberId: 'EF', type: 'udl', direction: 'global_y', w: 12 },
      ],
      displacementQuery: { nodeId: 'D', dof: 'ux' },
    },
  },
  {
    id: 'cantilever-L-frame',
    name: '靜定懸臂 L 型剛架（單位力／卡氏定理）',
    subtitle: '靜定結構・精確推導自由端水平／垂直位移',
    examTag: '位移計算',
    model: {
      title: '靜定懸臂 L 型剛架',
      description: '柱 AB 高 4 m（I）、懸臂梁 BC 長 5 m（2I），A 為固定端，C 自由端受垂直集中力 30 kN 及梁上均佈載重 10 kN/m。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 2000000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'fixed' },
        { id: 'B', x: 0, y: 4, support: 'free' },
        { id: 'C', x: 5, y: 4, support: 'free' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
        { id: 'BC', startNodeId: 'B', endNodeId: 'C', iRel: 2, aRel: 1 },
      ],
      nodalLoads: [
        { id: 'nl-1', nodeId: 'C', fx: 0, fy: -30, mz: 0 },
      ],
      memberLoads: [
        { id: 'ml-1', memberId: 'BC', type: 'udl', direction: 'global_y', w: 10 },
      ],
      displacementQuery: { nodeId: 'C', dof: 'uy' },
    },
  },
  {
    id: 'spring-supported-beam',
    name: '彈性支承梁（垂直固定端＋軸力與抗彎彈簧）',
    subtitle: '垂直牆面固定・右端含垂直軸力彈簧與抗彎彈簧・2次靜不定',
    examTag: '彈簧支承',
    model: {
      title: '彈性支承梁（軸力＋抗彎彈簧）',
      description: '梁 AB 長 6 m（EI = 20,000 kN·m²），左端 A 為垂直牆面固定端，右端 B 設有垂直軸力彈簧 ky = 2,000 kN/m 與抗彎彈簧 kθ = 10,000 kN·m/rad，全跨受均佈載重 24 kN/m。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 2000000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'fixed_y' },
        { id: 'B', x: 6, y: 0, support: 'free', springKy: 2000, springKtheta: 10000 },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
      ],
      nodalLoads: [],
      memberLoads: [
        { id: 'ml-1', memberId: 'AB', type: 'udl', direction: 'global_y', w: 24 },
      ],
      displacementQuery: { nodeId: 'B', dof: 'uy' },
    },
  },
  {
    id: 'rigid-beam-portal',
    name: '剛性梁門型剛架（EI = ∞ 剪力屋架）',
    subtitle: '橫梁抗彎剛度無限大（EI = ∞）・固定＋鉸支側移分析',
    examTag: '剛性桿題',
    model: {
      title: '剛性梁門型剛架（EI = ∞）',
      description: '柱 AB、CD 高 4 m（I），橫梁 BC 長 6 m 為剛性桿（EI = ∞，不發生彎曲變形）；A 為固定端、D 為鉸支承，B 點受水平力 30 kN 且梁受均佈載重 18 kN/m。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 2000000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'fixed' },
        { id: 'B', x: 0, y: 4, support: 'free' },
        { id: 'C', x: 6, y: 4, support: 'free' },
        { id: 'D', x: 6, y: 0, support: 'pin' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
        { id: 'BC', startNodeId: 'B', endNodeId: 'C', iRel: 2, aRel: 1, isRigid: true },
        { id: 'CD', startNodeId: 'C', endNodeId: 'D', iRel: 1, aRel: 1 },
      ],
      nodalLoads: [
        { id: 'nl-1', nodeId: 'B', fx: 30, fy: 0, mz: 0 },
      ],
      memberLoads: [
        { id: 'ml-1', memberId: 'BC', type: 'udl', direction: 'global_y', w: 18 },
      ],
      displacementQuery: { nodeId: 'B', dof: 'ux' },
    },
  },
  {
    id: 'beam-with-tie-rod',
    name: '懸臂梁＋斜拉軸力桿（計軸向變形）',
    subtitle: '梁柱彎曲＋軸力桿軸向伸長（EA）・1次靜不定複合結構',
    examTag: '軸力桿題',
    model: {
      title: '懸臂梁＋斜拉軸力桿（計軸向變形 EA）',
      description: '水平梁 AB 長 6 m（EI = 20,000 kN·m²），A 為垂直牆面固定端；斜拉軸力桿 BC 連接 B(6,0) 與上方鉸支承 C(0,4)，考慮軸向變形（EA = 80,000 kN），梁受均佈載重 12 kN/m 與 B 點集中力 30 kN。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 80000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'fixed_y' },
        { id: 'B', x: 6, y: 0, support: 'free' },
        { id: 'C', x: 0, y: 4, support: 'pin' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
        { id: 'BC', startNodeId: 'B', endNodeId: 'C', iRel: 1, aRel: 1, isAxial: true },
      ],
      nodalLoads: [
        { id: 'nl-1', nodeId: 'B', fx: 0, fy: -30, mz: 0 },
      ],
      memberLoads: [
        { id: 'ml-1', memberId: 'AB', type: 'udl', direction: 'global_y', w: 12 },
      ],
      displacementQuery: { nodeId: 'B', dof: 'uy' },
    },
  },
  {
    id: 'symbolic-beam-P-w',
    name: '代數載重梁（集中力 P＋均佈載重 w）',
    subtitle: '固定－滾支梁・線性疊加自動輸出 P, w 精確分數解析解',
    examTag: '代數解題',
    model: {
      title: '代數載重範例：固定－滾支梁（集中力 P＋均佈載重 w）',
      description: '跨度 L = 6 m 之固定－滾支梁，同時承受跨中集中載重 P 與全跨均佈載重 w，自動輸出以 P、w 與 EI₀ 表示之精確分數代數解。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 1e7,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'fixed_y' },
        { id: 'B', x: 6, y: 0, support: 'roller_x' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
      ],
      nodalLoads: [],
      memberLoads: [
        { id: 'ml-1', memberId: 'AB', type: 'point', direction: 'global_y', w: 1, wExpr: 'P', a: 3 },
        { id: 'ml-2', memberId: 'AB', type: 'udl', direction: 'global_y', w: 1, wExpr: 'w' },
      ],
      symbolicValues: { P: 1, w: 1 },
      displacementQuery: { nodeId: 'B', dof: 'theta' },
    },
  },
  {
    id: 'x_braced_tension_only_portal',
    name: 'X 型拉桿斜撐剛架（只受拉桿件）',
    subtitle: '雙鉸門型剛架配對角只受拉拉桿・靜不定度 3→2 剛度退化與贅力詳解',
    examTag: '非線性・只受拉',
    model: {
      title: 'X 型拉桿斜撐剛架（只受拉桿件）',
      description:
        '雙鉸門型剛架於對角增設兩根「只受拉桿件」AC 與 DB；受向右水平力 100 kN 時，AC 拉緊受力，DB 受壓鬆弛退出（N = 0），靜不定度由 3 次退化為 2 次，可完整展開力法贅力與節點變位詳解。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 200000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'pin' },
        { id: 'B', x: 0, y: 4, support: 'free' },
        { id: 'C', x: 6, y: 4, support: 'free' },
        { id: 'D', x: 6, y: 0, support: 'pin' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
        { id: 'BC', startNodeId: 'B', endNodeId: 'C', iRel: 2, aRel: 1 },
        { id: 'DC', startNodeId: 'D', endNodeId: 'C', iRel: 1, aRel: 1 },
        { id: 'AC', startNodeId: 'A', endNodeId: 'C', iRel: 1, aRel: 1, isAxial: true, tensionOnly: true },
        { id: 'DB', startNodeId: 'D', endNodeId: 'B', iRel: 1, aRel: 1, isAxial: true, tensionOnly: true },
      ],
      nodalLoads: [{ id: 'nl-1', nodeId: 'B', fx: 100, fy: 0, mz: 0 }],
      memberLoads: [],
      displacementQuery: { nodeId: 'B', dof: 'ux' },
    },
  },
  {
    id: 'gerber-influence-beam',
    name: 'Gerber 複式梁（含內鉸接・影響線經典）',
    subtitle: '靜定多跨懸伸複式梁（14m）・反力／剪力／彎矩影響線與卡車載重',
    examTag: '影響線經典',
    model: {
      title: 'Gerber 複式梁（含內鉸接・影響線經典）',
      description:
        'A(0m) 鉸支承、B(6m) 滾支承、C(8m) 內部鉸接、D(14m) 滾支承之靜定複式梁；適合於「影響線分析」分頁觀察分段直線影響線、內鉸接轉折點、斷面剪力 1.000 跳躍與移動卡車最不利位置。',
      unitSystem: 'kN-m',
      baseEI: 25000,
      baseEA: 2500000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'pin' },
        { id: 'B', x: 6, y: 0, support: 'roller_x' },
        { id: 'C', x: 8, y: 0, support: 'free', internalJoint: 'hinge' },
        { id: 'D', x: 14, y: 0, support: 'roller_x' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
        { id: 'BC', startNodeId: 'B', endNodeId: 'C', iRel: 1, aRel: 1 },
        { id: 'CD', startNodeId: 'C', endNodeId: 'D', iRel: 1, aRel: 1 },
      ],
      nodalLoads: [],
      memberLoads: [
        { id: 'ml-1', memberId: 'AB', type: 'udl', direction: 'global_y', w: 12 },
        { id: 'ml-2', memberId: 'CD', type: 'point', direction: 'global_y', w: 60, a: 3 },
      ],
      displacementQuery: { nodeId: 'C', dof: 'uy' },
    },
  },
  {
    id: 'semi-rigid-portal-frame',
    name: '半剛接門型鋼構架（梁柱旋轉彈簧）',
    subtitle: '梁柱接點設半剛接 kθ=15000（固接率 50%）・彎矩重分配與轉角折點',
    examTag: '半剛接範例',
    model: {
      title: '半剛接門型鋼構架（梁柱旋轉彈簧 kθ）',
      description:
        '單跨門型構架（跨度 6 m、柱高 4 m），橫梁 BC 兩端採半剛接旋轉彈簧 kθ = 15000 kN·m/rad（固接率 p = 50%）；可觀察接點處彎矩重分配與變形曲線之相對轉角折點 Δθ = M/kθ。',
      unitSystem: 'kN-m',
      baseEI: 20000,
      baseEA: 2000000,
      ignoreAxialDeformation: true,
      nodes: [
        { id: 'A', x: 0, y: 0, support: 'fixed' },
        { id: 'B', x: 0, y: 4, support: 'free' },
        { id: 'C', x: 6, y: 4, support: 'free' },
        { id: 'D', x: 6, y: 0, support: 'fixed' },
      ],
      members: [
        { id: 'AB', startNodeId: 'A', endNodeId: 'B', iRel: 1, aRel: 1 },
        {
          id: 'BC',
          startNodeId: 'B',
          endNodeId: 'C',
          iRel: 1.5,
          aRel: 1,
          releaseStart: 'semi_rigid',
          semiRigidKthetaStart: 15000,
          releaseEnd: 'semi_rigid',
          semiRigidKthetaEnd: 15000,
        },
        { id: 'CD', startNodeId: 'C', endNodeId: 'D', iRel: 1, aRel: 1 },
      ],
      nodalLoads: [{ id: 'nl-1', nodeId: 'B', fx: 30, fy: 0, mz: 0 }],
      memberLoads: [
        { id: 'ml-1', memberId: 'BC', type: 'udl', direction: 'global_y', w: 24 },
      ],
      displacementQuery: { nodeId: 'B', dof: 'ux' },
    },
  },
];

export const DEFAULT_FRAME_MODEL: FrameModel = FRAME_PRESETS[1].model;

function nodeLabel(index: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (index < letters.length) return letters[index];
  const first = letters[Math.floor(index / letters.length) - 1] ?? 'N';
  const second = letters[index % letters.length] ?? '0';
  return `${first}${second}`;
}

export interface PortalBuilderParams {
  bays: number;
  stories: number;
  bayWidth: number;
  storyHeight: number;
  baseSupport: SupportType;
  colIRel: number;
  beamIRel: number;
  colRigid?: boolean;
  beamRigid?: boolean;
  beamUdl: number;
  lateralForce: number;
}

export function generatePortalFrame(params: PortalBuilderParams): FrameModel {
  const bays = Math.max(1, Math.min(4, Math.round(params.bays)));
  const stories = Math.max(1, Math.min(3, Math.round(params.stories)));
  const L = Math.max(1, params.bayWidth);
  const H = Math.max(1, params.storyHeight);

  const nodes: FrameNode[] = [];
  const grid: string[][] = []; // grid[story][col]
  let idx = 0;

  for (let s = 0; s <= stories; s++) {
    const row: string[] = [];
    for (let c = 0; c <= bays; c++) {
      const id = nodeLabel(idx++);
      nodes.push({
        id,
        x: Number((c * L).toFixed(3)),
        y: Number((s * H).toFixed(3)),
        support: s === 0 ? params.baseSupport : 'free',
      });
      row.push(id);
    }
    grid.push(row);
  }

  const members: FrameMember[] = [];
  const memberLoads: MemberLoad[] = [];
  const nodalLoads: NodalLoad[] = [];

  // Columns
  for (let s = 0; s < stories; s++) {
    for (let c = 0; c <= bays; c++) {
      const start = grid[s][c];
      const end = grid[s + 1][c];
      members.push({
        id: `${start}${end}`,
        startNodeId: start,
        endNodeId: end,
        iRel: Math.max(0.1, params.colIRel),
        aRel: 1,
        isRigid: params.colRigid ? true : undefined,
      });
    }
  }

  // Beams
  let mlIdx = 1;
  for (let s = 1; s <= stories; s++) {
    for (let c = 0; c < bays; c++) {
      const start = grid[s][c];
      const end = grid[s][c + 1];
      const memberId = `${start}${end}`;
      members.push({
        id: memberId,
        startNodeId: start,
        endNodeId: end,
        iRel: Math.max(0.1, params.beamIRel),
        aRel: 1,
        isRigid: params.beamRigid ? true : undefined,
      });
      if (Math.abs(params.beamUdl) > 1e-9) {
        memberLoads.push({
          id: `ml-${mlIdx++}`,
          memberId,
          type: 'udl',
          direction: 'global_y',
          w: params.beamUdl,
        });
      }
    }
  }

  // Lateral forces on left-side nodes at each elevated floor
  if (Math.abs(params.lateralForce) > 1e-9) {
    for (let s = 1; s <= stories; s++) {
      nodalLoads.push({
        id: `nl-${s}`,
        nodeId: grid[s][0],
        fx: params.lateralForce,
        fy: 0,
        mz: 0,
      });
    }
  }

  const colDesc = params.colRigid ? '柱 EI=∞（剛性）' : `柱 I=${params.colIRel}`;
  const beamDesc = params.beamRigid ? '梁 EI=∞（剛性）' : `梁 I=${params.beamIRel}`;

  return {
    title: `${bays} 跨 ${stories} 層平面剛架${params.beamRigid ? '（剛性梁 EI=∞）' : params.colRigid ? '（剛性柱 EI=∞）' : ''}`,
    description: `跨距 ${L} m、層高 ${H} m，${colDesc}、${beamDesc}。`,
    unitSystem: 'kN-m',
    baseEI: 20000,
    baseEA: 2000000,
    ignoreAxialDeformation: true,
    nodes,
    members,
    nodalLoads,
    memberLoads,
    displacementQuery: { nodeId: grid[stories][0], dof: 'ux' },
  };
}

export interface BeamBuilderParams {
  spans: number;
  spanLength: number;
  leftSupport: SupportType;
  rightSupport: SupportType;
  udl: number;
  midPointLoad: number;
}

export function generateContinuousBeam(params: BeamBuilderParams): FrameModel {
  const spans = Math.max(1, Math.min(4, Math.round(params.spans)));
  const L = Math.max(1, params.spanLength);

  const nodes: FrameNode[] = [];
  for (let i = 0; i <= spans; i++) {
    const support: SupportType =
      i === 0 ? params.leftSupport : i === spans ? params.rightSupport : 'roller_x';
    nodes.push({
      id: nodeLabel(i),
      x: Number((i * L).toFixed(3)),
      y: 0,
      support,
    });
  }

  const members: FrameMember[] = [];
  const memberLoads: MemberLoad[] = [];
  let mlIdx = 1;

  for (let i = 0; i < spans; i++) {
    const start = nodes[i].id;
    const end = nodes[i + 1].id;
    const memberId = `${start}${end}`;
    members.push({
      id: memberId,
      startNodeId: start,
      endNodeId: end,
      iRel: 1,
      aRel: 1,
    });
    if (Math.abs(params.udl) > 1e-9) {
      memberLoads.push({
        id: `ml-${mlIdx++}`,
        memberId,
        type: 'udl',
        direction: 'global_y',
        w: params.udl,
      });
    }
    if (Math.abs(params.midPointLoad) > 1e-9 && i === 0) {
      memberLoads.push({
        id: `ml-${mlIdx++}`,
        memberId,
        type: 'point',
        direction: 'global_y',
        w: params.midPointLoad,
        a: Number((L / 2).toFixed(3)),
      });
    }
  }

  const queryNode = spans >= 2 ? nodes[1].id : nodes[nodes.length - 1].id;

  return {
    title: `${spans} 跨連續梁`,
    description: `每跨長 ${L} m，均佈載重 ${params.udl} kN/m。`,
    unitSystem: 'kN-m',
    baseEI: 20000,
    baseEA: 2000000,
    ignoreAxialDeformation: true,
    nodes,
    members,
    nodalLoads: [],
    memberLoads,
    displacementQuery: { nodeId: queryNode, dof: 'theta' },
  };
}

export type TrussType =
  | 'pratt'
  | 'howe'
  | 'warren'
  | 'k_truss'
  | 'x_braced'
  | 'pitched'
  | 'cantilever';

export type TrussLoadLocation = 'bottom' | 'top' | 'mid_bottom' | 'tip';

export interface TrussBuilderParams {
  trussType: TrussType;
  /** Number of panels (2~8; pitched snaps to even 2~8, k_truss snaps to even 4~8) */
  panels: number;
  /** Width of each panel a (m) */
  panelWidth: number;
  /** Height of truss H (m) */
  height: number;
  /** Relative axial stiffness A / A_0 for upper & lower chords */
  chordARel: number;
  /** Relative axial stiffness A / A_0 for web members (verticals & diagonals) */
  webARel: number;
  /** Support condition: pin+roller (determinate) or pin+pin (1° externally indeterminate) */
  supportMode: 'pin_roller' | 'pin_pin';
  /** Downward nodal load P (kN or tf; positive = downward) */
  nodalLoad: number;
  /** Where vertical nodal loads are applied */
  loadLocation: TrussLoadLocation;
  /** Optional horizontal nodal load Fx (+X rightward) */
  horizontalLoad?: number;
}

const TRUSS_TYPE_LABELS: Record<TrussType, string> = {
  pratt: '普拉特桁架 (Pratt)',
  howe: '豪式桁架 (Howe)',
  warren: '華倫桁架 (Warren)',
  k_truss: 'K 型桁架 (K-Truss)',
  x_braced: '交叉斜桿桁架 (X-Braced)',
  pitched: '山型屋頂桁架 (Pitched Roof)',
  cantilever: '懸臂桁架 (Cantilever)',
};

export function generateTruss(params: TrussBuilderParams): FrameModel {
  const rawPanels = Math.max(2, Math.min(8, Math.round(params.panels)));
  const n =
    params.trussType === 'k_truss'
      ? Math.min(8, Math.max(4, Math.round(rawPanels / 2) * 2))
      : params.trussType === 'pitched'
        ? Math.min(8, Math.max(2, Math.round(rawPanels / 2) * 2))
        : rawPanels;
  const a = Math.max(0.5, params.panelWidth);
  const H = Math.max(0.5, params.height);
  const chordA = Math.max(0.1, params.chordARel);
  const webA = Math.max(0.1, params.webARel);
  const round3 = (v: number) => Number(v.toFixed(3));

  const nodes: FrameNode[] = [];
  const members: FrameMember[] = [];
  const nodalLoads: NodalLoad[] = [];
  const usedMemberIds = new Set<string>();

  const addBar = (startNodeId: string, endNodeId: string, aRel: number) => {
    let id = `${startNodeId}${endNodeId}`;
    let suffix = 2;
    while (usedMemberIds.has(id)) {
      id = `${startNodeId}${endNodeId}_${suffix++}`;
    }
    usedMemberIds.add(id);
    members.push({
      id,
      startNodeId,
      endNodeId,
      iRel: 1,
      aRel,
      isAxial: true,
    });
  };

  const bottomIds: string[] = [];
  const topIds: string[] = [];
  let nodeIdx = 0;

  if (params.trussType === 'warren') {
    // Bottom chord: A, B, ... at x = i*a, y = 0
    for (let i = 0; i <= n; i++) {
      const id = nodeLabel(nodeIdx++);
      const support: SupportType =
        i === 0
          ? 'pin'
          : i === n
            ? params.supportMode === 'pin_pin'
              ? 'pin'
              : 'roller_x'
            : 'free';
      nodes.push({ id, x: round3(i * a), y: 0, support });
      bottomIds.push(id);
    }
    // Top chord: next letters at x = (i + 0.5)*a, y = H
    for (let i = 0; i < n; i++) {
      const id = nodeLabel(nodeIdx++);
      nodes.push({ id, x: round3((i + 0.5) * a), y: round3(H), support: 'free' });
      topIds.push(id);
    }
    // Chords
    for (let i = 0; i < n; i++) addBar(bottomIds[i], bottomIds[i + 1], chordA);
    for (let i = 0; i < n - 1; i++) addBar(topIds[i], topIds[i + 1], chordA);
    // Diagonals
    for (let i = 0; i < n; i++) {
      addBar(bottomIds[i], topIds[i], webA);
      addBar(topIds[i], bottomIds[i + 1], webA);
    }
  } else if (params.trussType === 'pitched') {
    const half = n / 2;
    // Bottom chord: A, B, ... at y = 0
    for (let i = 0; i <= n; i++) {
      const id = nodeLabel(nodeIdx++);
      const support: SupportType =
        i === 0
          ? 'pin'
          : i === n
            ? params.supportMode === 'pin_pin'
              ? 'pin'
              : 'roller_x'
            : 'free';
      nodes.push({ id, x: round3(i * a), y: 0, support });
      bottomIds.push(id);
    }
    // Interior top chord nodes rising linearly to peak at i = half
    for (let i = 1; i < n; i++) {
      const id = nodeLabel(nodeIdx++);
      const yi = H * (1 - Math.abs(i - half) / half);
      nodes.push({ id, x: round3(i * a), y: round3(yi), support: 'free' });
      topIds.push(id);
    }
    // Bottom chords
    for (let i = 0; i < n; i++) addBar(bottomIds[i], bottomIds[i + 1], chordA);
    // Sloped top chords: first bottom -> top nodes -> last bottom
    addBar(bottomIds[0], topIds[0], chordA);
    for (let i = 0; i < topIds.length - 1; i++) addBar(topIds[i], topIds[i + 1], chordA);
    addBar(topIds[topIds.length - 1], bottomIds[n], chordA);
    // Verticals at i = 1..n-1 (topIds[k] corresponds to bottomIds[k+1])
    for (let k = 0; k < topIds.length; k++) {
      addBar(bottomIds[k + 1], topIds[k], webA);
    }
    // Diagonals in interior panels i = 1..n-2 (symmetric Pratt-style)
    for (let i = 1; i <= n - 2; i++) {
      const topLeft = topIds[i - 1];
      const topRight = topIds[i];
      if (i < half) {
        addBar(topLeft, bottomIds[i + 1], webA);
      } else {
        addBar(bottomIds[i], topRight, webA);
      }
    }
  } else if (params.trussType === 'k_truss') {
    // Classic symmetric bridge K-truss (even panels n = 4, 6, 8; statically determinate m + 3 = 2j)
    const half = n / 2;
    const midMap = new Map<number, string>();
    // Bottom chord: A, B, ... at x = i*a, y = 0
    for (let i = 0; i <= n; i++) {
      const id = nodeLabel(nodeIdx++);
      const support: SupportType =
        i === 0
          ? 'pin'
          : i === n
            ? params.supportMode === 'pin_pin'
              ? 'pin'
              : 'roller_x'
            : 'free';
      nodes.push({ id, x: round3(i * a), y: 0, support });
      bottomIds.push(id);
    }
    // Interior parallel top chord nodes at i = 1..n-1, y = H
    for (let i = 1; i < n; i++) {
      const id = nodeLabel(nodeIdx++);
      nodes.push({ id, x: round3(i * a), y: round3(H), support: 'free' });
      topIds.push(id);
    }
    // Mid-height K-joint nodes at i = 1..n-1 (excluding center vertical i = half), y = H/2
    for (let i = 1; i < n; i++) {
      if (i === half) continue;
      const id = nodeLabel(nodeIdx++);
      nodes.push({ id, x: round3(i * a), y: round3(H / 2), support: 'free' });
      midMap.set(i, id);
    }
    // Bottom chords
    for (let i = 0; i < n; i++) addBar(bottomIds[i], bottomIds[i + 1], chordA);
    // Inclined end posts + parallel top chords
    addBar(bottomIds[0], topIds[0], chordA);
    for (let i = 0; i < topIds.length - 1; i++) addBar(topIds[i], topIds[i + 1], chordA);
    addBar(topIds[topIds.length - 1], bottomIds[n], chordA);
    // Verticals (split at mid-height K-nodes except full center vertical)
    for (let i = 1; i < n; i++) {
      const tId = topIds[i - 1];
      const mId = midMap.get(i);
      if (mId) {
        addBar(bottomIds[i], mId, webA);
        addBar(mId, tId, webA);
      } else {
        addBar(bottomIds[i], tId, webA);
      }
    }
    // Symmetric K-diagonals in interior panels i = 1..n-2
    for (let i = 1; i <= n - 2; i++) {
      if (i < half) {
        const mId = midMap.get(i)!;
        addBar(mId, topIds[i], webA);
        addBar(mId, bottomIds[i + 1], webA);
      } else {
        const mId = midMap.get(i + 1)!;
        addBar(topIds[i - 1], mId, webA);
        addBar(bottomIds[i], mId, webA);
      }
    }
  } else {
    // Rectangular-end parallel chord trusses: pratt, howe, x_braced, cantilever
    const isCantilever = params.trussType === 'cantilever';
    for (let i = 0; i <= n; i++) {
      const id = nodeLabel(nodeIdx++);
      const support: SupportType =
        i === 0
          ? 'pin'
          : !isCantilever && i === n
            ? params.supportMode === 'pin_pin'
              ? 'pin'
              : 'roller_x'
            : 'free';
      nodes.push({ id, x: round3(i * a), y: 0, support });
      bottomIds.push(id);
    }
    for (let i = 0; i <= n; i++) {
      const id = nodeLabel(nodeIdx++);
      const support: SupportType =
        isCantilever && i === 0
          ? params.supportMode === 'pin_pin'
            ? 'pin'
            : 'roller_y'
          : 'free';
      nodes.push({ id, x: round3(i * a), y: round3(H), support });
      topIds.push(id);
    }
    // Chords & verticals
    for (let i = 0; i < n; i++) addBar(bottomIds[i], bottomIds[i + 1], chordA);
    for (let i = 0; i < n; i++) addBar(topIds[i], topIds[i + 1], chordA);
    for (let i = 0; i <= n; i++) addBar(bottomIds[i], topIds[i], webA);

    // Diagonals
    for (let i = 0; i < n; i++) {
      if (params.trussType === 'x_braced') {
        addBar(topIds[i], bottomIds[i + 1], webA);
        addBar(bottomIds[i], topIds[i + 1], webA);
      } else if (params.trussType === 'cantilever') {
        // Tension diagonals under downward tip load
        addBar(bottomIds[i], topIds[i + 1], webA);
      } else if (params.trussType === 'pratt') {
        if (i < n / 2) {
          addBar(topIds[i], bottomIds[i + 1], webA);
        } else {
          addBar(bottomIds[i], topIds[i + 1], webA);
        }
      } else {
        // howe
        if (i < n / 2) {
          addBar(bottomIds[i], topIds[i + 1], webA);
        } else {
          addBar(topIds[i], bottomIds[i + 1], webA);
        }
      }
    }
  }

  // Apply nodal loads
  let nlIdx = 1;
  const P = params.nodalLoad;
  const Hx = params.horizontalLoad ?? 0;
  const isCantilever = params.trussType === 'cantilever';

  const loadMap = new Map<string, { fx: number; fy: number }>();
  const addNodalForce = (nodeId: string, fx: number, fy: number) => {
    const cur = loadMap.get(nodeId) ?? { fx: 0, fy: 0 };
    loadMap.set(nodeId, { fx: cur.fx + fx, fy: cur.fy + fy });
  };

  if (Math.abs(P) > 1e-9) {
    if (params.loadLocation === 'bottom') {
      const start = 1;
      const end = isCantilever ? n : n - 1;
      for (let i = start; i <= end; i++) {
        addNodalForce(bottomIds[i], 0, -P);
      }
    } else if (params.loadLocation === 'top') {
      const start = isCantilever ? 1 : 0;
      for (let i = start; i < topIds.length; i++) {
        addNodalForce(topIds[i], 0, -P);
      }
    } else if (params.loadLocation === 'mid_bottom') {
      const targetId = isCantilever ? bottomIds[n] : bottomIds[Math.floor(n / 2)];
      addNodalForce(targetId, 0, -P);
    } else {
      // 'tip': cantilever free end top node, or peak/mid top node for simple-span trusses
      const targetId = isCantilever
        ? topIds[topIds.length - 1]
        : topIds[Math.floor(topIds.length / 2)];
      addNodalForce(targetId, 0, -P);
    }
  }

  if (Math.abs(Hx) > 1e-9) {
    const hTarget = isCantilever ? topIds[topIds.length - 1] : topIds[0];
    if (hTarget) addNodalForce(hTarget, Hx, 0);
  }

  for (const [nodeId, f] of loadMap.entries()) {
    if (Math.abs(f.fx) > 1e-9 || Math.abs(f.fy) > 1e-9) {
      nodalLoads.push({
        id: `nl-${nlIdx++}`,
        nodeId,
        fx: round3(f.fx),
        fy: round3(f.fy),
        mz: 0,
      });
    }
  }

  const queryNode = isCantilever ? bottomIds[n] : bottomIds[Math.floor(n / 2)];
  const totalSpan = round3(n * a);
  const typeLabel = TRUSS_TYPE_LABELS[params.trussType];

  return {
    title: `${n} 格 ${typeLabel}`,
    description: `總跨度 ${totalSpan} m（${n} 格 × ${a} m）、桁高 ${H} m，弦桿 A=${chordA}、腹桿 A=${webA}，全桿件採雙端鉸接軸力桿。`,
    unitSystem: 'kN-m',
    baseEI: 20000,
    baseEA: 2000000,
    ignoreAxialDeformation: false,
    nodes,
    members,
    nodalLoads,
    memberLoads: [],
    displacementQuery: { nodeId: queryNode, dof: 'uy' },
  };
}

