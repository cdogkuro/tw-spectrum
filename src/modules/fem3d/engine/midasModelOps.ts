import type {
  Element3D,
  ElementRole3D,
  Model3D,
  NodalLoad3D,
  Node3D,
  Restraint6,
} from '../types/fem3d';
import { detectDiaphragmsFromNodes } from '../data/fem3dPresets';

const COORD_TOL = 1e-3;

export interface MidasOpResult {
  model: Model3D;
  message: string;
  createdNodeIds?: string[];
  createdElementIds?: string[];
  error?: string;
}

export const SUPPORT_PRESETS: Record<
  'fixed' | 'pin' | 'roller_z' | 'free',
  { label: string; short: string; restraint: Restraint6 }
> = {
  fixed: {
    label: '固定端 (Fixed)',
    short: 'Fixed',
    restraint: [true, true, true, true, true, true],
  },
  pin: {
    label: '鉸支承 (Pin)',
    short: 'Pin',
    restraint: [true, true, true, false, false, false],
  },
  roller_z: {
    label: '垂直滾支 (Roller Uz)',
    short: 'Roller',
    restraint: [false, false, true, false, false, false],
  },
  free: {
    label: '釋放自由 (Free)',
    short: 'Free',
    restraint: [false, false, false, false, false, false],
  },
};

function roundCoord(v: number): number {
  return Math.round(v * 10000) / 10000;
}

export function getMaxNumericSuffix(ids: string[], prefix: string): number {
  let max = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`, 'i');
  for (const id of ids) {
    const m = re.exec(id);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return max;
}

function findCoincidentNode(nodes: Node3D[], x: number, y: number, z: number): Node3D | undefined {
  return nodes.find(
    (n) =>
      Math.abs(n.x - x) <= COORD_TOL &&
      Math.abs(n.y - y) <= COORD_TOL &&
      Math.abs(n.z - z) <= COORD_TOL
  );
}

function hasDuplicateElement(elements: Element3D[], iNodeId: string, jNodeId: string): boolean {
  return elements.some(
    (e) =>
      (e.iNodeId === iNodeId && e.jNodeId === jNodeId) ||
      (e.iNodeId === jNodeId && e.jNodeId === iNodeId)
  );
}

export function inferRoleFromCoords(ni: Node3D, nj: Node3D): ElementRole3D {
  const dx = Math.abs(nj.x - ni.x);
  const dy = Math.abs(nj.y - ni.y);
  const dz = Math.abs(nj.z - ni.z);
  const horiz = Math.hypot(dx, dy);
  if (dz > 0.05 && horiz < 0.05) return 'column';
  if (dz < 0.05 && horiz >= 0.05) return 'beam';
  return 'brace';
}

export function getStoryElevations(nodes: Node3D[]): number[] {
  const zs: number[] = [];
  for (const n of nodes) {
    const z = Number(n.z.toFixed(2));
    if (!zs.some((v) => Math.abs(v - z) < 0.12)) zs.push(z);
  }
  zs.sort((a, b) => a - b);
  return zs;
}

export function getStoryLabel(z: number, allElevations: number[]): string {
  const idx = allElevations.findIndex((e) => Math.abs(e - z) < 0.12);
  if (idx <= 0) return '1F / Base';
  if (idx === allElevations.length - 1) return 'RF';
  return `${idx + 1}F`;
}

function refreshDiaphragmsNonDestructive(model: Model3D, nodes: Node3D[]): Model3D['diaphragms'] {
  const existing = model.diaphragms ?? [];
  if (existing.length === 0) return existing;
  const anyRigid = existing.some((d) => d.type === 'rigid');
  return detectDiaphragmsFromNodes(
    nodes,
    anyRigid ? 'rigid' : 'none',
    existing,
    model.spectrumConfig.floorLoadKNm2
  );
}

// ============================================================================
// 1. Create Node
// ============================================================================
export function createNodeOp(
  model: Model3D,
  params: { x: number; y: number; z: number; restraint: Restraint6 }
): MidasOpResult {
  const x = roundCoord(params.x);
  const y = roundCoord(params.y);
  const z = roundCoord(params.z);

  const existing = findCoincidentNode(model.nodes, x, y, z);
  if (existing) {
    return {
      model,
      message: `座標 (${x}, ${y}, ${z}) 已存在節點 ${existing.id}，已自動選取該節點`,
      createdNodeIds: [existing.id],
    };
  }

  const nextNum = getMaxNumericSuffix(
    model.nodes.map((n) => n.id),
    'N'
  );
  const id = `N${nextNum + 1}`;
  const newNode: Node3D = {
    id,
    x,
    y,
    z,
    restraint: [...params.restraint] as Restraint6,
  };
  const nextNodes = [...model.nodes, newNode];
  return {
    model: {
      ...model,
      nodes: nextNodes,
      diaphragms: refreshDiaphragmsNonDestructive(model, nextNodes),
    },
    message: `已新增節點 ${id} (${x}, ${y}, ${z} m)`,
    createdNodeIds: [id],
  };
}

// ============================================================================
// 2. Create Element (between two existing nodes)
// ============================================================================
export function createElementOp(
  model: Model3D,
  params: {
    iNodeId: string;
    jNodeId: string;
    role: ElementRole3D | 'auto';
    materialId: string;
    sectionId: string;
    betaDeg?: number;
    udlGravityKNm?: number;
  }
): MidasOpResult {
  if (!params.iNodeId || !params.jNodeId || params.iNodeId === params.jNodeId) {
    return { model, message: '', error: '起點與訖點節點不可相同。' };
  }
  const ni = model.nodes.find((n) => n.id === params.iNodeId);
  const nj = model.nodes.find((n) => n.id === params.jNodeId);
  if (!ni || !nj) {
    return { model, message: '', error: '找不到指定的起點或訖點節點。' };
  }
  const len = Math.hypot(nj.x - ni.x, nj.y - ni.y, nj.z - ni.z);
  if (len < 0.01) {
    return { model, message: '', error: '兩節點距離過近（< 1 cm），無法建立桿件。' };
  }
  if (hasDuplicateElement(model.elements, params.iNodeId, params.jNodeId)) {
    return {
      model,
      message: '',
      error: `節點 ${params.iNodeId} 與 ${params.jNodeId} 之間已存在桿件。`,
    };
  }

  const nextNum = getMaxNumericSuffix(
    model.elements.map((e) => e.id),
    'E'
  );
  const id = `E${nextNum + 1}`;
  const resolvedRole: ElementRole3D =
    params.role === 'auto' ? inferRoleFromCoords(ni, nj) : params.role;

  const newEl: Element3D = {
    id,
    iNodeId: params.iNodeId,
    jNodeId: params.jNodeId,
    materialId: params.materialId || model.materials[0]?.id || 'mat_rc',
    sectionId: params.sectionId || model.sections[0]?.id || 'sec_col',
    role: resolvedRole,
    betaDeg: params.betaDeg ?? 0,
    udlGravityKNm:
      resolvedRole === 'beam' && params.udlGravityKNm && params.udlGravityKNm > 0
        ? params.udlGravityKNm
        : undefined,
  };

  return {
    model: {
      ...model,
      elements: [...model.elements, newEl],
    },
    message: `已建立桿件 ${id}（${params.iNodeId} → ${params.jNodeId}，L=${len.toFixed(2)} m）`,
    createdElementIds: [id],
  };
}

// ============================================================================
// 3. Translate Nodes (Move or Copy × N times)
// ============================================================================
export function translateNodesOp(
  model: Model3D,
  nodeIds: string[],
  params: { dx: number; dy: number; dz: number; times: number; copy: boolean }
): MidasOpResult {
  if (nodeIds.length === 0) {
    return { model, message: '', error: '請先在 3D 畫面或工程樹選取至少 1 個節點。' };
  }
  const { dx, dy, dz, copy } = params;
  const times = Math.max(1, Math.min(20, Math.round(params.times)));
  if (Math.hypot(dx, dy, dz) < 1e-5) {
    return { model, message: '', error: '請輸入非零平移向量 (dx, dy, dz)。' };
  }

  const selectedSet = new Set(nodeIds);
  if (!copy) {
    const nextNodes = model.nodes.map((n) =>
      selectedSet.has(n.id)
        ? {
            ...n,
            x: roundCoord(n.x + dx),
            y: roundCoord(n.y + dy),
            z: roundCoord(n.z + dz),
          }
        : n
    );
    return {
      model: {
        ...model,
        nodes: nextNodes,
        diaphragms: refreshDiaphragmsNonDestructive(model, nextNodes),
      },
      message: `已平移移動 ${nodeIds.length} 個節點 (Δ=${dx}, ${dy}, ${dz} m)`,
      createdNodeIds: nodeIds,
    };
  }

  const nextNodes = [...model.nodes];
  let maxN = getMaxNumericSuffix(
    nextNodes.map((n) => n.id),
    'N'
  );
  const createdIds: string[] = [];

  for (let step = 1; step <= times; step++) {
    for (const srcId of nodeIds) {
      const src = model.nodes.find((n) => n.id === srcId);
      if (!src) continue;
      const nx = roundCoord(src.x + dx * step);
      const ny = roundCoord(src.y + dy * step);
      const nz = roundCoord(src.z + dz * step);
      const dup = findCoincidentNode(nextNodes, nx, ny, nz);
      if (dup) {
        createdIds.push(dup.id);
        continue;
      }
      maxN++;
      const id = `N${maxN}`;
      nextNodes.push({
        id,
        x: nx,
        y: ny,
        z: nz,
        // Copied elevated nodes default to free unless still on z=0 ground level with same restraint
        restraint:
          Math.abs(dz) > 0.01
            ? [false, false, false, false, false, false]
            : ([...src.restraint] as Restraint6),
      });
      createdIds.push(id);
    }
  }

  return {
    model: {
      ...model,
      nodes: nextNodes,
      diaphragms: refreshDiaphragmsNonDestructive(model, nextNodes),
    },
    message: `已複製平移 ${createdIds.length} 個節點（${times} 次，Δ=${dx}, ${dy}, ${dz} m）`,
    createdNodeIds: createdIds,
  };
}

// ============================================================================
// 4. Translate Elements (Copy or Move Elements + auto-merge nodes)
// ============================================================================
export function translateElementsOp(
  model: Model3D,
  elementIds: string[],
  params: { dx: number; dy: number; dz: number; times: number; copy: boolean }
): MidasOpResult {
  if (elementIds.length === 0) {
    return { model, message: '', error: '請先在 3D 畫面或工程樹選取至少 1 根桿件。' };
  }
  const { dx, dy, dz, copy } = params;
  const times = Math.max(1, Math.min(20, Math.round(params.times)));
  if (Math.hypot(dx, dy, dz) < 1e-5) {
    return { model, message: '', error: '請輸入非零平移向量 (dx, dy, dz)。' };
  }

  const selectedEls = model.elements.filter((e) => elementIds.includes(e.id));
  if (selectedEls.length === 0) {
    return { model, message: '', error: '找不到選取的桿件。' };
  }

  if (!copy) {
    const affectedNodeIds = new Set<string>();
    for (const el of selectedEls) {
      affectedNodeIds.add(el.iNodeId);
      affectedNodeIds.add(el.jNodeId);
    }
    const nextNodes = model.nodes.map((n) =>
      affectedNodeIds.has(n.id)
        ? {
            ...n,
            x: roundCoord(n.x + dx),
            y: roundCoord(n.y + dy),
            z: roundCoord(n.z + dz),
          }
        : n
    );
    return {
      model: {
        ...model,
        nodes: nextNodes,
        diaphragms: refreshDiaphragmsNonDestructive(model, nextNodes),
      },
      message: `已平移移動 ${selectedEls.length} 根桿件及其 ${affectedNodeIds.size} 個端點`,
      createdElementIds: elementIds,
    };
  }

  const nextNodes = [...model.nodes];
  const nextElements = [...model.elements];
  let maxN = getMaxNumericSuffix(
    nextNodes.map((n) => n.id),
    'N'
  );
  let maxE = getMaxNumericSuffix(
    nextElements.map((e) => e.id),
    'E'
  );
  const createdElementIds: string[] = [];

  const getOrCreateShiftedNode = (srcId: string, step: number): string | null => {
    const src = model.nodes.find((n) => n.id === srcId);
    if (!src) return null;
    const nx = roundCoord(src.x + dx * step);
    const ny = roundCoord(src.y + dy * step);
    const nz = roundCoord(src.z + dz * step);
    const dup = findCoincidentNode(nextNodes, nx, ny, nz);
    if (dup) return dup.id;
    maxN++;
    const id = `N${maxN}`;
    nextNodes.push({
      id,
      x: nx,
      y: ny,
      z: nz,
      restraint:
        Math.abs(dz) > 0.01
          ? [false, false, false, false, false, false]
          : ([...src.restraint] as Restraint6),
    });
    return id;
  };

  for (let step = 1; step <= times; step++) {
    for (const el of selectedEls) {
      const niId = getOrCreateShiftedNode(el.iNodeId, step);
      const njId = getOrCreateShiftedNode(el.jNodeId, step);
      if (!niId || !njId || niId === njId) continue;
      if (hasDuplicateElement(nextElements, niId, njId)) continue;
      maxE++;
      const eid = `E${maxE}`;
      nextElements.push({
        ...el,
        id: eid,
        iNodeId: niId,
        jNodeId: njId,
      });
      createdElementIds.push(eid);
    }
  }

  return {
    model: {
      ...model,
      nodes: nextNodes,
      elements: nextElements,
      diaphragms: refreshDiaphragmsNonDestructive(model, nextNodes),
    },
    message: `已複製平移建立 ${createdElementIds.length} 根桿件（自動合併重合節點）`,
    createdElementIds,
  };
}

// ============================================================================
// 5. Extrude Nodes -> Line Elements (MIDAS Gen Classic Command!)
// ============================================================================
export function extrudeNodesOp(
  model: Model3D,
  nodeIds: string[],
  params: {
    dx: number;
    dy: number;
    dz: number;
    times: number;
    role: ElementRole3D | 'auto';
    materialId: string;
    sectionId: string;
    betaDeg?: number;
    udlGravityKNm?: number;
  }
): MidasOpResult {
  if (nodeIds.length === 0) {
    return { model, message: '', error: '請先選取要擠出（Extrude）的起始節點。' };
  }
  const { dx, dy, dz } = params;
  const times = Math.max(1, Math.min(20, Math.round(params.times)));
  if (Math.hypot(dx, dy, dz) < 0.01) {
    return { model, message: '', error: '擠出位移向量長度需大於 1 cm。' };
  }

  const nextNodes = [...model.nodes];
  const nextElements = [...model.elements];
  let maxN = getMaxNumericSuffix(
    nextNodes.map((n) => n.id),
    'N'
  );
  let maxE = getMaxNumericSuffix(
    nextElements.map((e) => e.id),
    'E'
  );

  const createdElementIds: string[] = [];
  const tipNodeIds: string[] = [];

  for (const startId of nodeIds) {
    let currNode = nextNodes.find((n) => n.id === startId);
    if (!currNode) continue;

    for (let step = 1; step <= times; step++) {
      const nx = roundCoord(currNode.x + dx);
      const ny = roundCoord(currNode.y + dy);
      const nz = roundCoord(currNode.z + dz);

      let targetNode = findCoincidentNode(nextNodes, nx, ny, nz);
      if (!targetNode) {
        maxN++;
        targetNode = {
          id: `N${maxN}`,
          x: nx,
          y: ny,
          z: nz,
          restraint: [false, false, false, false, false, false],
        };
        nextNodes.push(targetNode);
      }

      if (currNode.id !== targetNode.id && !hasDuplicateElement(nextElements, currNode.id, targetNode.id)) {
        maxE++;
        const resolvedRole: ElementRole3D =
          params.role === 'auto' ? inferRoleFromCoords(currNode, targetNode) : params.role;
        const eid = `E${maxE}`;
        nextElements.push({
          id: eid,
          iNodeId: currNode.id,
          jNodeId: targetNode.id,
          materialId: params.materialId || model.materials[0]?.id || 'mat_rc',
          sectionId: params.sectionId || model.sections[0]?.id || 'sec_col',
          role: resolvedRole,
          betaDeg: params.betaDeg ?? 0,
          udlGravityKNm:
            resolvedRole === 'beam' && params.udlGravityKNm && params.udlGravityKNm > 0
              ? params.udlGravityKNm
              : undefined,
        });
        createdElementIds.push(eid);
      }

      currNode = targetNode;
    }

    tipNodeIds.push(currNode.id);
  }

  return {
    model: {
      ...model,
      nodes: nextNodes,
      elements: nextElements,
      diaphragms: refreshDiaphragmsNonDestructive(model, nextNodes),
    },
    message: `已由 ${nodeIds.length} 個節點擠出建立 ${createdElementIds.length} 根桿件（${times} 段）`,
    createdNodeIds: tipNodeIds,
    createdElementIds,
  };
}

// ============================================================================
// 6. Divide Elements (Split each selected element into N equal segments)
// ============================================================================
export function divideElementsOp(
  model: Model3D,
  elementIds: string[],
  divisions: number
): MidasOpResult {
  if (elementIds.length === 0) {
    return { model, message: '', error: '請先選取要等分切割的桿件。' };
  }
  const nDiv = Math.max(2, Math.min(12, Math.round(divisions)));
  const targetSet = new Set(elementIds);

  const nextNodes = [...model.nodes];
  const nextElements: Element3D[] = [];
  let maxN = getMaxNumericSuffix(
    nextNodes.map((n) => n.id),
    'N'
  );
  let maxE = getMaxNumericSuffix(
    model.elements.map((e) => e.id),
    'E'
  );

  const createdNodeIds: string[] = [];
  const createdElementIds: string[] = [];
  let dividedCount = 0;

  for (const el of model.elements) {
    if (!targetSet.has(el.id)) {
      nextElements.push(el);
      continue;
    }
    const ni = nextNodes.find((n) => n.id === el.iNodeId);
    const nj = nextNodes.find((n) => n.id === el.jNodeId);
    if (!ni || !nj) {
      nextElements.push(el);
      continue;
    }

    dividedCount++;
    const chainIds: string[] = [ni.id];
    for (let k = 1; k < nDiv; k++) {
      const t = k / nDiv;
      const x = roundCoord(ni.x + (nj.x - ni.x) * t);
      const y = roundCoord(ni.y + (nj.y - ni.y) * t);
      const z = roundCoord(ni.z + (nj.z - ni.z) * t);
      let mid = findCoincidentNode(nextNodes, x, y, z);
      if (!mid) {
        maxN++;
        mid = {
          id: `N${maxN}`,
          x,
          y,
          z,
          restraint: [false, false, false, false, false, false],
        };
        nextNodes.push(mid);
        createdNodeIds.push(mid.id);
      }
      chainIds.push(mid.id);
    }
    chainIds.push(nj.id);

    for (let s = 0; s < nDiv; s++) {
      const segId = s === 0 ? el.id : `E${++maxE}`;
      nextElements.push({
        ...el,
        id: segId,
        iNodeId: chainIds[s],
        jNodeId: chainIds[s + 1],
      });
      createdElementIds.push(segId);
    }
  }

  return {
    model: {
      ...model,
      nodes: nextNodes,
      elements: nextElements,
      diaphragms: refreshDiaphragmsNonDestructive(model, nextNodes),
    },
    message: `已將 ${dividedCount} 根桿件各等分為 ${nDiv} 段（新增 ${createdNodeIds.length} 個節點）`,
    createdNodeIds,
    createdElementIds,
  };
}

// ============================================================================
// 7. Assign Supports (Boundary Conditions) to Selected Nodes
// ============================================================================
export function assignSupportsOp(
  model: Model3D,
  nodeIds: string[],
  restraint: Restraint6
): MidasOpResult {
  if (nodeIds.length === 0) {
    return { model, message: '', error: '請先在 3D 畫面或工程樹選取至少 1 個節點。' };
  }
  const set = new Set(nodeIds);
  const nextNodes = model.nodes.map((n) =>
    set.has(n.id) ? { ...n, restraint: [...restraint] as Restraint6 } : n
  );
  const dofStr = ['Ux', 'Uy', 'Uz', 'Rx', 'Ry', 'Rz']
    .filter((_, i) => restraint[i])
    .join('/');
  return {
    model: { ...model, nodes: nextNodes },
    message: `已指派 ${nodeIds.length} 個節點之支承束制為 [${dofStr || 'Free'}]`,
  };
}

// ============================================================================
// 8. Assign Properties (Material / Section / Role / Beta / UDL) to Selected Elements
// ============================================================================
export function assignElementPropertiesOp(
  model: Model3D,
  elementIds: string[],
  patch: Partial<Pick<Element3D, 'materialId' | 'sectionId' | 'role' | 'betaDeg' | 'udlGravityKNm'>>
): MidasOpResult {
  if (elementIds.length === 0) {
    return { model, message: '', error: '請先在 3D 畫面或工程樹選取至少 1 根桿件。' };
  }
  const set = new Set(elementIds);
  const nextElements = model.elements.map((el) => (set.has(el.id) ? { ...el, ...patch } : el));
  return {
    model: { ...model, elements: nextElements },
    message: `已套用性質更新至 ${elementIds.length} 根選取桿件`,
  };
}

// ============================================================================
// 9. Assign Nodal Loads to Selected Nodes
// ============================================================================
export function assignNodalLoadsOp(
  model: Model3D,
  nodeIds: string[],
  load: { fx: number; fy: number; fz: number; mx: number; my: number; mz: number },
  mode: 'add' | 'replace' | 'clear'
): MidasOpResult {
  if (nodeIds.length === 0) {
    return { model, message: '', error: '請先選取至少 1 個節點以施加或清除載重。' };
  }
  const set = new Set(nodeIds);
  if (mode === 'clear') {
    const before = model.nodalLoads.length;
    const nextLoads = model.nodalLoads.filter((l) => !set.has(l.nodeId));
    return {
      model: { ...model, nodalLoads: nextLoads },
      message: `已清除選取節點上共 ${before - nextLoads.length} 筆集中載重`,
    };
  }

  const isZero =
    Math.abs(load.fx) < 1e-6 &&
    Math.abs(load.fy) < 1e-6 &&
    Math.abs(load.fz) < 1e-6 &&
    Math.abs(load.mx) < 1e-6 &&
    Math.abs(load.my) < 1e-6 &&
    Math.abs(load.mz) < 1e-6;
  if (isZero) {
    return { model, message: '', error: '請輸入至少一個非零載重分量。' };
  }

  const baseLoads =
    mode === 'replace' ? model.nodalLoads.filter((l) => !set.has(l.nodeId)) : [...model.nodalLoads];

  const stamp = Date.now().toString(36).slice(-4);
  const added: NodalLoad3D[] = nodeIds.map((nodeId, idx) => ({
    id: `NL_${stamp}_${idx}`,
    nodeId,
    fx: Number(load.fx.toFixed(3)),
    fy: Number(load.fy.toFixed(3)),
    fz: Number(load.fz.toFixed(3)),
    mx: Number(load.mx.toFixed(3)),
    my: Number(load.my.toFixed(3)),
    mz: Number(load.mz.toFixed(3)),
  }));

  return {
    model: { ...model, nodalLoads: [...baseLoads, ...added] },
    message: `已於 ${nodeIds.length} 個節點${mode === 'replace' ? '取代' : '新增'}集中載重`,
  };
}

// ============================================================================
// 10. Delete Selected Nodes & Elements
// ============================================================================
export function deleteSelectionOp(
  model: Model3D,
  nodeIds: string[],
  elementIds: string[]
): MidasOpResult {
  if (nodeIds.length === 0 && elementIds.length === 0) {
    return { model, message: '', error: '目前尚未選取任何節點或桿件。' };
  }

  const nodeSet = new Set(nodeIds);
  const elSet = new Set(elementIds);

  const remainingNodes = model.nodes.filter((n) => !nodeSet.has(n.id));
  if (remainingNodes.length < 2) {
    return { model, message: '', error: '模型至少須保留 2 個節點，無法全部刪除。' };
  }

  const remainingElements = model.elements.filter(
    (e) => !elSet.has(e.id) && !nodeSet.has(e.iNodeId) && !nodeSet.has(e.jNodeId)
  );
  if (remainingElements.length < 1) {
    return { model, message: '', error: '模型至少須保留 1 根桿件，無法刪除所有桿件。' };
  }

  const remainingLoads = model.nodalLoads.filter((l) => !nodeSet.has(l.nodeId));
  const delN = model.nodes.length - remainingNodes.length;
  const delE = model.elements.length - remainingElements.length;

  return {
    model: {
      ...model,
      nodes: remainingNodes,
      elements: remainingElements,
      nodalLoads: remainingLoads,
      diaphragms: refreshDiaphragmsNonDestructive(model, remainingNodes),
    },
    message: `已刪除 ${delN} 個節點與 ${delE} 根桿件`,
  };
}
