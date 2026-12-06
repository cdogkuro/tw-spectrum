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
