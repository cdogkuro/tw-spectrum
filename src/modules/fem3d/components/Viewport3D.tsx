import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Pause, Play, RotateCcw } from 'lucide-react';
import type {
  Fem3DAnalysisResult,
  LoadCaseKey3D,
  Model3D,
} from '../types/fem3d';

export type ViewportDisplayMode = 'model' | 'modal' | 'deformed' | 'contour';
export type ContourMetric3D = 'moment' | 'shear' | 'axial';

interface Viewport3DProps {
  model: Model3D;
  result: Fem3DAnalysisResult | null;
  isDark: boolean;
  displayMode: ViewportDisplayMode;
  onChangeDisplayMode: (mode: ViewportDisplayMode) => void;
  activeModeIndex: number;
  onChangeActiveModeIndex: (idx: number) => void;
  activeLoadCase: LoadCaseKey3D;
  onChangeActiveLoadCase: (lc: LoadCaseKey3D) => void;
  selectedElementId: string | null;
  onSelectElement: (id: string | null) => void;
}

// Pre-allocated math helpers at module scope (Zero GC inside render loop)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _color = new THREE.Color();

// Engineering (X, Y, Z-up) -> Three.js (X, Z-up -> Y, -Y -> Z)
function engToThree(x: number, y: number, z: number, target: THREE.Vector3): THREE.Vector3 {
  return target.set(x, z, -y);
}

// Heat-map color ramp: 0 (Cobalt Blue) -> 0.35 (Cyan) -> 0.7 (Amber) -> 1.0 (Crimson)
function sampleHeatColor(tRaw: number, out: THREE.Color): THREE.Color {
  const t = Math.max(0, Math.min(1, tRaw));
  if (t < 0.35) {
    const k = t / 0.35;
    return out.setRGB(0.14 + 0.04 * k, 0.39 + 0.34 * k, 0.92 - 0.14 * k);
  }
  if (t < 0.7) {
    const k = (t - 0.35) / 0.35;
    return out.setRGB(0.18 + 0.78 * k, 0.73 - 0.11 * k, 0.78 - 0.72 * k);
  }
  const k = (t - 0.7) / 0.3;
  return out.setRGB(0.96 - 0.08 * k, 0.62 - 0.46 * k, 0.06 + 0.12 * k);
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

interface MemberMeshEntry {
  elementId: string;
  role: 'column' | 'beam' | 'brace';
  iIdx: number;
  jIdx: number;
  width: number;
  depth: number;
  baseColorHex: number;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
}

interface NodeMeshEntry {
  nodeId: string;
  idx: number;
  mesh: THREE.Mesh;
}

const LOAD_CASE_LABELS: Record<LoadCaseKey3D, string> = {
  gravity: '靜載重 D',
  rsa_x: '反應譜 Ex',
  rsa_y: '反應譜 Ey',
  combo_xy: '1.2D+Ex+0.3Ey',
  combo_yx: '1.2D+0.3Ex+Ey',
};

export const Viewport3D: React.FC<Viewport3DProps> = ({
  model,
  result,
  isDark,
  displayMode,
  onChangeDisplayMode,
  activeModeIndex,
  onChangeActiveModeIndex,
  activeLoadCase,
  onChangeActiveLoadCase,
  selectedElementId,
  onSelectElement,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [deformScale, setDeformScale] = useState(1.0);
  const [contourMetric, setContourMetric] = useState<ContourMetric3D>('moment');

  // Mutable refs so React state updates never tear down the WebGLRenderer
  const stateRef = useRef({
    model,
    result,
    isDark,
    displayMode,
    activeModeIndex,
    activeLoadCase,
    selectedElementId,
    isPlaying,
    deformScale,
    contourMetric,
  });
  stateRef.current = {
    model,
    result,
    isDark,
    displayMode,
    activeModeIndex,
    activeLoadCase,
    selectedElementId,
    isPlaying,
    deformScale,
    contourMetric,
  };

  const onSelectElementRef = useRef(onSelectElement);
  onSelectElementRef.current = onSelectElement;

  const sceneApiRef = useRef<{
    rebuildGeometry: () => void;
    updateTheme: (dark: boolean) => void;
    updateDeformationAndColors: (phase: number) => void;
    setCameraPreset: (preset: 'iso' | 'xy' | 'xz' | 'yz') => void;
    requestRender: () => void;
    syncAnimationLoop: () => void;
  } | null>(null);

  // Bounding box center & radius for camera framing
  const bounds = useMemo(() => {
    if (model.nodes.length === 0) {
      return { cx: 6, cy: 5, cz: 5, radius: 14 };
    }
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const n of model.nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const cz = (minZ + maxZ) / 2;
    const radius = Math.max(6, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.72);
    return { cx, cy, cz, radius };
  }, [model.nodes]);

  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;

  // Keyboard shortcut 'H' to toggle dock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === 'h' &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !(e.target instanceof HTMLSelectElement)
      ) {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Initialize Three.js WebGLRenderer once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(300, container.clientWidth);
    const height = Math.max(300, container.clientHeight);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 500);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    // Studio RoomEnvironment reflection
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // Balanced warm/cool 3-point lighting rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x334155, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.35);
    keyLight.position.set(22, 34, 24);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -28;
      keyLight.shadow.camera.right = 28;
      keyLight.shadow.camera.top = 28;
      keyLight.shadow.camera.bottom = -28;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
    rimLight.position.set(-20, 18, -18);
    scene.add(rimLight);

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 4;
    controls.maxDistance = 140;

    // Ground plane + reference grid + world axes
    const groundGroup = new THREE.Group();
    scene.add(groundGroup);

    const groundMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const groundPlane = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), groundMat);
    groundPlane.rotation.x = -Math.PI / 2;
    groundPlane.position.y = -0.02;
    groundPlane.receiveShadow = !isSoftwareGl;
    groundGroup.add(groundPlane);

    let gridHelper = new THREE.GridHelper(60, 30, 0x94a3b8, 0xcbd5e1);
    gridHelper.position.y = 0.0;
    groundGroup.add(gridHelper);

    // Engineering axes helper at origin (Red=+X, Green=+Y in eng -> -Z three, Blue=+Z up -> +Y three)
    const axisGroup = new THREE.Group();
    const mkAxisLine = (to: THREE.Vector3, hex: number) => {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.03, 0), to]);
      return new THREE.Line(g, new THREE.LineBasicMaterial({ color: hex }));
    };
    axisGroup.add(mkAxisLine(new THREE.Vector3(3.2, 0.03, 0), 0xef4444)); // +X
    axisGroup.add(mkAxisLine(new THREE.Vector3(0, 0.03, -3.2), 0x10b981)); // +Y (eng)
    axisGroup.add(mkAxisLine(new THREE.Vector3(0, 3.23, 0), 0x3b82f6)); // +Z (eng up)
    groundGroup.add(axisGroup);

    // Dynamic structure containers
    const structureGroup = new THREE.Group();
    const ghostGroup = new THREE.Group();
    const supportGroup = new THREE.Group();
    scene.add(ghostGroup);
    scene.add(supportGroup);
    scene.add(structureGroup);

    let memberEntries: MemberMeshEntry[] = [];
    let nodeEntries: NodeMeshEntry[] = [];
    const sharedBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const sharedSphereGeo = new THREE.SphereGeometry(0.16, 12, 10);
    const sharedPlinthGeo = new THREE.BoxGeometry(1.05, 0.24, 1.05);
    const sharedPlateGeo = new THREE.BoxGeometry(0.76, 0.08, 0.76);

    const disposeGroupChildren = (grp: THREE.Group, skipShared = true) => {
      while (grp.children.length > 0) {
        const child = grp.children[0];
        grp.remove(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Line) {
            if (
              !skipShared ||
              (obj.geometry !== sharedBoxGeo &&
                obj.geometry !== sharedSphereGeo &&
                obj.geometry !== sharedPlinthGeo &&
                obj.geometry !== sharedPlateGeo)
            ) {
              obj.geometry.dispose();
            }
            if (Array.isArray(obj.material)) {
              obj.material.forEach((m) => m.dispose());
            } else {
              obj.material.dispose();
            }
          }
        });
      }
    };

    // Camera smooth transition state
    let camTransitionActive = false;
    const camTargetPos = new THREE.Vector3();
    const camTargetLook = new THREE.Vector3();

    const setCameraPreset = (preset: 'iso' | 'xy' | 'xz' | 'yz', immediate = false) => {
      const b = boundsRef.current;
      const targetThree = engToThree(b.cx, b.cy, b.cz, new THREE.Vector3());
      const dist = b.radius * 2.15;
      camTargetLook.copy(targetThree);

      if (preset === 'iso') {
        camTargetPos.set(
          targetThree.x + dist * 0.78,
          targetThree.y + dist * 0.52,
          targetThree.z + dist * 0.82
        );
      } else if (preset === 'xy') {
        camTargetPos.set(targetThree.x, targetThree.y + dist * 1.35, targetThree.z + 0.01);
      } else if (preset === 'xz') {
        camTargetPos.set(targetThree.x, targetThree.y + 0.2, targetThree.z + dist * 1.25);
      } else {
        camTargetPos.set(targetThree.x + dist * 1.25, targetThree.y + 0.2, targetThree.z);
      }

      if (immediate) {
        camera.position.copy(camTargetPos);
        controls.target.copy(camTargetLook);
        controls.update();
        camTransitionActive = false;
      } else {
        camTransitionActive = true;
      }
      requestRender();
    };

    const updateTheme = (dark: boolean) => {
      const bgHex = dark ? 0x090d16 : 0xf1f5f9;
      scene.background = new THREE.Color(bgHex);
      scene.fog = new THREE.Fog(bgHex, 65, 180);
      groundMat.color.setHex(dark ? 0x0f172a : 0xe2e8f0);

      groundGroup.remove(gridHelper);
      gridHelper.geometry.dispose();
      if (Array.isArray(gridHelper.material)) {
        gridHelper.material.forEach((m) => m.dispose());
      } else {
        gridHelper.material.dispose();
      }
      gridHelper = new THREE.GridHelper(
        60,
        30,
        dark ? 0x334155 : 0x94a3b8,
        dark ? 0x1e293b : 0xcbd5e1
      );
      gridHelper.position.y = 0.0;
      const b = boundsRef.current;
      gridHelper.position.x = b.cx;
      gridHelper.position.z = -b.cy;
      groundGroup.add(gridHelper);
      requestRender();
    };

    const rebuildGeometry = () => {
      disposeGroupChildren(structureGroup);
      disposeGroupChildren(ghostGroup);
      disposeGroupChildren(supportGroup);
      memberEntries = [];
      nodeEntries = [];

      const curModel = stateRef.current.model;
      const nodeIdxMap = new Map<string, number>();
      curModel.nodes.forEach((n, idx) => nodeIdxMap.set(n.id, idx));

      const secMap = new Map(curModel.sections.map((s) => [s.id, s]));
      const matMap = new Map(curModel.materials.map((m) => [m.id, m]));

      // 1. Composite 2-part grounded foundation footings for restrained nodes
      const plinthMat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.85,
        metalness: 0.05,
      });
      const plateMat = new THREE.MeshStandardMaterial({
        color: 0x10b981,
        roughness: 0.35,
        metalness: 0.65,
      });

      curModel.nodes.forEach((n, idx) => {
        const isSup = n.restraint[0] || n.restraint[1] || n.restraint[2];
        engToThree(n.x, n.y, n.z, _vA);
        if (isSup) {
          const footGroup = new THREE.Group();
          const plinth = new THREE.Mesh(sharedPlinthGeo, plinthMat.clone());
          plinth.position.set(_vA.x, _vA.y - 0.14, _vA.z);
          plinth.receiveShadow = !isSoftwareGl;
          const plate = new THREE.Mesh(sharedPlateGeo, plateMat.clone());
          plate.position.set(_vA.x, _vA.y + 0.02, _vA.z);
          footGroup.add(plinth, plate);
          supportGroup.add(footGroup);
        }

        // Joint node sphere
        const nodeMat = new THREE.MeshStandardMaterial({
          color: isSup ? 0x10b981 : 0x64748b,
          roughness: 0.4,
          metalness: 0.3,
        });
        const nodeMesh = new THREE.Mesh(sharedSphereGeo, nodeMat);
        nodeMesh.position.copy(_vA);
        structureGroup.add(nodeMesh);
        nodeEntries.push({ nodeId: n.id, idx, mesh: nodeMesh });
      });
      plinthMat.dispose();
      plateMat.dispose();

      // 2. Undeformed ghost wireframe (shown during modal / deformed modes)
      const ghostPositions: number[] = [];

      // 3. 3D structural member bars
      for (const el of curModel.elements) {
        const iIdx = nodeIdxMap.get(el.iNodeId);
        const jIdx = nodeIdxMap.get(el.jNodeId);
        if (iIdx === undefined || jIdx === undefined) continue;

        const ni = curModel.nodes[iIdx];
        const nj = curModel.nodes[jIdx];
        engToThree(ni.x, ni.y, ni.z, _vA);
        engToThree(nj.x, nj.y, nj.z, _vB);
        ghostPositions.push(_vA.x, _vA.y, _vA.z, _vB.x, _vB.y, _vB.z);

        const sec = secMap.get(el.sectionId);
        const matDef = matMap.get(el.materialId);
        const isSteel = (matDef?.E_GPa ?? 25) > 100 || el.role === 'brace';

        const width = Math.max(0.14, Math.min(0.85, sec?.b ?? 0.35));
        const depth = Math.max(0.14, Math.min(0.95, sec?.h ?? 0.5));

        const baseColorHex =
          el.role === 'column'
            ? isSteel
              ? 0x1d4ed8
              : 0x3b82f6
            : el.role === 'brace'
              ? 0xd97706
              : isSteel
                ? 0x0284c7
                : 0x64748b;

        const memberMat = new THREE.MeshStandardMaterial({
          color: baseColorHex,
          roughness: isSteel ? 0.32 : 0.76,
          metalness: isSteel ? 0.72 : 0.08,
        });

        const mesh = new THREE.Mesh(sharedBoxGeo, memberMat);
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = !isSoftwareGl;
        mesh.userData.elementId = el.id;
        structureGroup.add(mesh);

        memberEntries.push({
          elementId: el.id,
          role: el.role,
          iIdx,
          jIdx,
          width,
          depth,
          baseColorHex,
          mesh,
          material: memberMat,
        });
      }

      if (ghostPositions.length > 0) {
        const ghostGeo = new THREE.BufferGeometry();
        ghostGeo.setAttribute(
          'position',
          new THREE.Float32BufferAttribute(ghostPositions, 3)
        );
        const ghostMat = new THREE.LineBasicMaterial({
          color: 0x94a3b8,
          transparent: true,
          opacity: 0.35,
        });
        const ghostLines = new THREE.LineSegments(ghostGeo, ghostMat);
        ghostGroup.add(ghostLines);
      }

      const b = boundsRef.current;
      gridHelper.position.x = b.cx;
      gridHelper.position.z = -b.cy;
      updateDeformationAndColors(0);
    };

    const updateDeformationAndColors = (phase: number) => {
      const st = stateRef.current;
      const curModel = st.model;
      const curRes = st.result;
      const nodes = curModel.nodes;
      const nCount = nodes.length;
      if (nCount === 0) return;

      const showGhost = st.displayMode === 'modal' || st.displayMode === 'deformed';
      ghostGroup.visible = showGhost;

      // Compute displaced engineering coordinates & heat factor [0, 1] per node
      const dispX = new Float64Array(nCount);
      const dispY = new Float64Array(nCount);
      const dispZ = new Float64Array(nCount);
      const nodeHeat = new Float64Array(nCount);

      if (curRes && st.displayMode === 'modal' && curRes.modes.length > 0) {
        const mode =
          curRes.modes[Math.min(st.activeModeIndex, curRes.modes.length - 1)];
        const ampTarget = boundsRef.current.radius * 0.14 * st.deformScale;
        const sinVal = Math.sin(phase);
        const norm = mode.maxDisp > 1e-9 ? 1 / mode.maxDisp : 0;

        for (let i = 0; i < nCount; i++) {
          const sx = mode.fullShape[i * 6] * norm;
          const sy = mode.fullShape[i * 6 + 1] * norm;
          const sz = mode.fullShape[i * 6 + 2] * norm;
          dispX[i] = sx * ampTarget * sinVal;
          dispY[i] = sy * ampTarget * sinVal;
          dispZ[i] = sz * ampTarget * sinVal;
          nodeHeat[i] = Math.min(1, Math.hypot(sx, sy, sz));
        }
      } else if (curRes && st.displayMode === 'deformed') {
        const dMap = curRes.displacements[st.activeLoadCase];
        let maxD = 1e-9;
        for (const n of nodes) {
          const d = dMap[n.id];
          if (d) {
            const m = Math.hypot(d.ux, d.uy, d.uz);
            if (m > maxD) maxD = m;
          }
        }
        const ampTarget = boundsRef.current.radius * 0.12 * st.deformScale;
        const factor = ampTarget / maxD;
        for (let i = 0; i < nCount; i++) {
          const d = dMap[nodes[i].id];
          if (!d) continue;
          dispX[i] = d.ux * factor;
          dispY[i] = d.uy * factor;
          dispZ[i] = d.uz * factor;
          nodeHeat[i] = Math.min(1, Math.hypot(d.ux, d.uy, d.uz) / maxD);
        }
      }

      // Contour force map if in contour mode
      let contourMap: Map<string, number> | null = null;
      let contourMax = 1;
      if (curRes && st.displayMode === 'contour') {
        const list = curRes.elementForces[st.activeLoadCase];
        contourMap = new Map();
        for (const f of list) {
          const v =
            st.contourMetric === 'moment'
              ? f.maxMoment
              : st.contourMetric === 'shear'
                ? f.maxShear
                : f.maxAxial;
          contourMap.set(f.elementId, v);
          if (v > contourMax) contourMax = v;
        }
      }

      // Update nodes
      for (const ne of nodeEntries) {
        const n = nodes[ne.idx];
        engToThree(
          n.x + dispX[ne.idx],
          n.y + dispY[ne.idx],
          n.z + dispZ[ne.idx],
          ne.mesh.position
        );
      }

      // Update member bars
      for (const me of memberEntries) {
        const ni = nodes[me.iIdx];
        const nj = nodes[me.jIdx];
        engToThree(
          ni.x + dispX[me.iIdx],
          ni.y + dispY[me.iIdx],
          ni.z + dispZ[me.iIdx],
          _vA
        );
        engToThree(
          nj.x + dispX[me.jIdx],
          nj.y + dispY[me.jIdx],
          nj.z + dispZ[me.jIdx],
          _vB
        );

        _vMid.addVectors(_vA, _vB).multiplyScalar(0.5);
        _vDir.subVectors(_vB, _vA);
        const len = Math.max(0.05, _vDir.length());
        _vDir.divideScalar(len);

        me.mesh.position.copy(_vMid);
        _quat.setFromUnitVectors(_vUp, _vDir);
        me.mesh.quaternion.copy(_quat);
        me.mesh.scale.set(me.width, len, me.depth);

        const isSel = st.selectedElementId === me.elementId;
        if (isSel) {
          me.material.color.setHex(0xfacc15);
          me.material.emissive.setHex(0x854d0e);
        } else if (st.displayMode === 'contour' && contourMap) {
          const val = contourMap.get(me.elementId) ?? 0;
          sampleHeatColor(val / Math.max(1e-6, contourMax), _color);
          me.material.color.copy(_color);
          me.material.emissive.setHex(0x000000);
        } else if (st.displayMode === 'modal' || st.displayMode === 'deformed') {
          const hAvg = 0.5 * (nodeHeat[me.iIdx] + nodeHeat[me.jIdx]);
          sampleHeatColor(hAvg, _color);
          me.material.color.copy(_color);
          me.material.emissive.setHex(0x000000);
        } else {
          me.material.color.setHex(me.baseColorHex);
          me.material.emissive.setHex(0x000000);
        }
      }
    };

    // === Coalesced On-Demand Render + Software-WebGL Paced Animation Loop ===
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let animatingLoop = false;
    let animPhase = 0;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function stepCameraTransition(dt: number): boolean {
      if (!camTransitionActive) return false;
      const k = 7.5;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetPos.x, k, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetPos.y, k, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, camTargetPos.z, k, dt);
      controls.target.x = THREE.MathUtils.damp(controls.target.x, camTargetLook.x, k, dt);
      controls.target.y = THREE.MathUtils.damp(controls.target.y, camTargetLook.y, k, dt);
      controls.target.z = THREE.MathUtils.damp(controls.target.z, camTargetLook.z, k, dt);
      if (
        camera.position.distanceTo(camTargetPos) < 0.05 &&
        controls.target.distanceTo(camTargetLook) < 0.05
      ) {
        camera.position.copy(camTargetPos);
        controls.target.copy(camTargetLook);
        camTransitionActive = false;
      }
      return camTransitionActive;
    }

    function requestRender() {
      if (animatingLoop) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const stillMoving = stepCameraTransition(dt);
        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (stillMoving || renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    function tickAnimation() {
      if (!animatingLoop) return;
      const now = performance.now();
      const dt = Math.min(0.06, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;

      animPhase += dt * 3.2;
      stepCameraTransition(dt);
      updateDeformationAndColors(animPhase);
      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tickAnimation);
      } else {
        frameId = requestAnimationFrame(tickAnimation);
      }
    }

    function syncAnimationLoop() {
      const shouldAnimate =
        stateRef.current.displayMode === 'modal' &&
        stateRef.current.isPlaying &&
        Boolean(stateRef.current.result && stateRef.current.result.modes.length > 0);

      if (shouldAnimate && !animatingLoop) {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        renderBusy = false;
        animatingLoop = true;
        lastTime = performance.now();
        tickAnimation();
      } else if (!shouldAnimate && animatingLoop) {
        animatingLoop = false;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        renderBusy = false;
        updateDeformationAndColors(Math.PI / 2);
        requestRender();
      } else if (!shouldAnimate) {
        updateDeformationAndColors(Math.PI / 2);
        requestRender();
      }
    }

    // OrbitControls events
    controls.addEventListener('start', () => {
      camTransitionActive = false;
    });
    controls.addEventListener('change', () => {
      requestRender();
    });

    // Click Raycasting to inspect member
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) {
        return; // drag orbit, not click
      }
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const meshes = memberEntries.map((m) => m.mesh);
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0) {
        const elId = hits[0].object.userData.elementId as string | undefined;
        onSelectElementRef.current(elId ?? null);
      } else {
        onSelectElementRef.current(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver
    const ro = new ResizeObserver(() => {
      const w = Math.max(240, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    ro.observe(container);

    // Initial build & framing
    updateTheme(stateRef.current.isDark);
    rebuildGeometry();
    setCameraPreset('iso', true);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    syncAnimationLoop();

    sceneApiRef.current = {
      rebuildGeometry,
      updateTheme,
      updateDeformationAndColors,
      setCameraPreset: (p) => setCameraPreset(p, false),
      requestRender,
      syncAnimationLoop,
    };

    return () => {
      animatingLoop = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      disposeGroupChildren(structureGroup, false);
      disposeGroupChildren(ghostGroup, false);
      disposeGroupChildren(supportGroup, false);
      disposeGroupChildren(groundGroup, false);
      sharedBoxGeo.dispose();
      sharedSphereGeo.dispose();
      sharedPlinthGeo.dispose();
      sharedPlateGeo.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneApiRef.current = null;
    };
  }, []);

  // Sync theme
  useEffect(() => {
    sceneApiRef.current?.updateTheme(isDark);
  }, [isDark]);

  // Rebuild geometry when nodes/elements/sections change
  useEffect(() => {
    sceneApiRef.current?.rebuildGeometry();
    sceneApiRef.current?.syncAnimationLoop();
  }, [model.nodes, model.elements, model.sections, model.materials]);

  // Sync display mode, mode index, load case, scale, selection, animation play/pause
  useEffect(() => {
    sceneApiRef.current?.syncAnimationLoop();
  }, [
    result,
    displayMode,
    activeModeIndex,
    activeLoadCase,
    selectedElementId,
    isPlaying,
    deformScale,
    contourMetric,
  ]);

  const forceUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const momentUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const forceScale = model.unitSystem === 'tf-m' ? 1 / 9.80665 : 1;

  const selectedForceRow = useMemo(() => {
    if (!selectedElementId || !result) return null;
    return (
      result.elementForces[activeLoadCase].find(
        (f) => f.elementId === selectedElementId
      ) ?? null
    );
  }, [selectedElementId, result, activeLoadCase]);

  const activeMode = result?.modes[activeModeIndex] ?? result?.modes[0] ?? null;

  return (
    <div className="relative w-full h-[540px] lg:h-[620px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#090d16]">
      {/* Dedicated Isolated WebGL Canvas Mount */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Minimal Top-Left Spec HUD (Solid/RGBA Surface, Zero Backdrop Blur) */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-2 max-w-[320px]">
        <div
          className={`rounded-lg border px-3 py-2 text-xs ${
            isDark
              ? 'bg-slate-900/92 border-slate-700 text-slate-100'
              : 'bg-white/94 border-slate-200 text-slate-900'
          }`}
        >
          <div className="font-bold truncate">{model.title}</div>
          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {displayMode === 'modal' && activeMode
              ? `Mode ${activeMode.modeNumber} · T=${activeMode.periodSec.toFixed(3)}s · ${activeMode.dominantType}`
              : displayMode === 'deformed'
                ? `變形圖 · ${LOAD_CASE_LABELS[activeLoadCase]}`
                : displayMode === 'contour'
                  ? `內力色階 (${contourMetric === 'moment' ? '彎矩 M' : contourMetric === 'shear' ? '剪力 V' : '軸力 N'}) · ${LOAD_CASE_LABELS[activeLoadCase]}`
                  : `${model.nodes.length} 節點 · ${model.elements.length} 桿件 · 6 DOF/Node`}
          </div>
        </div>

        {/* Selected Member Inspector Strip */}
        {selectedForceRow && (
          <div
            className={`pointer-events-auto rounded-lg border px-3 py-2 text-[11px] font-mono tabular-nums ${
              isDark
                ? 'bg-slate-900/94 border-amber-500/70 text-slate-100'
                : 'bg-white/96 border-amber-400 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-bold text-amber-600 dark:text-amber-400">
                桿件 {selectedForceRow.elementId} ({selectedForceRow.iNodeId}→{selectedForceRow.jNodeId})
              </span>
              <button
                type="button"
                onClick={() => onSelectElement(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="mt-1 grid grid-cols-3 gap-2">
              <div>
                <div className="text-[10px] text-slate-400">最大軸力 N</div>
                <div className="font-bold">
                  {(selectedForceRow.maxAxial * forceScale).toFixed(1)} {forceUnit}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">最大剪力 V</div>
                <div className="font-bold">
                  {(selectedForceRow.maxShear * forceScale).toFixed(1)} {forceUnit}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">最大彎矩 M</div>
                <div className="font-bold">
                  {(selectedForceRow.maxMoment * forceScale).toFixed(1)} {momentUnit}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Color Scale Legend for Contour / Modal */}
      {(displayMode === 'contour' || displayMode === 'modal' || displayMode === 'deformed') && (
        <div
          className={`pointer-events-none absolute top-3 right-3 rounded-lg border px-2.5 py-2 text-[10px] font-mono ${
            isDark
              ? 'bg-slate-900/92 border-slate-700 text-slate-300'
              : 'bg-white/94 border-slate-200 text-slate-700'
          }`}
        >
          <div className="mb-1 text-center font-sans font-semibold">
            {displayMode === 'contour' ? '內力強度色階' : '相對變位色階'}
          </div>
          <div
            className="h-2 w-28 rounded-full"
            style={{
              background:
                'linear-gradient(90deg, #2563eb 0%, #06b6d4 35%, #f59e0b 70%, #e11d48 100%)',
            }}
          />
          <div className="mt-0.5 flex justify-between text-[9px] text-slate-400">
            <span>Min</span>
            <span>Peak</span>
          </div>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Center Occlusion) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[min(900px,95%)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className={`mb-1 inline-flex items-center gap-1 rounded-md border px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
            isDark
              ? 'bg-slate-900/92 border-slate-700 text-slate-300 hover:text-white'
              : 'bg-white/95 border-slate-300 text-slate-600 hover:text-slate-900'
          }`}
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              展開 3D 控制列 (H)
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              收合控制列 (H)
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div
            className={`w-full rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2.5 ${
              isDark
                ? 'bg-slate-900/94 border-slate-700 text-slate-100'
                : 'bg-white/96 border-slate-200 text-slate-900'
            }`}
          >
            {/* Display Mode Switch */}
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 p-0.5">
              {(
                [
                  { id: 'model', label: '原模型' },
                  { id: 'modal', label: '振態動畫' },
                  { id: 'deformed', label: '反應譜變形' },
                  { id: 'contour', label: '內力色階' },
                ] as { id: ViewportDisplayMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeDisplayMode(m.id)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    displayMode === m.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Mode-Specific Controls */}
            {displayMode === 'modal' && result && result.modes.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={activeModeIndex}
                  onChange={(e) => onChangeActiveModeIndex(Number(e.target.value))}
                  className="text-[11px] font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-slate-800 dark:text-slate-100"
                >
                  {result.modes.map((m, idx) => (
                    <option key={m.modeNumber} value={idx}>
                      Mode {m.modeNumber} (T={m.periodSec.toFixed(3)}s · {m.dominantType})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  title={isPlaying ? '暫停振態動畫' : '播放振態動畫'}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {isPlaying ? '暫停' : '播放'}
                </button>
              </div>
            )}

            {(displayMode === 'deformed' || displayMode === 'contour') && (
              <div className="flex items-center gap-1.5">
                <select
                  value={activeLoadCase}
                  onChange={(e) => onChangeActiveLoadCase(e.target.value as LoadCaseKey3D)}
                  className="text-[11px] font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-slate-800 dark:text-slate-100"
                >
                  {(Object.keys(LOAD_CASE_LABELS) as LoadCaseKey3D[]).map((k) => (
                    <option key={k} value={k}>
                      {LOAD_CASE_LABELS[k]}
                    </option>
                  ))}
                </select>

                {displayMode === 'contour' && (
                  <select
                    value={contourMetric}
                    onChange={(e) => setContourMetric(e.target.value as ContourMetric3D)}
                    className="text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-slate-800 dark:text-slate-100"
                  >
                    <option value="moment">彎矩 M</option>
                    <option value="shear">剪力 V</option>
                    <option value="axial">軸力 N</option>
                  </select>
                )}
              </div>
            )}

            {/* Deformation Scale Slider */}
            {(displayMode === 'modal' || displayMode === 'deformed') && (
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">振幅</span>
                <input
                  type="range"
                  min={0.3}
                  max={2.4}
                  step={0.1}
                  value={deformScale}
                  onChange={(e) => setDeformScale(Number(e.target.value))}
                  className="w-20 accent-blue-600"
                />
              </div>
            )}

            {/* Camera Presets */}
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'iso', label: '3D' },
                  { id: 'xy', label: 'XY' },
                  { id: 'xz', label: 'XZ' },
                  { id: 'yz', label: 'YZ' },
                ] as const
              ).map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => sceneApiRef.current?.setCameraPreset(cam.id)}
                  className="px-2 py-1 text-[11px] font-mono font-semibold rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {cam.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => sceneApiRef.current?.setCameraPreset('iso')}
                title="重設 3D 視角"
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
