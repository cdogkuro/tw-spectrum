import { FrameDef, NodeDef, StoryDef, StructuralModel } from '../types/structural';

const BASE_ONLY_STORY_RE = /^(base|gl|g\.?l\.?|ground|ftg|footing|foundation|mat|0f?)$/i;
const ROOF_STORY_RE = /^(rf|roof|r\d*f?|prf|ph\d*)$/i;
const SECOND_FLOOR_RE = /^2f?$/i;
const FIRST_FLOOR_RE = /^1f?$/i;

export function inferNearestStoryForZ(z: number, stories: StoryDef[]): string {
  if (stories.length === 0) return '1F';
  let best = stories[0];
  let bestDist = Math.abs(z - best.elevation);
  for (const st of stories) {
    const d = Math.abs(z - st.elevation);
    if (d < bestDist) {
      bestDist = d;
      best = st;
    }
  }
  return best.name;
}

/**
 * Detect whether a model's story list uses Taiwan floor-level elevation naming
 * (where each story elevation marks the floor slab you stand on, e.g. Midas Gen FloorTable
 * `1F=0.0m, 2F=4.2m, 3F=7.8m, 4F=11.4m, Roof=15.0m`, or Taiwan ETABS `2F=4.2m..RF=15.0m`)
 * as opposed to story-top naming (standard ETABS `1F=4.2m..4F=15.0m` with columns starting at 0.0m).
 *
 * Pass `minColumnBotZ` when available so ETABS models (whose `stories` omit BASE and start at
 * `1F = 4.2m` while 1F columns start at `0.0m`) are never misclassified as floor-level naming.
 */
export function usesFloorLevelStoryNaming(
  stories: StoryDef[],
  minColumnBotZ?: number
): boolean {
  if (stories.length < 2) return false;
  const sorted = [...stories].sort((a, b) => a.elevation - b.elevation);
  const lowest = sorted[0];
  const second = sorted[1];
  const highest = sorted[sorted.length - 1];

  const hasColumnsBelowLowestStory =
    minColumnBotZ !== undefined && minColumnBotZ < lowest.elevation - 0.5;

  if (hasColumnsBelowLowestStory) {
    // ETABS models omit BASE from `stories`:
    // - If `stories[0]` is `2F` (Taiwan ETABS: 2F/3F/4F/RF above 0.0m), columns below 2F are 1F -> floor-level naming.
    // - If `stories[0]` is `1F` (Standard ETABS: 1F/2F/3F/4F above 0.0m), columns below 1F are already 1F -> story-top naming.
    return SECOND_FLOOR_RE.test(lowest.name.trim());
  }

  // Case 1: Lowest level is already a real architectural floor (e.g. 1F, B1F, B2F) -> floor-level naming
  if (!BASE_ONLY_STORY_RE.test(lowest.name.trim())) {
    return true;
  }

  // Case 2: Lowest is BASE (0.0m) and the level right above it is 2F -> Taiwan ETABS floor-level naming
  if (SECOND_FLOOR_RE.test(second.name.trim())) {
    return true;
  }

  // Case 3: Lowest is foundation below grade (e.g. FTG=-2.0m), next is 1F near 0.0m, and top is Roof/RF
  if (
    lowest.elevation < -0.1 &&
    FIRST_FLOOR_RE.test(second.name.trim()) &&
    Math.abs(second.elevation) <= 0.5 &&
    ROOF_STORY_RE.test(highest.name.trim())
  ) {
    return true;
  }

  return false;
}

/**
 * Resolve the architectural/structural story name of a vertical column (or brace) spanning [botZ, topZ]:
 * - Under Taiwan floor-level naming (1F=0.0m, 2F=4.2m, ..., Roof=15.0m):
 *   a column standing from 1F (0.0m) to 2F (4.2m) is the **1F column**,
 *   and a column standing from 4F (11.4m) to Roof (15.0m) is the **4F column**.
 *   If `botZ` is below `2F` (e.g. BASE=0.0m below 2F=4.2m), it resolves cleanly to **1F**.
 * - Under standard ETABS story-top naming (BASE=0.0m, 1F=4.2m, ..., 4F=15.0m):
 *   a column from BASE (0.0m) to 1F (4.2m) stays **1F** (`topZ`).
 */
export function inferColumnStoryName(
  botZ: number,
  topZ: number,
  stories: StoryDef[],
  minColumnBotZ?: number
): string {
  if (stories.length === 0) return '1F';
  const sorted = [...stories].sort((a, b) => a.elevation - b.elevation);
  if (!usesFloorLevelStoryNaming(sorted, minColumnBotZ)) {
    return inferNearestStoryForZ(topZ, sorted);
  }

  // If botZ is strictly below the lowest story (e.g. Taiwan ETABS 2F..RF without BASE),
  // map the bottom tier below 2F to 1F.
  if (botZ < sorted[0].elevation - 0.5) {
    const topStory = inferNearestStoryForZ(topZ, sorted);
    return SECOND_FLOOR_RE.test(topStory.trim()) ? '1F' : topStory;
  }

  const botStory = inferNearestStoryForZ(botZ, sorted);
  if (BASE_ONLY_STORY_RE.test(botStory.trim())) {
    const topStory = inferNearestStoryForZ(topZ, sorted);
    if (SECOND_FLOOR_RE.test(topStory.trim())) {
      return '1F';
    }
    return topStory;
  }
  return botStory;
}

/**
 * Idempotently normalize column & brace story assignments on a loaded/saved StructuralModel
 * so both freshly imported models and previously saved Midas/Taiwan-ETABS projects adopt
 * consistent Taiwan floor-level column story names (1F column sits between 1F and 2F).
 */
export function normalizeModelColumnStories(model: StructuralModel): StructuralModel {
  if (!model.stories || model.stories.length < 2) {
    return model;
  }
  const nodeMap = new Map<string, NodeDef>(model.nodes.map((n) => [n.id, n]));
  let minColumnBotZ = Infinity;
  for (const fr of model.frames) {
    if (fr.type !== 'column') continue;
    const nI = nodeMap.get(fr.nodeI);
    const nJ = nodeMap.get(fr.nodeJ);
    if (!nI || !nJ) continue;
    const bZ = Math.min(nI.z, nJ.z);
    if (bZ < minColumnBotZ) minColumnBotZ = bZ;
  }
  const resolvedMinBotZ = Number.isFinite(minColumnBotZ) ? minColumnBotZ : undefined;
  if (!usesFloorLevelStoryNaming(model.stories, resolvedMinBotZ)) {
    return model;
  }

  let changed = false;
  const nextFrames: FrameDef[] = model.frames.map((fr) => {
    if (fr.type !== 'column' && fr.type !== 'brace') return fr;
    const nI = nodeMap.get(fr.nodeI);
    const nJ = nodeMap.get(fr.nodeJ);
    if (!nI || !nJ) return fr;
    const botZ = Math.min(nI.z, nJ.z);
    const topZ = Math.max(nI.z, nJ.z);
    if (topZ - botZ < 0.1) return fr;
    const resolved = inferColumnStoryName(botZ, topZ, model.stories, resolvedMinBotZ);
    if (resolved !== fr.story) {
      changed = true;
      return { ...fr, story: resolved };
    }
    return fr;
  });
  return changed ? { ...model, frames: nextFrames } : model;
}
