import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowDownToLine,
  BoxSelect,
  ChevronDown,
  ChevronUp,
  Layers,
  Move,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import type {
  Fem3DAnalysisResult,
  LoadCaseKey3D,
  Model3D,
} from '../types/fem3d';

export type ViewportDisplayMode = 'model' | 'modal' | 'deformed' | 'contour';
export type ContourMetric3D = 'moment' | 'shear' | 'axial';
export type ViewportRenderStyle = 'solid' | 'wireframe';
export type ViewportToolMode = 'select' | 'create_element';
export type CameraPresetKey = 'iso' | 'xy' | 'xz' | 'yz';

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
  selectedElementIds: string[];
  selectedNodeIds: string[];
  onChangeSelection: (nodeIds: string[], elementIds: string[]) => void;
  activeTool?: ViewportToolMode;
  pendingStartNodeId?: string | null;
  onClickNodeInCreateMode?: (nodeId: string) => void;
  renderStyle?: ViewportRenderStyle;
  showNodeLabels?: boolean;
  showElementLabels?: boolean;
  cameraRequest?: { preset: CameraPresetKey; seq: number } | null;
  heightClassName?: string;
}

// Pre-allocated math helpers at module scope (Zero GC inside render loop)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vProj = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _color = new THREE.Color();

// Engineering (X, Y, Z-up) -> Three.js (X, Z-up -> Y, -Y -> Z)
function engToThree(x: number, y: number, z: number, target: THREE.Vector3): THREE.Vector3 {
  return target.set(x, z, -y);
}

// Exact 2D Liang-Barsky segment-vs-AABB intersection for CAD Crossing (框選) selection
function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks: Array<[number, number]> = [
    [-dx, x1 - minX],
    [dx, maxX - x1],
    [-dy, y1 - minY],
    [dy, maxY - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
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
  isSup: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
}

interface DiaphragmMeshEntry {
  hullNodeIndices: number[];
  slabGeo: THREE.BufferGeometry;
  borderGeo: THREE.BufferGeometry;
}

/** 2D Monotone Chain Convex Hull (engineering XY plane) for rigid diaphragm slab polygons */
function computeConvexHull2D(pts: Array<{ idx: number; x: number; y: number }>): number[] {
  if (pts.length <= 2) return pts.map((p) => p.idx);
  const sorted = [...pts].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (
    o: { x: number; y: number },
    a: { x: number; y: number },
    b: { x: number; y: number }
  ) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: typeof sorted = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: typeof sorted = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper].map((p) => p.idx);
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
  selectedElementIds,
  selectedNodeIds,
  onChangeSelection,
  activeTool = 'select',
  pendingStartNodeId = null,
  onClickNodeInCreateMode,
  renderStyle = 'solid',
  showNodeLabels = false,
  showElementLabels = false,
  cameraRequest = null,
  heightClassName = 'h-[580px] lg:h-[660px]',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelsLayerRef = useRef<HTMLDivElement | null>(null);
  const marqueeRef = useRef<HTMLDivElement | null>(null);
  const marqueeTagRef = useRef<HTMLSpanElement | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [deformScale, setDeformScale] = useState(1.0);
  const [contourMetric, setContourMetric] = useState<ContourMetric3D>('moment');
  const [showDiaphragms, setShowDiaphragms] = useState(true);
  const [showLoads, setShowLoads] = useState(true);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<CameraPresetKey>('iso');
  const [pointerMode, setPointerMode] = useState<'orbit' | 'box'>('orbit');
  const [boxFilter, setBoxFilter] = useState<'all' | 'nodes' | 'elements'>('all');

  const selectedNodeSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);
  const selectedElementSet = useMemo(() => new Set(selectedElementIds), [selectedElementIds]);

  // Mutable refs so React state updates never tear down the WebGLRenderer
  const stateRef = useRef({
    model,
    result,
    isDark,
    displayMode,
    activeModeIndex,
    activeLoadCase,
    selectedElementIds,
    selectedNodeIds,
    selectedElementSet,
    selectedNodeSet,
    activeTool,
    pendingStartNodeId,
    renderStyle,
    showNodeLabels,
    showElementLabels,
    isPlaying,
    deformScale,
    contourMetric,
    showDiaphragms,
    showLoads,
    activeView,
    pointerMode,
    boxFilter,
  });
  stateRef.current = {
    model,
    result,
    isDark,
    displayMode,
    activeModeIndex,
    activeLoadCase,
    selectedElementIds,
    selectedNodeIds,
    selectedElementSet,
    selectedNodeSet,
    activeTool,
    pendingStartNodeId,
    renderStyle,
    showNodeLabels,
    showElementLabels,
    isPlaying,
    deformScale,
    contourMetric,
    showDiaphragms,
    showLoads,
    activeView,
    pointerMode,
    boxFilter,
  };

  const onChangeSelectionRef = useRef(onChangeSelection);
  onChangeSelectionRef.current = onChangeSelection;
  const onClickNodeInCreateModeRef = useRef(onClickNodeInCreateMode);
  onClickNodeInCreateModeRef.current = onClickNodeInCreateMode;

  const sceneApiRef = useRef<{
    rebuildGeometry: () => void;
    updateTheme: (dark: boolean) => void;
    updateDeformationAndColors: (phase: number) => void;
    setCameraPreset: (preset: CameraPresetKey) => void;
    syncControlsMode: () => void;
    requestRender: () => void;
    syncAnimationLoop: () => void;
    updatePreviewLine: (hoverNodeId: string | null) => void;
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

  // Keyboard shortcuts: 'H' toggle dock, 'B' toggle Box Select
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'h') {
        setDockCollapsed((prev) => !prev);
      } else if (key === 'b' && !e.ctrlKey && !e.metaKey) {
        setPointerMode((prev) => (prev === 'box' ? 'orbit' : 'box'));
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
    const perspCamera = new THREE.PerspectiveCamera(42, width / height, 0.2, 500);
    const initAspect = width / height;
    const initHalfH = Math.max(5, boundsRef.current.radius * 1.18);
    const orthoCamera = new THREE.OrthographicCamera(
      -initHalfH * initAspect,
      initHalfH * initAspect,
      initHalfH,
      -initHalfH,
      0.1,
      600
    );
    let activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera = perspCamera;
    let currentViewMode: CameraPresetKey = 'iso';

    const updateOrthoFrustum = (w: number, h: number) => {
      const aspect = Math.max(0.2, w / Math.max(1, h));
      const halfH = Math.max(5, boundsRef.current.radius * 1.18);
      const halfW = halfH * aspect;
      orthoCamera.left = -halfW;
      orthoCamera.right = halfW;
      orthoCamera.top = halfH;
      orthoCamera.bottom = -halfH;
      orthoCamera.updateProjectionMatrix();
    };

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

    // Controls (supports both 3D Perspective Orbit & 2D Planar Orthographic Pan/Zoom)
    const controls = new OrbitControls<THREE.PerspectiveCamera | THREE.OrthographicCamera>(
      activeCamera,
      renderer.domElement
    );
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 4;
    controls.maxDistance = 140;
    controls.minZoom = 0.3;
    controls.maxZoom = 12;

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
    const diaphragmGroup = new THREE.Group();
    const loadGroup = new THREE.Group();
    scene.add(ghostGroup);
    scene.add(supportGroup);
    scene.add(diaphragmGroup);
    scene.add(structureGroup);
    scene.add(loadGroup);

    // Live Create-Element rubber-band preview line (Zero per-frame allocation)
    const previewPositions = new Float32Array(6);
    const previewGeo = new THREE.BufferGeometry();
    previewGeo.setAttribute('position', new THREE.BufferAttribute(previewPositions, 3));
    const previewMat = new THREE.LineBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.95,
    });
    const previewLine = new THREE.Line(previewGeo, previewMat);
    previewLine.visible = false;
    previewLine.frustumCulled = false;
    scene.add(previewLine);

    let memberEntries: MemberMeshEntry[] = [];
    let nodeEntries: NodeMeshEntry[] = [];
    let diaphragmEntries: DiaphragmMeshEntry[] = [];
    let currentHoveredNodeId: string | null = null;
    const sharedBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const sharedSphereGeo = new THREE.SphereGeometry(0.16, 12, 10);
    const sharedPlinthGeo = new THREE.BoxGeometry(1.05, 0.24, 1.05);
    const sharedPlateGeo = new THREE.BoxGeometry(0.76, 0.08, 0.76);
    const sharedArrowShaftGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.0, 8);
    const sharedArrowHeadGeo = new THREE.ConeGeometry(0.16, 0.36, 10);

    const disposeGroupChildren = (grp: THREE.Group, skipShared = true) => {
      while (grp.children.length > 0) {
        const child = grp.children[0];
        grp.remove(child);
        child.traverse((obj) => {
          if (
            obj instanceof THREE.Mesh ||
            obj instanceof THREE.LineSegments ||
            obj instanceof THREE.Line ||
            obj instanceof THREE.LineLoop
          ) {
            if (
              !skipShared ||
              (obj.geometry !== sharedBoxGeo &&
                obj.geometry !== sharedSphereGeo &&
                obj.geometry !== sharedPlinthGeo &&
                obj.geometry !== sharedPlateGeo &&
                obj.geometry !== sharedArrowShaftGeo &&
                obj.geometry !== sharedArrowHeadGeo)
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

    // Camera smooth transition state (3D Perspective) + instant True Planar Orthographic switching
    let camTransitionActive = false;
    const camTargetPos = new THREE.Vector3();
    const camTargetLook = new THREE.Vector3();

    const syncControlsMode = () => {
      const st = stateRef.current;
      const isPlanar = currentViewMode !== 'iso';
      const useBoxDrag = st.activeTool === 'select' && st.pointerMode === 'box';

      controls.enableRotate = !isPlanar;
      controls.enablePan = true;
      controls.enableZoom = true;
      controls.screenSpacePanning = isPlanar;
      controls.mouseButtons = {
        LEFT: useBoxDrag
          ? (null as unknown as THREE.MOUSE)
          : isPlanar
            ? THREE.MOUSE.PAN
            : THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: isPlanar
          ? THREE.MOUSE.PAN
          : useBoxDrag
            ? THREE.MOUSE.ROTATE
            : THREE.MOUSE.PAN,
      };
    };

    const setCameraPreset = (preset: CameraPresetKey, immediate = false) => {
      const b = boundsRef.current;
      const targetThree = engToThree(b.cx, b.cy, b.cz, new THREE.Vector3());
      const dist = Math.max(20, b.radius * 2.15);
      currentViewMode = preset;
      setActiveView(preset);

      const dark = stateRef.current.isDark;
      const bgHex = dark ? 0x090c10 : 0xf1f5f9;

      if (preset === 'iso') {
        activeCamera = perspCamera;
        perspCamera.up.set(0, 1, 0);
        controls.object = perspCamera;
        controls.maxPolarAngle = Math.PI * 0.495;
        scene.fog = new THREE.Fog(bgHex, 65, 180);

        camTargetLook.copy(targetThree);
        camTargetPos.set(
          targetThree.x + dist * 0.78,
          targetThree.y + dist * 0.52,
          targetThree.z + dist * 0.82
        );

        if (immediate) {
          perspCamera.position.copy(camTargetPos);
          controls.target.copy(camTargetLook);
          controls.update();
          camTransitionActive = false;
        } else {
          camTransitionActive = true;
        }
      } else {
        // True Planar Orthographic Projection (Zero perspective distortion, CAD-grade alignment!)
        camTransitionActive = false;
        activeCamera = orthoCamera;
        const w = Math.max(240, container.clientWidth);
        const h = Math.max(240, container.clientHeight);
        updateOrthoFrustum(w, h);
        orthoCamera.zoom = 1;
        orthoCamera.updateProjectionMatrix();
        scene.fog = null;

        const orthoDist = Math.max(60, b.radius * 4.5);
        if (preset === 'xy') {
          // Plan View (XY): +X right, +Y up
          orthoCamera.up.set(0, 0, -1);
          orthoCamera.position.set(targetThree.x, targetThree.y + orthoDist, targetThree.z);
        } else if (preset === 'xz') {
          // Front Elevation (XZ): +X right, +Z up
          orthoCamera.up.set(0, 1, 0);
          orthoCamera.position.set(targetThree.x, targetThree.y, targetThree.z + orthoDist);
        } else {
          // Right Side Elevation (YZ): +Y right, +Z up
          orthoCamera.up.set(0, 1, 0);
          orthoCamera.position.set(targetThree.x + orthoDist, targetThree.y, targetThree.z);
        }

        controls.object = orthoCamera;
        controls.maxPolarAngle = Math.PI;
        controls.target.copy(targetThree);
        orthoCamera.lookAt(targetThree);
        controls.update();
      }

      syncControlsMode();
      requestRender();
    };

    const updateTheme = (dark: boolean) => {
      const bgHex = dark ? 0x090c10 : 0xf1f5f9;
      scene.background = new THREE.Color(bgHex);
      scene.fog = currentViewMode === 'iso' ? new THREE.Fog(bgHex, 65, 180) : null;
      groundMat.color.setHex(dark ? 0x0d121a : 0xe2e8f0);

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
        dark ? 0x4b6587 : 0x94a3b8,
        dark ? 0x263549 : 0xcbd5e1
      );
      gridHelper.position.y = 0.0;
      const b = boundsRef.current;
      gridHelper.position.x = b.cx;
      gridHelper.position.z = -b.cy;
      groundGroup.add(gridHelper);
      ghostGroup.children.forEach((child) => {
        if (child instanceof THREE.LineSegments && child.material instanceof THREE.LineBasicMaterial) {
          child.material.color.setHex(dark ? 0xcbd5e1 : 0x64748b);
          child.material.opacity = dark ? 0.52 : 0.42;
          child.material.needsUpdate = true;
        }
      });
      requestRender();
    };

    const rebuildGeometry = () => {
      disposeGroupChildren(structureGroup);
      disposeGroupChildren(ghostGroup);
      disposeGroupChildren(supportGroup);
      disposeGroupChildren(diaphragmGroup);
      disposeGroupChildren(loadGroup);
      memberEntries = [];
      nodeEntries = [];
      diaphragmEntries = [];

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

        // Joint node sphere (clickable for node inspection/editing)
        const nodeMat = new THREE.MeshStandardMaterial({
          color: isSup ? 0x10b981 : 0x64748b,
          roughness: 0.4,
          metalness: 0.3,
        });
        const nodeMesh = new THREE.Mesh(sharedSphereGeo, nodeMat);
        nodeMesh.position.copy(_vA);
        nodeMesh.userData.nodeId = n.id;
        structureGroup.add(nodeMesh);
        nodeEntries.push({ nodeId: n.id, idx, isSup, mesh: nodeMesh, material: nodeMat });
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
          color: stateRef.current.isDark ? 0xcbd5e1 : 0x64748b,
          transparent: true,
          opacity: stateRef.current.isDark ? 0.52 : 0.42,
        });
        const ghostLines = new THREE.LineSegments(ghostGeo, ghostMat);
        ghostGroup.add(ghostLines);
      }

      // 4. Translucent Rigid Diaphragm Floor Plates (animated with floor motion!)
      for (const diaph of curModel.diaphragms ?? []) {
        if (diaph.type !== 'rigid') continue;
        const floorPts: Array<{ idx: number; x: number; y: number }> = [];
        curModel.nodes.forEach((n, idx) => {
          if (
            Math.abs(n.z - diaph.elevationM) < 0.15 &&
            !n.restraint[0] &&
            !n.restraint[1]
          ) {
            floorPts.push({ idx, x: n.x, y: n.y });
          }
        });
        const hull = computeConvexHull2D(floorPts);
        if (hull.length < 3) continue;

        const slabPositions = new Float32Array(hull.length * 3);
        const indices: number[] = [];
        for (let i = 1; i < hull.length - 1; i++) {
          indices.push(0, i, i + 1);
        }
        const slabGeo = new THREE.BufferGeometry();
        slabGeo.setAttribute('position', new THREE.BufferAttribute(slabPositions, 3));
        slabGeo.setIndex(indices);

        const slabMat = new THREE.MeshStandardMaterial({
          color: 0x06b6d4,
          roughness: 0.55,
          metalness: 0.05,
          transparent: true,
          opacity: 0.15,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        });
        const slabMesh = new THREE.Mesh(slabGeo, slabMat);
        slabMesh.renderOrder = 2;
        diaphragmGroup.add(slabMesh);

        const borderPositions = new Float32Array(hull.length * 3);
        const borderGeo = new THREE.BufferGeometry();
        borderGeo.setAttribute('position', new THREE.BufferAttribute(borderPositions, 3));
        const borderMat = new THREE.LineBasicMaterial({
          color: 0x0891b2,
          transparent: true,
          opacity: 0.55,
        });
        const borderLoop = new THREE.LineLoop(borderGeo, borderMat);
        diaphragmGroup.add(borderLoop);

        diaphragmEntries.push({ hullNodeIndices: hull, slabGeo, borderGeo });
      }

      // 5. 3D Load Indicators (Beam UDL ticks + Nodal Concentrated Force Arrows)
      const udlSegments: number[] = [];
      let maxUdl = 0;
      for (const el of curModel.elements) {
        if ((el.udlGravityKNm ?? 0) > maxUdl) maxUdl = el.udlGravityKNm ?? 0;
      }
      if (maxUdl > 0) {
        for (const el of curModel.elements) {
          const w = el.udlGravityKNm ?? 0;
          if (w <= 0) continue;
          const iIdx = nodeIdxMap.get(el.iNodeId);
          const jIdx = nodeIdxMap.get(el.jNodeId);
          if (iIdx === undefined || jIdx === undefined) continue;
          const ni = curModel.nodes[iIdx];
          const nj = curModel.nodes[jIdx];
          engToThree(ni.x, ni.y, ni.z, _vA);
          engToThree(nj.x, nj.y, nj.z, _vB);
          const hTick = 0.32 + 0.45 * (w / maxUdl);
          const sec = secMap.get(el.sectionId);
          const topOffset = (sec?.h ?? 0.5) * 0.5 + 0.06;
          // Top load bar
          udlSegments.push(
            _vA.x,
            _vA.y + topOffset + hTick,
            _vA.z,
            _vB.x,
            _vB.y + topOffset + hTick,
            _vB.z
          );
          // Vertical downward ticks along span
          const nTicks = 5;
          for (let t = 0; t <= nTicks; t++) {
            const frac = t / nTicks;
            const px = _vA.x + (_vB.x - _vA.x) * frac;
            const py = _vA.y + (_vB.y - _vA.y) * frac;
            const pz = _vA.z + (_vB.z - _vA.z) * frac;
            udlSegments.push(px, py + topOffset + hTick, pz, px, py + topOffset, pz);
          }
        }
        if (udlSegments.length > 0) {
          const udlGeo = new THREE.BufferGeometry();
          udlGeo.setAttribute('position', new THREE.Float32BufferAttribute(udlSegments, 3));
          const udlMat = new THREE.LineBasicMaterial({
            color: 0x8b5cf6,
            transparent: true,
            opacity: 0.72,
          });
          loadGroup.add(new THREE.LineSegments(udlGeo, udlMat));
        }
      }

      // Nodal concentrated force arrows
      for (const nl of curModel.nodalLoads) {
        const idx = nodeIdxMap.get(nl.nodeId);
        if (idx === undefined) continue;
        const n = curModel.nodes[idx];
        engToThree(n.x, n.y, n.z, _vA);
        // Engineering force (fx, fy, fz) -> Three.js direction (fx, fz, -fy)
        _vDir.set(nl.fx, nl.fz, -nl.fy);
        const fMag = _vDir.length();
        if (fMag < 1e-4) continue;
        _vDir.divideScalar(fMag);

        const isVerticalDominant = Math.abs(nl.fz) >= Math.hypot(nl.fx, nl.fy);
        const arrowColor = isVerticalDominant ? 0xef4444 : 0xf97316;
        const arrowLen = Math.min(2.2, Math.max(0.95, 0.8 + Math.log10(1 + fMag) * 0.45));
        const arrowMat = new THREE.MeshStandardMaterial({
          color: arrowColor,
          roughness: 0.35,
          metalness: 0.2,
          emissive: arrowColor,
          emissiveIntensity: 0.18,
        });

        // Place arrow so tip touches the node (pointing in force direction)
        const headH = 0.36;
        const shaftH = Math.max(0.4, arrowLen - headH);
        const arrowGrp = new THREE.Group();

        const shaft = new THREE.Mesh(sharedArrowShaftGeo, arrowMat);
        shaft.scale.set(1, shaftH, 1);
        shaft.position.set(0, -(headH + shaftH * 0.5 + 0.18), 0);
        const head = new THREE.Mesh(sharedArrowHeadGeo, arrowMat);
        head.position.set(0, -(headH * 0.5 + 0.18), 0);
        arrowGrp.add(shaft, head);

        arrowGrp.position.copy(_vA);
        _quat.setFromUnitVectors(_vUp, _vDir);
        arrowGrp.quaternion.copy(_quat);
        loadGroup.add(arrowGrp);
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
      diaphragmGroup.visible = st.showDiaphragms;
      loadGroup.visible = st.showLoads && st.displayMode !== 'modal';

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

      const isWireframe = st.renderStyle === 'wireframe';

      // Update nodes (multi-select + pending Create-Element start node + hover)
      for (const ne of nodeEntries) {
        const n = nodes[ne.idx];
        engToThree(
          n.x + dispX[ne.idx],
          n.y + dispY[ne.idx],
          n.z + dispZ[ne.idx],
          ne.mesh.position
        );
        const isPendingStart = st.pendingStartNodeId === ne.nodeId;
        const isHoveredCreate =
          st.activeTool === 'create_element' && currentHoveredNodeId === ne.nodeId;
        const isSelNode = st.selectedNodeSet.has(ne.nodeId);

        if (isPendingStart) {
          ne.mesh.scale.setScalar(1.85);
          ne.material.color.setHex(0x06b6d4);
          ne.material.emissive.setHex(0x0e7490);
        } else if (isHoveredCreate) {
          ne.mesh.scale.setScalar(1.65);
          ne.material.color.setHex(0x38bdf8);
          ne.material.emissive.setHex(0x0369a1);
        } else if (isSelNode) {
          ne.mesh.scale.setScalar(1.55);
          ne.material.color.setHex(0xf59e0b);
          ne.material.emissive.setHex(0xb45309);
        } else {
          ne.mesh.scale.setScalar(isWireframe || st.activeTool === 'create_element' ? 1.2 : 1.0);
          ne.material.color.setHex(ne.isSup ? 0x10b981 : 0x64748b);
          ne.material.emissive.setHex(0x000000);
        }
      }

      // Update translucent Rigid Diaphragm floor plates with displaced floor nodes
      if (st.showDiaphragms && diaphragmEntries.length > 0) {
        for (const de of diaphragmEntries) {
          const slabPos = de.slabGeo.attributes.position as THREE.BufferAttribute;
          const borderPos = de.borderGeo.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < de.hullNodeIndices.length; i++) {
            const nIdx = de.hullNodeIndices[i];
            const n = nodes[nIdx];
            engToThree(n.x + dispX[nIdx], n.y + dispY[nIdx], n.z + dispZ[nIdx], _vA);
            slabPos.setXYZ(i, _vA.x, _vA.y - 0.03, _vA.z);
            borderPos.setXYZ(i, _vA.x, _vA.y - 0.02, _vA.z);
          }
          slabPos.needsUpdate = true;
          borderPos.needsUpdate = true;
          de.slabGeo.computeVertexNormals();
          de.slabGeo.computeBoundingSphere();
          de.borderGeo.computeBoundingSphere();
        }
      }

      // Update member bars (supports Solid section view & Wireframe/Stick CAD view)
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
        const w = isWireframe ? 0.095 : me.width;
        const d = isWireframe ? 0.095 : me.depth;
        me.mesh.scale.set(w, len, d);

        const isSel = st.selectedElementSet.has(me.elementId);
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

    const updatePreviewLine = (hoverId: string | null) => {
      currentHoveredNodeId = hoverId;
      const st = stateRef.current;
      if (
        st.activeTool === 'create_element' &&
        st.pendingStartNodeId &&
        hoverId &&
        hoverId !== st.pendingStartNodeId
      ) {
        const startEntry = nodeEntries.find((n) => n.nodeId === st.pendingStartNodeId);
        const endEntry = nodeEntries.find((n) => n.nodeId === hoverId);
        if (startEntry && endEntry) {
          const posAttr = previewGeo.attributes.position as THREE.BufferAttribute;
          posAttr.setXYZ(0, startEntry.mesh.position.x, startEntry.mesh.position.y, startEntry.mesh.position.z);
          posAttr.setXYZ(1, endEntry.mesh.position.x, endEntry.mesh.position.y, endEntry.mesh.position.z);
          posAttr.needsUpdate = true;
          previewLine.visible = true;
          return;
        }
      }
      previewLine.visible = false;
    };

    // Lightweight 2D-projected DOM labels (Node # & Element #) synced directly without React re-renders
    const syncProjectedLabels = () => {
      const layer = labelsLayerRef.current;
      if (!layer) return;
      const st = stateRef.current;
      if (!st.showNodeLabels && !st.showElementLabels) {
        if (layer.childElementCount > 0) layer.innerHTML = '';
        return;
      }
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w < 10 || h < 10) return;

      const items: Array<{ text: string; x: number; y: number; kind: 'node' | 'elem'; sel: boolean }> = [];
      if (st.showNodeLabels) {
        const maxNodes = Math.min(nodeEntries.length, 120);
        for (let i = 0; i < maxNodes; i++) {
          const ne = nodeEntries[i];
          _vProj.copy(ne.mesh.position).project(activeCamera);
          if (_vProj.z > 1 || _vProj.z < -1) continue;
          const sx = (_vProj.x * 0.5 + 0.5) * w;
          const sy = (-_vProj.y * 0.5 + 0.5) * h;
          if (sx < 6 || sx > w - 6 || sy < 6 || sy > h - 6) continue;
          items.push({
            text: ne.nodeId,
            x: sx,
            y: sy - 10,
            kind: 'node',
            sel: st.selectedNodeSet.has(ne.nodeId) || st.pendingStartNodeId === ne.nodeId,
          });
        }
      }
      if (st.showElementLabels) {
        const maxEls = Math.min(memberEntries.length, 150);
        for (let i = 0; i < maxEls; i++) {
          const me = memberEntries[i];
          _vProj.copy(me.mesh.position).project(activeCamera);
          if (_vProj.z > 1 || _vProj.z < -1) continue;
          const sx = (_vProj.x * 0.5 + 0.5) * w;
          const sy = (-_vProj.y * 0.5 + 0.5) * h;
          if (sx < 6 || sx > w - 6 || sy < 6 || sy > h - 6) continue;
          items.push({
            text: me.elementId,
            x: sx,
            y: sy,
            kind: 'elem',
            sel: st.selectedElementSet.has(me.elementId),
          });
        }
      }

      // Reuse DOM children to avoid GC churn
      while (layer.childElementCount < items.length) {
        const span = document.createElement('span');
        span.style.position = 'absolute';
        span.style.left = '0';
        span.style.top = '0';
        span.style.pointerEvents = 'none';
        span.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
        span.style.fontSize = '10px';
        span.style.lineHeight = '1';
        span.style.fontWeight = '700';
        span.style.padding = '1px 3px';
        span.style.borderRadius = '3px';
        span.style.whiteSpace = 'nowrap';
        layer.appendChild(span);
      }
      while (layer.childElementCount > items.length) {
        layer.removeChild(layer.lastChild!);
      }
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const el = layer.children[i] as HTMLSpanElement;
        el.textContent = it.text;
        el.style.transform = `translate3d(${Math.round(it.x)}px, ${Math.round(it.y)}px, 0) translate(-50%, -50%)`;
        if (it.sel) {
          el.style.background = '#f59e0b';
          el.style.color = '#0f172a';
        } else if (it.kind === 'node') {
          el.style.background = st.isDark ? 'rgba(15,23,42,0.82)' : 'rgba(255,255,255,0.88)';
          el.style.color = st.isDark ? '#38bdf8' : '#0369a1';
        } else {
          el.style.background = st.isDark ? 'rgba(30,41,59,0.78)' : 'rgba(241,245,249,0.88)';
          el.style.color = st.isDark ? '#cbd5e1' : '#334155';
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
      if (!camTransitionActive || activeCamera !== perspCamera) return false;
      const k = 7.5;
      perspCamera.position.x = THREE.MathUtils.damp(perspCamera.position.x, camTargetPos.x, k, dt);
      perspCamera.position.y = THREE.MathUtils.damp(perspCamera.position.y, camTargetPos.y, k, dt);
      perspCamera.position.z = THREE.MathUtils.damp(perspCamera.position.z, camTargetPos.z, k, dt);
      controls.target.x = THREE.MathUtils.damp(controls.target.x, camTargetLook.x, k, dt);
      controls.target.y = THREE.MathUtils.damp(controls.target.y, camTargetLook.y, k, dt);
      controls.target.z = THREE.MathUtils.damp(controls.target.z, camTargetLook.z, k, dt);
      if (
        perspCamera.position.distanceTo(camTargetPos) < 0.05 &&
        controls.target.distanceTo(camTargetLook) < 0.05
      ) {
        perspCamera.position.copy(camTargetPos);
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
        renderer.render(scene, activeCamera);
        syncProjectedLabels();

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
      renderer.render(scene, activeCamera);
      syncProjectedLabels();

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

    // Click, Hover & CAD Window/Crossing Marquee Selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let boxDragActive = false;
    let boxStartLocal = { x: 0, y: 0 };
    let boxCurrLocal = { x: 0, y: 0 };
    let lastHoverTs = 0;

    const hideMarquee = () => {
      boxDragActive = false;
      if (marqueeRef.current) {
        marqueeRef.current.style.display = 'none';
      }
    };

    const updateMarqueeVisual = (sx: number, sy: number, ex: number, ey: number) => {
      const box = marqueeRef.current;
      const tag = marqueeTagRef.current;
      if (!box) return;
      const left = Math.min(sx, ex);
      const top = Math.min(sy, ey);
      const w = Math.abs(ex - sx);
      const h = Math.abs(ey - sy);
      const isCrossing = ex < sx;

      box.style.display = 'block';
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
      if (isCrossing) {
        // Right -> Left: Crossing (框選 / 交集選取，綠色虛線)
        box.style.borderColor = '#10b981';
        box.style.borderStyle = 'dashed';
        box.style.backgroundColor = 'rgba(16, 185, 129, 0.14)';
        if (tag) {
          tag.textContent = '框選 Crossing（碰觸即選）';
          tag.style.backgroundColor = '#059669';
        }
      } else {
        // Left -> Right: Window (窗選 / 完全包覆，藍色實線)
        box.style.borderColor = '#2563eb';
        box.style.borderStyle = 'solid';
        box.style.backgroundColor = 'rgba(37, 99, 235, 0.14)';
        if (tag) {
          tag.textContent = '窗選 Window（完全包覆）';
          tag.style.backgroundColor = '#2563eb';
        }
      }
    };

    const commitMarqueeSelection = (
      sx: number,
      sy: number,
      ex: number,
      ey: number,
      addMode: boolean,
      subMode: boolean
    ) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      if (w < 10 || h < 10) return;

      const minX = Math.min(sx, ex);
      const maxX = Math.max(sx, ex);
      const minY = Math.min(sy, ey);
      const maxY = Math.max(sy, ey);
      const isCrossing = ex < sx;
      const st = stateRef.current;

      activeCamera.updateMatrixWorld();

      // Pre-project all node screen positions once
      const nodeScreenX = new Float64Array(nodeEntries.length);
      const nodeScreenY = new Float64Array(nodeEntries.length);
      const nodeInClip = new Uint8Array(nodeEntries.length);
      const hitNodeIds: string[] = [];

      for (let i = 0; i < nodeEntries.length; i++) {
        const ne = nodeEntries[i];
        _vProj.copy(ne.mesh.position).project(activeCamera);
        const insideZ = _vProj.z >= -1 && _vProj.z <= 1;
        nodeInClip[i] = insideZ ? 1 : 0;
        const px = (_vProj.x * 0.5 + 0.5) * w;
        const py = (-_vProj.y * 0.5 + 0.5) * h;
        nodeScreenX[i] = px;
        nodeScreenY[i] = py;
        if (
          insideZ &&
          st.boxFilter !== 'elements' &&
          px >= minX &&
          px <= maxX &&
          py >= minY &&
          py <= maxY
        ) {
          hitNodeIds.push(ne.nodeId);
        }
      }

      const hitElementIds: string[] = [];
      if (st.boxFilter !== 'nodes') {
        for (const me of memberEntries) {
          if (!nodeInClip[me.iIdx] && !nodeInClip[me.jIdx]) continue;
          const ax = nodeScreenX[me.iIdx];
          const ay = nodeScreenY[me.iIdx];
          const bx = nodeScreenX[me.jIdx];
          const by = nodeScreenY[me.jIdx];
          const aIn = ax >= minX && ax <= maxX && ay >= minY && ay <= maxY;
          const bIn = bx >= minX && bx <= maxX && by >= minY && by <= maxY;
          if (!isCrossing) {
            // Window Select (左→右): both ends fully enclosed
            if (aIn && bIn) hitElementIds.push(me.elementId);
          } else {
            // Crossing Select (右→左): any overlap or intersection
            if (aIn || bIn || segmentIntersectsRect(ax, ay, bx, by, minX, minY, maxX, maxY)) {
              hitElementIds.push(me.elementId);
            }
          }
        }
      }

      if (addMode) {
        const nextNodes = Array.from(new Set([...st.selectedNodeIds, ...hitNodeIds]));
        const nextEls = Array.from(new Set([...st.selectedElementIds, ...hitElementIds]));
        onChangeSelectionRef.current(nextNodes, nextEls);
      } else if (subMode) {
        const rmN = new Set(hitNodeIds);
        const rmE = new Set(hitElementIds);
        onChangeSelectionRef.current(
          st.selectedNodeIds.filter((id) => !rmN.has(id)),
          st.selectedElementIds.filter((id) => !rmE.has(id))
        );
      } else {
        onChangeSelectionRef.current(hitNodeIds, hitElementIds);
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      const st = stateRef.current;
      // Left mouse button starts CAD Window/Crossing marquee in Box Select mode
      if (e.button === 0 && st.activeTool === 'select' && st.pointerMode === 'box') {
        const rect = renderer.domElement.getBoundingClientRect();
        boxDragActive = true;
        boxStartLocal = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        boxCurrLocal = { ...boxStartLocal };
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (boxDragActive) {
        const rect = renderer.domElement.getBoundingClientRect();
        boxCurrLocal = {
          x: Math.max(0, Math.min(rect.width, e.clientX - rect.left)),
          y: Math.max(0, Math.min(rect.height, e.clientY - rect.top)),
        };
        if (Math.hypot(boxCurrLocal.x - boxStartLocal.x, boxCurrLocal.y - boxStartLocal.y) > 5) {
          updateMarqueeVisual(boxStartLocal.x, boxStartLocal.y, boxCurrLocal.x, boxCurrLocal.y);
        }
        return;
      }

      if (stateRef.current.activeTool !== 'create_element') return;
      const now = performance.now();
      if (now - lastHoverTs < 40) return; // throttled 25Hz
      lastHoverTs = now;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, activeCamera);
      const nodeMeshes = nodeEntries.map((n) => n.mesh);
      const hits = raycaster.intersectObjects(nodeMeshes, false);
      const hitNodeId =
        hits.length > 0 ? ((hits[0].object.userData.nodeId as string | undefined) ?? null) : null;
      if (hitNodeId !== currentHoveredNodeId) {
        updatePreviewLine(hitNodeId);
        setHoveredNodeId(hitNodeId);
        updateDeformationAndColors(Math.PI / 2);
        requestRender();
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (boxDragActive) {
        const rect = renderer.domElement.getBoundingClientRect();
        const endX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const endY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        const dragDist = Math.hypot(endX - boxStartLocal.x, endY - boxStartLocal.y);
        hideMarquee();
        if (dragDist > 5) {
          commitMarqueeSelection(
            boxStartLocal.x,
            boxStartLocal.y,
            endX,
            endY,
            e.shiftKey,
            e.altKey
          );
          return;
        }
      }

      if (e.button !== 0) return; // ignore right/middle click release
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) {
        return; // drag orbit/pan, not click
      }
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, activeCamera);

      const st = stateRef.current;
      const nodeMeshes = nodeEntries.map((n) => n.mesh);
      const nodeHits = raycaster.intersectObjects(nodeMeshes, false);

      // Interactive Create Element Mode: clicking a node picks Start / End node directly!
      if (st.activeTool === 'create_element') {
        if (nodeHits.length > 0) {
          const nId = nodeHits[0].object.userData.nodeId as string | undefined;
          if (nId) {
            onClickNodeInCreateModeRef.current?.(nId);
          }
        }
        return;
      }

      const isMulti = e.shiftKey || e.ctrlKey || e.metaKey;

      if (nodeHits.length > 0) {
        const nId = nodeHits[0].object.userData.nodeId as string | undefined;
        if (!nId) return;
        if (isMulti) {
          const nextNodes = st.selectedNodeSet.has(nId)
            ? st.selectedNodeIds.filter((id) => id !== nId)
            : [...st.selectedNodeIds, nId];
          onChangeSelectionRef.current(nextNodes, st.selectedElementIds);
        } else {
          onChangeSelectionRef.current([nId], []);
        }
        return;
      }

      const meshes = memberEntries.map((m) => m.mesh);
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0) {
        const elId = hits[0].object.userData.elementId as string | undefined;
        if (!elId) return;
        if (isMulti) {
          const nextEls = st.selectedElementSet.has(elId)
            ? st.selectedElementIds.filter((id) => id !== elId)
            : [...st.selectedElementIds, elId];
          onChangeSelectionRef.current(st.selectedNodeIds, nextEls);
        } else {
          onChangeSelectionRef.current([], [elId]);
        }
      } else if (!isMulti) {
        onChangeSelectionRef.current([], []);
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      animatingLoop = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
    };
    const onContextRestored = () => {
      rebuildGeometry();
      syncAnimationLoop();
    };

    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // ResizeObserver (updates BOTH Perspective and Orthographic cameras cleanly)
    const ro = new ResizeObserver(() => {
      const w = Math.max(240, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      perspCamera.aspect = w / h;
      perspCamera.updateProjectionMatrix();
      updateOrthoFrustum(w, h);
      renderer.setSize(w, h);
      requestRender();
    });
    ro.observe(container);

    // Initial build & framing
    updateTheme(stateRef.current.isDark);
    rebuildGeometry();
    setCameraPreset('iso', true);
    if (!isSoftwareGl) {
      renderer.compile(scene, activeCamera);
    }
    syncAnimationLoop();

    sceneApiRef.current = {
      rebuildGeometry,
      updateTheme,
      updateDeformationAndColors,
      setCameraPreset: (p) => setCameraPreset(p, false),
      syncControlsMode,
      requestRender,
      syncAnimationLoop,
      updatePreviewLine,
    };

    return () => {
      animatingLoop = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      previewGeo.dispose();
      previewMat.dispose();
      disposeGroupChildren(structureGroup, false);
      disposeGroupChildren(ghostGroup, false);
      disposeGroupChildren(supportGroup, false);
      disposeGroupChildren(diaphragmGroup, false);
      disposeGroupChildren(loadGroup, false);
      disposeGroupChildren(groundGroup, false);
      sharedBoxGeo.dispose();
      sharedSphereGeo.dispose();
      sharedPlinthGeo.dispose();
      sharedPlateGeo.dispose();
      sharedArrowShaftGeo.dispose();
      sharedArrowHeadGeo.dispose();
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

  // Rebuild geometry when nodes/elements/sections/materials/diaphragms/loads change
  useEffect(() => {
    sceneApiRef.current?.rebuildGeometry();
    sceneApiRef.current?.syncAnimationLoop();
  }, [
    model.nodes,
    model.elements,
    model.sections,
    model.materials,
    model.diaphragms,
    model.nodalLoads,
  ]);

  // Sync OrbitControls mouse bindings whenever activeTool / pointerMode / activeView changes
  useEffect(() => {
    sceneApiRef.current?.syncControlsMode();
  }, [activeTool, pointerMode, activeView]);

  // Sync display mode, mode index, load case, scale, selection, tools, render style, labels
  useEffect(() => {
    if (activeTool !== 'create_element') {
      sceneApiRef.current?.updatePreviewLine(null);
      setHoveredNodeId(null);
    } else {
      sceneApiRef.current?.updatePreviewLine(hoveredNodeId);
    }
    sceneApiRef.current?.syncAnimationLoop();
  }, [
    result,
    displayMode,
    activeModeIndex,
    activeLoadCase,
    selectedElementIds,
    selectedNodeIds,
    activeTool,
    pendingStartNodeId,
    renderStyle,
    showNodeLabels,
    showElementLabels,
    isPlaying,
    deformScale,
    contourMetric,
    showDiaphragms,
    showLoads,
  ]);

  // Helper to switch camera preset (auto-enables Box Select on Planar XY/XZ/YZ views!)
  const handleSwitchCameraPreset = (preset: CameraPresetKey) => {
    sceneApiRef.current?.setCameraPreset(preset);
    if (preset !== 'iso') {
      setPointerMode('box');
    } else {
      setPointerMode('orbit');
    }
  };

  // External camera preset requests from Ribbon Bar
  useEffect(() => {
    if (!cameraRequest) return;
    handleSwitchCameraPreset(cameraRequest.preset);
  }, [cameraRequest]);

  const forceUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const momentUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const forceScale = model.unitSystem === 'tf-m' ? 1 / 9.80665 : 1;

  const primaryElementId = selectedElementIds.length === 1 ? selectedElementIds[0] : null;
  const primaryNodeId = selectedNodeIds.length === 1 ? selectedNodeIds[0] : null;

  const selectedForceRow = useMemo(() => {
    if (!primaryElementId || !result) return null;
    return (
      result.elementForces[activeLoadCase].find(
        (f) => f.elementId === primaryElementId
      ) ?? null
    );
  }, [primaryElementId, result, activeLoadCase]);

  const selectedElementMeta = useMemo(() => {
    if (!primaryElementId) return null;
    const el = model.elements.find((e) => e.id === primaryElementId);
    if (!el) return null;
    const mat = model.materials.find((m) => m.id === el.materialId);
    const sec = model.sections.find((s) => s.id === el.sectionId);
    return { el, matName: mat?.name ?? el.materialId, secName: sec?.name ?? el.sectionId };
  }, [primaryElementId, model.elements, model.materials, model.sections]);

  const selectedNodeMeta = useMemo(() => {
    if (!primaryNodeId) return null;
    const node = model.nodes.find((n) => n.id === primaryNodeId);
    if (!node) return null;
    const disp = result?.displacements[activeLoadCase]?.[node.id] ?? null;
    const loads = model.nodalLoads.filter((l) => l.nodeId === node.id);
    return { node, disp, loads };
  }, [primaryNodeId, model.nodes, model.nodalLoads, result, activeLoadCase]);

  const multiSelectionCount = selectedNodeIds.length + selectedElementIds.length;
  const activeMode = result?.modes[activeModeIndex] ?? result?.modes[0] ?? null;

  return (
    <div
      className={`relative w-full ${heightClassName} overflow-hidden bg-slate-100 dark:bg-[#090d16]`}
    >
      {/* Dedicated Isolated WebGL Canvas Mount */}
      <div
        ref={mountRef}
        className={`w-full h-full select-none ${
          activeTool === 'create_element' || pointerMode === 'box'
            ? 'cursor-crosshair'
            : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Lightweight Projected 2D Node/Element ID Overlay Layer (Zero React Re-render per frame) */}
      <div
        ref={labelsLayerRef}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />

      {/* CAD Window (Left->Right Blue Solid) / Crossing (Right->Left Green Dashed) Marquee Overlay */}
      <div
        ref={marqueeRef}
        style={{ display: 'none', borderWidth: '1.5px' }}
        className="pointer-events-none absolute z-20"
      >
        <span
          ref={marqueeTagRef}
          className="absolute -bottom-5 right-0 px-1.5 py-0.5 rounded text-[10px] font-bold text-white whitespace-nowrap"
        />
      </div>

      {/* Minimal Top-Left Spec HUD */}
      <div className="pointer-events-none absolute top-3 left-3 flex max-w-[340px] flex-col gap-1.5">
        <div
          className={`rounded-[4px] border px-2.5 py-1.5 text-[11px] backdrop-blur-sm ${
            isDark
              ? 'border-[#212c3d] bg-[#0f141c]/88 text-[#f1f5f9]'
              : 'border-slate-200 bg-white/94 text-slate-900'
          }`}
        >
          <div className="truncate font-bold">{model.title}</div>
          <div className="mt-0.5 font-mono text-[10px] tabular-nums text-blue-700 dark:text-[#38bdf8]">
            {displayMode === 'modal' && activeMode
              ? `Mode ${activeMode.modeNumber} · T=${activeMode.periodSec.toFixed(3)}s · ${activeMode.dominantType}`
              : displayMode === 'deformed'
                ? `變形圖 · ${LOAD_CASE_LABELS[activeLoadCase]}`
                : displayMode === 'contour'
                  ? `內力色階 (${contourMetric === 'moment' ? '彎矩 M' : contourMetric === 'shear' ? '剪力 V' : '軸力 N'}) · ${LOAD_CASE_LABELS[activeLoadCase]}`
                  : `${model.nodes.length} 節點 · ${model.elements.length} 桿件 · 6 DOF/Node`}
          </div>
        </div>

        {/* Create Element Live Interactive Prompt */}
        {activeTool === 'create_element' && (
          <div
            className={`rounded-[4px] border px-2.5 py-1.5 text-[11px] font-medium backdrop-blur-sm ${
              isDark
                ? 'border-[#38bdf8]/60 bg-[#0f141c]/92 text-[#f1f5f9]'
                : 'border-cyan-500 bg-cyan-50/96 text-cyan-950'
            }`}
          >
            <div className="font-bold text-cyan-700 dark:text-[#38bdf8]">
              互動拉桿模式 (Create Elements)
            </div>
            <div className="mt-0.5 font-mono text-[10px]">
              {pendingStartNodeId
                ? `起點已鎖定：${pendingStartNodeId} → 請點選終點節點${
                    hoveredNodeId && hoveredNodeId !== pendingStartNodeId
                      ? `（預覽：${hoveredNodeId}）`
                      : ''
                  }`
                : '請在 3D 視窗點選起點節點 (I-Node)'}
            </div>
          </div>
        )}

        {/* Multi-Selection Summary Strip */}
        {multiSelectionCount > 1 && activeTool !== 'create_element' && (
          <div
            className={`pointer-events-auto flex items-center justify-between gap-3 rounded-[4px] border px-2.5 py-1.5 font-mono text-[10px] font-bold backdrop-blur-sm ${
              isDark
                ? 'border-[#f59e0b]/50 bg-[#f59e0b]/12 text-[#fcd34d]'
                : 'border-amber-400 bg-amber-50/95 text-amber-800'
            }`}
          >
            <span>
              多重選取：{selectedNodeIds.length} 節點 · {selectedElementIds.length} 桿件
            </span>
            <button
              type="button"
              onClick={() => onChangeSelection([], [])}
              className="text-current opacity-75 hover:opacity-100 cursor-pointer"
              title="清除選取 (Esc)"
            >
              ✕
            </button>
          </div>
        )}

        {/* Selected Member Inspector Strip */}
        {selectedElementMeta && selectedNodeIds.length === 0 && (
          <div
            className={`pointer-events-auto rounded-lg border px-3 py-2 text-[11px] font-mono tabular-nums ${
              isDark
                ? 'bg-slate-900/94 border-amber-500/70 text-slate-100'
                : 'bg-white/96 border-amber-400 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-bold text-amber-600 dark:text-amber-400">
                桿件 {selectedElementMeta.el.id} ({selectedElementMeta.el.iNodeId}→
                {selectedElementMeta.el.jNodeId})
              </span>
              <button
                type="button"
                onClick={() => onChangeSelection([], [])}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="mt-0.5 font-sans text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {selectedElementMeta.matName} · {selectedElementMeta.secName}
              {(selectedElementMeta.el.udlGravityKNm ?? 0) > 0
                ? ` · w=${((selectedElementMeta.el.udlGravityKNm ?? 0) * forceScale).toFixed(1)} ${forceUnit}/m`
                : ''}
            </div>
            {selectedForceRow && (
              <div className="mt-1.5 grid grid-cols-3 gap-2">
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
            )}
          </div>
        )}

        {/* Selected Node Inspector Strip */}
        {selectedNodeMeta && selectedElementIds.length === 0 && (
          <div
            className={`pointer-events-auto rounded-lg border px-3 py-2 text-[11px] font-mono tabular-nums ${
              isDark
                ? 'bg-slate-900/94 border-amber-500/70 text-slate-100'
                : 'bg-white/96 border-amber-400 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-bold text-amber-600 dark:text-amber-400">
                節點 {selectedNodeMeta.node.id} ({selectedNodeMeta.node.x},{' '}
                {selectedNodeMeta.node.y}, {selectedNodeMeta.node.z}m)
              </span>
              <button
                type="button"
                onClick={() => onChangeSelection([], [])}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            {selectedNodeMeta.disp && (
              <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                {LOAD_CASE_LABELS[activeLoadCase]} 位移：Δx=
                {(selectedNodeMeta.disp.ux * 1000).toFixed(2)}mm · Δy=
                {(selectedNodeMeta.disp.uy * 1000).toFixed(2)}mm · Δz=
                {(selectedNodeMeta.disp.uz * 1000).toFixed(2)}mm
              </div>
            )}
            {selectedNodeMeta.loads.length > 0 && (
              <div className="mt-0.5 text-[10px] text-rose-600 dark:text-rose-400">
                已施加 {selectedNodeMeta.loads.length} 筆節點集中載重
              </div>
            )}
          </div>
        )}
      </div>

      {/* Top-Right Compact CAD Planar View & Window/Crossing Box-Select Controls */}
      <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-1.5">
        <div
          className={`flex flex-wrap items-center justify-end gap-1 rounded-[4px] border px-1.5 py-1 text-[10px] backdrop-blur-sm ${
            isDark
              ? 'border-[#212c3d] bg-[#0f141c]/88 text-[#8494a7]'
              : 'border-slate-200 bg-white/95 text-slate-700'
          }`}
        >
          {/* Planar Ortho vs 3D Perspective View Switch */}
          <div className="inline-flex items-center gap-0.5 font-mono">
            {(
              [
                { id: 'iso', label: '3D 透視' },
                { id: 'xy', label: 'XY 平面' },
                { id: 'xz', label: 'XZ 立面' },
                { id: 'yz', label: 'YZ 側視' },
              ] as Array<{ id: CameraPresetKey; label: string }>
            ).map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => handleSwitchCameraPreset(v.id)}
                title={
                  v.id === 'iso'
                    ? '3D 透視視角（拖曳旋轉）'
                    : `正交平面視角 ${v.label}（自動切換為窗選/框選，右鍵拖曳平移）`
                }
                className={`rounded-[3px] px-2 py-0.5 text-[10px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  activeView === v.id
                    ? 'bg-[#2563eb] text-white'
                    : 'text-slate-600 hover:text-slate-950 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        {activeTool === 'select' && (
          <div
            className={`flex flex-wrap items-center justify-end gap-1 rounded-[4px] border px-1.5 py-1 text-[10px] backdrop-blur-sm ${
              isDark
                ? 'border-[#212c3d] bg-[#0f141c]/88 text-[#8494a7]'
                : 'border-slate-200 bg-white/95 text-slate-700'
            }`}
          >
            <button
              type="button"
              onClick={() => setPointerMode('box')}
              title="窗選/框選模式 (快捷鍵 B)：左→右藍實線窗選（全包覆），右→左綠虛線框選（碰觸即選），Shift 加選 / Alt 減選，右鍵拖曳平移/旋轉"
              className={`inline-flex items-center gap-1 rounded-[3px] px-2 py-0.5 font-mono text-[10px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                pointerMode === 'box'
                  ? 'bg-[#2563eb] text-white dark:bg-[#151c27] dark:text-[#10b981] dark:ring-1 dark:ring-[#10b981]/50'
                  : 'text-slate-600 hover:text-slate-950 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
              }`}
            >
              <BoxSelect className="h-3 w-3" />
              窗選/框選 (B)
            </button>
            <button
              type="button"
              onClick={() => setPointerMode('orbit')}
              title={activeView === 'iso' ? '左鍵拖曳旋轉 3D 視角' : '左鍵拖曳平移平面視角'}
              className={`inline-flex items-center gap-1 rounded-[3px] px-2 py-0.5 font-mono text-[10px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                pointerMode === 'orbit'
                  ? 'bg-slate-700 text-white dark:bg-[#2563eb] dark:text-white'
                  : 'text-slate-600 hover:text-slate-950 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
              }`}
            >
              <Move className="h-3 w-3" />
              {activeView === 'iso' ? '旋轉' : '平移'}
            </button>

            {pointerMode === 'box' && (
              <select
                aria-label="框選對象過濾"
                value={boxFilter}
                onChange={(e) => setBoxFilter(e.target.value as 'all' | 'nodes' | 'elements')}
                className="rounded-[3px] border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#8494a7] cursor-pointer"
              >
                <option value="all">節點+桿件</option>
                <option value="nodes">僅選節點</option>
                <option value="elements">僅選桿件</option>
              </select>
            )}
          </div>
        )}

        {/* Concise Window/Crossing Drag Hint when Box Mode Active */}
        {activeTool === 'select' && pointerMode === 'box' && (
          <div className="pointer-events-none text-right font-mono text-[9.5px] text-slate-500 dark:text-[#4c5d73]">
            <span className="font-bold text-blue-600 dark:text-[#38bdf8]">左→右 藍框窗選</span>
            {' · '}
            <span className="font-bold text-emerald-600 dark:text-[#10b981]">右→左 綠框框選</span>
            {' · '}
            Shift 加選 · Alt 減選
          </div>
        )}

        {/* Color Scale Legend for Contour / Modal */}
        {(displayMode === 'contour' || displayMode === 'modal' || displayMode === 'deformed') && (
          <div
            className={`pointer-events-none rounded-[4px] border px-2.5 py-2 font-mono text-[10px] backdrop-blur-sm ${
              isDark
                ? 'border-[#212c3d] bg-[#0f141c]/90 text-[#8494a7]'
                : 'border-slate-200 bg-white/94 text-slate-700'
            }`}
          >
            <div className="mb-1 text-center font-sans font-semibold text-slate-800 dark:text-[#f1f5f9]">
              {displayMode === 'contour' ? '內力強度色階' : '相對變位色階'}
            </div>
            <div
              className="h-2 w-28 rounded-full"
              style={{
                background:
                  'linear-gradient(90deg, #2563eb 0%, #06b6d4 35%, #f59e0b 70%, #e11d48 100%)',
              }}
            />
            <div className="mt-0.5 flex justify-between text-[9px] text-slate-400 dark:text-[#4c5d73]">
              <span>Min</span>
              <span>Peak</span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom-Left Engineering XYZ Coordinate Triad Widget */}
      <div className="pointer-events-none absolute bottom-4 left-4 z-10 hidden sm:block">
        <svg width="44" height="44" viewBox="0 0 50 50" aria-hidden="true">
          <line x1="10" y1="40" x2="42" y2="40" stroke="#ef4444" strokeWidth="2" />
          <text x="43" y="42" fill="#ef4444" fontSize="9" fontFamily="monospace" fontWeight="bold">
            X
          </text>
          <line x1="10" y1="40" x2="10" y2="9" stroke="#3b82f6" strokeWidth="2" />
          <text x="7" y="7" fill="#3b82f6" fontSize="9" fontFamily="monospace" fontWeight="bold">
            Z
          </text>
          <line x1="10" y1="40" x2="27" y2="25" stroke="#10b981" strokeWidth="2" />
          <text x="29" y="23" fill="#10b981" fontSize="9" fontFamily="monospace" fontWeight="bold">
            Y
          </text>
        </svg>
      </div>

      {/* Unified Collapsible Bottom Control Dock (Zero Center Occlusion) */}
      <div className="absolute bottom-3 left-1/2 z-20 flex w-[min(860px,94%)] -translate-x-1/2 flex-col items-center gap-1.5">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
            isDark
              ? 'border-[#212c3d] bg-[#0f141c]/90 text-[#8494a7] hover:text-[#f1f5f9]'
              : 'border-slate-300 bg-white/95 text-slate-600 hover:text-slate-900'
          }`}
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3 w-3" />
              展開 3D 控制列 (H)
            </>
          ) : (
            <>
              <ChevronDown className="h-3 w-3" />
              收合控制列 (H)
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div
            className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-[8px] border px-3 py-1.5 backdrop-blur-md ${
              isDark
                ? 'border-[#212c3d] bg-[#0f141c]/92 text-[#f1f5f9]'
                : 'border-slate-200 bg-white/96 text-slate-900'
            }`}
          >
            {/* Display Mode Switch */}
            <div className="inline-flex rounded-[4px] border border-slate-200 bg-slate-100 p-0.5 dark:border-[#212c3d] dark:bg-[#0a0d13]">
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
                  className={`rounded-[3px] px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    displayMode === m.id
                      ? 'bg-[#2563eb] text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Mode-Specific Controls */}
            {displayMode === 'modal' && result && result.modes.length > 0 && (
              <div className="flex items-center gap-1.5">
                <select
                  value={activeModeIndex}
                  onChange={(e) => onChangeActiveModeIndex(Number(e.target.value))}
                  className="rounded-[4px] border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-800 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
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
                  className="inline-flex items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold hover:border-blue-500 dark:border-[#212c3d] dark:bg-[#151c27] dark:hover:border-[#3b82f6] cursor-pointer"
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
                  className="rounded-[4px] border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-800 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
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
                    className="rounded-[4px] border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 dark:border-[#212c3d] dark:bg-[#0a0d13] dark:text-[#f1f5f9]"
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
                <span className="text-slate-500 dark:text-[#8494a7]">振幅</span>
                <input
                  type="range"
                  min={0.3}
                  max={2.4}
                  step={0.1}
                  value={deformScale}
                  onChange={(e) => setDeformScale(Number(e.target.value))}
                  className="w-20 accent-[#2563eb]"
                />
              </div>
            )}

            {/* Visual Overlays (Rigid Diaphragm Slabs & 3D Load Arrows) */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowDiaphragms((v) => !v)}
                title="顯示/隱藏剛性橫隔版樓板"
                className={`inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                  showDiaphragms
                    ? 'border-[#2563eb] bg-blue-50 text-blue-700 dark:border-[#2563eb] dark:bg-[#151c27] dark:text-[#38bdf8]'
                    : 'border-slate-200 text-slate-500 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7]'
                }`}
              >
                <Layers className="h-3 w-3" />
                橫隔版
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !showLoads;
                  setShowLoads(next);
                  if (next && displayMode === 'modal') {
                    onChangeDisplayMode('model');
                  }
                }}
                title="顯示/隱藏 3D 載重箭頭與梁均佈載重（自動切出振態動畫）"
                className={`inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                  showLoads && displayMode !== 'modal'
                    ? 'border-purple-500 bg-purple-50 text-purple-700 dark:border-[#9333ea] dark:bg-[#151c27] dark:text-[#c084fc]'
                    : 'border-slate-200 text-slate-500 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7]'
                }`}
              >
                <ArrowDownToLine className="h-3 w-3" />
                載重
              </button>
            </div>

            {/* Camera Presets */}
            <div className="flex items-center gap-1">
              <div className="inline-flex rounded-[4px] border border-slate-200 bg-slate-100 p-0.5 dark:border-[#212c3d] dark:bg-[#0a0d13]">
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
                    onClick={() => handleSwitchCameraPreset(cam.id)}
                    className={`rounded-[3px] px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                      activeView === cam.id
                        ? 'bg-[#2563eb] text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-[#8494a7] dark:hover:text-[#f1f5f9]'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handleSwitchCameraPreset(activeView)}
                title="重設目前視角與縮放"
                className="rounded-[4px] border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-blue-500 hover:text-slate-900 dark:border-[#212c3d] dark:bg-[#151c27] dark:text-[#8494a7] dark:hover:border-[#3b82f6] dark:hover:text-[#f1f5f9] cursor-pointer"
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
