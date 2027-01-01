import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileSpreadsheet,
  Layers,
  RotateCcw,
  Tag,
  X,
} from 'lucide-react';
import {
  ColorMapMode,
  FrameDef,
  getCheckStatus,
  getCheckStatusLabel,
  sampleEngineeringColorHex,
  StructuralModel,
} from '../types/structural';
import {
  DrawingCatalog,
  findDrawingSheetForFrame,
} from '../utils/drawingCatalog';
import { getGoverningEnvelopeResults } from '../utils/twConcreteCode';
import { MemberForceDiagram } from './MemberForceDiagram';

type CameraPreset = 'iso' | 'plan' | 'elevX' | 'elevY';

interface StructuralViewport3DProps {
  model: StructuralModel;
  selectedFrameId: string | null;
  onSelectFrame: (frameId: string | null) => void;
  onOpenRebar: (frameId: string) => void;
  focusRequestCounter: number;
  drawingCatalog?: DrawingCatalog;
}

// Reusable pre-allocated math objects (Zero GC inside render/animation loop)
const _vI = new THREE.Vector3();
const _vJ = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _refZ = new THREE.Vector3(0, 0, 1);
const _refX = new THREE.Vector3(1, 0, 0);
const _eWidth = new THREE.Vector3();
const _eDepth = new THREE.Vector3();
const _basisMat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _color = new THREE.Color();
const _targetCamPos = new THREE.Vector3();
const _targetCtrl = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _camInvQuat = new THREE.Quaternion();
const _gizmoVec = new THREE.Vector3();
const _STRUCT_GLOBAL_X = new THREE.Vector3(1, 0, 0);
const _STRUCT_GLOBAL_Y = new THREE.Vector3(0, 0, -1);
const _STRUCT_GLOBAL_Z = new THREE.Vector3(0, 1, 0);

/**
 * Build a right-handed Structural Global Z-up Coordinate Triad in Three.js space:
 * - Global +X (Red)   -> Three.js (+1,  0,  0)
 * - Global +Y (Green) -> Three.js ( 0,  0, -1)
 * - Global +Z (Blue)  -> Three.js ( 0, +1,  0)  [Vertical UP]
 */
function createStructuralGlobalAxesTriad(
  origin: THREE.Vector3,
  axisLen: number
): {
  group: THREE.Group;
  tips: { x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 };
} {
  const group = new THREE.Group();
  group.position.copy(origin);

  const shaftR = Math.max(0.055, axisLen * 0.015);
  const headR = shaftR * 2.5;
  const headLen = Math.max(0.38, axisLen * 0.16);
  const shaftLen = Math.max(0.5, axisLen - headLen);

  // Origin junction sphere
  const originDot = new THREE.Mesh(
    new THREE.SphereGeometry(shaftR * 1.9, 12, 12),
    new THREE.MeshBasicMaterial({ color: '#e2e8f0' })
  );
  group.add(originDot);

  const addAxisArrow = (dir: THREE.Vector3, colorHex: string) => {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    const q = new THREE.Quaternion().setFromUnitVectors(_worldUp, dir);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(shaftR, shaftR, shaftLen, 10),
      mat
    );
    shaft.quaternion.copy(q);
    shaft.position.copy(dir).multiplyScalar(shaftLen * 0.5);
    group.add(shaft);

    const head = new THREE.Mesh(
      new THREE.ConeGeometry(headR, headLen, 12),
      mat.clone()
    );
    head.quaternion.copy(q);
    head.position.copy(dir).multiplyScalar(shaftLen + headLen * 0.5);
    group.add(head);
  };

  addAxisArrow(_STRUCT_GLOBAL_X, '#ef4444');
  addAxisArrow(_STRUCT_GLOBAL_Y, '#22c55e');
  addAxisArrow(_STRUCT_GLOBAL_Z, '#3b82f6');

  const tipPad = axisLen + headLen * 0.65;
  return {
    group,
    tips: {
      x: origin.clone().addScaledVector(_STRUCT_GLOBAL_X, tipPad),
      y: origin.clone().addScaledVector(_STRUCT_GLOBAL_Y, tipPad),
      z: origin.clone().addScaledVector(_STRUCT_GLOBAL_Z, tipPad),
    },
  };
}

/**
 * Compute a proper right-handed orthonormal local-axis quaternion for a BoxGeometry(width, len, depth)
 * strictly aligned with Midas Gen's Element Local Coordinate System & Beta Angle convention:
 * - Mesh Local Y (scaled by len)   = Midas Local x (unit vector I -> J)
 * - Mesh Local X (scaled by width) = Midas Local y (section width B = Size[1])
 * - Mesh Local Z (scaled by depth) = -Midas Local z (section depth H = Size[0], negated to keep det = +1)
 *
 * In Three.js space: Global +X = (+1,0,0), Global +Y = (0,0,-1), Global +Z = (0,+1,0):
 * - Vertical elements (columns parallel to Global Z) at Beta = 0°:
 *     Local y (B) -> Global +Y (0,0,-1), Local z (H) -> eX × eY -> Global -X / +X (along X).
 * - Non-vertical elements (beams / braces / slanted columns) at Beta = 0°:
 *     Local y (B) -> normalize(Global +Z × eX) [horizontal], Local z (H) -> eX × eY [vertical plane].
 * - Beta Angle β (degrees): right-handed rotation of (Local y, Local z) about Local +x.
 */
const _eY0 = new THREE.Vector3();
const _eZ0 = new THREE.Vector3();
const _eNegZ = new THREE.Vector3();

function setFrameBasisQuaternion(
  dir: THREE.Vector3,
  betaAngleDeg: number,
  outQuat: THREE.Quaternion
) {
  const horizLen = Math.hypot(dir.x, dir.z);
  const isVertical = horizLen < 1e-3;
  if (isVertical) {
    _eY0.copy(_STRUCT_GLOBAL_Y);
  } else {
    _eY0.crossVectors(_STRUCT_GLOBAL_Z, dir).normalize();
  }
  _eZ0.crossVectors(dir, _eY0).normalize();

  const rad = ((Number.isFinite(betaAngleDeg) ? betaAngleDeg : 0) * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);

  // Rotate (eY0, eZ0) right-handedly around +dir by Beta Angle β:
  // eY = cos(β)*eY0 + sin(β)*eZ0
  // eZ = -sin(β)*eY0 + cos(β)*eZ0
  _eWidth.copy(_eY0).multiplyScalar(c).addScaledVector(_eZ0, s).normalize();
  _eDepth.copy(_eY0).multiplyScalar(-s).addScaledVector(_eZ0, c).normalize();

  // makeBasis(colX=eY, colY=eX, colZ=-eZ) preserves det = +1 since eY × eX = -eZ
  _eNegZ.copy(_eDepth).negate();
  _basisMat.makeBasis(_eWidth, dir, _eNegZ);
  outQuat.setFromRotationMatrix(_basisMat);
}

function getFrameTagParts(
  frame: FrameDef,
  showId: boolean,
  showSection: boolean
): { idText: string; secText: string } {
  const isNumericId = /^\d+$/.test(frame.id);
  const idText = showId
    ? isNumericId && showSection
      ? `#${frame.id}`
      : frame.label || `#${frame.id}`
    : '';
  const secText = showSection
    ? (frame.section || '').replace(/\s+\(/g, '(').trim()
    : '';
  return { idText, secText };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

interface FrameMeshRecord {
  frame: FrameDef;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  iNodePos: THREE.Vector3;
  jNodePos: THREE.Vector3;
  iDisp: THREE.Vector3;
  jDisp: THREE.Vector3;
}

interface SlabRecord {
  story: string;
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  avgDisp: THREE.Vector3;
}

interface WallRecord {
  story: string;
  mesh: THREE.Mesh;
}

const COLOR_MODE_OPTIONS: Array<{ id: ColorMapMode; label: string; unit: string }> = [
  { id: 'dcRatio', label: 'D/C 應力比', unit: 'D/C' },
  { id: 'momentM3', label: '彎矩 M3', unit: 'kN·m' },
  { id: 'shearV2', label: '剪力 V2', unit: 'kN' },
  { id: 'axialP', label: '軸力 P', unit: 'kN' },
];

export const StructuralViewport3D: React.FC<StructuralViewport3DProps> = ({
  model,
  selectedFrameId,
  onSelectFrame,
  onOpenRebar,
  focusRequestCounter,
  drawingCatalog,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [colorMode, setColorMode] = useState<ColorMapMode>('dcRatio');
  const [showSlabs, setShowSlabs] = useState<boolean>(true);
  const [showWalls, setShowWalls] = useState<boolean>(true);
  const [showMemberIds, setShowMemberIds] = useState<boolean>(true);
  const [showSectionLabels, setShowSectionLabels] = useState<boolean>(true);
  const [storyFilter, setStoryFilter] = useState<string>('ALL');
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [webglLost, setWebglLost] = useState<boolean>(false);
  const [hoveredFrameId, setHoveredFrameId] = useState<string | null>(null);

  const activeResults = useMemo(() => getGoverningEnvelopeResults(model), [model]);

  // Compute model bounding center, vertical base datum (supports negative-Z basements!), and scale
  const bounds = useMemo(() => {
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (const n of model.nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    if (!Number.isFinite(minZ)) {
      minZ = 0;
      maxZ = 12;
    }
    const cx = Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
    const cy = Number.isFinite(minY) ? (minY + maxY) / 2 : 0;
    const spanX = Number.isFinite(minX) ? Math.max(maxX - minX, 10) : 10;
    const spanY = Number.isFinite(minY) ? Math.max(maxY - minY, 10) : 10;
    const height = Math.max(maxZ - minZ, 12);
    const radius = Math.hypot(spanX, spanY, height) * 0.65;
    return { cx, cy, minZ, maxZ, spanX, spanY, height, radius };
  }, [model.nodes]);

  // Compute max metric for current colorMode legend
  const legendStats = useMemo(() => {
    if (!activeResults) return { maxVal: 1, unit: 'D/C' };
    if (colorMode === 'dcRatio') return { maxVal: 1.2, unit: 'D/C' };
    let maxVal = 1;
    if (colorMode === 'displacement') {
      for (const d of Object.values(activeResults.nodeDisplacements)) {
        const mag = Math.hypot(d.ux, d.uy, d.uz);
        if (mag > maxVal) maxVal = mag;
      }
      return { maxVal, unit: 'mm' };
    }
    for (const f of Object.values(activeResults.frameForces)) {
      const val =
        colorMode === 'momentM3'
          ? Math.abs(f.maxM3)
          : colorMode === 'shearV2'
            ? Math.abs(f.maxV2)
            : Math.abs(f.maxP);
      if (val > maxVal) maxVal = val;
    }
    const unit = COLOR_MODE_OPTIONS.find((o) => o.id === colorMode)?.unit || '';
    return { maxVal, unit };
  }, [activeResults, colorMode]);

  // Summary KPIs for active load case
  const quickSummary = useMemo(() => {
    if (!activeResults) {
      return { maxDc: 0, failCount: 0, maxDisp: 0, maxDrift: 0 };
    }
    const forces = Object.values(activeResults.frameForces);
    const maxDc = forces.reduce((acc, f) => Math.max(acc, f.dcRatio), 0);
    const failCount = forces.filter((f) => f.dcRatio > 1.0).length;
    const maxDisp = Math.max(activeResults.maxRoofDispX, activeResults.maxRoofDispY);
    const maxDrift = Math.max(activeResults.maxDriftX, activeResults.maxDriftY);
    return { maxDc, failCount, maxDisp, maxDrift };
  }, [activeResults]);

  // Refs bridging React state into stable Three.js engine
  const engineRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    structureGroup: THREE.Group;
    envGroup: THREE.Group;
    ghostLines: THREE.LineSegments | null;
    frameRecords: FrameMeshRecord[];
    slabRecords: SlabRecord[];
    wallRecords: WallRecord[];
    globalAxesTips: { x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 } | null;
    isSoftwareGl: boolean;
    requestRender: () => void;
    transitionCamera: (pos: THREE.Vector3, target: THREE.Vector3) => void;
    updateDeformation: (phaseFactor: number) => void;
    applySelectionVisuals: () => void;
  } | null>(null);

  const stateRef = useRef({
    showSlabs,
    showWalls,
    showMemberIds,
    showSectionLabels,
    storyFilter,
    selectedFrameId,
    hoveredFrameId,
    onSelectFrame,
    onOpenRebar,
  });

  stateRef.current = {
    showSlabs,
    showWalls,
    showMemberIds,
    showSectionLabels,
    storyFilter,
    selectedFrameId,
    hoveredFrameId,
    onSelectFrame,
    onOpenRebar,
  };

  // Reset story filter when model changes
  useEffect(() => {
    setStoryFilter('ALL');
  }, [model.metadata.id]);

  // 1. Initialize WebGLRenderer & Scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglLost(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090d16');
    scene.fog = new THREE.FogExp2('#090d16', 0.0042);

    // Studio Environment Reflection (RoomEnvironment on every device)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // 3-Point Studio CAD Lighting Rig (Warm Key + Cool Hemisphere + Crisp Rim)
    const hemiLight = new THREE.HemisphereLight('#94c5f8', '#151e30', 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff5e6', 1.65);
    keyLight.position.set(36, 58, 34);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 5;
      keyLight.shadow.camera.far = 150;
      keyLight.shadow.camera.left = -38;
      keyLight.shadow.camera.right = 38;
      keyLight.shadow.camera.top = 55;
      keyLight.shadow.camera.bottom = -20;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#60a5fa', 0.72);
    rimLight.position.set(-34, 30, -32);
    scene.add(rimLight);

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || 800) / Math.max(container.clientHeight || 600, 1),
      0.5,
      450
    );
    camera.position.set(42, 34, 48);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 8;
    controls.maxDistance = 180;
    controls.target.set(0, 18, 0);

    const envGroup = new THREE.Group();
    const structureGroup = new THREE.Group();
    scene.add(envGroup);
    scene.add(structureGroup);

    // Camera transition state
    let camAnimating = false;
    controls.addEventListener('start', () => {
      camAnimating = false;
    });

    // Software-WebGL-safe rendering & animation pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;
    let animPhase = 0;
    let lastTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 75);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    const updateDeformation = (_phaseFactor: number) => {
      const eng = engineRef.current;
      if (!eng) return;

      for (const rec of eng.frameRecords) {
        _vI.copy(rec.iNodePos);
        _vJ.copy(rec.jNodePos);
        _mid.addVectors(_vI, _vJ).multiplyScalar(0.5);
        _dir.subVectors(_vJ, _vI);
        const len = Math.max(_dir.length(), 0.05);
        _dir.divideScalar(len);
        setFrameBasisQuaternion(_dir, rec.frame.betaAngleDeg ?? 0, _quat);

        rec.mesh.position.copy(_mid);
        rec.mesh.quaternion.copy(_quat);
        rec.mesh.scale.set(rec.frame.width, len, rec.frame.depth);
      }

      for (const slab of eng.slabRecords) {
        slab.mesh.position.copy(slab.basePos);
      }
    };

    const applySelectionVisuals = () => {
      const eng = engineRef.current;
      if (!eng) return;
      const selId = stateRef.current.selectedFrameId;
      const hovId = stateRef.current.hoveredFrameId;
      const stFilter = stateRef.current.storyFilter;

      for (const rec of eng.frameRecords) {
        const visibleStory = stFilter === 'ALL' || rec.frame.story === stFilter;
        rec.mesh.visible = visibleStory;
        if (!visibleStory) continue;

        if (rec.frame.id === selId) {
          rec.material.color.set('#38bdf8');
          rec.material.emissive.set('#0ea5e9');
          rec.material.emissiveIntensity = 0.65;
        } else if (rec.frame.id === hovId) {
          rec.material.color.copy(rec.baseColor).lerp(_color.set('#ffffff'), 0.25);
          rec.material.emissive.set('#38bdf8');
          rec.material.emissiveIntensity = 0.28;
        } else {
          rec.material.color.copy(rec.baseColor);
          rec.material.emissive.set('#000000');
          rec.material.emissiveIntensity = 0;
        }
      }

      for (const slab of eng.slabRecords) {
        slab.mesh.visible =
          stateRef.current.showSlabs && (stFilter === 'ALL' || slab.story === stFilter);
      }

      for (const wall of eng.wallRecords) {
        wall.mesh.visible =
          stateRef.current.showWalls && (stFilter === 'ALL' || wall.story === stFilter);
      }

      if (eng.ghostLines) {
        eng.ghostLines.visible = false;
      }
    };

    const renderFrame = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.08);
      lastTime = now;

      let keepGoing = false;

      if (camAnimating) {
        const lambda = 7.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, lambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetCtrl.x, lambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetCtrl.y, lambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetCtrl.z, lambda, dt);

        if (
          camera.position.distanceTo(_targetCamPos) < 0.08 &&
          controls.target.distanceTo(_targetCtrl) < 0.05
        ) {
          camera.position.copy(_targetCamPos);
          controls.target.copy(_targetCtrl);
          camAnimating = false;
        } else {
          keepGoing = true;
        }
      }

      const dampingChanged = controls.update();
      if (dampingChanged && controls.enableDamping) {
        // Keep settling when damping is active
      }

      renderer.render(scene, camera);

      // Synchronized HiDPI 2D Label Overlay (桿件編號 & 斷面編號)
      const labelCanvas = labelCanvasRef.current;
      const eng = engineRef.current;
      if (labelCanvas && eng) {
        const cssW = container.clientWidth || 1;
        const cssH = container.clientHeight || 1;
        const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.max(1, Math.round(cssW * dpr));
        const targetH = Math.max(1, Math.round(cssH * dpr));
        if (labelCanvas.width !== targetW || labelCanvas.height !== targetH) {
          labelCanvas.width = targetW;
          labelCanvas.height = targetH;
        }
        const ctx = labelCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, cssW, cssH);

          const showId = stateRef.current.showMemberIds;
          const showSec = stateRef.current.showSectionLabels;
          const selId = stateRef.current.selectedFrameId;
          const hovId = stateRef.current.hoveredFrameId;

          if (showId || showSec || selId || hovId) {
            const candidates: Array<{
              rec: FrameMeshRecord;
              sx: number;
              sy: number;
              depth: number;
              isSel: boolean;
              isHov: boolean;
            }> = [];

            for (const rec of eng.frameRecords) {
              if (!rec.mesh.visible) continue;
              const isSel = rec.frame.id === selId;
              const isHov = rec.frame.id === hovId;
              if (!showId && !showSec && !isSel && !isHov) continue;

              _proj.copy(rec.mesh.position).project(camera);
              if (_proj.z < -1 || _proj.z > 1) continue;
              if (_proj.x < -1.04 || _proj.x > 1.04 || _proj.y < -1.04 || _proj.y > 1.04) continue;

              const sx = (_proj.x * 0.5 + 0.5) * cssW;
              const sy = (-_proj.y * 0.5 + 0.5) * cssH;
              candidates.push({ rec, sx, sy, depth: _proj.z, isSel, isHov });
            }

            // Priority: selected -> hovered -> closest to camera
            candidates.sort((a, b) => {
              if (a.isSel !== b.isSel) return a.isSel ? -1 : 1;
              if (a.isHov !== b.isHov) return a.isHov ? -1 : 1;
              return a.depth - b.depth;
            });

            const placed: Array<[number, number, number, number]> = [];
            const fontRegular = '600 10px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
            const fontHighlight = '700 11px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';

            for (const item of candidates) {
              const forceShowBoth = item.isSel || item.isHov;
              const { idText, secText } = getFrameTagParts(
                item.rec.frame,
                forceShowBoth ? true : showId,
                forceShowBoth ? true : showSec
              );
              if (!idText && !secText) continue;

              ctx.font = forceShowBoth ? fontHighlight : fontRegular;
              const sepText = idText && secText ? ' · ' : '';
              const wId = idText ? ctx.measureText(idText).width : 0;
              const wSep = sepText ? ctx.measureText(sepText).width : 0;
              const wSec = secText ? ctx.measureText(secText).width : 0;

              const padX = forceShowBoth ? 6 : 4;
              const boxH = forceShowBoth ? 19 : 16;
              const boxW = wId + wSep + wSec + padX * 2;
              const bx = Math.round(item.sx - boxW / 2);
              const by = Math.round(item.sy - boxH / 2);

              // Skip offscreen / occluded labels except selected & hovered
              if (!forceShowBoth) {
                const margin = 2;
                const x1 = bx - margin;
                const y1 = by - margin;
                const x2 = bx + boxW + margin;
                const y2 = by + boxH + margin;
                let overlaps = false;
                for (let k = 0; k < placed.length; k++) {
                  const r = placed[k];
                  if (x1 < r[2] && x2 > r[0] && y1 < r[3] && y2 > r[1]) {
                    overlaps = true;
                    break;
                  }
                }
                if (overlaps) continue;
                placed.push([x1, y1, x2, y2]);
              } else {
                placed.push([bx - 3, by - 3, bx + boxW + 3, by + boxH + 3]);
              }

              // Background pill & border
              drawRoundedRectPath(ctx, bx, by, boxW, boxH, 3);
              if (item.isSel) {
                ctx.fillStyle = 'rgba(12, 74, 110, 0.94)';
                ctx.strokeStyle = '#38bdf8';
                ctx.lineWidth = 1.4;
              } else if (item.isHov) {
                ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
                ctx.strokeStyle = '#7dd3fc';
                ctx.lineWidth = 1.1;
              } else {
                ctx.fillStyle = 'rgba(9, 13, 22, 0.80)';
                ctx.strokeStyle =
                  item.rec.frame.type === 'column'
                    ? 'rgba(52, 211, 153, 0.42)'
                    : 'rgba(148, 163, 184, 0.36)';
                ctx.lineWidth = 0.8;
              }
              ctx.fill();
              ctx.stroke();

              // Crisp two-tone text (Member ID in bright white, Section in amber/emerald)
              let tx = bx + padX;
              const ty = by + boxH / 2 + 0.5;
              if (idText) {
                ctx.fillStyle = item.isSel ? '#ffffff' : '#f1f5f9';
                ctx.fillText(idText, tx, ty);
                tx += wId;
              }
              if (sepText) {
                ctx.fillStyle = item.isSel ? '#7dd3fc' : '#64748b';
                ctx.fillText(sepText, tx, ty);
                tx += wSep;
              }
              if (secText) {
                ctx.fillStyle = item.isSel
                  ? '#fde047'
                  : item.rec.frame.type === 'column'
                    ? '#34d399'
                    : item.rec.frame.type === 'beam'
                      ? '#fbbf24'
                      : '#c084fc';
                ctx.fillText(secText, tx, ty);
              }
            }
          }

          // Project 3D Global Axes Triad tip labels (X Red, Y Green, Z Blue UP)
          if (eng.globalAxesTips) {
            const axisTipSpecs: Array<{
              key: 'X' | 'Y' | 'Z';
              pos: THREE.Vector3;
              color: string;
            }> = [
              { key: 'X', pos: eng.globalAxesTips.x, color: '#f87171' },
              { key: 'Y', pos: eng.globalAxesTips.y, color: '#4ade80' },
              { key: 'Z', pos: eng.globalAxesTips.z, color: '#60a5fa' },
            ];
            ctx.font = '700 12px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            for (const tip of axisTipSpecs) {
              _proj.copy(tip.pos).project(camera);
              if (_proj.z < -1 || _proj.z > 1) continue;
              if (_proj.x < -1.02 || _proj.x > 1.02 || _proj.y < -1.02 || _proj.y > 1.02) continue;
              const sx = (_proj.x * 0.5 + 0.5) * cssW;
              const sy = (-_proj.y * 0.5 + 0.5) * cssH;
              drawRoundedRectPath(ctx, sx - 9, sy - 9, 18, 18, 4);
              ctx.fillStyle = 'rgba(9, 13, 22, 0.84)';
              ctx.strokeStyle = tip.color;
              ctx.lineWidth = 1.1;
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = tip.color;
              ctx.fillText(tip.key, sx, sy + 0.5);
            }
          }

          // Fixed Live Rotating Structural Global XYZ Orientation Compass (top-left below title card)
          if (cssW >= 320 && cssH >= 280) {
            const gCx = 56;
            const gCy = 122;
            const gLen = 25;
            _camInvQuat.copy(camera.quaternion).invert();

            // Subtle circular compass backing
            ctx.beginPath();
            ctx.arc(gCx, gCy, 36, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(17, 24, 39, 0.86)';
            ctx.strokeStyle = 'rgba(51, 65, 85, 0.9)';
            ctx.lineWidth = 1;
            ctx.fill();
            ctx.stroke();

            const gizmoAxes: Array<{
              label: 'X' | 'Y' | 'Z';
              dir: THREE.Vector3;
              color: string;
              vx: number;
              vy: number;
              vz: number;
            }> = [
              { label: 'X', dir: _STRUCT_GLOBAL_X, color: '#ef4444', vx: 0, vy: 0, vz: 0 },
              { label: 'Y', dir: _STRUCT_GLOBAL_Y, color: '#22c55e', vx: 0, vy: 0, vz: 0 },
              { label: 'Z', dir: _STRUCT_GLOBAL_Z, color: '#3b82f6', vx: 0, vy: 0, vz: 0 },
            ];

            for (const ax of gizmoAxes) {
              _gizmoVec.copy(ax.dir).applyQuaternion(_camInvQuat);
              ax.vx = _gizmoVec.x;
              ax.vy = _gizmoVec.y;
              ax.vz = _gizmoVec.z;
            }
            // Depth-sort back-to-front so closer axes paint cleanly on top
            gizmoAxes.sort((a, b) => a.vz - b.vz);

            ctx.font = '700 10px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            for (const ax of gizmoAxes) {
              const ex = gCx + ax.vx * gLen;
              const ey = gCy - ax.vy * gLen;
              ctx.beginPath();
              ctx.moveTo(gCx, gCy);
              ctx.lineTo(ex, ey);
              ctx.strokeStyle = ax.color;
              ctx.lineWidth = ax.vz >= 0 ? 2.1 : 1.3;
              ctx.stroke();

              const lx = gCx + ax.vx * (gLen + 8.5);
              const ly = gCy - ax.vy * (gLen + 8.5);
              ctx.beginPath();
              ctx.arc(lx, ly, 6.5, 0, Math.PI * 2);
              ctx.fillStyle = ax.color;
              ctx.fill();
              ctx.fillStyle = '#090d16';
              ctx.fillText(ax.label, lx, ly + 0.5);
            }

            // Center origin dot + caption
            ctx.beginPath();
            ctx.arc(gCx, gCy, 2.5, 0, Math.PI * 2);
            ctx.fillStyle = '#e2e8f0';
            ctx.fill();

            ctx.font = '600 8.5px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
            ctx.fillStyle = '#94a3b8';
            ctx.fillText('GLOBAL', gCx, gCy + 45);
          }
        }
      }

      const finish = () => {
        renderBusy = false;
        if (disposed) return;
        if (keepGoing || renderDirty) {
          renderDirty = false;
          requestRender();
        }
      };

      if (isSoftwareGl) {
        afterDraw(finish);
      } else {
        finish();
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame(renderFrame);
    };

    const transitionCamera = (pos: THREE.Vector3, target: THREE.Vector3) => {
      _targetCamPos.copy(pos);
      _targetCtrl.copy(target);
      camAnimating = true;
      requestRender();
    };

    controls.addEventListener('change', requestRender);

    engineRef.current = {
      scene,
      camera,
      renderer,
      controls,
      structureGroup,
      envGroup,
      ghostLines: null,
      frameRecords: [],
      slabRecords: [],
      wallRecords: [],
      globalAxesTips: null,
      isSoftwareGl,
      requestRender,
      transitionCamera,
      updateDeformation,
      applySelectionVisuals,
    };

    // Raycasting for Click Selection & Throttled Hover
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverTime = 0;

    const getPointerHits = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const meshes = engineRef.current?.frameRecords
        .filter((r) => r.mesh.visible)
        .map((r) => r.mesh) || [];
      return raycaster.intersectObjects(meshes, false);
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 5) return; // Ignore orbit drag
      const hits = getPointerHits(e);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.frameId as string | undefined;
        if (hitId) {
          stateRef.current.onSelectFrame(hitId);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTime < 60) return;
      lastHoverTime = now;
      const hits = getPointerHits(e);
      const hitId = hits.length > 0 ? (hits[0].object.userData.frameId as string) : null;
      renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
      if (hitId !== stateRef.current.hoveredFrameId) {
        setHoveredFrameId(hitId);
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      const hits = getPointerHits(e as unknown as PointerEvent);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData.frameId as string | undefined;
        if (hitId) {
          stateRef.current.onSelectFrame(hitId);
          stateRef.current.onOpenRebar(hitId);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);

    // ResizeObserver for crisp responsive viewport
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(entry.contentRect.width, 1);
        const h = Math.max(entry.contentRect.height, 1);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      envTex.dispose();
      renderer.dispose();
      engineRef.current = null;
    };
  }, []);

  // 2. Rebuild Structural 3D Geometry whenever Model / ActiveCase / ColorMode changes
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng || !activeResults) return;

    // Clean previous geometry
    const clearGroup = (group: THREE.Group) => {
      while (group.children.length > 0) {
        const child = group.children[0];
        group.remove(child);
        child.traverse((obj) => {
          if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
          const mat = (obj as THREE.Mesh).material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else if (mat) mat.dispose();
        });
      }
    };

    clearGroup(eng.envGroup);
    clearGroup(eng.structureGroup);
    eng.frameRecords = [];
    eng.slabRecords = [];
    eng.wallRecords = [];
    eng.ghostLines = null;
    eng.globalAxesTips = null;

    // Dynamically adapt camera frustum, orbit limits, and atmospheric fog to real building scale
    eng.camera.near = Math.max(0.2, Math.min(2.0, bounds.radius * 0.004));
    eng.camera.far = Math.max(800, bounds.radius * 30);
    eng.camera.updateProjectionMatrix();
    eng.controls.maxDistance = Math.max(220, bounds.radius * 8);
    eng.controls.maxPolarAngle = Math.PI * 0.52;
    eng.scene.fog = new THREE.FogExp2(
      '#090d16',
      Math.min(0.0042, 0.22 / Math.max(bounds.radius, 35))
    );

    // A. Ground Architectural Plinth, Contact Shadow & CAD Structural Grid
    const gridSize = Math.max(bounds.spanX, bounds.spanY) * 2.4;
    const grid = new THREE.GridHelper(gridSize, 24, '#24344d', '#162033');
    grid.position.set(0, -0.04, 0);
    eng.envGroup.add(grid);

    // Subtle foundation concrete pad directly under building footprint
    const padGeo = new THREE.BoxGeometry(bounds.spanX + 4.2, 0.45, bounds.spanY + 4.2);
    const padMat = new THREE.MeshStandardMaterial({
      color: '#131b2b',
      roughness: 0.85,
      metalness: 0.1,
    });
    const padMesh = new THREE.Mesh(padGeo, padMat);
    padMesh.position.set(0, -0.25, 0);
    padMesh.receiveShadow = true;
    eng.envGroup.add(padMesh);

    // Soft radial contact shadow plane on ground
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 256;
    shadowCanvas.height = 256;
    const sctx = shadowCanvas.getContext('2d');
    if (sctx) {
      const grad = sctx.createRadialGradient(128, 128, 18, 128, 128, 126);
      grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 256, 256);
    }
    const contactTex = new THREE.CanvasTexture(shadowCanvas);
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.7,
    });
    const contactPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(bounds.spanX + 14, bounds.spanY + 14),
      contactMat
    );
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.set(0, -0.02, 0);
    eng.envGroup.add(contactPlane);

    // Structural Global Z-Up Coordinate Axis Triad at (minX, minY, minZ) corner
    // +X Red (Right), +Y Green (North / -Z_three), +Z Blue (Vertical Up / +Y_three)
    const axisLen = Math.max(4.5, bounds.radius * 0.14);
    const axisOrigin = new THREE.Vector3(
      -bounds.spanX / 2 - 2.6,
      0.06,
      bounds.spanY / 2 + 2.6
    );
    const triad = createStructuralGlobalAxesTriad(axisOrigin, axisLen);
    eng.envGroup.add(triad.group);
    eng.globalAxesTips = triad.tips;

    // Map ETABS coordinates (X, Y, Z_up) -> Three.js centered coordinates (X - cx, Z - minZ, -(Y - cy))
    const nodePosMap = new Map<string, THREE.Vector3>();
    const nodeDispMap = new Map<string, THREE.Vector3>();
    const supportNodes = model.nodes.filter((n) => n.isSupport);
    const renderPedestals = supportNodes.length <= 220;

    for (const n of model.nodes) {
      const pos = new THREE.Vector3(n.x - bounds.cx, n.z - bounds.minZ, -(n.y - bounds.cy));
      nodePosMap.set(n.id, pos);
      const d = activeResults.nodeDisplacements[n.id] || { ux: 0, uy: 0, uz: 0 };
      nodeDispMap.set(n.id, new THREE.Vector3(d.ux, d.uz, -d.uy));

      // Grounded column anchor baseplate + concrete pedestal at support nodes
      if (n.isSupport && renderPedestals && pos.y < 0.5) {
        const pedestal = new THREE.Mesh(
          new THREE.BoxGeometry(1.15, 0.28, 1.15),
          new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.72, metalness: 0.25 })
        );
        pedestal.position.set(pos.x, pos.y + 0.14, pos.z);
        eng.envGroup.add(pedestal);

        const basePlate = new THREE.Mesh(
          new THREE.BoxGeometry(0.92, 0.08, 0.92),
          new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.35, metalness: 0.8 })
        );
        basePlate.position.set(pos.x, pos.y + 0.31, pos.z);
        eng.envGroup.add(basePlate);
      }
    }

    eng.ghostLines = null;

    // C. Shared Unit Box Geometry for Extruded Structural Members
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);

    // Precompute normalization denominator for active color mode
    const maxMetric = Math.max(legendStats.maxVal, 1e-4);
    const enableMemberShadows = !eng.isSoftwareGl && model.frames.length <= 600;

    for (const frame of model.frames) {
      const pI = nodePosMap.get(frame.nodeI);
      const pJ = nodePosMap.get(frame.nodeJ);
      if (!pI || !pJ) continue;
      const dI = nodeDispMap.get(frame.nodeI) || new THREE.Vector3();
      const dJ = nodeDispMap.get(frame.nodeJ) || new THREE.Vector3();

      const force = activeResults.frameForces[frame.id];
      let norm = 0.15;
      if (colorMode === 'dcRatio') {
        norm = (force?.dcRatio ?? 0.2) / 1.2;
      } else if (colorMode === 'momentM3') {
        norm = Math.abs(force?.maxM3 ?? 0) / maxMetric;
      } else if (colorMode === 'shearV2') {
        norm = Math.abs(force?.maxV2 ?? 0) / maxMetric;
      } else if (colorMode === 'axialP') {
        norm = Math.abs(force?.maxP ?? 0) / maxMetric;
      } else if (colorMode === 'displacement') {
        const avgDispMag = (dI.length() + dJ.length()) * 0.5;
        norm = avgDispMag / maxMetric;
      }

      const hex = sampleEngineeringColorHex(norm, colorMode === 'dcRatio');
      const baseColor = new THREE.Color(hex);
      const isSteel = !frame.material.includes("fc'");

      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: isSteel ? 0.34 : 0.68,
        metalness: isSteel ? 0.62 : 0.12,
      });

      const mesh = new THREE.Mesh(unitBoxGeo, mat);
      mesh.castShadow = enableMemberShadows;
      mesh.receiveShadow = enableMemberShadows;
      mesh.userData.frameId = frame.id;

      eng.structureGroup.add(mesh);
      eng.frameRecords.push({
        frame,
        mesh,
        material: mat,
        baseColor,
        iNodePos: pI,
        jNodePos: pJ,
        iDisp: dI,
        jDisp: dJ,
      });
    }

    // D. Shear Walls / Core Walls (imported from ETABS Wall / Area Object Connectivity)
    if (model.walls && model.walls.length > 0) {
      const wallsByStory = new Map<string, number[]>();
      for (const wall of model.walls) {
        const pts: THREE.Vector3[] = [];
        for (const nid of wall.nodeIds) {
          const p = nodePosMap.get(nid);
          if (p) pts.push(p);
        }
        if (pts.length < 3) continue;
        let arr = wallsByStory.get(wall.story);
        if (!arr) {
          arr = [];
          wallsByStory.set(wall.story, arr);
        }
        // Triangulate triangle (0,1,2) or quad (0,1,2) + (0,2,3)
        arr.push(
          pts[0].x, pts[0].y, pts[0].z,
          pts[1].x, pts[1].y, pts[1].z,
          pts[2].x, pts[2].y, pts[2].z
        );
        if (pts.length >= 4) {
          arr.push(
            pts[0].x, pts[0].y, pts[0].z,
            pts[2].x, pts[2].y, pts[2].z,
            pts[3].x, pts[3].y, pts[3].z
          );
        }
      }

      for (const [stName, positions] of wallsByStory.entries()) {
        if (positions.length === 0) continue;
        const wallGeo = new THREE.BufferGeometry();
        wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        wallGeo.computeVertexNormals();
        const wallMat = new THREE.MeshStandardMaterial({
          color: '#475569',
          roughness: 0.78,
          metalness: 0.1,
          transparent: true,
          opacity: 0.58,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const wallMesh = new THREE.Mesh(wallGeo, wallMat);
        wallMesh.visible = stateRef.current.showWalls;
        eng.structureGroup.add(wallMesh);
        eng.wallRecords.push({ story: stName, mesh: wallMesh });
      }
    }

    // E. Translucent Floor Diaphragm Slabs per Story
    for (const st of model.stories) {
      const storyNodes = model.nodes.filter((n) => n.story === st.name);
      if (storyNodes.length < 3) continue;
      let sMinX = Infinity, sMaxX = -Infinity, sMinY = Infinity, sMaxY = -Infinity;
      let sumZ = 0;
      const avgDisp = new THREE.Vector3();
      for (const sn of storyNodes) {
        if (sn.x < sMinX) sMinX = sn.x;
        if (sn.x > sMaxX) sMaxX = sn.x;
        if (sn.y < sMinY) sMinY = sn.y;
        if (sn.y > sMaxY) sMaxY = sn.y;
        sumZ += sn.z;
        const d = nodeDispMap.get(sn.id);
        if (d) avgDisp.add(d);
      }
      avgDisp.divideScalar(storyNodes.length);
      const avgStoryZ = sumZ / storyNodes.length;

      const wX = Math.max(sMaxX - sMinX, 1);
      const wZ = Math.max(sMaxY - sMinY, 1);
      const slabGeo = new THREE.BoxGeometry(wX, 0.14, wZ);
      const slabMat = new THREE.MeshStandardMaterial({
        color: '#64748b',
        roughness: 0.55,
        metalness: 0.2,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      });
      const slabMesh = new THREE.Mesh(slabGeo, slabMat);
      const basePos = new THREE.Vector3(
        (sMinX + sMaxX) / 2 - bounds.cx,
        avgStoryZ - bounds.minZ - 0.12,
        -((sMinY + sMaxY) / 2 - bounds.cy)
      );
      slabMesh.position.copy(basePos);
      slabMesh.visible = stateRef.current.showSlabs;
      eng.structureGroup.add(slabMesh);
      eng.slabRecords.push({
        story: st.name,
        mesh: slabMesh,
        basePos,
        avgDisp,
      });
    }

    eng.updateDeformation(0);
    eng.applySelectionVisuals();
    eng.requestRender();
  }, [model, activeResults, colorMode, bounds, legendStats.maxVal]);

  // 3. Re-position camera nicely when switching to a brand new model
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const dist = bounds.radius * 2.15;
    eng.transitionCamera(
      new THREE.Vector3(dist * 0.72, bounds.height * 0.72 + dist * 0.25, dist * 0.78),
      new THREE.Vector3(0, bounds.height * 0.48, 0)
    );
  }, [model.metadata.id, bounds]);

  // 4. Sync lightweight visual toggles without rebuilding geometry
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.applySelectionVisuals();
    eng.requestRender();
  }, [
    showSlabs,
    showWalls,
    showMemberIds,
    showSectionLabels,
    storyFilter,
    selectedFrameId,
    hoveredFrameId,
  ]);

  // 5. Focus camera smoothly on a specific member when requested from MemberCheck table
  useEffect(() => {
    if (focusRequestCounter === 0 || !selectedFrameId) return;
    const eng = engineRef.current;
    if (!eng) return;
    const rec = eng.frameRecords.find((r) => r.frame.id === selectedFrameId);
    if (!rec) return;
    const target = rec.mesh.position.clone();
    const camPos = target.clone().add(new THREE.Vector3(14, 7, 16));
    eng.transitionCamera(camPos, target);
  }, [focusRequestCounter, selectedFrameId]);

  const handleCameraPreset = (preset: CameraPreset) => {
    const eng = engineRef.current;
    if (!eng) return;
    const center = new THREE.Vector3(0, bounds.height * 0.48, 0);
    const dist = bounds.radius * 2.15;
    if (preset === 'iso') {
      eng.transitionCamera(
        new THREE.Vector3(dist * 0.72, bounds.height * 0.72 + dist * 0.25, dist * 0.78),
        center
      );
    } else if (preset === 'plan') {
      eng.transitionCamera(new THREE.Vector3(0, bounds.height + dist * 1.1, 0.01), center);
    } else if (preset === 'elevX') {
      eng.transitionCamera(new THREE.Vector3(0, bounds.height * 0.5, dist * 1.25), center);
    } else if (preset === 'elevY') {
      eng.transitionCamera(new THREE.Vector3(dist * 1.25, bounds.height * 0.5, 0), center);
    }
  };

  const selectedFrame = useMemo(
    () => model.frames.find((f) => f.id === selectedFrameId) || null,
    [model.frames, selectedFrameId]
  );
  const selectedForce = selectedFrame && activeResults ? activeResults.frameForces[selectedFrame.id] : null;
  const selectedSheetMatch = useMemo(
    () => (drawingCatalog && selectedFrame ? findDrawingSheetForFrame(drawingCatalog, selectedFrame) : null),
    [drawingCatalog, selectedFrame]
  );

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#090d16]">
      {/* Dedicated isolated WebGL canvas mount */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />
      {/* Synchronized HiDPI 2D Overlay for crisp 桿件編號 / 斷面編號 */}
      <canvas
        ref={labelCanvasRef}
        className="pointer-events-none absolute inset-0 w-full h-full z-[5]"
      />

      {/* Graceful WebGL Fallback */}
      {webglLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#090d16] p-8">
          <div className="max-w-md rounded-lg border border-slate-800 bg-[#111827] p-6 text-center space-y-3">
            <h2 className="text-base font-semibold text-slate-100">3D WebGL 視口暫時無法使用</h2>
            <p className="text-sm text-slate-400">
              瀏覽器的 WebGL 渲染環境目前中斷或未啟用，您仍可切換至「CAD 配筋圖」檢視並進行配筋設計。
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-medium rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
            >
              重新載入視口
            </button>
          </div>
        </div>
      )}

      {/* Top-Left Minimal Structural Spec Strip (Solid dark surface, zero pills, zero pulsing dots) */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 max-w-[calc(100%-2rem)]">
        <div className="pointer-events-auto inline-flex flex-col gap-1 rounded-lg bg-[#111827]/95 border border-slate-800 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-200 font-semibold">
            <span>{model.metadata.name}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
            <span>{model.stories.length} 層</span>
            <span aria-hidden="true">·</span>
            <span>{model.frames.length} 桿件</span>
            <span aria-hidden="true">·</span>
            <span>包絡設計內力</span>
            <span aria-hidden="true">·</span>
            <span className={quickSummary.maxDc > 1.0 ? 'text-red-400 font-medium' : 'text-emerald-400'}>
              最大 D/C {quickSummary.maxDc.toFixed(3)}
              {quickSummary.failCount > 0 ? ` (${quickSummary.failCount} 超限)` : ' (全數合格)'}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom-Left Engineering Color Spectrum Legend (No center occlusion) */}
      <div className="pointer-events-none absolute left-4 bottom-24 z-10 hidden sm:block">
        <div className="rounded-lg bg-[#111827]/95 border border-slate-800 px-3 py-2.5 w-[132px]">
          <div className="text-[11px] font-medium text-slate-300 mb-2">
            {COLOR_MODE_OPTIONS.find((o) => o.id === colorMode)?.label}
          </div>
          <div className="flex items-stretch gap-2.5">
            <div
              className="w-2.5 rounded-sm shrink-0"
              style={{
                height: 112,
                background:
                  colorMode === 'dcRatio'
                    ? 'linear-gradient(to bottom, #ef4444 0%, #f59e0b 24%, #eab308 42%, #10b981 66%, #06b6d4 84%, #3b82f6 100%)'
                    : 'linear-gradient(to bottom, #ef4444 0%, #f59e0b 33%, #10b981 66%, #38bdf8 100%)',
              }}
            />
            <div className="flex flex-col justify-between text-[10px] font-mono tabular-nums text-slate-400 py-0.5">
              {colorMode === 'dcRatio' ? (
                <>
                  <span className="text-red-400">&gt; 1.00 超限</span>
                  <span className="text-amber-400">0.85 警示</span>
                  <span>0.65</span>
                  <span>0.40</span>
                  <span>0.00</span>
                </>
              ) : (
                <>
                  <span>
                    {legendStats.maxVal.toFixed(legendStats.maxVal > 50 ? 0 : 1)} {legendStats.unit}
                  </span>
                  <span>{(legendStats.maxVal * 0.66).toFixed(legendStats.maxVal > 50 ? 0 : 1)}</span>
                  <span>{(legendStats.maxVal * 0.33).toFixed(legendStats.maxVal > 50 ? 0 : 1)}</span>
                  <span>0</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Selected Member Precision Inspector (Appears whenever user picks a 3D frame) */}
      {selectedFrame && (
        <div className="absolute top-4 right-4 z-20 w-[348px] max-w-[calc(100vw-2rem)] rounded-lg bg-[#111827] border border-slate-700/90 shadow-2xl overflow-hidden">
          <div className="flex items-start justify-between px-4 py-3 border-b border-slate-800">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-sm font-semibold text-slate-100 font-mono">
                  {selectedFrame.label}
                </h3>
                {/^\d+$/.test(selectedFrame.id) && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-sky-300">
                    桿件 #{selectedFrame.id}
                  </span>
                )}
                <span className="text-xs text-slate-400">
                  {selectedFrame.story} ·{' '}
                  {selectedFrame.type === 'column'
                    ? '柱構件'
                    : selectedFrame.type === 'beam'
                      ? '梁構件'
                      : '斜撐構件'}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono">
                <span className="text-amber-300 font-medium">
                  斷面：{selectedFrame.section}
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-400">
                  {selectedFrame.material} · L={selectedFrame.length.toFixed(2)}m
                  {selectedFrame.betaAngleDeg !== undefined &&
                    ` · β=${Number(selectedFrame.betaAngleDeg.toFixed(1))}°`}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectFrame(null)}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors shrink-0"
              aria-label="關閉構件檢核視窗"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3.5 max-h-[calc(100vh-14rem)] overflow-y-auto">
            {selectedForce && (
              <>
                {/* D/C Ratio & Code Status */}
                {(() => {
                  const status = getCheckStatus(selectedForce.dcRatio);
                  const statusColor =
                    status === 'fail'
                      ? 'text-red-400'
                      : status === 'warn'
                        ? 'text-amber-400'
                        : 'text-emerald-400';
                  const barColor =
                    status === 'fail'
                      ? 'bg-red-500'
                      : status === 'warn'
                        ? 'bg-amber-500'
                        : 'bg-emerald-500';
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs text-slate-400">設計應力比 (D/C Ratio)</span>
                        <div className={`font-mono tabular-nums text-sm font-semibold ${statusColor}`}>
                          {selectedForce.dcRatio.toFixed(3)} · {getCheckStatusLabel(status)}
                        </div>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{ width: `${Math.min(100, (selectedForce.dcRatio / 1.2) * 100)}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-slate-400">{selectedForce.governingNote}</p>
                    </div>
                  );
                })()}

                {/* Governing Forces Grid */}
                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-800/80">
                  <div>
                    <div className="text-[11px] text-slate-400">軸力 P</div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-slate-100 mt-0.5">
                      {selectedForce.maxP.toFixed(1)} kN
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">剪力 V2</div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-slate-100 mt-0.5">
                      {selectedForce.maxV2.toFixed(1)} kN
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">主軸彎矩 M3</div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-slate-100 mt-0.5">
                      {selectedForce.maxM3.toFixed(1)} kN·m
                    </div>
                  </div>
                </div>

                {/* Embedded 2D Force Diagram */}
                <div className="pt-2 border-t border-slate-800/80">
                  <MemberForceDiagram frame={selectedFrame} force={selectedForce} compact />
                </div>
              </>
            )}

            {/* Linked CAD Rebar Sheet Indicator + Jump Action */}
            <div className="pt-2 border-t border-slate-800/80 space-y-2">
              {selectedSheetMatch && (
                <div className="flex items-center gap-2 rounded-md bg-[#090d16] border border-sky-500/30 px-2.5 py-1.5 text-[11px]">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-slate-400">對應圖紙：</span>
                    <span className="font-semibold text-sky-300">
                      {selectedSheetMatch.sheetLabel}
                    </span>
                    {selectedSheetMatch.axisSummary && (
                      <span className="text-slate-400"> ({selectedSheetMatch.axisSummary})</span>
                    )}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => onOpenRebar(selectedFrame.id)}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>
                  {selectedSheetMatch
                    ? `於 CAD 配筋圖查看配筋（${selectedSheetMatch.sheetLabel}）`
                    : '於 CAD 配筋圖查看配筋'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Center Occlusion) */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 z-20 w-[min(980px,95vw)] transition-transform duration-200 ease-out ${
          dockCollapsed ? 'bottom-0 translate-y-[calc(100%-34px)]' : 'bottom-4 translate-y-0'
        }`}
      >
        {/* Collapse / Expand Tab */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1 text-[11px] font-medium text-slate-300 bg-[#111827] border border-b-0 border-slate-800 rounded-t-md hover:text-sky-300 transition-colors whitespace-nowrap"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>展開 3D 控制列</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>隱藏控制列</span>
              </>
            )}
          </button>
        </div>

        {/* Main Horizontal Control Surface (Solid dark CAD panel — no backdrop-blur over WebGL) */}
        <div className="rounded-lg bg-[#111827] border border-slate-800 px-4 py-3 shadow-2xl space-y-2.5">
          {/* Row 1: Color Mode & Story Isolation */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Color Mode Segmented Control */}
            <div className="flex items-center gap-1 rounded-md bg-[#090d16] p-1 border border-slate-800 overflow-x-auto">
              {COLOR_MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setColorMode(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    colorMode === opt.id
                      ? 'bg-sky-500/20 text-sky-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Story Filter */}
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                aria-label="樓層篩選"
                value={storyFilter}
                onChange={(e) => setStoryFilter(e.target.value)}
                className="bg-[#090d16] border border-slate-700/90 rounded-md px-2 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-sky-400"
              >
                <option value="ALL">全部樓層</option>
                {[...model.stories].reverse().map((st) => (
                  <option key={st.name} value={st.name}>
                    僅顯示 {st.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 2: Display Layers & Camera Presets */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
            {/* Layer Toggles */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setShowMemberIds((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showMemberIds
                    ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                    : 'border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Tag className="w-3 h-3" />
                <span>桿件編號</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSectionLabels((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showSectionLabels
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                    : 'border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>斷面編號</span>
              </button>
              <span className="h-4 w-px bg-slate-800 mx-0.5 hidden sm:inline-block" />
              <button
                type="button"
                onClick={() => setShowSlabs((v) => !v)}
                className={`px-2.5 py-1 rounded border transition-colors whitespace-nowrap shrink-0 ${
                  showSlabs
                    ? 'border-sky-500/50 bg-sky-500/10 text-sky-300'
                    : 'border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                樓板膜層
              </button>
              {model.walls && model.walls.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowWalls((v) => !v)}
                  className={`px-2.5 py-1 rounded border transition-colors whitespace-nowrap shrink-0 ${
                    showWalls
                      ? 'border-sky-500/50 bg-sky-500/10 text-sky-300'
                      : 'border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  剪力牆 ({model.walls.length})
                </button>
              )}
            </div>

            {/* Camera View Presets */}
            <div className="flex items-center gap-1">
              {(
                [
                  ['iso', '等角 3D'],
                  ['plan', '平面 XY'],
                  ['elevX', '立面 X'],
                  ['elevY', '立面 Y'],
                ] as Array<[CameraPreset, string]>
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleCameraPreset(preset)}
                  className="px-2.5 py-1 text-xs text-slate-300 bg-[#090d16] border border-slate-800 rounded hover:border-slate-600 hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setStoryFilter('ALL');
                  onSelectFrame(null);
                  handleCameraPreset('iso');
                }}
                className="p-1.5 text-slate-400 bg-[#090d16] border border-slate-800 rounded hover:text-white hover:border-slate-600 transition-colors"
                title="重設視角與顯示"
                aria-label="重設視角與顯示"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
