import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, Trash2, Wand2 } from 'lucide-react';
import {
  FRAME_PRESETS,
  generateContinuousBeam,
  generatePortalFrame,
  generateTruss,
  type TrussLoadLocation,
  type TrussType,
} from '../data/framePresets';
import type {
  FrameMember,
  FrameModel,
  FrameNode,
  LoadDirection,
  MemberEndRelease,
  MemberLoad,
  MemberLoadType,
  NodalLoad,
  NodeInternalJoint,
  SupportType,
} from '../types/frame';

import {
  DEFAULT_SEMI_RIGID_KTHETA,
  getEffectiveSemiRigidKtheta,
  getSupportRestraints,
} from '../engine/femEngine';
import { extractSymbolicContext, parseSymbolicLoad } from '../engine/symbolicLoad';

function normalizeNumericText(raw: string): string {
  return raw
    .replace(/[−–—－]/g, '-')
    .replace(/[＋]/g, '+')
    .replace(/[．。]/g, '.')
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30));
}

function isCompleteNumericDraft(trimmed: string): boolean {
  if (!trimmed) return false;
  if (trimmed === '-' || trimmed === '+' || trimmed === '.' || trimmed === '-.' || trimmed === '+.') {
    return false;
  }
  if (trimmed.endsWith('.') || trimmed.endsWith('e') || trimmed.endsWith('E') || trimmed.endsWith('e-') || trimmed.endsWith('E-') || trimmed.endsWith('e+') || trimmed.endsWith('E+')) {
    return false;
  }
  return /^[+-]?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/.test(trimmed);
}

interface EditableIdInputProps {
  value: string;
  existingIds: string[];
  onCommit: (nextId: string) => void;
  ariaLabel: string;
  className?: string;
}

const EditableIdInput: React.FC<EditableIdInputProps> = ({
  value,
  existingIds,
  onCommit,
  ariaLabel,
  className = '',
}) => {
  const [draft, setDraft] = useState(value);
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraft(value);
    }
  }, [value]);

  const trimmed = draft.trim();
  const isDuplicate = trimmed !== '' && trimmed !== value && existingIds.includes(trimmed);
  const isEmpty = trimmed === '';
  const hasWarning = isEmpty || isDuplicate;

  return (
    <input
      type="text"
      value={draft}
      onFocus={() => {
        isFocusedRef.current = true;
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const next = raw.trim();
        if (next && next !== value && !existingIds.includes(next)) {
          onCommit(next);
        }
      }}
      onBlur={() => {
        isFocusedRef.current = false;
        const next = draft.trim();
        if (next && next !== value && !existingIds.includes(next)) {
          onCommit(next);
          setDraft(next);
        } else {
          setDraft(value);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
      aria-label={ariaLabel}
      title={
        isDuplicate
          ? `編號「${trimmed}」已存在，請輸入其他編號`
          : isEmpty
            ? '請輸入編號（留空離開將恢復原編號）'
            : ariaLabel
      }
      className={`${className} ${
        hasWarning
          ? '!border-amber-400 !bg-amber-50/60 dark:!border-amber-600 dark:!bg-amber-950/30'
          : ''
      }`}
    />
  );
};

interface NumericInputProps {
  value: number | undefined;
  onCommit: (nextVal: number | undefined) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  allowEmpty?: boolean;
  fallbackValue?: number;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  ariaLabel?: string;
  className?: string;
}

const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onCommit,
  min,
  max,
  step,
  integer = false,
  allowEmpty = false,
  fallbackValue,
  disabled = false,
  placeholder,
  title,
  ariaLabel,
  className = '',
}) => {
  const formatVal = (v: number | undefined): string =>
    v === undefined || !Number.isFinite(v) ? '' : String(v);

  const [draft, setDraft] = useState<string>(() => (disabled ? '' : formatVal(value)));
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraft(disabled ? '' : formatVal(value));
    }
  }, [value, disabled]);

  const normalized = normalizeNumericText(draft).trim();
  const isPartialTyped =
    normalized === '' ||
    normalized === '-' ||
    normalized === '+' ||
    normalized === '.' ||
    normalized === '-.' ||
    normalized === '+.' ||
    /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d*)?$/.test(normalized);
  const isInvalid = !disabled && draft.trim() !== '' && !isPartialTyped;

  return (
    <input
      type="text"
      inputMode="decimal"
      disabled={disabled}
      value={disabled ? '' : draft}
      placeholder={placeholder}
      title={title}
      aria-label={ariaLabel}
      onFocus={() => {
        isFocusedRef.current = true;
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const norm = normalizeNumericText(raw).trim();
        if (!isCompleteNumericDraft(norm)) {
          return;
        }
        const parsed = Number(norm);
        if (!Number.isFinite(parsed)) return;
        if (integer && !Number.isInteger(parsed)) return;
        if (min !== undefined && parsed < min) return;
        if (max !== undefined && parsed > max) return;
        onCommit(parsed);
      }}
      onBlur={() => {
        isFocusedRef.current = false;
        const norm = normalizeNumericText(draft).trim();
        if (norm === '') {
          if (allowEmpty) {
            onCommit(undefined);
            setDraft(fallbackValue !== undefined ? formatVal(fallbackValue) : '');
          } else {
            const fb =
              fallbackValue !== undefined
                ? fallbackValue
                : min !== undefined && min > 0
                  ? min
                  : 0;
            onCommit(fb);
            setDraft(formatVal(fb));
          }
          return;
        }
        const parsed = Number(norm);
        if (!Number.isFinite(parsed)) {
          setDraft(formatVal(value));
          return;
        }
        let finalVal = integer ? Math.round(parsed) : parsed;
        if (min !== undefined) finalVal = Math.max(min, finalVal);
        if (max !== undefined) finalVal = Math.min(max, finalVal);
        onCommit(finalVal);
        setDraft(formatVal(finalVal));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(disabled ? '' : formatVal(value));
          e.currentTarget.blur();
        } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && step && !disabled) {
          e.preventDefault();
          const norm = normalizeNumericText(draft).trim();
          const cur = Number.isFinite(Number(norm)) && norm !== '' ? Number(norm) : (value ?? 0);
          const delta = e.key === 'ArrowUp' ? step : -step;
          let next = Number((cur + delta).toFixed(6));
          if (integer) next = Math.round(next);
          if (min !== undefined) next = Math.max(min, next);
          if (max !== undefined) next = Math.min(max, next);
          setDraft(formatVal(next));
          onCommit(next);
        }
      }}
      className={`${className} ${
        isInvalid
          ? '!border-rose-400 !bg-rose-50/50 !text-rose-800 dark:!border-rose-600 dark:!bg-rose-950/30 dark:!text-rose-200'
          : ''
      }`}
    />
  );
};

interface SymbolicLoadInputProps {
  numValue: number;
  exprValue?: string;
  previewValues?: Record<string, number>;
  onCommit: (numVal: number, exprVal: string | undefined) => void;
  title: string;
  placeholder: string;
}

const SymbolicLoadInput: React.FC<SymbolicLoadInputProps> = ({
  numValue,
  exprValue,
  previewValues,
  onCommit,
  title,
  placeholder,
}) => {
  const committedDisplay = exprValue !== undefined ? exprValue : String(numValue);
  const [draft, setDraft] = useState(committedDisplay);
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraft(committedDisplay);
    }
  }, [committedDisplay]);

  const parsed = parseSymbolicLoad(draft, previewValues);
  const isSymbolic = parsed.valid && parsed.isSymbolic;
  const isInvalid = !parsed.valid && draft.trim() !== '';

  return (
    <input
      type="text"
      inputMode="text"
      value={draft}
      onFocus={() => {
        isFocusedRef.current = true;
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const trimmed = raw.trim();
        if (trimmed === '') {
          return;
        }
        const p = parseSymbolicLoad(trimmed, previewValues);
        if (p.valid) {
          onCommit(p.numericValue, p.isSymbolic ? trimmed : undefined);
        }
      }}
      onBlur={() => {
        isFocusedRef.current = false;
        const trimmed = draft.trim();
        if (trimmed === '') {
          onCommit(0, undefined);
          setDraft('0');
          return;
        }
        const p = parseSymbolicLoad(trimmed, previewValues);
        if (p.valid && !p.isSymbolic) {
          onCommit(p.numericValue, undefined);
          setDraft(String(p.numericValue));
        } else if (p.valid && p.isSymbolic) {
          onCommit(p.numericValue, trimmed);
          setDraft(trimmed);
        } else {
          setDraft(committedDisplay);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(committedDisplay);
          e.currentTarget.blur();
        }
      }}
      title={`${title}（支援數字或代數如 P、2P、w、0.5P+w）`}
      placeholder={placeholder}
      className={`min-w-0 w-full rounded border px-1.5 py-1 font-mono text-xs transition-colors ${
        isInvalid
          ? 'border-rose-400 bg-rose-50/50 text-rose-800 dark:border-rose-600 dark:bg-rose-950/30 dark:text-rose-200'
          : isSymbolic
            ? 'border-violet-400 bg-violet-50/60 font-semibold text-violet-900 dark:border-violet-600 dark:bg-violet-950/30 dark:text-violet-200'
            : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950'
      }`}
    />
  );
};

interface FrameParameterPanelProps {
  model: FrameModel;
  onChange: (updater: (prev: FrameModel) => FrameModel) => void;
  onLoadPreset: (presetModel: FrameModel, presetName: string) => void;
}

const SUPPORT_OPTIONS: Array<{ value: SupportType; label: string }> = [
  { value: 'free', label: '自由節點' },
  { value: 'fixed', label: '水平固定端 (Rx,Ry,Mz)' },
  { value: 'fixed_y', label: '垂直固定端 (Rx,Ry,Mz)' },
  { value: 'pin', label: '鉸支承 (Rx,Ry)' },
  { value: 'roller_x', label: '水平滾支 (Ry)' },
  { value: 'roller_y', label: '垂直滾支 (Rx)' },
  { value: 'guided_x', label: '水平滑動固定 (Ry,Mz)' },
  { value: 'guided_y', label: '垂直滑動固定 (Rx,Mz)' },
];

const INTERNAL_JOINT_OPTIONS: Array<{ value: NodeInternalJoint; label: string; shortLabel: string }> = [
  { value: 'rigid', label: '剛接（預設）', shortLabel: '剛接' },
  { value: 'semi_rigid', label: '半剛接 (旋轉彈簧 kθ)', shortLabel: '半剛接 kθ' },
  { value: 'hinge', label: '內鉸接 (M=0)', shortLabel: '內鉸 M=0' },
  { value: 'roller', label: '內滾接 (N,M=0)', shortLabel: '內滾 N,M=0' },
  { value: 'slide_shear', label: '剪力滑接 (V=0)', shortLabel: '剪滑 V=0' },
  { value: 'slide_axial', label: '軸向滑接 (N=0)', shortLabel: '軸滑 N=0' },
];

const LOAD_TYPE_OPTIONS: Array<{ value: MemberLoadType; label: string }> = [
  { value: 'udl', label: '均佈載重' },
  { value: 'point', label: '集中載重' },
  { value: 'linear', label: '線性／三角' },
  { value: 'moment', label: '集中彎矩 (↻+)' },
  { value: 'uniform_moment', label: '均佈彎矩 (↻+)' },
];

const LOAD_DIR_OPTIONS: Array<{ value: LoadDirection; label: string }> = [
  { value: 'global_y', label: '垂直向下 (-Y，沿桿長)' },
  { value: 'global_y_proj', label: '垂直向下 (-Y，水平投影)' },
  { value: 'global_x', label: '水平向右 (+X，沿桿長)' },
  { value: 'global_x_proj', label: '水平向右 (+X，垂直投影)' },
  { value: 'local_perp', label: '垂直桿軸' },
];

function nextNodeId(existing: FrameNode[]): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const used = new Set(existing.map((n) => n.id));
  for (const ch of letters) {
    if (!used.has(ch)) return ch;
  }
  let idx = existing.length + 1;
  while (used.has(`N${idx}`)) idx++;
  return `N${idx}`;
}

export const FrameParameterPanel: React.FC<FrameParameterPanelProps> = ({
  model,
  onChange,
  onLoadPreset,
}) => {
  const [editorTab, setEditorTab] = useState<'nodes' | 'members' | 'loads'>('nodes');
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [builderMode, setBuilderMode] = useState<'none' | 'portal' | 'beam' | 'truss'>('none');

  // Portal generator state
  const [bays, setBays] = useState(1);
  const [stories, setStories] = useState(1);
  const [bayWidth, setBayWidth] = useState(6);
  const [storyHeight, setStoryHeight] = useState(4);
  const [baseSupport, setBaseSupport] = useState<SupportType>('fixed');
  const [colIRel, setColIRel] = useState(1);
  const [beamIRel, setBeamIRel] = useState(2);
  const [colRigid, setColRigid] = useState(false);
  const [beamRigid, setBeamRigid] = useState(false);
  const [beamUdl, setBeamUdl] = useState(20);
  const [lateralForce, setLateralForce] = useState(30);

  // Continuous beam generator state
  const [spans, setSpans] = useState(2);
  const [spanLength, setSpanLength] = useState(6);
  const [leftSupport, setLeftSupport] = useState<SupportType>('fixed_y');
  const [rightSupport, setRightSupport] = useState<SupportType>('roller_x');
  const [beamGenUdl, setBeamGenUdl] = useState(18);
  const [midPointLoad, setMidPointLoad] = useState(40);

  // Truss generator state
  const [trussType, setTrussType] = useState<TrussType>('pratt');
  const [trussPanels, setTrussPanels] = useState(4);
  const [trussPanelWidth, setTrussPanelWidth] = useState(4);
  const [trussHeight, setTrussHeight] = useState(3);
  const [trussChordARel, setTrussChordARel] = useState(1);
  const [trussWebARel, setTrussWebARel] = useState(1);
  const [trussSupportMode, setTrussSupportMode] = useState<'pin_roller' | 'pin_pin'>('pin_roller');
  const [trussNodalLoad, setTrussNodalLoad] = useState(50);
  const [trussLoadLocation, setTrussLoadLocation] = useState<TrussLoadLocation>('bottom');
  const [trussHorizontalLoad, setTrussHorizontalLoad] = useState(0);

  const trussPreview = useMemo(() => {
    if (builderMode !== 'truss') return null;
    return generateTruss({
      trussType,
      panels: trussPanels,
      panelWidth: trussPanelWidth,
      height: trussHeight,
      chordARel: trussChordARel,
      webARel: trussWebARel,
      supportMode: trussSupportMode,
      nodalLoad: trussNodalLoad,
      loadLocation: trussLoadLocation,
      horizontalLoad: trussHorizontalLoad,
    });
  }, [
    builderMode,
    trussType,
    trussPanels,
    trussPanelWidth,
    trussHeight,
    trussChordARel,
    trussWebARel,
    trussSupportMode,
    trussNodalLoad,
    trussLoadLocation,
    trussHorizontalLoad,
  ]);

  const fUnit = model.unitSystem === 'tf-m' ? 'tf' : 'kN';
  const mUnit = model.unitSystem === 'tf-m' ? 'tf·m' : 'kN·m';
  const symCtx = useMemo(() => extractSymbolicContext(model), [model]);

  const handleApplyPortal = () => {
    const built = generatePortalFrame({
      bays,
      stories,
      bayWidth,
      storyHeight,
      baseSupport,
      colIRel,
      beamIRel,
      colRigid,
      beamRigid,
      beamUdl,
      lateralForce,
    });
    onLoadPreset(built, built.title);
    setBuilderMode('none');
  };

  const handleApplyBeam = () => {
    const built = generateContinuousBeam({
      spans,
      spanLength,
      leftSupport,
      rightSupport,
      udl: beamGenUdl,
      midPointLoad,
    });
    onLoadPreset(built, built.title);
    setBuilderMode('none');
  };

  const handleApplyTruss = () => {
    const built = generateTruss({
      trussType,
      panels: trussPanels,
      panelWidth: trussPanelWidth,
      height: trussHeight,
      chordARel: trussChordARel,
      webARel: trussWebARel,
      supportMode: trussSupportMode,
      nodalLoad: trussNodalLoad,
      loadLocation: trussLoadLocation,
      horizontalLoad: trussHorizontalLoad,
    });
    onLoadPreset({ ...built, unitSystem: model.unitSystem }, built.title);
    setBuilderMode('none');
  };

  const addNode = () => {
    onChange((prev) => {
      const id = nextNodeId(prev.nodes);
      const last = prev.nodes[prev.nodes.length - 1];
      const nextNode: FrameNode = {
        id,
        x: last ? Number((last.x + 4).toFixed(2)) : 0,
        y: last ? last.y : 0,
        support: 'free',
      };
      return { ...prev, nodes: [...prev.nodes, nextNode] };
    });
  };

  const updateNode = (idx: number, patch: Partial<FrameNode>) => {
    onChange((prev) => {
      const oldId = prev.nodes[idx]?.id;
      if (patch.id !== undefined) {
        const newId = patch.id.trim();
        if (!newId) return prev;
        if (prev.nodes.some((n, i) => i !== idx && n.id === newId)) return prev;
        const nodes = prev.nodes.map((n, i) => (i === idx ? { ...n, ...patch, id: newId } : n));
        if (oldId && newId !== oldId) {
          const members = prev.members.map((m) => ({
            ...m,
            startNodeId: m.startNodeId === oldId ? newId : m.startNodeId,
            endNodeId: m.endNodeId === oldId ? newId : m.endNodeId,
          }));
          const nodalLoads = prev.nodalLoads.map((nl) => ({
            ...nl,
            nodeId: nl.nodeId === oldId ? newId : nl.nodeId,
          }));
          return { ...prev, nodes, members, nodalLoads };
        }
        return { ...prev, nodes };
      }
      const nodes = prev.nodes.map((n, i) => (i === idx ? { ...n, ...patch } : n));
      return { ...prev, nodes };
    });
  };

  const deleteNode = (id: string) => {
    onChange((prev) => {
      if (prev.nodes.length <= 2) return prev;
      const nodes = prev.nodes.filter((n) => n.id !== id);
      const removedMemberIds = new Set(
        prev.members
          .filter((m) => m.startNodeId === id || m.endNodeId === id)
          .map((m) => m.id)
      );
      const members = prev.members.filter((m) => !removedMemberIds.has(m.id));
      const nodalLoads = prev.nodalLoads.filter((nl) => nl.nodeId !== id);
      const memberLoads = prev.memberLoads.filter((ml) => !removedMemberIds.has(ml.memberId));
      return { ...prev, nodes, members, nodalLoads, memberLoads };
    });
  };

  const addMember = () => {
    onChange((prev) => {
      if (prev.nodes.length < 2) return prev;
      const nA = prev.nodes[prev.nodes.length - 2].id;
      const nB = prev.nodes[prev.nodes.length - 1].id;
      let id = `${nA}${nB}`;
      let c = 2;
      while (prev.members.some((m) => m.id === id)) {
        id = `${nA}${nB}_${c++}`;
      }
      const nextM: FrameMember = {
        id,
        startNodeId: nA,
        endNodeId: nB,
        iRel: 1,
        aRel: 1,
      };
      return { ...prev, members: [...prev.members, nextM] };
    });
  };

  const updateMember = (idx: number, patch: Partial<FrameMember>) => {
    onChange((prev) => {
      const oldMember = prev.members[idx];
      const oldId = oldMember?.id;
      const becomesAxial = Boolean(patch.isAxial || patch.tensionOnly);
      if (patch.id !== undefined) {
        const newId = patch.id.trim();
        if (!newId) return prev;
        if (prev.members.some((m, i) => i !== idx && m.id === newId)) return prev;
        const members = prev.members.map((m, i) => (i === idx ? { ...m, ...patch, id: newId } : m));
        if (oldId && newId !== oldId) {
          const memberLoads = prev.memberLoads.map((ml) => ({
            ...ml,
            memberId: ml.memberId === oldId ? newId : ml.memberId,
          }));
          return { ...prev, members, memberLoads };
        }
        return { ...prev, members };
      }
      const members = prev.members.map((m, i) => (i === idx ? { ...m, ...patch } : m));
      const memberLoads =
        becomesAxial && oldId
          ? prev.memberLoads.filter((ml) => ml.memberId !== oldId)
          : prev.memberLoads;
      return { ...prev, members, memberLoads };
    });
  };

  const deleteMember = (id: string) => {
    onChange((prev) => {
      if (prev.members.length <= 1) return prev;
      return {
        ...prev,
        members: prev.members.filter((m) => m.id !== id),
        memberLoads: prev.memberLoads.filter((ml) => ml.memberId !== id),
      };
    });
  };

  const addNodalLoad = () => {
    onChange((prev) => {
      const target = prev.nodes.find((n) => n.support === 'free')?.id ?? prev.nodes[0]?.id;
      if (!target) return prev;
      const nl: NodalLoad = {
        id: `nl-${Date.now()}`,
        nodeId: target,
        fx: 20,
        fy: 0,
        mz: 0,
      };
      return { ...prev, nodalLoads: [...prev.nodalLoads, nl] };
    });
  };

  const updateNodalLoad = (idx: number, patch: Partial<NodalLoad>) => {
    onChange((prev) => ({
      ...prev,
      nodalLoads: prev.nodalLoads.map((nl, i) => (i === idx ? { ...nl, ...patch } : nl)),
    }));
  };

  const deleteNodalLoad = (id: string) => {
    onChange((prev) => ({
      ...prev,
      nodalLoads: prev.nodalLoads.filter((nl) => nl.id !== id),
    }));
  };

  const getMemberLength = (memberId: string): number => {
    const m = model.members.find((x) => x.id === memberId);
    if (!m) return 0;
    const ni = model.nodes.find((n) => n.id === m.startNodeId);
    const nj = model.nodes.find((n) => n.id === m.endNodeId);
    if (!ni || !nj) return 0;
    return Math.hypot(nj.x - ni.x, nj.y - ni.y);
  };

  const addMemberLoad = () => {
    onChange((prev) => {
      const target =
        prev.members.find((m) => !m.isAxial && !m.tensionOnly)?.id ?? prev.members[0]?.id;
      if (!target) return prev;
      const ml: MemberLoad = {
        id: `ml-${Date.now()}`,
        memberId: target,
        type: 'udl',
        direction: 'global_y',
        w: 15,
        a: 0,
        b: undefined,
        w2: 0,
      };
      return { ...prev, memberLoads: [...prev.memberLoads, ml] };
    });
  };

  const updateMemberLoad = (idx: number, patch: Partial<MemberLoad>) => {
    onChange((prev) => ({
      ...prev,
      memberLoads: prev.memberLoads.map((ml, i) => (i === idx ? { ...ml, ...patch } : ml)),
    }));
  };

  const deleteMemberLoad = (id: string) => {
    onChange((prev) => ({
      ...prev,
      memberLoads: prev.memberLoads.filter((ml) => ml.id !== id),
    }));
  };

  return (
    <div className="space-y-4">
      {/* 1. Classic Exam Presets (collapsed by default) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setPresetsOpen((v) => !v)}
          aria-expanded={presetsOpen}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-1.5">
            <h2 className="text-xs font-bold text-slate-900 dark:text-white">
              經典結構學考題範本
            </h2>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {FRAME_PRESETS.length} 題
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span>{presetsOpen ? '收合' : '展開載入'}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-150 ${
                presetsOpen ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>

        {presetsOpen && (
          <div className="mt-2.5 grid grid-cols-1 gap-1.5">
            {FRAME_PRESETS.map((preset) => {
              const isCurrent = model.title === preset.model.title;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onLoadPreset(preset.model, preset.name)}
                  className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                    isCurrent
                      ? 'border-blue-500 bg-blue-50/70 text-blue-950 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-100'
                      : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300 dark:hover:border-sky-700'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold">{preset.name}</span>
                    <span className="shrink-0 text-[10px] font-medium text-blue-700 dark:text-sky-400">
                      {preset.examTag}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {preset.subtitle}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Quick Parametric Generator (Bays / Stories / Continuous Beam / Truss) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-slate-900 dark:text-white">
            快速建立器
          </h2>
          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setBuilderMode(builderMode === 'portal' ? 'none' : 'portal')}
              className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                builderMode === 'portal'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              多跨剛架
            </button>
            <button
              type="button"
              onClick={() => setBuilderMode(builderMode === 'beam' ? 'none' : 'beam')}
              className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                builderMode === 'beam'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              連續梁
            </button>
            <button
              type="button"
              onClick={() => setBuilderMode(builderMode === 'truss' ? 'none' : 'truss')}
              className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                builderMode === 'truss'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              桁架
            </button>
          </div>
        </div>

        {builderMode === 'none' && (
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            點擊上方「多跨剛架」、「連續梁」或「桁架」可依指定格數、跨距、支承與載重一鍵產生結構模型。
          </p>
        )}

        {builderMode === 'portal' && (
          <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">跨數（1～4）</span>
                <NumericInput
                  min={1}
                  max={4}
                  step={1}
                  integer
                  value={bays}
                  fallbackValue={1}
                  onCommit={(v) => setBays(v ?? 1)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">層數（1～3）</span>
                <NumericInput
                  min={1}
                  max={3}
                  step={1}
                  integer
                  value={stories}
                  fallbackValue={1}
                  onCommit={(v) => setStories(v ?? 1)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">每跨跨距 L (m)</span>
                <NumericInput
                  step={0.5}
                  min={0.5}
                  value={bayWidth}
                  fallbackValue={6}
                  onCommit={(v) => setBayWidth(v ?? 6)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">每層層高 H (m)</span>
                <NumericInput
                  step={0.5}
                  min={0.5}
                  value={storyHeight}
                  fallbackValue={4}
                  onCommit={(v) => setStoryHeight(v ?? 4)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <div className="block">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">柱相對慣性矩 I</span>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                    <input
                      type="checkbox"
                      checked={colRigid}
                      onChange={(e) => setColRigid(e.target.checked)}
                      className="h-3 w-3 rounded border-slate-300 text-amber-600"
                    />
                    <span>剛性 ∞</span>
                  </label>
                </div>
                {colRigid ? (
                  <div className="mt-0.5 flex h-[30px] items-center justify-center rounded-md border border-amber-300 bg-amber-50/80 px-2 font-mono text-xs font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                    EI = ∞（剛性柱）
                  </div>
                ) : (
                  <NumericInput
                    step={0.5}
                    min={0.1}
                    value={colIRel}
                    fallbackValue={1}
                    onCommit={(v) => setColIRel(v ?? 1)}
                    className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                )}
              </div>
              <div className="block">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">梁相對慣性矩 I</span>
                  <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                    <input
                      type="checkbox"
                      checked={beamRigid}
                      onChange={(e) => setBeamRigid(e.target.checked)}
                      className="h-3 w-3 rounded border-slate-300 text-amber-600"
                    />
                    <span>剛性 ∞</span>
                  </label>
                </div>
                {beamRigid ? (
                  <div className="mt-0.5 flex h-[30px] items-center justify-center rounded-md border border-amber-300 bg-amber-50/80 px-2 font-mono text-xs font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                    EI = ∞（剛性梁）
                  </div>
                ) : (
                  <NumericInput
                    step={0.5}
                    min={0.1}
                    value={beamIRel}
                    fallbackValue={2}
                    onCommit={(v) => setBeamIRel(v ?? 2)}
                    className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                )}
              </div>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">梁均佈載重 ({fUnit}/m)</span>
                <NumericInput
                  step={1}
                  value={beamUdl}
                  fallbackValue={0}
                  onCommit={(v) => setBeamUdl(v ?? 0)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">各層水平力 ({fUnit})</span>
                <NumericInput
                  step={5}
                  value={lateralForce}
                  fallbackValue={0}
                  onCommit={(v) => setLateralForce(v ?? 0)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">柱底支承形式</span>
              <select
                value={baseSupport}
                onChange={(e) => setBaseSupport(e.target.value as SupportType)}
                className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="fixed">固定端支承</option>
                <option value="pin">鉸支承</option>
              </select>
            </label>
            <button
              type="button"
              onClick={handleApplyPortal}
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>套用產生平面剛架</span>
            </button>
          </div>
        )}

        {builderMode === 'beam' && (
          <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">跨數（1～4）</span>
                <NumericInput
                  min={1}
                  max={4}
                  step={1}
                  integer
                  value={spans}
                  fallbackValue={2}
                  onCommit={(v) => setSpans(v ?? 2)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">每跨跨距 L (m)</span>
                <NumericInput
                  step={0.5}
                  min={0.5}
                  value={spanLength}
                  fallbackValue={6}
                  onCommit={(v) => setSpanLength(v ?? 6)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">左端支承</span>
                <select
                  value={leftSupport}
                  onChange={(e) => setLeftSupport(e.target.value as SupportType)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="fixed_y">垂直固定端</option>
                  <option value="fixed">水平固定端</option>
                  <option value="pin">鉸支承</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">右端支承</span>
                <select
                  value={rightSupport}
                  onChange={(e) => setRightSupport(e.target.value as SupportType)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="roller_x">滾支承</option>
                  <option value="pin">鉸支承</option>
                  <option value="fixed_y">垂直固定端</option>
                  <option value="fixed">水平固定端</option>
                  <option value="free">懸臂自由端</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">均佈載重 ({fUnit}/m)</span>
                <NumericInput
                  step={1}
                  value={beamGenUdl}
                  fallbackValue={0}
                  onCommit={(v) => setBeamGenUdl(v ?? 0)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">第一跨中點力 ({fUnit})</span>
                <NumericInput
                  step={5}
                  value={midPointLoad}
                  fallbackValue={0}
                  onCommit={(v) => setMidPointLoad(v ?? 0)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={handleApplyBeam}
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>套用產生連續梁</span>
            </button>
          </div>
        )}

        {builderMode === 'truss' && (
          <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            <label className="block">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">桁架型式</span>
              <select
                value={trussType}
                onChange={(e) => {
                  const next = e.target.value as TrussType;
                  setTrussType(next);
                  if (next === 'k_truss' && (trussPanels < 4 || trussPanels % 2 !== 0)) {
                    setTrussPanels(Math.min(8, Math.max(4, Math.round(trussPanels / 2) * 2)));
                  } else if (next === 'pitched' && trussPanels % 2 !== 0) {
                    setTrussPanels(Math.min(8, Math.max(2, Math.round(trussPanels / 2) * 2)));
                  }
                  if (next === 'cantilever') {
                    setTrussLoadLocation('tip');
                  } else if (trussLoadLocation === 'tip') {
                    setTrussLoadLocation('bottom');
                  }
                }}
                className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="pratt">普拉特桁架 (Pratt，靜定)</option>
                <option value="howe">豪式桁架 (Howe，靜定)</option>
                <option value="warren">華倫桁架 (Warren，靜定)</option>
                <option value="k_truss">K 型桁架 (K-Truss，靜定)</option>
                <option value="pitched">山型屋頂桁架 (Pitched Roof，靜定)</option>
                <option value="cantilever">懸臂桁架 (Cantilever，靜定)</option>
                <option value="x_braced">交叉斜桿桁架 (X-Braced，靜不定)</option>
              </select>
            </label>

            {/* Live mini SVG topology preview */}
            {trussPreview && (() => {
              const xs = trussPreview.nodes.map((nd) => nd.x);
              const ys = trussPreview.nodes.map((nd) => nd.y);
              const minX = Math.min(...xs);
              const maxX = Math.max(...xs);
              const minY = Math.min(...ys);
              const maxY = Math.max(...ys);
              const spanX = Math.max(1e-3, maxX - minX);
              const spanY = Math.max(1e-3, maxY - minY);
              const W = 240;
              const Ht = 76;
              const padX = 22;
              const padTop = 18;
              const padBot = 16;
              const scale = Math.min((W - 2 * padX) / spanX, (Ht - padTop - padBot) / spanY);
              const offX = (W - spanX * scale) / 2;
              const offY = padTop + (Ht - padTop - padBot - spanY * scale) / 2;
              const toX = (x: number) => offX + (x - minX) * scale;
              const toY = (y: number) => offY + (maxY - y) * scale;
              const nodeById = new Map(trussPreview.nodes.map((nd) => [nd.id, nd]));
              return (
                <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950/70">
                  <div className="mb-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                    <span>即時拓樸預覽</span>
                    <span className="font-mono">
                      {trussPreview.nodes.length} 節點 · {trussPreview.members.length} 軸力桿
                    </span>
                  </div>
                  <svg
                    viewBox={`0 0 ${W} ${Ht}`}
                    className="h-[74px] w-full"
                    aria-label="桁架拓樸預覽"
                  >
                    {trussPreview.members.map((mb) => {
                      const n1 = nodeById.get(mb.startNodeId);
                      const n2 = nodeById.get(mb.endNodeId);
                      if (!n1 || !n2) return null;
                      return (
                        <line
                          key={mb.id}
                          x1={toX(n1.x)}
                          y1={toY(n1.y)}
                          x2={toX(n2.x)}
                          y2={toY(n2.y)}
                          stroke="currentColor"
                          strokeWidth={1.6}
                          className="text-slate-700 dark:text-slate-300"
                        />
                      );
                    })}
                    {trussPreview.nodalLoads.map((nl) => {
                      const nd = nodeById.get(nl.nodeId);
                      if (!nd) return null;
                      const cx = toX(nd.x);
                      const cy = toY(nd.y);
                      return (
                        <g key={nl.id} className="text-amber-600 dark:text-amber-400">
                          {Math.abs(nl.fy) > 1e-6 && (
                            <>
                              <line
                                x1={cx}
                                y1={cy - (nl.fy < 0 ? 13 : -13)}
                                x2={cx}
                                y2={cy - (nl.fy < 0 ? 3 : -3)}
                                stroke="currentColor"
                                strokeWidth={1.6}
                              />
                              <polygon
                                points={
                                  nl.fy < 0
                                    ? `${cx},${cy - 2} ${cx - 2.6},${cy - 6.5} ${cx + 2.6},${cy - 6.5}`
                                    : `${cx},${cy + 2} ${cx - 2.6},${cy + 6.5} ${cx + 2.6},${cy + 6.5}`
                                }
                                fill="currentColor"
                              />
                            </>
                          )}
                          {Math.abs(nl.fx) > 1e-6 && (
                            <>
                              <line
                                x1={cx - Math.sign(nl.fx) * 14}
                                y1={cy}
                                x2={cx - Math.sign(nl.fx) * 3}
                                y2={cy}
                                stroke="currentColor"
                                strokeWidth={1.6}
                              />
                              <polygon
                                points={
                                  nl.fx > 0
                                    ? `${cx - 2},${cy} ${cx - 6.5},${cy - 2.6} ${cx - 6.5},${cy + 2.6}`
                                    : `${cx + 2},${cy} ${cx + 6.5},${cy - 2.6} ${cx + 6.5},${cy + 2.6}`
                                }
                                fill="currentColor"
                              />
                            </>
                          )}
                        </g>
                      );
                    })}
                    {trussPreview.nodes.map((nd) => {
                      const cx = toX(nd.x);
                      const cy = toY(nd.y);
                      return (
                        <g key={nd.id}>
                          {nd.support === 'pin' && (
                            <polygon
                              points={`${cx},${cy + 2} ${cx - 5},${cy + 10} ${cx + 5},${cy + 10}`}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={1.4}
                              className="text-emerald-600 dark:text-emerald-400"
                            />
                          )}
                          {nd.support === 'roller_x' && (
                            <g className="text-emerald-600 dark:text-emerald-400">
                              <circle cx={cx} cy={cy + 6} r={3.5} fill="none" stroke="currentColor" strokeWidth={1.4} />
                              <line x1={cx - 5} y1={cy + 10.5} x2={cx + 5} y2={cy + 10.5} stroke="currentColor" strokeWidth={1.4} />
                            </g>
                          )}
                          {nd.support === 'roller_y' && (
                            <g className="text-emerald-600 dark:text-emerald-400">
                              <circle cx={cx - 6} cy={cy} r={3.5} fill="none" stroke="currentColor" strokeWidth={1.4} />
                              <line x1={cx - 10.5} y1={cy - 5} x2={cx - 10.5} y2={cy + 5} stroke="currentColor" strokeWidth={1.4} />
                            </g>
                          )}
                          <circle
                            cx={cx}
                            cy={cy}
                            r={2.5}
                            className="fill-white stroke-sky-600 dark:fill-slate-900 dark:stroke-sky-400"
                            strokeWidth={1.3}
                          />
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })()}

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {trussType === 'k_truss'
                    ? '格數（偶數 4～8）'
                    : trussType === 'pitched'
                      ? '格數（偶數 2～8）'
                      : '格數（2～8）'}
                </span>
                <NumericInput
                  min={trussType === 'k_truss' ? 4 : 2}
                  max={8}
                  step={trussType === 'pitched' || trussType === 'k_truss' ? 2 : 1}
                  integer
                  value={trussPanels}
                  fallbackValue={4}
                  onCommit={(v) => setTrussPanels(v ?? 4)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">每格寬度 a (m)</span>
                <NumericInput
                  step={0.5}
                  min={0.5}
                  value={trussPanelWidth}
                  fallbackValue={4}
                  onCommit={(v) => setTrussPanelWidth(v ?? 4)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">桁架高度 H (m)</span>
                <NumericInput
                  step={0.5}
                  min={0.5}
                  value={trussHeight}
                  fallbackValue={3}
                  onCommit={(v) => setTrussHeight(v ?? 3)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">支承配置</span>
                <select
                  value={trussSupportMode}
                  onChange={(e) => setTrussSupportMode(e.target.value as 'pin_roller' | 'pin_pin')}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="pin_roller">
                    {trussType === 'cantilever' ? '下鉸＋上水平滾（靜定）' : '左鉸＋右滾（靜定）'}
                  </option>
                  <option value="pin_pin">
                    {trussType === 'cantilever' ? '上下雙鉸支承（靜不定）' : '左右雙鉸支承（靜不定）'}
                  </option>
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">弦桿相對面積 A</span>
                <NumericInput
                  step={0.5}
                  min={0.1}
                  value={trussChordARel}
                  fallbackValue={1}
                  onCommit={(v) => setTrussChordARel(v ?? 1)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">腹桿相對面積 A</span>
                <NumericInput
                  step={0.5}
                  min={0.1}
                  value={trussWebARel}
                  fallbackValue={1}
                  onCommit={(v) => setTrussWebARel(v ?? 1)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">垂直節點力 P ({fUnit})</span>
                <NumericInput
                  step={5}
                  value={trussNodalLoad}
                  fallbackValue={50}
                  onCommit={(v) => setTrussNodalLoad(v ?? 0)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">水平節點力 Fx ({fUnit})</span>
                <NumericInput
                  step={5}
                  value={trussHorizontalLoad}
                  fallbackValue={0}
                  onCommit={(v) => setTrussHorizontalLoad(v ?? 0)}
                  className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">垂直載重作用位置</span>
              <select
                value={trussLoadLocation}
                onChange={(e) => setTrussLoadLocation(e.target.value as TrussLoadLocation)}
                className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="bottom">下弦各內節點（每點 P）</option>
                <option value="top">上弦各節點（每點 P）</option>
                <option value="mid_bottom">
                  {trussType === 'cantilever' ? '自由端下弦單點 P' : '跨中下弦單點 P'}
                </option>
                <option value="tip">
                  {trussType === 'cantilever'
                    ? '自由端上弦單點 P'
                    : trussType === 'pitched'
                      ? '屋頂頂點單點 P'
                      : '跨中上弦單點 P'}
                </option>
              </select>
            </label>

            <button
              type="button"
              onClick={handleApplyTruss}
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>套用產生平面桁架</span>
            </button>
          </div>
        )}
      </section>

      {/* 3. General Analysis Settings */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-xs font-bold text-slate-900 dark:text-white">
          分析設定與剛度基準
        </h2>
        <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">單位制</span>
            <select
              value={model.unitSystem}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  unitSystem: e.target.value as 'kN-m' | 'tf-m',
                }))
              }
              className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="kN-m">SI 制（kN, m）</option>
              <option value="tf-m">工程制（tf, m）</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              基準 EI₀ ({fUnit}·m²)
            </span>
            <NumericInput
              min={1}
              step={1000}
              value={model.baseEI}
              fallbackValue={10000}
              onCommit={(v) =>
                onChange((prev) => ({ ...prev, baseEI: Math.max(1, v ?? 10000) }))
              }
              className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
        </div>

        <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={model.ignoreAxialDeformation}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, ignoreAxialDeformation: e.target.checked }))
            }
            className="mt-0.5 rounded border-slate-300 text-blue-600"
          />
          <span>
            梁柱忽略軸向變形（EA → ∞，標準考題假設；設為「軸力桿」或「只受拉桿」者仍恆計入軸向變形）
          </span>
        </label>

        {(!model.ignoreAxialDeformation ||
          model.members.some((m) => m.isAxial || m.tensionOnly)) && (
          <label className="mt-2 block text-xs">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              基準軸向剛度 EA₀ ({fUnit})
              {model.ignoreAxialDeformation ? '（供軸力桿／只受拉桿計入軸向變形）' : ''}
            </span>
            <NumericInput
              min={1}
              step={10000}
              value={model.baseEA}
              fallbackValue={1000000}
              onCommit={(v) =>
                onChange((prev) => ({ ...prev, baseEA: Math.max(1, v ?? 1000000) }))
              }
              className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
        )}
      </section>

      {/* 4. Detailed Structure Editor (Nodes / Members / Loads) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-slate-900 dark:text-white">
            自訂幾何、支承與載重
          </h2>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {model.nodes.length} 點 · {model.members.length} 桿
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
          {(
            [
              { id: 'nodes', label: `節點 (${model.nodes.length})` },
              { id: 'members', label: `桿件 (${model.members.length})` },
              {
                id: 'loads',
                label: `載重 (${model.nodalLoads.length + model.memberLoads.length})`,
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setEditorTab(t.id)}
              className={`min-h-[32px] rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                editorTab === t.id
                  ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Nodes Tab */}
        {editorTab === 'nodes' && (
          <div className="mt-3 space-y-2">
            {model.nodes.map((node, idx) => (
              <div
                key={`node-row-${idx}`}
                className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/60 p-2 text-xs dark:border-slate-800 dark:bg-slate-950/40"
              >
                <div className="grid grid-cols-[46px_1fr_1fr_26px] items-center gap-1.5">
                  <EditableIdInput
                    value={node.id}
                    existingIds={model.nodes.filter((_, i) => i !== idx).map((n) => n.id)}
                    onCommit={(nextId) => updateNode(idx, { id: nextId })}
                    ariaLabel="節點代號"
                    className="rounded border border-slate-300 bg-white px-1.5 py-1 text-center font-mono text-xs font-bold dark:border-slate-700 dark:bg-slate-950"
                  />
                  <label className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-400">X</span>
                    <NumericInput
                      step={0.5}
                      value={node.x}
                      fallbackValue={0}
                      onCommit={(v) => updateNode(idx, { x: v ?? 0 })}
                      ariaLabel="X 座標"
                      title="X 座標 (m)"
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-400">Y</span>
                    <NumericInput
                      step={0.5}
                      value={node.y}
                      fallbackValue={0}
                      onCommit={(v) => updateNode(idx, { y: v ?? 0 })}
                      ariaLabel="Y 座標"
                      title="Y 座標 (m)"
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => deleteNode(node.id)}
                    disabled={model.nodes.length <= 2}
                    aria-label={`刪除節點 ${node.id}`}
                    className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {(() => {
                  const [rxLocked, ryLocked, mzLocked] = getSupportRestraints(node.support);
                  const hasKx = !rxLocked && (node.springKx ?? 0) > 0;
                  const hasKy = !ryLocked && (node.springKy ?? 0) > 0;
                  const hasKt = !mzLocked && (node.springKtheta ?? 0) > 0;
                  const springCount = (hasKx ? 1 : 0) + (hasKy ? 1 : 0) + (hasKt ? 1 : 0);

                  const uiSupportValue: string =
                    node.support !== 'free'
                      ? node.support
                      : springCount === 0
                        ? 'free'
                        : hasKx && hasKy && hasKt
                          ? 'spring_all'
                          : hasKy && hasKt
                            ? 'spring_y_theta'
                            : hasKx && hasKt
                              ? 'spring_x_theta'
                              : hasKx && hasKy
                                ? 'spring_xy'
                                : hasKy
                                  ? 'spring_y'
                                  : hasKx
                                    ? 'spring_x'
                                    : 'spring_theta';

                  const isFreeNode = uiSupportValue === 'free';

                  const handleSupportSelect = (val: string) => {
                    if (val === 'spring_y') {
                      updateNode(idx, {
                        support: 'free',
                        internalJoint: 'rigid',
                        springKy: (node.springKy ?? 0) > 0 ? node.springKy : 2000,
                        springKx: undefined,
                        springKtheta: undefined,
                      });
                    } else if (val === 'spring_x') {
                      updateNode(idx, {
                        support: 'free',
                        internalJoint: 'rigid',
                        springKx: (node.springKx ?? 0) > 0 ? node.springKx : 2000,
                        springKy: undefined,
                        springKtheta: undefined,
                      });
                    } else if (val === 'spring_theta') {
                      updateNode(idx, {
                        support: 'free',
                        internalJoint: 'rigid',
                        springKtheta: (node.springKtheta ?? 0) > 0 ? node.springKtheta : 10000,
                        springKx: undefined,
                        springKy: undefined,
                      });
                    } else if (val === 'spring_y_theta') {
                      updateNode(idx, {
                        support: 'free',
                        internalJoint: 'rigid',
                        springKy: (node.springKy ?? 0) > 0 ? node.springKy : 2000,
                        springKtheta: (node.springKtheta ?? 0) > 0 ? node.springKtheta : 10000,
                        springKx: undefined,
                      });
                    } else if (val === 'spring_x_theta') {
                      updateNode(idx, {
                        support: 'free',
                        internalJoint: 'rigid',
                        springKx: (node.springKx ?? 0) > 0 ? node.springKx : 2000,
                        springKtheta: (node.springKtheta ?? 0) > 0 ? node.springKtheta : 10000,
                        springKy: undefined,
                      });
                    } else if (val === 'spring_xy') {
                      updateNode(idx, {
                        support: 'free',
                        internalJoint: 'rigid',
                        springKx: (node.springKx ?? 0) > 0 ? node.springKx : 2000,
                        springKy: (node.springKy ?? 0) > 0 ? node.springKy : 2000,
                        springKtheta: undefined,
                      });
                    } else if (val === 'spring_all') {
                      updateNode(idx, {
                        support: 'free',
                        internalJoint: 'rigid',
                        springKx: (node.springKx ?? 0) > 0 ? node.springKx : 2000,
                        springKy: (node.springKy ?? 0) > 0 ? node.springKy : 2000,
                        springKtheta: (node.springKtheta ?? 0) > 0 ? node.springKtheta : 10000,
                      });
                    } else {
                      const nextSupport = val as SupportType;
                      const [nRx, nRy, nMz] = getSupportRestraints(nextSupport);
                      updateNode(idx, {
                        support: nextSupport,
                        ...(nextSupport !== 'free' ? { internalJoint: 'rigid' as NodeInternalJoint } : {}),
                        springKx:
                          nextSupport === 'free'
                            ? undefined
                            : nRx
                              ? undefined
                              : node.springKx,
                        springKy:
                          nextSupport === 'free'
                            ? undefined
                            : nRy
                              ? undefined
                              : node.springKy,
                        springKtheta:
                          nextSupport === 'free'
                            ? undefined
                            : nMz
                              ? undefined
                              : node.springKtheta,
                      });
                    }
                  };

                  const allLocked = rxLocked && ryLocked && mzLocked;
                  const fU = model.unitSystem === 'tf-m' ? 'tf' : 'kN';

                  return (
                    <>
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="flex items-center gap-1">
                          <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                            支承
                          </span>
                          <select
                            value={uiSupportValue}
                            onChange={(e) => handleSupportSelect(e.target.value)}
                            aria-label={`節點 ${node.id} 支承類型`}
                            className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                          >
                            <optgroup label="剛性支承（未束制向仍可加彈簧）">
                              {SUPPORT_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="彈性彈簧支承（接固定端）">
                              <option value="spring_y">垂直軸力彈簧 (ky)</option>
                              <option value="spring_x">水平軸力彈簧 (kx)</option>
                              <option value="spring_theta">抗彎彈簧 (kθ)</option>
                              <option value="spring_y_theta">複合彈簧：垂直 + 抗彎 (ky, kθ)</option>
                              <option value="spring_x_theta">複合彈簧：水平 + 抗彎 (kx, kθ)</option>
                              <option value="spring_xy">複合彈簧：雙向軸力 (kx, ky)</option>
                              <option value="spring_all">三向複合彈簧 (kx, ky, kθ)</option>
                            </optgroup>
                          </select>
                        </label>
                        <label
                          className="flex items-center gap-1"
                          title={
                            isFreeNode
                              ? '設定自由節點之內部接頭形式'
                              : '僅自由節點開放設定內節點，其他支承形式固定為剛接'
                          }
                        >
                          <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                            內節點
                          </span>
                          <select
                            value={isFreeNode ? (node.internalJoint ?? 'rigid') : 'rigid'}
                            disabled={!isFreeNode}
                            onChange={(e) => {
                              const nextJoint = e.target.value as NodeInternalJoint;
                              updateNode(idx, {
                                internalJoint: nextJoint,
                                ...(nextJoint === 'semi_rigid' && !node.internalJointKtheta
                                  ? { internalJointKtheta: DEFAULT_SEMI_RIGID_KTHETA }
                                  : {}),
                              });
                            }}
                            aria-label={`節點 ${node.id} 內節點形式`}
                            className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:disabled:bg-slate-900 dark:disabled:text-slate-500"
                          >
                            {isFreeNode ? (
                              INTERNAL_JOINT_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))
                            ) : (
                              <option value="rigid">剛接（支承固定）</option>
                            )}
                          </select>
                        </label>
                      </div>
                      {isFreeNode && node.internalJoint === 'semi_rigid' && (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-amber-300/80 bg-amber-50/75 px-2 py-1.5 dark:border-amber-700/70 dark:bg-amber-950/30">
                          <label className="flex items-center gap-1.5">
                            <span className="text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                              內節點旋轉彈簧 kθ ({fU}·m/rad)
                            </span>
                            <NumericInput
                              min={1}
                              step={500}
                              value={getEffectiveSemiRigidKtheta(node.internalJointKtheta)}
                              fallbackValue={DEFAULT_SEMI_RIGID_KTHETA}
                              onCommit={(v) =>
                                updateNode(idx, {
                                  internalJointKtheta: Math.max(1, v ?? DEFAULT_SEMI_RIGID_KTHETA),
                                })
                              }
                              ariaLabel={`節點 ${node.id} 半剛接旋轉剛度 kθ`}
                              className="w-20 rounded border border-amber-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-amber-700 dark:bg-slate-950"
                            />
                          </label>
                          <div className="flex items-center gap-1">
                            {(
                              [
                                { label: '柔', val: 2000 },
                                { label: '中', val: 10000 },
                                { label: '剛', val: 50000 },
                              ] as const
                            ).map((p) => (
                              <button
                                key={p.val}
                                type="button"
                                onClick={() => updateNode(idx, { internalJointKtheta: p.val })}
                                className="rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-300"
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {!allLocked && (
                        <div className="grid grid-cols-3 gap-1.5 border-t border-slate-200/70 pt-1.5 dark:border-slate-800/80">
                          <label
                            className="flex flex-col gap-0.5"
                            title={
                              rxLocked
                                ? '水平位移已由支承束制'
                                : `水平軸力彈簧 kx (${fU}/m)，可與抗彎彈簧同時設定`
                            }
                          >
                            <span
                              className={`text-[10px] ${
                                hasKx
                                  ? 'font-semibold text-blue-700 dark:text-sky-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              水平彈簧 kₓ
                            </span>
                            <NumericInput
                              min={0}
                              step={100}
                              disabled={rxLocked}
                              value={rxLocked ? undefined : (node.springKx ?? 0)}
                              fallbackValue={0}
                              placeholder={rxLocked ? '已束制' : '0'}
                              onCommit={(v) => {
                                const val = Math.max(0, v ?? 0);
                                updateNode(idx, {
                                  springKx: val > 0 ? val : undefined,
                                  ...(val > 0 ? { internalJoint: 'rigid' as NodeInternalJoint } : {}),
                                });
                              }}
                              ariaLabel={`節點 ${node.id} 水平軸力彈簧 kx`}
                              className={`w-full rounded border bg-white px-1.5 py-0.5 font-mono text-[11px] disabled:bg-slate-100 disabled:text-slate-400 dark:bg-slate-950 dark:disabled:bg-slate-900 ${
                                hasKx
                                  ? 'border-blue-400 text-blue-900 dark:border-sky-600 dark:text-sky-200'
                                  : 'border-slate-300 dark:border-slate-700'
                              }`}
                            />
                          </label>
                          <label
                            className="flex flex-col gap-0.5"
                            title={
                              ryLocked
                                ? '垂直位移已由支承束制'
                                : `垂直軸力彈簧 ky (${fU}/m)，可與抗彎彈簧同時設定`
                            }
                          >
                            <span
                              className={`text-[10px] ${
                                hasKy
                                  ? 'font-semibold text-blue-700 dark:text-sky-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              垂直彈簧 kᵧ
                            </span>
                            <NumericInput
                              min={0}
                              step={100}
                              disabled={ryLocked}
                              value={ryLocked ? undefined : (node.springKy ?? 0)}
                              fallbackValue={0}
                              placeholder={ryLocked ? '已束制' : '0'}
                              onCommit={(v) => {
                                const val = Math.max(0, v ?? 0);
                                updateNode(idx, {
                                  springKy: val > 0 ? val : undefined,
                                  ...(val > 0 ? { internalJoint: 'rigid' as NodeInternalJoint } : {}),
                                });
                              }}
                              ariaLabel={`節點 ${node.id} 垂直軸力彈簧 ky`}
                              className={`w-full rounded border bg-white px-1.5 py-0.5 font-mono text-[11px] disabled:bg-slate-100 disabled:text-slate-400 dark:bg-slate-950 dark:disabled:bg-slate-900 ${
                                hasKy
                                  ? 'border-blue-400 text-blue-900 dark:border-sky-600 dark:text-sky-200'
                                  : 'border-slate-300 dark:border-slate-700'
                              }`}
                            />
                          </label>
                          <label
                            className="flex flex-col gap-0.5"
                            title={
                              mzLocked
                                ? '節點轉角已由支承束制'
                                : `抗彎彈簧 kθ (${fU}·m/rad)，可與軸力彈簧同時設定`
                            }
                          >
                            <span
                              className={`text-[10px] ${
                                hasKt
                                  ? 'font-semibold text-blue-700 dark:text-sky-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              抗彎彈簧 kθ
                            </span>
                            <NumericInput
                              min={0}
                              step={500}
                              disabled={mzLocked}
                              value={mzLocked ? undefined : (node.springKtheta ?? 0)}
                              fallbackValue={0}
                              placeholder={mzLocked ? '已束制' : '0'}
                              onCommit={(v) => {
                                const val = Math.max(0, v ?? 0);
                                updateNode(idx, {
                                  springKtheta: val > 0 ? val : undefined,
                                  ...(val > 0 ? { internalJoint: 'rigid' as NodeInternalJoint } : {}),
                                });
                              }}
                              ariaLabel={`節點 ${node.id} 抗彎彈簧 ktheta`}
                              className={`w-full rounded border bg-white px-1.5 py-0.5 font-mono text-[11px] disabled:bg-slate-100 disabled:text-slate-400 dark:bg-slate-950 dark:disabled:bg-slate-900 ${
                                hasKt
                                  ? 'border-blue-400 text-blue-900 dark:border-sky-600 dark:text-sky-200'
                                  : 'border-slate-300 dark:border-slate-700'
                              }`}
                            />
                          </label>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            ))}
            <div className="flex items-center justify-between pt-1 text-[10px] text-slate-400">
              <span>可設水平/垂直固定端、滑動固定、內節點與軸力/抗彎彈簧</span>
              <button
                type="button"
                onClick={addNode}
                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
              >
                <Plus className="h-3 w-3" />
                <span>新增節點</span>
              </button>
            </div>
          </div>
        )}

        {/* Members Tab */}
        {editorTab === 'members' && (
          <div className="mt-3 space-y-2.5">
            {model.members.map((m, idx) => {
              const isTensionOnly = Boolean(m.tensionOnly);
              const isAxialLike = Boolean(m.isAxial) || isTensionOnly;
              return (
              <div
                key={`member-row-${idx}`}
                className={`space-y-1.5 rounded-lg border p-2 text-xs ${
                  isTensionOnly
                    ? 'border-cyan-400/80 bg-cyan-50/45 dark:border-cyan-800/70 dark:bg-cyan-950/25'
                    : isAxialLike
                      ? 'border-teal-300/80 bg-teal-50/40 dark:border-teal-800/60 dark:bg-teal-950/20'
                      : m.isRigid
                        ? 'border-amber-300/80 bg-amber-50/40 dark:border-amber-800/60 dark:bg-amber-950/20'
                        : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/40'
                }`}
              >
                <div className="grid grid-cols-[50px_1fr_1fr_56px_24px] items-center gap-1">
                  <EditableIdInput
                    value={m.id}
                    existingIds={model.members.filter((_, i) => i !== idx).map((x) => x.id)}
                    onCommit={(nextId) => updateMember(idx, { id: nextId })}
                    ariaLabel="桿件名稱"
                    className="rounded border border-slate-300 bg-white px-1 py-1 text-center font-mono text-xs font-bold dark:border-slate-700 dark:bg-slate-950"
                  />
                  <select
                    value={m.startNodeId}
                    onChange={(e) => updateMember(idx, { startNodeId: e.target.value })}
                    aria-label="起點節點"
                    className="rounded border border-slate-300 bg-white px-1 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {model.nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        起 {n.id}
                      </option>
                    ))}
                  </select>
                  <select
                    value={m.endNodeId}
                    onChange={(e) => updateMember(idx, { endNodeId: e.target.value })}
                    aria-label="終點節點"
                    className="rounded border border-slate-300 bg-white px-1 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {model.nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        終 {n.id}
                      </option>
                    ))}
                  </select>
                  {isAxialLike ? (
                    <NumericInput
                      step={0.5}
                      min={0.01}
                      value={m.aRel}
                      fallbackValue={1}
                      onCommit={(v) => updateMember(idx, { aRel: Math.max(0.01, v ?? 1) })}
                      title={
                        isTensionOnly
                          ? '只受拉桿件相對面積倍數 A/A₀（計入軸向變形 EA = aRel·EA₀）'
                          : '軸力桿相對面積倍數 A/A₀（計入軸向變形 EA = aRel·EA₀）'
                      }
                      ariaLabel={`桿件 ${m.id} 相對面積倍數`}
                      className={`rounded border bg-white px-1 py-1 font-mono text-xs dark:bg-slate-950 ${
                        isTensionOnly
                          ? 'border-cyan-400 text-cyan-900 dark:border-cyan-700 dark:text-cyan-200'
                          : 'border-teal-400 text-teal-900 dark:border-teal-700 dark:text-teal-200'
                      }`}
                    />
                  ) : m.isRigid ? (
                    <div
                      title="剛性桿：抗彎剛度 EI = ∞（不發生彎曲變形）"
                      className="flex h-[26px] items-center justify-center rounded border border-amber-300 bg-amber-100/80 font-mono text-[10px] font-bold text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                    >
                      EI=∞
                    </div>
                  ) : (
                    <NumericInput
                      step={0.5}
                      min={0.01}
                      value={m.iRel}
                      fallbackValue={1}
                      onCommit={(v) => updateMember(idx, { iRel: Math.max(0.01, v ?? 1) })}
                      title="相對慣性矩倍數 I/I₀"
                      ariaLabel={`桿件 ${m.id} 相對慣性矩倍數`}
                      className="rounded border border-slate-300 bg-white px-1 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => deleteMember(m.id)}
                    disabled={model.members.length <= 1}
                    aria-label={`刪除桿件 ${m.id}`}
                    className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Member mechanical type selector */}
                <div className="grid grid-cols-4 gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateMember(idx, { isRigid: false, isAxial: false, tensionOnly: false })
                    }
                    className={`rounded border py-0.5 text-[10px] font-semibold transition-colors ${
                      !m.isRigid && !isAxialLike
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    一般梁柱
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateMember(idx, { isRigid: true, isAxial: false, tensionOnly: false })
                    }
                    title="剛性桿（抗彎剛度 EI = ∞）"
                    className={`rounded border py-0.5 text-[10px] font-semibold transition-colors ${
                      m.isRigid && !isAxialLike
                        ? 'border-amber-500 bg-amber-500 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-amber-400 hover:text-amber-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    剛性 ∞
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateMember(idx, { isAxial: true, isRigid: false, tensionOnly: false })
                    }
                    title="軸力桿件（二力桿，雙端鉸接且拉壓皆可受力）"
                    className={`rounded border py-0.5 text-[10px] font-semibold transition-colors ${
                      isAxialLike && !isTensionOnly
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-teal-400 hover:text-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    軸力桿
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateMember(idx, { isAxial: true, isRigid: false, tensionOnly: true })
                    }
                    title="只受拉桿件（拉索／拉桿斜撐，雙端鉸接，受壓自動鬆弛退出工作 N = 0）"
                    className={`rounded border py-0.5 text-[10px] font-semibold transition-colors ${
                      isTensionOnly
                        ? 'border-cyan-600 bg-cyan-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-cyan-400 hover:text-cyan-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    只受拉
                  </button>
                </div>

                {isTensionOnly ? (
                  <div className="flex items-center justify-between rounded bg-cyan-100/70 px-2 py-1 text-[10px] font-medium text-cyan-900 dark:bg-cyan-950/50 dark:text-cyan-200">
                    <span>只受拉桿（受壓鬆弛退出 N = 0）</span>
                    <span className="font-mono">EA = {m.aRel}·EA₀</span>
                  </div>
                ) : isAxialLike ? (
                  <div className="flex items-center justify-between rounded bg-teal-100/60 px-2 py-1 text-[10px] font-medium text-teal-900 dark:bg-teal-950/40 dark:text-teal-200">
                    <span>軸力桿（二力桿・雙端鉸接 M = 0）</span>
                    <span className="font-mono">
                      EA = {m.aRel}·EA₀（必計軸向變形）
                    </span>
                  </div>
                ) : (() => {
                  const relS = m.releaseStart ?? (m.hingeStart ? 'hinge' : 'rigid');
                  const relE = m.releaseEnd ?? (m.hingeEnd ? 'hinge' : 'rigid');
                  const hasSemi = relS === 'semi_rigid' || relE === 'semi_rigid';
                  const nS = model.nodes.find((n) => n.id === m.startNodeId);
                  const nE = model.nodes.find((n) => n.id === m.endNodeId);
                  const memL = nS && nE ? Math.hypot(nE.x - nS.x, nE.y - nS.y) : 0;
                  const memEI = model.baseEI * m.iRel;
                  const fixityPct = (kVal: number): string => {
                    if (memL <= 1e-6 || m.isRigid) return '—';
                    const p = 1 / (1 + (3 * memEI) / (Math.max(1e-6, kVal) * memL));
                    return `${(p * 100).toFixed(0)}%`;
                  };
                  return (
                    <div className="space-y-1">
                      <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <label className="flex items-center gap-1">
                          <span className="shrink-0 font-mono text-[10px]">{m.startNodeId}端</span>
                          <select
                            value={relS}
                            onChange={(e) => {
                              const rel = e.target.value as MemberEndRelease;
                              updateMember(idx, {
                                releaseStart: rel,
                                hingeStart: rel === 'hinge' || rel === 'roller',
                                ...(rel === 'semi_rigid' && !m.semiRigidKthetaStart
                                  ? { semiRigidKthetaStart: DEFAULT_SEMI_RIGID_KTHETA }
                                  : {}),
                              });
                            }}
                            aria-label={`桿件 ${m.id} ${m.startNodeId} 端內節點釋放`}
                            className="w-full rounded border border-slate-300 bg-white px-1 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                          >
                            {INTERNAL_JOINT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.shortLabel}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex items-center gap-1">
                          <span className="shrink-0 font-mono text-[10px]">{m.endNodeId}端</span>
                          <select
                            value={relE}
                            onChange={(e) => {
                              const rel = e.target.value as MemberEndRelease;
                              updateMember(idx, {
                                releaseEnd: rel,
                                hingeEnd: rel === 'hinge' || rel === 'roller',
                                ...(rel === 'semi_rigid' && !m.semiRigidKthetaEnd
                                  ? { semiRigidKthetaEnd: DEFAULT_SEMI_RIGID_KTHETA }
                                  : {}),
                              });
                            }}
                            aria-label={`桿件 ${m.id} ${m.endNodeId} 端內節點釋放`}
                            className="w-full rounded border border-slate-300 bg-white px-1 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                          >
                            {INTERNAL_JOINT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.shortLabel}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      {hasSemi && (
                        <div className="grid grid-cols-2 gap-1.5 rounded border border-amber-300/80 bg-amber-50/75 px-1.5 py-1 dark:border-amber-700/70 dark:bg-amber-950/30">
                          {relS === 'semi_rigid' ? (
                            <label className="flex flex-col gap-0.5">
                              <span className="flex items-center justify-between text-[9px] font-semibold text-amber-900 dark:text-amber-200">
                                <span>{m.startNodeId}端 kθ</span>
                                <span className="font-mono text-amber-700 dark:text-amber-300">
                                  p={fixityPct(getEffectiveSemiRigidKtheta(m.semiRigidKthetaStart))}
                                </span>
                              </span>
                              <NumericInput
                                min={1}
                                step={500}
                                value={getEffectiveSemiRigidKtheta(m.semiRigidKthetaStart)}
                                fallbackValue={DEFAULT_SEMI_RIGID_KTHETA}
                                onCommit={(v) =>
                                  updateMember(idx, {
                                    semiRigidKthetaStart: Math.max(
                                      1,
                                      v ?? DEFAULT_SEMI_RIGID_KTHETA
                                    ),
                                  })
                                }
                                ariaLabel={`桿件 ${m.id} ${m.startNodeId} 端半剛接 kθ`}
                                className="w-full rounded border border-amber-300 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-amber-700 dark:bg-slate-950"
                              />
                            </label>
                          ) : (
                            <div />
                          )}
                          {relE === 'semi_rigid' ? (
                            <label className="flex flex-col gap-0.5">
                              <span className="flex items-center justify-between text-[9px] font-semibold text-amber-900 dark:text-amber-200">
                                <span>{m.endNodeId}端 kθ</span>
                                <span className="font-mono text-amber-700 dark:text-amber-300">
                                  p={fixityPct(getEffectiveSemiRigidKtheta(m.semiRigidKthetaEnd))}
                                </span>
                              </span>
                              <NumericInput
                                min={1}
                                step={500}
                                value={getEffectiveSemiRigidKtheta(m.semiRigidKthetaEnd)}
                                fallbackValue={DEFAULT_SEMI_RIGID_KTHETA}
                                onCommit={(v) =>
                                  updateMember(idx, {
                                    semiRigidKthetaEnd: Math.max(
                                      1,
                                      v ?? DEFAULT_SEMI_RIGID_KTHETA
                                    ),
                                  })
                                }
                                ariaLabel={`桿件 ${m.id} ${m.endNodeId} 端半剛接 kθ`}
                                className="w-full rounded border border-amber-300 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-amber-700 dark:bg-slate-950"
                              />
                            </label>
                          ) : (
                            <div />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
              );
            })}
            <div className="flex items-center justify-between pt-1 text-[10px] text-slate-400">
              <span>「剛性」EI=∞；「軸力」二力桿；「只受拉」受壓自動鬆弛 N=0</span>
              <button
                type="button"
                onClick={addMember}
                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
              >
                <Plus className="h-3 w-3" />
                <span>新增桿件</span>
              </button>
            </div>
          </div>
        )}

        {/* Loads Tab */}
        {editorTab === 'loads' && (
          <div className="mt-3 space-y-4">
            {/* Symbolic load hint & preview values panel */}
            <div className="rounded-lg border border-violet-200/80 bg-violet-50/50 p-2.5 text-[11px] dark:border-violet-800/60 dark:bg-violet-950/25">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-violet-900 dark:text-violet-200">
                  代數載重模式（P, w）
                </span>
                {symCtx.hasSymbols && (
                  <button
                    type="button"
                    onClick={() => {
                      const resetVals: Record<string, number> = {};
                      for (const s of symCtx.symbols) resetVals[s] = 1;
                      onChange((prev) => ({ ...prev, symbolicValues: resetVals }));
                    }}
                    className="rounded border border-violet-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-violet-700 hover:bg-violet-100 dark:border-violet-700 dark:bg-slate-900 dark:text-violet-300"
                  >
                    預覽值全設為 1
                  </button>
                )}
              </div>
              <p className="mt-0.5 text-[10px] leading-relaxed text-violet-700/90 dark:text-violet-300/85">
                載重欄位支援數字或代數輸入（如 <code className="font-mono font-bold">P</code>、
                <code className="font-mono font-bold">2P</code>、
                <code className="font-mono font-bold">-w</code>、
                <code className="font-mono font-bold">0.5P+w</code>），系統自動輸出精確分數解析解。
              </p>
              {symCtx.hasSymbols && (
                <div className="mt-2 space-y-1.5 border-t border-violet-200/80 pt-2 dark:border-violet-800/50">
                  <div className="text-[10px] font-semibold text-violet-800 dark:text-violet-300">
                    圖示預覽數值（僅供內力圖比例繪製，不影響代數解析解）：
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {symCtx.symbols.map((sym) => (
                      <label
                        key={sym}
                        className="flex items-center gap-1.5 rounded border border-violet-200 bg-white px-2 py-1 dark:border-violet-800/70 dark:bg-slate-900"
                      >
                        <span className="font-mono text-xs font-bold text-violet-800 dark:text-violet-300">
                          {sym} =
                        </span>
                        <NumericInput
                          step={1}
                          value={symCtx.previewValues[sym] ?? 1}
                          fallbackValue={1}
                          onCommit={(val) => {
                            onChange((prev) => ({
                              ...prev,
                              symbolicValues: {
                                ...symCtx.previewValues,
                                ...(prev.symbolicValues ?? {}),
                                [sym]: val !== undefined && Number.isFinite(val) ? val : 1,
                              },
                            }));
                          }}
                          ariaLabel={`代數 ${sym} 預覽數值`}
                          className="min-w-0 w-full bg-transparent font-mono text-xs text-slate-900 focus:outline-none dark:text-slate-100"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Nodal Loads */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  節點外力（Fx→, Fy↑, Mz↻）
                </span>
                <button
                  type="button"
                  onClick={addNodalLoad}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                >
                  <Plus className="h-3 w-3" />
                  <span>新增節點力</span>
                </button>
              </div>
              {model.nodalLoads.length === 0 ? (
                <p className="text-[11px] text-slate-400">尚無節點外力</p>
              ) : (
                model.nodalLoads.map((nl, idx) => (
                  <div
                    key={nl.id}
                    className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/60 p-2 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          作用節點
                        </span>
                        <select
                          value={nl.nodeId}
                          onChange={(e) => updateNodalLoad(idx, { nodeId: e.target.value })}
                          className="min-w-0 rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs font-bold dark:border-slate-700 dark:bg-slate-950"
                        >
                          {model.nodes.map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.id}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteNodalLoad(nl.id)}
                        aria-label="刪除節點載重"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="min-w-0 space-y-0.5">
                        <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          Fx ({fUnit}, →)
                        </span>
                        <SymbolicLoadInput
                          numValue={nl.fx}
                          exprValue={nl.fxExpr}
                          previewValues={symCtx.previewValues}
                          onCommit={(numVal, exprVal) =>
                            updateNodalLoad(idx, { fx: numVal, fxExpr: exprVal })
                          }
                          title={`水平力 Fx (${fUnit}，向右為正)`}
                          placeholder="0 或 P"
                        />
                      </label>
                      <label className="min-w-0 space-y-0.5">
                        <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          Fy ({fUnit}, ↑)
                        </span>
                        <SymbolicLoadInput
                          numValue={nl.fy}
                          exprValue={nl.fyExpr}
                          previewValues={symCtx.previewValues}
                          onCommit={(numVal, exprVal) =>
                            updateNodalLoad(idx, { fy: numVal, fyExpr: exprVal })
                          }
                          title={`垂直力 Fy (${fUnit}，向上為正)`}
                          placeholder="0 或 -P"
                        />
                      </label>
                      <label className="min-w-0 space-y-0.5">
                        <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          Mz ({mUnit}, ↻+)
                        </span>
                        <SymbolicLoadInput
                          numValue={nl.mz}
                          exprValue={nl.mzExpr}
                          previewValues={symCtx.previewValues}
                          onCommit={(numVal, exprVal) =>
                            updateNodalLoad(idx, { mz: numVal, mzExpr: exprVal })
                          }
                          title={`節點彎矩 Mz (${mUnit}，順時鐘為正)`}
                          placeholder="0 或 M"
                        />
                      </label>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Member Loads */}
            <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  桿件載重（均佈／集中／線性／彎矩）
                </span>
                <button
                  type="button"
                  onClick={addMemberLoad}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                >
                  <Plus className="h-3 w-3" />
                  <span>新增桿件載重</span>
                </button>
              </div>
              {model.memberLoads.length === 0 ? (
                <p className="text-[11px] text-slate-400">尚無桿件載重</p>
              ) : (
                model.memberLoads.map((ml, idx) => {
                  const memLen = getMemberLength(ml.memberId);
                  const memLenRounded = Number(memLen.toFixed(3));
                  const udlA = ml.a !== undefined && Number.isFinite(ml.a) ? ml.a : 0;
                  const udlB =
                    ml.b !== undefined && Number.isFinite(ml.b) ? ml.b : memLenRounded;
                  const isPartialUdl =
                    (ml.type === 'udl' || ml.type === 'linear' || ml.type === 'uniform_moment') &&
                    memLen > 1e-6 &&
                    (udlA > 1e-6 || udlB < memLen - 1e-6);

                  return (
                  <div
                    key={ml.id}
                    className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/60 p-2 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                  >
                    <div className="grid grid-cols-[64px_1fr_24px] items-center gap-1.5">
                      <select
                        value={ml.memberId}
                        onChange={(e) => {
                          const nextMemId = e.target.value;
                          const nextLen = getMemberLength(nextMemId);
                          if (ml.type === 'udl') {
                            const clampedA =
                              ml.a !== undefined ? Math.min(ml.a, Number(nextLen.toFixed(3))) : 0;
                            const nextB =
                              ml.b !== undefined && ml.b > nextLen
                                ? undefined
                                : ml.b;
                            updateMemberLoad(idx, {
                              memberId: nextMemId,
                              a: clampedA,
                              b: nextB,
                            });
                          } else {
                            updateMemberLoad(idx, { memberId: nextMemId });
                          }
                        }}
                        className="min-w-0 w-full rounded border border-slate-300 bg-white px-1 py-1 font-mono text-xs font-bold dark:border-slate-700 dark:bg-slate-950"
                      >
                        {model.members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id}
                          </option>
                        ))}
                      </select>
                      <select
                        value={ml.type}
                        onChange={(e) => {
                          const nextType = e.target.value as MemberLoadType;
                          const nextDir: LoadDirection =
                            nextType === 'point' && ml.direction === 'global_y_proj'
                              ? 'global_y'
                              : nextType === 'point' && ml.direction === 'global_x_proj'
                                ? 'global_x'
                                : ml.direction;
                          if (nextType === 'udl') {
                            updateMemberLoad(idx, {
                              type: nextType,
                              direction: nextDir,
                              a: 0,
                              b: undefined,
                            });
                          } else if (nextType === 'point' || nextType === 'moment') {
                            const nextA =
                              ml.type === 'udl' || ml.a === undefined || ml.a <= 0
                                ? Number((memLen > 0 ? memLen / 2 : 2).toFixed(2))
                                : ml.a;
                            updateMemberLoad(idx, {
                              type: nextType,
                              direction: nextDir,
                              a: nextA,
                              b: undefined,
                            });
                          } else {
                            updateMemberLoad(idx, {
                              type: nextType,
                              direction: nextDir,
                              b: undefined,
                            });
                          }
                        }}
                        className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        {LOAD_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => deleteMemberLoad(ml.id)}
                        aria-label="刪除桿件載重"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {ml.type !== 'moment' && ml.type !== 'uniform_moment' && (
                        <select
                          value={ml.direction}
                          onChange={(e) =>
                            updateMemberLoad(idx, { direction: e.target.value as LoadDirection })
                          }
                          className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                        >
                          {LOAD_DIR_OPTIONS.filter(
                            (opt) =>
                              ml.type !== 'point' ||
                              (opt.value !== 'global_y_proj' && opt.value !== 'global_x_proj')
                          ).map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      )}
                      {ml.type === 'uniform_moment' ? (
                        <label className="col-span-2 flex items-center gap-1.5 min-w-0">
                          <span className="shrink-0 text-[11px] text-slate-500 dark:text-slate-400">
                            m ({mUnit}/m, ↻+)
                          </span>
                          <SymbolicLoadInput
                            numValue={ml.w}
                            exprValue={ml.wExpr}
                            previewValues={symCtx.previewValues}
                            onCommit={(numVal, exprVal) =>
                              updateMemberLoad(idx, { w: numVal, wExpr: exprVal })
                            }
                            title={`均佈彎矩 m (${mUnit}/m，順時鐘為正)`}
                            placeholder="均佈彎矩或 m"
                          />
                        </label>
                      ) : (
                        <SymbolicLoadInput
                          numValue={ml.w}
                          exprValue={ml.wExpr}
                          previewValues={symCtx.previewValues}
                          onCommit={(numVal, exprVal) =>
                            updateMemberLoad(idx, { w: numVal, wExpr: exprVal })
                          }
                          title={
                            ml.type === 'udl'
                              ? `均佈載重 w (${fUnit}/m)`
                              : ml.type === 'point'
                                ? `集中力 P (${fUnit})`
                                : ml.type === 'moment'
                                  ? `集中彎矩 M (${mUnit}，順時鐘為正)`
                                  : `起點強度 w1 (${fUnit}/m)`
                          }
                          placeholder={
                            ml.type === 'udl'
                              ? '數值或 w'
                              : ml.type === 'point'
                                ? '數值或 P'
                                : ml.type === 'moment'
                                  ? `M (${mUnit}, ↻+)`
                                  : '起點 w1'
                          }
                        />
                      )}
                      {(ml.type === 'point' || ml.type === 'moment') && (
                        <NumericInput
                          step={0.5}
                          min={0}
                          max={memLenRounded > 0 ? memLenRounded : undefined}
                          value={ml.a ?? 2}
                          fallbackValue={0}
                          onCommit={(v) => updateMemberLoad(idx, { a: v ?? 0 })}
                          title="距桿件起點距離 a (m)"
                          placeholder="距離 a (m)"
                          ariaLabel="距桿件起點距離 a"
                          className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                      )}
                      {(ml.type === 'udl' || ml.type === 'linear' || ml.type === 'uniform_moment') && (
                        <div className="col-span-2 space-y-1">
                          <div className="grid grid-cols-2 gap-1.5">
                            <label className="flex items-center gap-1 min-w-0">
                              <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                                起點 a(m)
                              </span>
                              <NumericInput
                                step={0.5}
                                min={0}
                                max={memLenRounded > 0 ? memLenRounded : undefined}
                                value={udlA}
                                fallbackValue={0}
                                onCommit={(v) => {
                                  const raw = v ?? 0;
                                  const clamped = Math.max(
                                    0,
                                    memLenRounded > 0 ? Math.min(raw, memLenRounded) : raw
                                  );
                                  const nextB =
                                    ml.b !== undefined && ml.b < clamped ? clamped : ml.b;
                                  updateMemberLoad(idx, { a: clamped, b: nextB });
                                }}
                                title={`均佈載重起點距離 a（距桿件起點，0 ~ ${memLenRounded} m）`}
                                placeholder="0"
                                ariaLabel="均佈載重起點距離 a"
                                className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                              />
                            </label>
                            <label className="flex items-center gap-1 min-w-0">
                              <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                                終點 b(m)
                              </span>
                              <NumericInput
                                step={0.5}
                                min={udlA}
                                max={memLenRounded > 0 ? memLenRounded : undefined}
                                value={udlB}
                                allowEmpty
                                fallbackValue={memLenRounded}
                                onCommit={(v) => {
                                  if (v === undefined) {
                                    updateMemberLoad(idx, { b: undefined });
                                    return;
                                  }
                                  const clamped = Math.max(
                                    udlA,
                                    memLenRounded > 0 ? Math.min(v, memLenRounded) : v
                                  );
                                  updateMemberLoad(idx, {
                                    b:
                                      memLenRounded > 0 &&
                                      Math.abs(clamped - memLenRounded) < 1e-6
                                        ? undefined
                                        : clamped,
                                  });
                                }}
                                title={`均佈載重終點距離 b（距桿件起點，留空自動恢復全跨 L = ${memLenRounded} m）`}
                                placeholder={`${memLenRounded}`}
                                ariaLabel="均佈載重終點距離 b"
                                className="min-w-0 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                              />
                            </label>
                          </div>
                          {isPartialUdl && (
                            <div className="flex items-center justify-between text-[10px] text-blue-700 dark:text-sky-400">
                              <span>
                                部分均佈區間：{udlA} ~ {udlB} m（桿長 L = {memLenRounded} m）
                              </span>
                              <button
                                type="button"
                                onClick={() => updateMemberLoad(idx, { a: 0, b: undefined })}
                                className="font-semibold underline hover:text-blue-900 dark:hover:text-sky-200"
                              >
                                重設全跨
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                      {ml.type === 'linear' && (
                        <SymbolicLoadInput
                          numValue={ml.w2 ?? 0}
                          exprValue={ml.w2Expr}
                          previewValues={symCtx.previewValues}
                          onCommit={(numVal, exprVal) =>
                            updateMemberLoad(idx, { w2: numVal, w2Expr: exprVal })
                          }
                          title={`終點強度 w2 (${fUnit}/m)`}
                          placeholder="終點 w2 或 w"
                        />
                      )}
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
