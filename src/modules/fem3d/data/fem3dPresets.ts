import type {
  Diaphragm3D,
  Element3D,
  Material3D,
  Model3D,
  Node3D,
  Section3D,
  SeismicSpectrumConfig3D,
} from '../types/fem3d';

export interface BuildingGridParams {
  title: string;
  description: string;
  xSpans: number[];
  ySpans: number[];
  storyHeights: number[];
  systemType: 'rc' | 'steel';
  /** 偏心斜撐配置（用於觀察平扭耦合振態） */
  bracePattern: 'none' | 'eccentric_west_north' | 'symmetric_perimeter';
  /** 高層退縮（頂部兩層縮減一跨） */
  topSetback?: boolean;
  /** 是否預設為各樓層建立剛性橫隔版 (Rigid Diaphragm) */
  enableRigidDiaphragm?: boolean;
  floorLoadKNm2?: number;
  spectrumOverrides?: Partial<SeismicSpectrumConfig3D>;
}

export const DEFAULT_MATERIALS_3D: Material3D[] = [
  { id: 'mat_rc28', name: "RC f'c=28 MPa (280)", E_GPa: 24.87, poisson: 0.2, densityKNm3: 24.0 },
  { id: 'mat_rc35', name: "RC f'c=35 MPa (350)", E_GPa: 27.81, poisson: 0.2, densityKNm3: 24.0 },
  { id: 'mat_steel', name: '結構鋼 SN490B / A992', E_GPa: 200.0, poisson: 0.3, densityKNm3: 78.5 },
];

export const MATERIAL_TEMPLATES_3D: Array<Omit<Material3D, 'id'>> = [
  { name: "RC f'c=21 MPa (210)", E_GPa: 21.54, poisson: 0.2, densityKNm3: 24.0 },
  { name: "RC f'c=28 MPa (280)", E_GPa: 24.87, poisson: 0.2, densityKNm3: 24.0 },
  { name: "RC f'c=35 MPa (350)", E_GPa: 27.81, poisson: 0.2, densityKNm3: 24.0 },
  { name: "RC f'c=42 MPa (420)", E_GPa: 30.46, poisson: 0.2, densityKNm3: 24.0 },
  { name: '結構鋼 SN400B / A36', E_GPa: 200.0, poisson: 0.3, densityKNm3: 78.5 },
  { name: '結構鋼 SN490B / A992', E_GPa: 200.0, poisson: 0.3, densityKNm3: 78.5 },
  { name: '高強結構鋼 SM570', E_GPa: 205.0, poisson: 0.3, densityKNm3: 78.5 },
  { name: '結構用鋁合金 6061-T6', E_GPa: 69.0, poisson: 0.33, densityKNm3: 27.0 },
];

export const DEFAULT_SECTIONS_3D: Section3D[] = [
  { id: 'sec_rc_col', name: 'RC 柱 60×60 cm', shape: 'rect', b: 0.6, h: 0.6 },
  { id: 'sec_rc_beam', name: 'RC 梁 35×60 cm', shape: 'rect', b: 0.35, h: 0.6 },
  { id: 'sec_st_col', name: 'BOX 柱 45×45×1.9 cm', shape: 'box', b: 0.45, h: 0.45, tw: 0.019, tf: 0.019 },
  { id: 'sec_st_beam', name: 'H 梁 50×25×1.1×1.9', shape: 'i_beam', b: 0.25, h: 0.5, tw: 0.011, tf: 0.019 },
  { id: 'sec_brace', name: '鋼斜撐 BOX 20×20×1.2', shape: 'box', b: 0.2, h: 0.2, tw: 0.012, tf: 0.012 },
];

export const DEFAULT_SPECTRUM_CONFIG_3D: SeismicSpectrumConfig3D = {
  city: '臺中市',
  district: '西屯區',
  village: '',
  soilType: 2,
  buildingClass: '第四類',
  structuralSystemId: 'mf_1_2',
  alphaY: 1.0,
  dampingRatioPct: 5.0,
  modalCombination: 'CQC',
  directionalCombo: '100_30',
  enableCodeBaseShearScaling: true,
  isIrregularBuilding: false,
  numModes: 12,
  floorLoadKNm2: 6.5,
  includeSelfWeight: true,
  convertNodalFzToMass: true,
};

/** 依模型節點高程自動偵測並建立各樓層橫隔版設定 */
export function detectDiaphragmsFromNodes(
  nodes: Node3D[],
  defaultType: 'rigid' | 'none' = 'rigid',
  existing: Diaphragm3D[] = [],
  defaultSlabLoadKNm2?: number
): Diaphragm3D[] {
  if (nodes.length === 0) return [];
  const zVals: number[] = [];
  for (const n of nodes) {
    const zRound = Number(n.z.toFixed(3));
    if (!zVals.some((z) => Math.abs(z - zRound) < 0.15)) {
      zVals.push(zRound);
    }
  }
  zVals.sort((a, b) => a - b);
  const baseZ = zVals[0] ?? 0;
  const elevated = zVals.filter((z) => z > baseZ + 0.1);

  return elevated.map((z, idx) => {
    const prev = existing.find((d) => Math.abs(d.elevationM - z) < 0.15);
    const label = idx === elevated.length - 1 ? 'RF' : `${idx + 2}F`;
    return {
      id: prev?.id ?? `D${idx + 1}`,
      label: prev?.label ?? label,
      elevationM: z,
      type: prev?.type ?? defaultType,
      slabLoadKNm2: prev?.slabLoadKNm2 ?? defaultSlabLoadKNm2,
    };
  });
}

/** 依樓板面載重 (kN/m²) 自動估算各層水平梁從屬寬度並更新 udlGravityKNm */
export function applyFloorLoadToBeams(
  model: Model3D,
  floorLoadKNm2: number,
  targetElevationM?: number
): Model3D {
  const nodeById = new Map<string, Node3D>();
  model.nodes.forEach((n) => nodeById.set(n.id, n));

  const safeLoad = Math.max(0, floorLoadKNm2);

  // Group elevated floor Z coordinates & build sorted unique X/Y coordinates per floor
  const floorGrid = new Map<number, { xs: number[]; ys: number[] }>();
  const clusterCoord = (arr: number[], v: number) => {
    if (!arr.some((x) => Math.abs(x - v) < 0.2)) arr.push(v);
  };

  for (const n of model.nodes) {
    const zKey = Number(n.z.toFixed(2));
    let entry = floorGrid.get(zKey);
    if (!entry) {
      entry = { xs: [], ys: [] };
      floorGrid.set(zKey, entry);
    }
    clusterCoord(entry.xs, n.x);
    clusterCoord(entry.ys, n.y);
  }
  floorGrid.forEach((g) => {
    g.xs.sort((a, b) => a - b);
    g.ys.sort((a, b) => a - b);
  });

  const findFloorGrid = (z: number) => {
    for (const [zk, g] of floorGrid.entries()) {
      if (Math.abs(zk - z) < 0.2) return g;
    }
    return null;
  };

  const getNeighborTribWidth = (coords: number[], val: number): number => {
    if (coords.length <= 1) return 2.5;
    let nearestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < coords.length; i++) {
      const d = Math.abs(coords[i] - val);
      if (d < bestDist) {
        bestDist = d;
        nearestIdx = i;
      }
    }
    const leftHalf = nearestIdx > 0 ? (coords[nearestIdx] - coords[nearestIdx - 1]) / 2 : 0;
    const rightHalf =
      nearestIdx < coords.length - 1 ? (coords[nearestIdx + 1] - coords[nearestIdx]) / 2 : 0;
    // Two-way slab approximate distribution (0.5 split between X and Y framing beams)
    return Math.max(0.5, (leftHalf + rightHalf) * 0.5);
  };

  const nextElements = model.elements.map((el) => {
    if (el.role !== 'beam') return el;
    const ni = nodeById.get(el.iNodeId);
    const nj = nodeById.get(el.jNodeId);
    if (!ni || !nj) return el;
    if (Math.abs(ni.z - nj.z) > 0.2) return el;
    const zAvg = 0.5 * (ni.z + nj.z);
    if (targetElevationM !== undefined && Math.abs(zAvg - targetElevationM) > 0.2) {
      return el;
    }
    const g = findFloorGrid(zAvg);
    const dx = Math.abs(nj.x - ni.x);
    const dy = Math.abs(nj.y - ni.y);
    let tribW = 2.5;
    if (g) {
      if (dx >= dy) {
        // Primarily X-direction beam -> tributary width along Y
        tribW = getNeighborTribWidth(g.ys, 0.5 * (ni.y + nj.y));
      } else {
        // Primarily Y-direction beam -> tributary width along X
        tribW = getNeighborTribWidth(g.xs, 0.5 * (ni.x + nj.x));
      }
    }
    return {
      ...el,
      udlGravityKNm: Number((safeLoad * tribW).toFixed(2)),
    };
  });

  const nextDiaphragms = (model.diaphragms ?? []).map((d) =>
    targetElevationM === undefined || Math.abs(d.elevationM - targetElevationM) <= 0.2
      ? { ...d, slabLoadKNm2: safeLoad }
      : d
  );

  return {
    ...model,
    elements: nextElements,
    diaphragms: nextDiaphragms.length > 0 ? nextDiaphragms : model.diaphragms,
    spectrumConfig:
      targetElevationM === undefined
        ? { ...model.spectrumConfig, floorLoadKNm2: safeLoad }
        : model.spectrumConfig,
  };
}

export function generateBuildingGrid3D(params: BuildingGridParams): Model3D {
  const {
    title,
    description,
    xSpans,
    ySpans,
    storyHeights,
    systemType,
    bracePattern,
    topSetback = false,
    enableRigidDiaphragm = true,
    floorLoadKNm2 = 6.5,
    spectrumOverrides = {},
  } = params;

  const xs: number[] = [0];
  for (const s of xSpans) xs.push(Number((xs[xs.length - 1] + Math.max(1.5, s)).toFixed(3)));
  const ys: number[] = [0];
  for (const s of ySpans) ys.push(Number((ys[ys.length - 1] + Math.max(1.5, s)).toFixed(3)));
  const zs: number[] = [0];
  for (const h of storyHeights) zs.push(Number((zs[zs.length - 1] + Math.max(2.0, h)).toFixed(3)));

  const nx = xs.length;
  const ny = ys.length;
  const nz = zs.length;

  const colMatId = systemType === 'steel' ? 'mat_steel' : 'mat_rc28';
  const beamMatId = systemType === 'steel' ? 'mat_steel' : 'mat_rc28';
  const colSecId = systemType === 'steel' ? 'sec_st_col' : 'sec_rc_col';
  const beamSecId = systemType === 'steel' ? 'sec_st_beam' : 'sec_rc_beam';

  const nodes: Node3D[] = [];
  const nodeMap = new Map<string, string>();
  const keyOf = (ix: number, iy: number, iz: number) => `${ix}_${iy}_${iz}`;

  const isCellActive = (ix: number, iy: number, iz: number) => {
    if (!topSetback || nz <= 3) return true;
    const isTopTwo = iz >= nz - 2;
    if (isTopTwo && nx >= 3 && ix === nx - 1) return false;
    return true;
  };

  let nodeCounter = 1;
  for (let iz = 0; iz < nz; iz++) {
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        if (!isCellActive(ix, iy, iz)) continue;
        const id = `N${nodeCounter++}`;
        const isBase = iz === 0;
        nodes.push({
          id,
          x: xs[ix],
          y: ys[iy],
          z: zs[iz],
          restraint: [isBase, isBase, isBase, isBase, isBase, isBase],
          extraWeightKN: 0,
        });
        nodeMap.set(keyOf(ix, iy, iz), id);
      }
    }
  }

  const elements: Element3D[] = [];
  let colIdx = 1;
  let beamIdx = 1;
  let braceIdx = 1;

  // 1. Columns
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const ni = nodeMap.get(keyOf(ix, iy, iz));
        const nj = nodeMap.get(keyOf(ix, iy, iz + 1));
        if (!ni || !nj) continue;
        elements.push({
          id: `C${colIdx++}`,
          iNodeId: ni,
          jNodeId: nj,
          materialId: colMatId,
          sectionId: colSecId,
          role: 'column',
          betaDeg: 0,
          udlGravityKNm: 0,
        });
      }
    }
  }

  // 2. X-direction Beams
  for (let iz = 1; iz < nz; iz++) {
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx - 1; ix++) {
        const ni = nodeMap.get(keyOf(ix, iy, iz));
        const nj = nodeMap.get(keyOf(ix + 1, iy, iz));
        if (!ni || !nj) continue;
        // Tributary width along Y
        const leftHalf = iy > 0 ? ySpans[iy - 1] / 2 : 0;
        const rightHalf = iy < ny - 1 ? ySpans[iy] / 2 : 0;
        const tribW = (leftHalf + rightHalf) * 0.5;
        elements.push({
          id: `BX${beamIdx++}`,
          iNodeId: ni,
          jNodeId: nj,
          materialId: beamMatId,
          sectionId: beamSecId,
          role: 'beam',
          betaDeg: 0,
          udlGravityKNm: Number((floorLoadKNm2 * tribW).toFixed(2)),
        });
      }
    }
  }

  // 3. Y-direction Beams
  for (let iz = 1; iz < nz; iz++) {
    for (let iy = 0; iy < ny - 1; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const ni = nodeMap.get(keyOf(ix, iy, iz));
        const nj = nodeMap.get(keyOf(ix, iy + 1, iz));
        if (!ni || !nj) continue;
        const leftHalf = ix > 0 ? xSpans[ix - 1] / 2 : 0;
        const rightHalf = ix < nx - 1 ? xSpans[ix] / 2 : 0;
        const tribW = (leftHalf + rightHalf) * 0.5;
        elements.push({
          id: `BY${beamIdx++}`,
          iNodeId: ni,
          jNodeId: nj,
          materialId: beamMatId,
          sectionId: beamSecId,
          role: 'beam',
          betaDeg: 0,
          udlGravityKNm: Number((floorLoadKNm2 * tribW).toFixed(2)),
        });
      }
    }
  }

  // 4. Optional Diagonal Braces
  const addBrace = (
    ix1: number,
    iy1: number,
    iz1: number,
    ix2: number,
    iy2: number,
    iz2: number
  ) => {
    const ni = nodeMap.get(keyOf(ix1, iy1, iz1));
    const nj = nodeMap.get(keyOf(ix2, iy2, iz2));
    if (!ni || !nj) return;
    elements.push({
      id: `BR${braceIdx++}`,
      iNodeId: ni,
      jNodeId: nj,
      materialId: 'mat_steel',
      sectionId: 'sec_brace',
      role: 'brace',
      betaDeg: 0,
      udlGravityKNm: 0,
    });
  };

  if (bracePattern === 'eccentric_west_north') {
    for (let iz = 0; iz < nz - 1; iz++) {
      // West facade (ix = 0) Y-bracing + North facade (iy = ny - 1) X-bracing -> strong torsional eccentricity!
      addBrace(0, 0, iz, 0, 1, iz + 1);
      addBrace(0, 1, iz, 0, 0, iz + 1);
      addBrace(0, ny - 1, iz, 1, ny - 1, iz + 1);
      addBrace(1, ny - 1, iz, 0, ny - 1, iz + 1);
    }
  } else if (bracePattern === 'symmetric_perimeter') {
    for (let iz = 0; iz < nz - 1; iz++) {
      addBrace(0, 0, iz, 0, 1, iz + 1);
      addBrace(nx - 1, 0, iz, nx - 1, 1, iz + 1);
      addBrace(0, 0, iz, 1, 0, iz + 1);
      addBrace(0, ny - 1, iz, 1, ny - 1, iz + 1);
    }
  }

  const diaphragms = detectDiaphragmsFromNodes(
    nodes,
    enableRigidDiaphragm ? 'rigid' : 'none',
    [],
    floorLoadKNm2
  );

  return {
    title,
    description,
    unitSystem: 'kN-m',
    materials: DEFAULT_MATERIALS_3D.map((m) => ({ ...m })),
    sections: DEFAULT_SECTIONS_3D.map((s) => ({ ...s })),
    nodes,
    elements,
    nodalLoads: [],
    diaphragms,
    spectrumConfig: {
      ...DEFAULT_SPECTRUM_CONFIG_3D,
      structuralSystemId: systemType === 'steel' ? 'mf_1_1' : 'mf_1_2',
      isIrregularBuilding: bracePattern === 'eccentric_west_north' || topSetback,
      floorLoadKNm2,
      ...spectrumOverrides,
    },
  };
}

export interface Fem3DPresetMeta {
  id: string;
  name: string;
  subtitle: string;
  build: () => Model3D;
}

export const FEM3D_PRESETS: Fem3DPresetMeta[] = [
  {
    id: 'rc_3story_regular',
    name: '3 層 2×2 跨 RC 抗彎矩構架',
    subtitle: '對稱規則建築（含剛性橫隔版），X/Y 平移主振態清晰，檢核週期與 §3.3 基底剪力',
    build: () =>
      generateBuildingGrid3D({
        title: '3 層 2×2 跨 RC 抗彎矩構架',
        description: '標準對稱 3 層鋼筋混凝土建築（X=6+6m, Y=5+5m, 層高 3.5m）',
        xSpans: [6, 6],
        ySpans: [5, 5],
        storyHeights: [3.6, 3.4, 3.4],
        systemType: 'rc',
        bracePattern: 'none',
        floorLoadKNm2: 7.0,
        spectrumOverrides: {
          city: '臺中市',
          district: '西屯區',
          soilType: 2,
          isIrregularBuilding: false,
        },
      }),
  },
  {
    id: 'rc_4story_eccentric',
    name: '4 層偏心斜撐平扭耦合建築',
    subtitle: '西側與北側配置鋼斜撐＋剛性橫隔版，展現顯著平扭耦合振態與 CQC 組合',
    build: () =>
      generateBuildingGrid3D({
        title: '4 層偏心斜撐平扭耦合建築',
        description: '非對稱斜撐配置，明顯呈現剛心偏心與平扭耦合振動模態',
        xSpans: [6, 6],
        ySpans: [5.5, 5.5],
        storyHeights: [3.8, 3.5, 3.5, 3.5],
        systemType: 'rc',
        bracePattern: 'eccentric_west_north',
        floorLoadKNm2: 6.8,
        spectrumOverrides: {
          city: '臺北市',
          district: '信義區',
          soilType: 2,
          isIrregularBuilding: true,
          modalCombination: 'CQC',
        },
      }),
  },
  {
    id: 'steel_5story_setback',
    name: '5 層鋼構立面退縮塔樓',
    subtitle: 'BOX 柱＋H 型鋼梁立面退縮系統，檢核不規則建築 §3.3 100% V 動力標定',
    build: () =>
      generateBuildingGrid3D({
        title: '5 層鋼構立面退縮塔樓',
        description: '5 層純鋼構抗彎矩構架，4F～RF 退縮一跨呈現立面剛度變化',
        xSpans: [6.5, 6.5],
        ySpans: [6.0],
        storyHeights: [4.0, 3.6, 3.6, 3.6, 3.6],
        systemType: 'steel',
        bracePattern: 'none',
        topSetback: true,
        floorLoadKNm2: 5.5,
        spectrumOverrides: {
          city: '高雄市',
          district: '前鎮區',
          soilType: 3,
          isIrregularBuilding: true,
        },
      }),
  },
  {
    id: 'braced_2story_plant',
    name: '2 層大跨距對稱斜撐鋼構廠房',
    subtitle: '8m×7m 大跨度周邊對稱斜撐系統，高勁度短週期行為',
    build: () =>
      generateBuildingGrid3D({
        title: '2 層大跨距對稱斜撐鋼構廠房',
        description: '周邊對稱同心斜撐鋼構系統（X=8+8m, Y=7m, 層高 4.5m）',
        xSpans: [8, 8],
        ySpans: [7],
        storyHeights: [4.5, 4.2],
        systemType: 'steel',
        bracePattern: 'symmetric_perimeter',
        floorLoadKNm2: 8.5,
        spectrumOverrides: {
          city: '新竹縣',
          district: '竹北市',
          soilType: 1,
          isIrregularBuilding: false,
        },
      }),
  },
];

export const DEFAULT_MODEL_3D: Model3D = FEM3D_PRESETS[0].build();
