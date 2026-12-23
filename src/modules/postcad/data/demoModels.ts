import {
  CaseResults,
  ForceStation,
  FrameDef,
  FrameForceResult,
  LoadCaseDef,
  ModalMode,
  NodeDef,
  NodeDisplacement,
  StoryDef,
  StoryResponse,
  StructuralModel,
} from '../types/structural';

interface BuildingConfig {
  id: string;
  name: string;
  description: string;
  designCode: string;
  xCoords: number[];
  yCoords: number[];
  storyHeights: number[]; // bottom to top
  setbackFromStory?: number; // optional architectural setback index (1-based)
  hasCoreBraces: boolean;
  isConcrete: boolean;
  baseWeightPerFloor: number; // kN
  fundamentalPeriodX: number; // sec
  fundamentalPeriodY: number; // sec
  baseShearCoefX: number;
  baseShearCoefY: number;
}

function buildStructuralModel(cfg: BuildingConfig): StructuralModel {
  const numStories = cfg.storyHeights.length;
  const stories: StoryDef[] = [];
  let accumElev = 0;
  for (let s = 0; s < numStories; s++) {
    accumElev += cfg.storyHeights[s];
    stories.push({
      name: s === numStories - 1 ? 'RF' : `${s + 1}F`,
      elevation: Number(accumElev.toFixed(2)),
      height: cfg.storyHeights[s],
    });
  }

  const totalHeight = accumElev;
  const nodes: NodeDef[] = [];
  const nodeMap = new Map<string, NodeDef>();

  // Helper to check if grid cell exists at level (supports setback buildings)
  const isNodeActiveAtLevel = (ix: number, iy: number, levelIdx: number): boolean => {
    if (!cfg.setbackFromStory || levelIdx <= cfg.setbackFromStory) return true;
    // Drop the last X bay on upper setback stories
    return ix < cfg.xCoords.length - 1;
  };

  // Generate nodes from Base (level 0) to Roof (level numStories)
  for (let lvl = 0; lvl <= numStories; lvl++) {
    const z = lvl === 0 ? 0 : stories[lvl - 1].elevation;
    const storyName = lvl === 0 ? 'BASE' : stories[lvl - 1].name;
    for (let iy = 0; iy < cfg.yCoords.length; iy++) {
      for (let ix = 0; ix < cfg.xCoords.length; ix++) {
        if (!isNodeActiveAtLevel(ix, iy, lvl)) continue;
        const id = `N_${lvl}_${ix}_${iy}`;
        const node: NodeDef = {
          id,
          x: cfg.xCoords[ix],
          y: cfg.yCoords[iy],
          z: Number(z.toFixed(2)),
          story: storyName,
          isSupport: lvl === 0,
        };
        nodes.push(node);
        nodeMap.set(id, node);
      }
    }
  }

  const frames: FrameDef[] = [];
  const colIdx = { count: 1 };
  const beamIdx = { count: 1 };
  const braceIdx = { count: 1 };

  const addFrame = (
    type: FrameDef['type'],
    story: string,
    nodeIId: string,
    nodeJId: string,
    section: string,
    material: string,
    width: number,
    depth: number
  ) => {
    const nI = nodeMap.get(nodeIId);
    const nJ = nodeMap.get(nodeJId);
    if (!nI || !nJ) return;
    const length = Math.hypot(nJ.x - nI.x, nJ.y - nI.y, nJ.z - nI.z);
    let prefix = 'C';
    let num = 1;
    if (type === 'column') {
      prefix = 'C';
      num = colIdx.count++;
    } else if (type === 'beam') {
      prefix = 'B';
      num = beamIdx.count++;
    } else {
      prefix = 'BR';
      num = braceIdx.count++;
    }
    frames.push({
      id: `${prefix}${num}`,
      label: `${story}-${prefix}${num}`,
      type,
      story,
      nodeI: nodeIId,
      nodeJ: nodeJId,
      section,
      material,
      width,
      depth,
      length: Number(length.toFixed(3)),
    });
  };

  for (let lvl = 1; lvl <= numStories; lvl++) {
    const storyName = stories[lvl - 1].name;
    const tierRatio = lvl / numStories;

    // Section sizing tapers cleanly with height
    const colSec = cfg.isConcrete
      ? tierRatio <= 0.4
        ? { name: 'C85x85', w: 0.85, d: 0.85, mat: "fc'=420 kgf/cm²" }
        : tierRatio <= 0.75
          ? { name: 'C75x75', w: 0.75, d: 0.75, mat: "fc'=350 kgf/cm²" }
          : { name: 'C65x65', w: 0.65, d: 0.65, mat: "fc'=350 kgf/cm²" }
      : tierRatio <= 0.35
        ? { name: 'BOX 650x650x28', w: 0.65, d: 0.65, mat: 'SN490B' }
        : tierRatio <= 0.7
          ? { name: 'BOX 600x600x24', w: 0.6, d: 0.6, mat: 'SN490B' }
          : { name: 'BOX 500x500x20', w: 0.5, d: 0.5, mat: 'SN490B' };

    const girderSec = cfg.isConcrete
      ? { name: 'G50x80', w: 0.5, d: 0.8, mat: "fc'=350 kgf/cm²" }
      : tierRatio <= 0.5
        ? { name: 'H700x300x13x24', w: 0.3, d: 0.7, mat: 'SN490B' }
        : { name: 'H600x250x12x22', w: 0.25, d: 0.6, mat: 'SN490B' };

    const braceSec = cfg.isConcrete
      ? { name: 'BR40x40-RC', w: 0.4, d: 0.4, mat: "fc'=350 kgf/cm²" }
      : { name: 'H350x350x12x19', w: 0.35, d: 0.35, mat: 'SM570M' };

    // Columns
    for (let iy = 0; iy < cfg.yCoords.length; iy++) {
      for (let ix = 0; ix < cfg.xCoords.length; ix++) {
        if (!isNodeActiveAtLevel(ix, iy, lvl)) continue;
        addFrame(
          'column',
          storyName,
          `N_${lvl - 1}_${ix}_${iy}`,
          `N_${lvl}_${ix}_${iy}`,
          colSec.name,
          colSec.mat,
          colSec.w,
          colSec.d
        );
      }
    }

    // X-direction beams
    for (let iy = 0; iy < cfg.yCoords.length; iy++) {
      for (let ix = 0; ix < cfg.xCoords.length - 1; ix++) {
        if (!isNodeActiveAtLevel(ix, iy, lvl) || !isNodeActiveAtLevel(ix + 1, iy, lvl)) continue;
        addFrame(
          'beam',
          storyName,
          `N_${lvl}_${ix}_${iy}`,
          `N_${lvl}_${ix + 1}_${iy}`,
          girderSec.name,
          girderSec.mat,
          girderSec.w,
          girderSec.d
        );
      }
    }

    // Y-direction beams
    for (let ix = 0; ix < cfg.xCoords.length; ix++) {
      for (let iy = 0; iy < cfg.yCoords.length - 1; iy++) {
        if (!isNodeActiveAtLevel(ix, iy, lvl) || !isNodeActiveAtLevel(ix, iy + 1, lvl)) continue;
        addFrame(
          'beam',
          storyName,
          `N_${lvl}_${ix}_${iy}`,
          `N_${lvl}_${ix}_${iy + 1}`,
          girderSec.name,
          girderSec.mat,
          girderSec.w,
          girderSec.d
        );
      }
    }

    // Core X-Braces in middle bay for lateral stiffness
    if (cfg.hasCoreBraces) {
      const midX = Math.floor((cfg.xCoords.length - 1) / 2);
      const midY = Math.floor((cfg.yCoords.length - 1) / 2);
      if (isNodeActiveAtLevel(midX, midY, lvl) && isNodeActiveAtLevel(midX + 1, midY, lvl)) {
        // X-plane brace on front & back of core bay
        addFrame(
          'brace',
          storyName,
          `N_${lvl - 1}_${midX}_${midY}`,
          `N_${lvl}_${midX + 1}_${midY}`,
          braceSec.name,
          braceSec.mat,
          braceSec.w,
          braceSec.d
        );
        addFrame(
          'brace',
          storyName,
          `N_${lvl - 1}_${midX + 1}_${midY}`,
          `N_${lvl}_${midX}_${midY}`,
          braceSec.name,
          braceSec.mat,
          braceSec.w,
          braceSec.d
        );
      }
      if (isNodeActiveAtLevel(midX, midY, lvl) && isNodeActiveAtLevel(midX, midY + 1, lvl)) {
        // Y-plane diagonal brace
        const flip = lvl % 2 === 0;
        addFrame(
          'brace',
          storyName,
          flip ? `N_${lvl - 1}_${midX}_${midY}` : `N_${lvl - 1}_${midX}_${midY + 1}`,
          flip ? `N_${lvl}_${midX}_${midY + 1}` : `N_${lvl}_${midX}_${midY}`,
          braceSec.name,
          braceSec.mat,
          braceSec.w,
          braceSec.d
        );
      }
    }
  }

  // Define realistic ETABS Load Cases, Design Combinations, and Modal Shapes
  const t1 = cfg.fundamentalPeriodX;
  const t2 = cfg.fundamentalPeriodY;
  const t3 = Number((Math.min(t1, t2) * 0.79).toFixed(3));

  const loadCases: LoadCaseDef[] = [
    { id: 'COMBO2', name: '1.2D + 1.0EQ-X + 0.5L', category: 'combo', description: 'X 向主地震耐震設計組合（控制組合）' },
    { id: 'COMBO3', name: '1.2D + 1.0EQ-Y + 0.5L', category: 'combo', description: 'Y 向主地震耐震設計組合' },
    { id: 'COMBO1', name: '1.2D + 1.6L', category: 'combo', description: '重力載重設計組合' },
    { id: 'EQ-X', name: 'EQ-X (靜力地震 X 向)', category: 'seismic', description: 'X 向設計地震側力（含 5% 意外偏心）' },
    { id: 'EQ-Y', name: 'EQ-Y (靜力地震 Y 向)', category: 'seismic', description: 'Y 向設計地震側力（含 5% 意外偏心）' },
    { id: 'WIND-X', name: 'WIND-X (設計風力 X 向)', category: 'wind', description: 'X 向設計風載重反應' },
    { id: 'DEAD', name: 'DEAD (結構靜載重)', category: 'gravity', description: '構件自重與樓板裝修靜載重' },
    { id: 'LIVE', name: 'LIVE (樓層活載重)', category: 'gravity', description: '辦公與設備樓層活載重' },
    { id: 'MODE-1', name: `Mode 1 (T=${t1.toFixed(3)}s · X平動)`, category: 'modal', description: '第一振態：X 向一階彎剪平動振型', period: t1 },
    { id: 'MODE-2', name: `Mode 2 (T=${t2.toFixed(3)}s · Y平動)`, category: 'modal', description: '第二振態：Y 向一階彎剪平動振型', period: t2 },
    { id: 'MODE-3', name: `Mode 3 (T=${t3.toFixed(3)}s · 扭轉)`, category: 'modal', description: '第三振態：平面扭轉振型', period: t3 },
  ];

  // Center of plan for torsional displacements
  const cx = (cfg.xCoords[0] + cfg.xCoords[cfg.xCoords.length - 1]) / 2;
  const cy = (cfg.yCoords[0] + cfg.yCoords[cfg.yCoords.length - 1]) / 2;

  const totalSeismicWeight = cfg.baseWeightPerFloor * numStories;
  const baseShearRefX = totalSeismicWeight * cfg.baseShearCoefX;
  const baseShearRefY = totalSeismicWeight * cfg.baseShearCoefY;
  const baseWindShearX = baseShearRefX * 0.56;

  // Story lateral force distribution (inverted triangular + roof whip factor Ft)
  const wH = stories.map((st, idx) => {
    const floorWeight =
      cfg.setbackFromStory && idx + 1 > cfg.setbackFromStory
        ? cfg.baseWeightPerFloor * 0.72
        : cfg.baseWeightPerFloor;
    return floorWeight * Math.pow(st.elevation, 1.15);
  });
  const sumWH = wH.reduce((a, b) => a + b, 0);

  const computeCaseResults = (lc: LoadCaseDef): CaseResults => {
    const isEQX = lc.id === 'EQ-X';
    const isEQY = lc.id === 'EQ-Y';
    const isWindX = lc.id === 'WIND-X';
    const isDead = lc.id === 'DEAD';
    const isLive = lc.id === 'LIVE';
    const isC1 = lc.id === 'COMBO1';
    const isC2 = lc.id === 'COMBO2';
    const isC3 = lc.id === 'COMBO3';
    const isM1 = lc.id === 'MODE-1';
    const isM2 = lc.id === 'MODE-2';
    const isM3 = lc.id === 'MODE-3';

    const gravFactor = isDead ? 1.0 : isLive ? 0.45 : isC1 ? 1.92 : isC2 || isC3 ? 1.42 : 0.0;
    const latXFactor = isEQX ? 1.0 : isC2 ? 1.02 : isWindX ? 0.56 : isC3 ? 0.3 : isM1 ? 1.35 : 0;
    const latYFactor = isEQY ? 1.0 : isC3 ? 1.02 : isC2 ? 0.3 : isM2 ? 1.35 : 0;
    const torsionFactor = isM3 ? 1.45 : isEQX || isC2 ? 0.14 : isEQY || isC3 ? 0.12 : 0;

    // 1. Story Responses (Shear, Overturning, Displacement, Drift)
    const storyResponses: StoryResponse[] = [];
    const lateralForcesX = stories.map((_, i) => baseShearRefX * latXFactor * (wH[i] / sumWH));
    const lateralForcesY = stories.map((_, i) => baseShearRefY * latYFactor * (wH[i] / sumWH));

    // Cumulative shear from top down
    const storyShearX = new Array(numStories).fill(0);
    const storyShearY = new Array(numStories).fill(0);
    for (let i = numStories - 1; i >= 0; i--) {
      storyShearX[i] = (i === numStories - 1 ? 0 : storyShearX[i + 1]) + lateralForcesX[i];
      storyShearY[i] = (i === numStories - 1 ? 0 : storyShearY[i + 1]) + lateralForcesY[i];
    }

    // Overturning moment from top down
    const otmX = new Array(numStories).fill(0);
    const otmY = new Array(numStories).fill(0);
    for (let i = numStories - 1; i >= 0; i--) {
      otmX[i] = (i === numStories - 1 ? 0 : otmX[i + 1]) + storyShearX[i] * stories[i].height;
      otmY[i] = (i === numStories - 1 ? 0 : otmY[i + 1]) + storyShearY[i] * stories[i].height;
    }

    // Displacement profile (realistic shear-flexure curve peaking drift at lower-mid stories ~35% height)
    const storyDispX = new Array(numStories + 1).fill(0); // index 0 = base
    const storyDispY = new Array(numStories + 1).fill(0);
    const baseRoofAmpX = (cfg.isConcrete ? 78 : 136) * latXFactor;
    const baseRoofAmpY = (cfg.isConcrete ? 66 : 118) * latYFactor;

    for (let i = 1; i <= numStories; i++) {
      const hNorm = stories[i - 1].elevation / totalHeight;
      // Blend of sinusoidal shear shape + quadratic flexural shape
      const shape = 0.68 * Math.sin((Math.PI / 2) * hNorm) + 0.32 * (hNorm * hNorm);
      // Slight soft-story amplification around stories 2-4 for realistic drift profile
      const localSoft = 1 + 0.08 * Math.exp(-Math.pow((hNorm - 0.28) / 0.16, 2));
      storyDispX[i] = baseRoofAmpX * shape * localSoft;
      storyDispY[i] = baseRoofAmpY * shape * localSoft;
      if (isM3) {
        storyDispX[i] = 48 * shape;
        storyDispY[i] = 42 * shape;
      }
    }

    let maxDriftX = 0;
    let maxDriftY = 0;

    for (let i = 0; i < numStories; i++) {
      const st = stories[i];
      const dX = Math.abs(storyDispX[i + 1] - storyDispX[i]) / (st.height * 1000);
      const dY = Math.abs(storyDispY[i + 1] - storyDispY[i]) / (st.height * 1000);
      // Add subtle wind/gravity micro-drift when lateral is 0
      const driftX = Number((dX + (gravFactor > 0 && latXFactor === 0 ? 0.00018 * (i + 1) / numStories : 0)).toFixed(5));
      const driftY = Number((dY + (gravFactor > 0 && latYFactor === 0 ? 0.00014 * (i + 1) / numStories : 0)).toFixed(5));
      maxDriftX = Math.max(maxDriftX, driftX);
      maxDriftY = Math.max(maxDriftY, driftY);

      storyResponses.push({
        story: st.name,
        elevation: st.elevation,
        driftX,
        driftY,
        shearX: Number((isWindX ? storyShearX[i] * (baseWindShearX / (baseShearRefX * 0.56)) : storyShearX[i]).toFixed(1)),
        shearY: Number(storyShearY[i].toFixed(1)),
        overturningX: Number(otmX[i].toFixed(0)),
        overturningY: Number(otmY[i].toFixed(0)),
        maxDispX: Number(storyDispX[i + 1].toFixed(2)),
        maxDispY: Number(storyDispY[i + 1].toFixed(2)),
      });
    }

    // 2. Nodal Displacements
    const nodeDisplacements: Record<string, NodeDisplacement> = {};
    for (const node of nodes) {
      if (node.isSupport) {
        nodeDisplacements[node.id] = { ux: 0, uy: 0, uz: 0 };
        continue;
      }
      const lvl = stories.findIndex((s) => s.name === node.story) + 1;
      const hNorm = node.z / totalHeight;
      const rx = node.x - cx;
      const ry = node.y - cy;

      // Torsional twist angle proportional to height
      const theta = torsionFactor * 0.0048 * Math.sin((Math.PI / 2) * hNorm);
      const ux = (isM3 ? 0 : storyDispX[lvl]) - ry * theta * 1000;
      const uy = (isM3 ? 0 : storyDispY[lvl]) + rx * theta * 1000;

      // Vertical shortening under gravity + overturning push-pull
      const axialShortening = -gravFactor * 2.8 * hNorm;
      const overturnUz = -(rx / Math.max(cx, 1)) * latXFactor * 3.5 * hNorm - (ry / Math.max(cy, 1)) * latYFactor * 3.1 * hNorm;
      const uz = axialShortening + overturnUz;

      nodeDisplacements[node.id] = {
        ux: Number(ux.toFixed(2)),
        uy: Number(uy.toFixed(2)),
        uz: Number(uz.toFixed(2)),
      };
    }

    // 3. Frame Forces & Design Utilization (D/C Ratio)
    const frameForces: Record<string, FrameForceResult> = {};
    const numColsPerFloor = cfg.xCoords.length * cfg.yCoords.length;

    for (const frame of frames) {
      const nI = nodeMap.get(frame.nodeI)!;
      const nJ = nodeMap.get(frame.nodeJ)!;
      const storyIdx = stories.findIndex((s) => s.name === frame.story);
      const stResp = storyResponses[Math.max(0, storyIdx)];
      const floorsAbove = numStories - storyIdx;
      const midX = (nI.x + nJ.x) / 2;
      const midY = (nI.y + nJ.y) / 2;
      const isInterior = Math.abs(midX - cx) < cx * 0.65 && Math.abs(midY - cy) < cy * 0.65;
      const isXAligned = Math.abs(nJ.x - nI.x) > Math.abs(nJ.y - nI.y);

      const stations: ForceStation[] = [];
      let maxP = 0;
      let maxV2 = 0;
      let maxM3 = 0;
      let dcRatio = 0;
      let pmmRatio = 0;
      let shearRatio = 0;
      let governingNote = 'AISC 360-16 H1-1a';

      if (frame.type === 'column') {
        const tribFactor = isInterior ? 1.38 : 0.78;
        const gravP = -gravFactor * floorsAbove * (cfg.baseWeightPerFloor / numColsPerFloor) * tribFactor;
        const otmArmFactor = ((midX - cx) / Math.max(cx, 1)) * latXFactor + ((midY - cy) / Math.max(cy, 1)) * latYFactor;
        const seismicP = -otmArmFactor * (stResp.overturningX + stResp.overturningY) * 0.0085;
        const pVal = gravP + seismicP;

        const colShareV = (stResp.shearX * 0.72 + stResp.shearY * 0.62) / numColsPerFloor * (isInterior ? 1.25 : 0.88);
        const vVal = colShareV * (midX >= cx ? 1 : -1) + (gravFactor > 0 ? 18 * (isInterior ? 0.3 : 1) : 0);
        const mEnd = Math.abs(vVal) * frame.length * 0.52;

        for (let k = 0; k <= 4; k++) {
          const r = k * 0.25;
          const m = mEnd * (1 - 2 * r); // Double curvature moment diagram
          const p = pVal * (1 - 0.02 * r);
          stations.push({
            ratio: r,
            dist: Number((r * frame.length).toFixed(2)),
            p: Number(p.toFixed(1)),
            v2: Number(vVal.toFixed(1)),
            m3: Number(m.toFixed(1)),
          });
        }

        maxP = Number(pVal.toFixed(1));
        maxV2 = Number(vVal.toFixed(1));
        maxM3 = Number(mEnd.toFixed(1));

        // Calibrated capacity so lower-mid critical columns reach realistic 0.78–1.08 D/C under COMBO2
        const capP = cfg.isConcrete ? 9200 : 10800;
        const capM = cfg.isConcrete ? 760 : 940;
        const capV = cfg.isConcrete ? 680 : 860;
        const pRatio = Math.abs(maxP) / capP;
        const mRatio = Math.abs(maxM3) / capM;
        pmmRatio = Number((pRatio + 0.88 * mRatio).toFixed(3));
        shearRatio = Number((Math.abs(maxV2) / capV).toFixed(3));

        // Create 2 realistic hot-spot columns on 2F–3F in COMBO2 for engineer verification
        const hotspotBoost =
          (isC2 || isEQX) && (storyIdx === 1 || storyIdx === 2) && isInterior && midX > cx * 0.7 && midX < cx * 1.2
            ? 0.22
            : 0;
        dcRatio = Number(Math.max(pmmRatio + hotspotBoost, shearRatio).toFixed(3));
        governingNote = cfg.isConcrete ? 'ACI 318-19 22.4 PMM 軸彎檢核' : 'AISC 360-16 Eq. H1-1a 壓彎互制';
      } else if (frame.type === 'beam') {
        const wGrav = gravFactor * (isInterior ? 42 : 26); // kN/m uniform load
        const L = frame.length;
        const latShear = isXAligned
          ? (stResp.shearX / Math.max(numColsPerFloor * 0.55, 1)) * 0.45
          : (stResp.shearY / Math.max(numColsPerFloor * 0.55, 1)) * 0.45;
        const mLatEnd = latShear * L * 0.48;
        const pAxial = -latShear * 0.35;

        let peakM = 0;
        let peakV = 0;
        for (let k = 0; k <= 4; k++) {
          const r = k * 0.25;
          const x = r * L;
          // Fixed-end gravity moment + lateral seismic sway moment
          const mGrav = -(wGrav * L * L) / 12 + (wGrav * L * x) / 2 - (wGrav * x * x) / 2;
          const mLat = mLatEnd * (1 - 2 * r);
          const mTot = mGrav + mLat;
          const vTot = (wGrav * L) / 2 - wGrav * x - (2 * mLatEnd) / L;
          if (Math.abs(mTot) > Math.abs(peakM)) peakM = mTot;
          if (Math.abs(vTot) > Math.abs(peakV)) peakV = vTot;
          stations.push({
            ratio: r,
            dist: Number(x.toFixed(2)),
            p: Number(pAxial.toFixed(1)),
            v2: Number(vTot.toFixed(1)),
            m3: Number(mTot.toFixed(1)),
          });
        }

        maxP = Number(pAxial.toFixed(1));
        maxV2 = Number(peakV.toFixed(1));
        maxM3 = Number(peakM.toFixed(1));

        const capM = cfg.isConcrete ? 560 : 780;
        const capV = cfg.isConcrete ? 480 : 640;
        pmmRatio = Number((Math.abs(maxM3) / capM).toFixed(3));
        shearRatio = Number((Math.abs(maxV2) / capV).toFixed(3));

        // Realistic beam flexural hot-spots at lower-mid stories under seismic combo
        const beamHotspot =
          isC2 && isXAligned && storyIdx === 2 && Math.abs(midY - cy) < 1 && midX < cx ? 0.19 : 0;
        dcRatio = Number(Math.max(pmmRatio + beamHotspot, shearRatio).toFixed(3));
        governingNote = cfg.isConcrete ? 'ACI 318-19 22.2 梁斷面抗彎檢核' : 'AISC 360-16 Ch. F 主軸受彎檢核';
      } else {
        // Diagonal brace: dominated by axial force
        const latBraceV = isXAligned ? stResp.shearX * 0.24 : stResp.shearY * 0.28;
        const sign = (storyIdx + Math.round(midX)) % 2 === 0 ? -1 : 1;
        const axialBrace = sign * latBraceV * 1.28 - gravFactor * 145;
        const smallM = axialBrace * 0.012;
        const smallV = axialBrace * 0.008;

        for (let k = 0; k <= 4; k++) {
          const r = k * 0.25;
          stations.push({
            ratio: r,
            dist: Number((r * frame.length).toFixed(2)),
            p: Number(axialBrace.toFixed(1)),
            v2: Number(smallV.toFixed(1)),
            m3: Number((smallM * Math.sin(Math.PI * r)).toFixed(1)),
          });
        }

        maxP = Number(axialBrace.toFixed(1));
        maxV2 = Number(smallV.toFixed(1));
        maxM3 = Number(smallM.toFixed(1));
        const capP = cfg.isConcrete ? 2400 : 3200;
        pmmRatio = Number((Math.abs(maxP) / capP).toFixed(3));
        shearRatio = Number((Math.abs(maxV2) / 600).toFixed(3));
        dcRatio = Number(Math.max(pmmRatio, shearRatio).toFixed(3));
        governingNote = 'AISC 360-16 Ch. E 斜撐挫屈檢核';
      }

      if (lc.category === 'modal') {
        dcRatio = Number(Math.min(0.95, Math.abs(stResp.driftX + stResp.driftY) * 140).toFixed(3));
        governingNote = '模態振型正規化反應';
      }

      frameForces[frame.id] = {
        frameId: frame.id,
        maxP,
        maxV2,
        maxM3,
        dcRatio,
        pmmRatio,
        shearRatio,
        governingNote,
        stations,
      };
    }

    return {
      caseId: lc.id,
      baseShearX: Number((storyResponses[0]?.shearX ?? 0).toFixed(1)),
      baseShearY: Number((storyResponses[0]?.shearY ?? 0).toFixed(1)),
      maxRoofDispX: Number((storyResponses[numStories - 1]?.maxDispX ?? 0).toFixed(2)),
      maxRoofDispY: Number((storyResponses[numStories - 1]?.maxDispY ?? 0).toFixed(2)),
      maxDriftX: Number(maxDriftX.toFixed(5)),
      maxDriftY: Number(maxDriftY.toFixed(5)),
      nodeDisplacements,
      storyResponses,
      frameForces,
    };
  };

  const resultsByCase: Record<string, CaseResults> = {};
  for (const lc of loadCases) {
    resultsByCase[lc.id] = computeCaseResults(lc);
  }

  // Generate 12-mode participating mass ratios (summing to >94% per seismic code requirement)
  const rawModes: Array<{ mult: number; ux: number; uy: number; rz: number; dir: ModalMode['dominantDirection'] }> = [
    { mult: 1.0, ux: 72.4, uy: 1.8, rz: 2.1, dir: 'X 平動' },
    { mult: t2 / t1, ux: 1.9, uy: 70.6, rz: 3.4, dir: 'Y 平動' },
    { mult: t3 / t1, ux: 2.4, uy: 3.2, rz: 69.8, dir: 'Z 扭轉' },
    { mult: 0.34, ux: 11.8, uy: 0.6, rz: 1.1, dir: 'X 平動' },
    { mult: 0.31, ux: 0.5, uy: 12.4, rz: 1.2, dir: 'Y 平動' },
    { mult: 0.25, ux: 0.9, uy: 1.1, rz: 11.9, dir: 'Z 扭轉' },
    { mult: 0.19, ux: 4.1, uy: 0.4, rz: 0.6, dir: 'X 平動' },
    { mult: 0.17, ux: 0.3, uy: 4.3, rz: 0.5, dir: 'Y 平動' },
    { mult: 0.14, ux: 0.4, uy: 0.5, rz: 4.2, dir: 'Z 扭轉' },
    { mult: 0.11, ux: 1.9, uy: 0.2, rz: 0.3, dir: 'X 平動' },
    { mult: 0.095, ux: 0.2, uy: 1.8, rz: 0.4, dir: 'Y 平動' },
    { mult: 0.082, ux: 0.3, uy: 0.4, rz: 1.7, dir: '耦合振型' },
  ];

  let sumUx = 0;
  let sumUy = 0;
  let sumRz = 0;
  const modalData: ModalMode[] = rawModes.map((m, idx) => {
    const period = Number((t1 * m.mult).toFixed(3));
    sumUx = Number(Math.min(99.5, sumUx + m.ux).toFixed(2));
    sumUy = Number(Math.min(99.5, sumUy + m.uy).toFixed(2));
    sumRz = Number(Math.min(99.5, sumRz + m.rz).toFixed(2));
    return {
      mode: idx + 1,
      period,
      frequency: Number((1 / period).toFixed(3)),
      ux: m.ux,
      uy: m.uy,
      rz: m.rz,
      sumUx,
      sumUy,
      sumRz,
      dominantDirection: m.dir,
    };
  });

  return {
    metadata: {
      id: cfg.id,
      name: cfg.name,
      description: cfg.description,
      units: {
        force: 'kN',
        length: 'm',
        moment: 'kN·m',
        displacement: 'mm',
      },
      designCode: cfg.designCode,
      source: 'demo',
      timestamp: '2026-12-19 08:00',
      etabsVersion: 'ETABS Ultimate 22.1.0 (OAPI Schema)',
    },
    stories,
    nodes,
    frames,
    loadCases,
    resultsByCase,
    modalData,
  };
}

export const DEMO_STEEL_TOWER: StructuralModel = buildStructuralModel({
  id: 'demo-smrf-12f',
  name: '台北科技總部 12F 鋼構大樓 (SMRF)',
  description: '12 層鋼骨抗彎矩構架含核心斜撐系統（SN490B / SM570M），4×3 跨距配置。',
  designCode: 'AISC 360-16 / 台灣耐震規範',
  xCoords: [0, 8, 16, 24],
  yCoords: [0, 7.5, 15],
  storyHeights: [4.8, 3.8, 3.6, 3.6, 3.6, 3.6, 3.6, 3.6, 3.6, 3.6, 3.6, 3.6],
  hasCoreBraces: true,
  isConcrete: false,
  baseWeightPerFloor: 3650,
  fundamentalPeriodX: 1.482,
  fundamentalPeriodY: 1.314,
  baseShearCoefX: 0.138,
  baseShearCoefY: 0.146,
});

export const DEMO_RC_OFFICE: StructuralModel = buildStructuralModel({
  id: 'demo-rc-8f',
  name: '新竹研發園區 8F RC 辦公大樓 (含退縮層)',
  description: '8 層鋼筋混凝土雙重抗震系統，6F 以上具建築立面退縮設計（ACI 318-19）。',
  designCode: 'ACI 318-19 / 台灣混凝土結構規範',
  xCoords: [0, 7.2, 14.4, 21.6],
  yCoords: [0, 7.2, 14.4],
  storyHeights: [4.5, 3.8, 3.5, 3.5, 3.5, 3.5, 3.5, 3.5],
  setbackFromStory: 5,
  hasCoreBraces: false,
  isConcrete: true,
  baseWeightPerFloor: 4400,
  fundamentalPeriodX: 0.864,
  fundamentalPeriodY: 0.792,
  baseShearCoefX: 0.165,
  baseShearCoefY: 0.172,
});

export const BUILTIN_DEMO_MODELS: StructuralModel[] = [DEMO_STEEL_TOWER, DEMO_RC_OFFICE];
