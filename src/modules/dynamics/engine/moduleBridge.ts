import type { FrameModel } from '../../frame/types/frame';
import type { PeriodSource, SpectrumInput } from '../../seismic/types/spectrum';
import { G_ACCEL, MAX_DYNAMICS_STORIES } from './dynamicsSolver';
import type {
  DynamicT1PeriodBasis,
  ShearBuildingModel,
  StoryDynamicsInput,
} from '../types/dynamics';

/**
 * 串聯 01 號模組（台灣耐震設計反應譜）：
 * 將 01 號模組之震區、地盤、用途係數 I、結構系統 R、阻尼比與（選用）樓層層高／重量直接同步至 05 號模組。
 */
export function syncSpectrumFromModule01(
  currentModel: ShearBuildingModel,
  seismicInput: SpectrumInput,
  sourceName: string,
  syncStoriesFrom01: boolean
): ShearBuildingModel {
  let nextStories = currentModel.stories;

  if (syncStoriesFrom01) {
    const targetHeightM = Math.max(1, Math.min(1000, seismicInput.buildingHeight || 30));
    const targetWeightTf = Math.max(0.1, seismicInput.weight || 1000);
    const targetWeightKN = targetWeightTf * G_ACCEL;
    const customList = Array.isArray(seismicInput.customStories)
      ? seismicInput.customStories.filter(
          (s) => Number.isFinite(s.storyHeight) && s.storyHeight > 0 && Number.isFinite(s.weight) && s.weight > 0
        )
      : [];

    const storyPairs: Array<{ heightM: number; weightKN: number }> = [];

    if (customList.length > 0) {
      const targetCount = Math.min(MAX_DYNAMICS_STORIES, customList.length);
      for (let i = 0; i < targetCount; i++) {
        const s = customList[i];
        storyPairs.push({ heightM: s.storyHeight, weightKN: s.weight * G_ACCEL });
      }
      // 確保總高與總重與 01 號模組輸入完全一致（消除殘差）
      const sumH = storyPairs.reduce((acc, p) => acc + p.heightM, 0);
      const sumW = storyPairs.reduce((acc, p) => acc + p.weightKN, 0);
      if (sumH > 1e-9 && Math.abs(sumH - targetHeightM) > 1e-6) {
        const scaleH = targetHeightM / sumH;
        for (const p of storyPairs) p.heightM *= scaleH;
      }
      if (sumW > 1e-9 && Math.abs(sumW - targetWeightKN) > 1e-6) {
        const scaleW = targetWeightKN / sumW;
        for (const p of storyPairs) p.weightKN *= scaleW;
      }
    } else {
      const rawCount = Math.max(
        1,
        Math.min(MAX_DYNAMICS_STORIES, Math.round(seismicInput.storyCount || 3))
      );
      const eachH = targetHeightM / rawCount;
      const eachWKN = targetWeightKN / rawCount;
      for (let i = 0; i < rawCount; i++) {
        storyPairs.push({ heightM: eachH, weightKN: eachWKN });
      }
    }

    const rawCount = storyPairs.length;
    const preserveExistingStiffness = currentModel.stories.length === rawCount;
    const builtStories: StoryDynamicsInput[] = storyPairs.map((pair, i) => {
      const existing = preserveExistingStiffness ? currentModel.stories[i] : undefined;
      const ratio = 1 - (i / Math.max(1, rawCount)) * 0.4;
      const defaultK = Math.round(Math.max(30000, pair.weightKN * 110 * ratio));

      return {
        id: `S${i + 1}`,
        label: i === rawCount - 1 ? `${i + 1}F (RF)` : `${i + 1}F`,
        heightM: pair.heightM,
        weightKN: pair.weightKN,
        stiffnessKNm: existing ? existing.stiffnessKNm : defaultK,
        columnCount: existing?.columnCount ?? 4,
        columnE_MPa: existing?.columnE_MPa ?? 24700,
        columnI_cm4: existing?.columnI_cm4 ?? 675000,
        endCondition: existing?.endCondition ?? 'fixed-fixed',
      };
    });
    nextStories = builtStories;
  }

  const trimmedSource = sourceName.trim();
  const locText = `${seismicInput.city}${seismicInput.district}`.trim();
  const syncedTitle =
    trimmedSource && trimmedSource !== '01 號模組目前設定'
      ? trimmedSource
      : locText
        ? `${nextStories.length}F ${locText} 剪力屋架動力分析`
        : `${nextStories.length}F 剪力屋架動力分析`;

  const parsedSeismicCustomT = (seismicInput.customPeriod ?? '').trim()
    ? Number(seismicInput.customPeriod)
    : NaN;
  const effectiveMod01PeriodSource: PeriodSource =
    seismicInput.periodSource ??
    (Number.isFinite(parsedSeismicCustomT) && parsedSeismicCustomT > 0 ? 'dynamic' : 'empirical');
  const syncedDynamicT1Basis: DynamicT1PeriodBasis =
    effectiveMod01PeriodSource === 'max_14' ? 'max_14' : 'empirical';

  return {
    ...currentModel,
    title: syncedTitle,
    // 01 號模組採用 tf 單位，同步時自動切換為 tf-m 讓靜力基底剪力可直接對照
    unitSystem: 'tf-m',
    stories: nextStories,
    spectrumConfig: {
      ...currentModel.spectrumConfig,
      city: seismicInput.city,
      district: seismicInput.district,
      village: seismicInput.village,
      soilType: seismicInput.soilType,
      customSsD: seismicInput.customSsD,
      customS1D: seismicInput.customS1D,
      customSsM: seismicInput.customSsM,
      customS1M: seismicInput.customS1M,
      nearFaultEnabled: seismicInput.nearFaultEnabled,
      faultSelections: seismicInput.faultSelections.map((f) => ({ ...f })),
      buildingClass: seismicInput.buildingClass,
      structuralSystemId: seismicInput.structuralSystemId,
      customR: seismicInput.customR,
      alphaY: seismicInput.alphaY,
      dampingPct: seismicInput.dampingRatio || 5,
      periodMethod: seismicInput.periodMethod,
      mod01PeriodSource: effectiveMod01PeriodSource,
      dynamicT1Basis: syncedDynamicT1Basis,
      customPeriod:
        effectiveMod01PeriodSource === 'dynamic' ? (seismicInput.customPeriod ?? '') : '',
      staticPeriodMode: 'module01',
      includeModesCount: Math.min(
        nextStories.length,
        Math.max(currentModel.spectrumConfig.includeModesCount, Math.min(nextStories.length, 6))
      ),
    },
    sourceLink: {
      fromModule: '01',
      sourceName,
    },
  };
}

/**
 * 串聯 03 號模組（平面結構學剛架）：
 * 解析 03 號模組平面剛架的節點高程分層、各層柱桿件 EI 與支承邊界（固定端 12EI/h³ 或鉸支承 3EI/h³），
 * 自動凝聚成等值多層剪力屋架的質量矩陣 [M] 與勁度矩陣 [K] 模型。
 */
export function extractShearBuildingFromModule03(
  currentModel: ShearBuildingModel,
  frameModel: FrameModel,
  sourceName: string
): { model: ShearBuildingModel | null; message: string } {
  if (!frameModel.nodes.length || !frameModel.members.length) {
    return { model: null, message: '03 號模組目前沒有可用的節點與桿件資料。' };
  }

  const nodeMap = new Map(frameModel.nodes.map((n) => [n.id, n]));
  const forceToKN = frameModel.unitSystem === 'tf-m' ? G_ACCEL : 1;
  const baseEI_KNm2 = Math.max(100, frameModel.baseEI || 30000) * forceToKN;

  // Group distinct elevations y (quantize to 0.05m)
  const minY = Math.min(...frameModel.nodes.map((n) => n.y));
  const elevSet = new Set<number>();
  for (const n of frameModel.nodes) {
    const relY = Math.round((n.y - minY) * 20) / 20;
    if (relY > 0.15) elevSet.add(relY);
  }
  const elevations = Array.from(elevSet).sort((a, b) => a - b);

  if (elevations.length === 0) {
    return {
      model: null,
      message: '此 03 號模組題目為單層水平梁（無垂直柱高程分層），請選擇具柱桿件之剛架題目。',
    };
  }

  const storyCount = Math.min(MAX_DYNAMICS_STORIES, elevations.length);
  const stories: StoryDynamicsInput[] = [];
  let prevY = 0;

  for (let sIdx = 0; sIdx < storyCount; sIdx++) {
    const topY = elevations[sIdx];
    const h = Math.max(0.5, Number((topY - prevY).toFixed(2)));
    let storyK = 0;
    let colCount = 0;

    // Sum lateral stiffness of columns spanning (prevY -> topY)
    for (const mem of frameModel.members) {
      if (mem.isAxial) continue;
      const nA = nodeMap.get(mem.startNodeId);
      const nB = nodeMap.get(mem.endNodeId);
      if (!nA || !nB) continue;

      const yA = Math.round((nA.y - minY) * 20) / 20;
      const yB = Math.round((nB.y - minY) * 20) / 20;
      const lowY = Math.min(yA, yB);
      const highY = Math.max(yA, yB);
      const dx = Math.abs(nA.x - nB.x);
      const dy = Math.abs(nA.y - nB.y);

      // Column member spanning this story interval
      if (dy > 0.2 && dx <= dy * 0.4 && lowY <= prevY + 0.15 && highY >= topY - 0.15) {
        const lowerNode = yA <= yB ? nA : nB;
        const upperNode = yA <= yB ? nB : nA;
        const lowPinned =
          lowerNode.support === 'pin' ||
          lowerNode.support === 'roller_x' ||
          (yA <= yB ? mem.releaseStart === 'hinge' || mem.hingeStart : mem.releaseEnd === 'hinge' || mem.hingeEnd);
        const upPinned =
          upperNode.support === 'pin' ||
          (yA <= yB ? mem.releaseEnd === 'hinge' || mem.hingeEnd : mem.releaseStart === 'hinge' || mem.hingeStart);

        const colEI = baseEI_KNm2 * Math.max(0.05, mem.iRel || 1);
        const colH = Math.max(0.5, dy);
        // Fixed-fixed shear frame column: 12EI/h^3; one end pinned: 3EI/h^3
        const coeff = lowPinned && upPinned ? 0 : lowPinned || upPinned ? 3 : 12;
        if (coeff > 0) {
          storyK += (coeff * colEI) / Math.pow(colH, 3);
          colCount++;
        }
      }
    }

    // Estimate floor seismic weight from downward beam loads & nodal loads at elevation topY
    let storyWeightKN = 0;
    for (const nl of frameModel.nodalLoads) {
      const node = nodeMap.get(nl.nodeId);
      if (!node) continue;
      const relY = Math.round((node.y - minY) * 20) / 20;
      if (Math.abs(relY - topY) <= 0.15 && nl.fy < 0) {
        storyWeightKN += Math.abs(nl.fy) * forceToKN;
      }
    }
    for (const ml of frameModel.memberLoads) {
      const mem = frameModel.members.find((m) => m.id === ml.memberId);
      if (!mem) continue;
      const nA = nodeMap.get(mem.startNodeId);
      const nB = nodeMap.get(mem.endNodeId);
      if (!nA || !nB) continue;
      const yA = Math.round((nA.y - minY) * 20) / 20;
      const yB = Math.round((nB.y - minY) * 20) / 20;
      const isBeamAtFloor = Math.abs(yA - topY) <= 0.15 && Math.abs(yB - topY) <= 0.15;
      if (!isBeamAtFloor) continue;

      const L = Math.hypot(nB.x - nA.x, nB.y - nA.y);
      const isGravity = ml.direction === 'global_y' || ml.direction === 'global_y_proj' || ml.direction === 'local_perp';
      if (!isGravity) continue;
      const spanLen =
        ml.type === 'udl' || ml.type === 'linear'
          ? Math.max(0, (ml.b ?? L) - (ml.a ?? 0))
          : L;
      if (ml.type === 'udl') {
        storyWeightKN += Math.abs(ml.w) * spanLen * forceToKN;
      } else if (ml.type === 'point') {
        storyWeightKN += Math.abs(ml.w) * forceToKN;
      } else if (ml.type === 'linear') {
        const w2 = ml.w2 ?? 0;
        storyWeightKN += ((Math.abs(ml.w) + Math.abs(w2)) / 2) * spanLen * forceToKN;
      }
    }

    if (storyK <= 1e-3) {
      storyK = (2 * 12 * baseEI_KNm2) / Math.pow(h, 3);
      colCount = 2;
    }
    if (storyWeightKN < 20) {
      // Fallback weight proportional to stiffness so realistic natural period ~ 0.1*N s
      storyWeightKN = Number(Math.max(250, Math.min(2500, storyK / 110)).toFixed(1));
    }

    stories.push({
      id: `S${sIdx + 1}`,
      label: sIdx === storyCount - 1 ? `${sIdx + 1}F (RF)` : `${sIdx + 1}F`,
      heightM: h,
      weightKN: Number(storyWeightKN.toFixed(1)),
      stiffnessKNm: Number(storyK.toFixed(1)),
      columnCount: Math.max(1, colCount),
      columnE_MPa: 24700,
      columnI_cm4: 675000,
      endCondition: 'fixed-fixed',
    });

    prevY = topY;
  }

  return {
    model: {
      ...currentModel,
      title: `${sourceName}（由 03 模組匯入）`,
      description: `自動由 03 號模組「${sourceName}」萃取 ${storyCount} 層剪力剛度 k_i 與樓層重量 W_i。`,
      unitSystem: frameModel.unitSystem,
      stiffnessInputMode: 'direct',
      stories,
      spectrumConfig: {
        ...currentModel.spectrumConfig,
        staticPeriodMode: 'dynamic_t1',
        includeModesCount: storyCount,
      },
      sourceLink: {
        fromModule: '03',
        sourceName,
      },
    },
    message: `已由 03 號模組「${sourceName}」自動萃取 ${storyCount} 層剪力屋架勁度與質量矩陣！`,
  };
}
