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
    // - If `stories[0]` is `1F` near EL. 0.0m (or a basement B1F/B2F below 0.0m) and top story is Roof/RF
    //   (Taiwan ETABS with basement below BASE), columns follow floor-level naming as well.
    // - If `stories[0]` is `1F` at e.g. +3.6m~+4.2m with no Roof (Standard ETABS: 1F/2F/3F/4F), columns below 1F are 1F -> story-top naming.
    if (SECOND_FLOOR_RE.test(lowest.name.trim())) {
      return true;
    }
    if (
      ROOF_STORY_RE.test(highest.name.trim()) &&
      ((FIRST_FLOOR_RE.test(lowest.name.trim()) && lowest.elevation <= 0.5) ||
        /^b\d+f?$/i.test(lowest.name.trim()))
    ) {
      return true;
    }
    return false;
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

  // If botZ is strictly below the lowest story (e.g. Taiwan ETABS 2F..RF or 1F..RF without BASE),
  // map the bottom tier below 2F -> 1F, below 1F -> B1F, below B1F -> B2F, etc.
  if (botZ < sorted[0].elevation - 0.5) {
    const topStory = inferNearestStoryForZ(topZ, sorted).trim();
    if (SECOND_FLOOR_RE.test(topStory)) return '1F';
    if (FIRST_FLOOR_RE.test(topStory)) return 'B1F';
    const bMatch = topStory.match(/^b(\d+)(f?)$/i);
    if (bMatch) {
      return `B${parseInt(bMatch[1], 10) + 1}${bMatch[2] || 'F'}`;
    }
    return topStory;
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
 * Strip a redundant leading story prefix (e.g. "2F-B1" -> "B1", "RF_G3" -> "G3",
 * "2F-B1+2F-B2" -> "B1+B2") so display labels never repeat the story twice.
 */
export function stripStoryPrefixFromLabel(
  story: string | undefined,
  label: string | undefined
): string {
  const raw = (label || '').trim();
  const st = (story || '').trim();
  if (!raw || !st) return raw;
  const esc = st.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const prefixRe = new RegExp(`^${esc}(?:\\s*[-_:]\\s*|\\s+)`, 'i');
  const cleanPart = (part: string) => {
    const trimmed = part.trim();
    const stripped = trimmed.replace(prefixRe, '').trim();
    return stripped || trimmed;
  };
  if (raw.includes('+')) {
    return raw.split('+').map(cleanPart).join('+');
  }
  if (raw.includes('~')) {
    return raw.split('~').map(cleanPart).join('~');
  }
  return cleanPart(raw);
}

/**
 * Format "{story} {label}" without ever duplicating the story prefix
 * (e.g. story="2F", label="2F-B1" -> "2F B1", never "2F 2F-B1").
 */
export function formatStoryMemberLabel(
  story: string | undefined,
  label: string | undefined,
  separator = ' '
): string {
  const st = (story || '').trim();
  const cleanLbl = stripStoryPrefixFromLabel(st, label);
  if (!st) return cleanLbl;
  if (!cleanLbl) return st;
  return `${st}${separator}${cleanLbl}`;
}

/**
 * Idempotently normalize stories, ETABS member labels, and column/brace story assignments
 * on a loaded/saved StructuralModel so both freshly imported models and previously saved
 * Midas/ETABS projects have deduplicated stories, non-duplicated story prefixes in labels,
 * and consistent Taiwan floor-level column story names (1F column sits between 1F and 2F).
 */
export function normalizeModelColumnStories(model: StructuralModel): StructuralModel {
  if (!model.stories || model.stories.length === 0) {
    return model;
  }

  let changed = false;

  // 1. Deduplicate stories (guards against multi-tower or duplicated Story Definitions rows)
  let stories = model.stories;
  const seenStoryKey = new Set<string>();
  const dedupedStories: StoryDef[] = [];
  for (const st of model.stories) {
    const key = st.name.trim().toUpperCase();
    if (!key || seenStoryKey.has(key)) {
      changed = true;
      continue;
    }
    seenStoryKey.add(key);
    dedupedStories.push(st);
  }
  if (dedupedStories.length !== model.stories.length && dedupedStories.length > 0) {
    stories = dedupedStories;
  }

  // Deduplicate storyResponses in resultsByCase if stories were duplicated
  let resultsByCase = model.resultsByCase;
  if (stories !== model.stories && model.resultsByCase) {
    const nextResults = { ...model.resultsByCase };
    for (const [cid, res] of Object.entries(model.resultsByCase)) {
      if (!res?.storyResponses || res.storyResponses.length <= stories.length) continue;
      const seenResp = new Set<string>();
      const dedupedResp = res.storyResponses.filter((sr) => {
        const k = sr.story.trim().toUpperCase();
        if (seenResp.has(k)) return false;
        seenResp.add(k);
        return true;
      });
      if (dedupedResp.length !== res.storyResponses.length) {
        nextResults[cid] = { ...res, storyResponses: dedupedResp };
      }
    }
    resultsByCase = nextResults;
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
  const isFloorLevel =
    stories.length >= 2 && usesFloorLevelStoryNaming(stories, resolvedMinBotZ);
  const isEtabsModel =
    model.metadata?.source === 'accdb' || model.metadata?.source === 'bridge';

  const nextFrames: FrameDef[] = model.frames.map((fr) => {
    let nextStory = fr.story;
    let nextLabel = fr.label;

    const nI = nodeMap.get(fr.nodeI);
    const nJ = nodeMap.get(fr.nodeJ);

    // Strip redundant leading story prefix added by older ETABS ACCDB imports (e.g. "2F-B1" -> "B1")
    if (isEtabsModel && nextLabel) {
      let cleaned = stripStoryPrefixFromLabel(nextStory, nextLabel);
      // Also clean old ETABS column labels whose story was shifted from topZ story to botZ story (e.g. story="1F", label="2F-C1")
      if (cleaned === nextLabel && (fr.type === 'column' || fr.type === 'brace') && nI && nJ) {
        const topStory = inferNearestStoryForZ(Math.max(nI.z, nJ.z), stories);
        if (topStory && topStory !== nextStory) {
          cleaned = stripStoryPrefixFromLabel(topStory, nextLabel);
        }
      }
      if (cleaned && cleaned !== nextLabel) {
        nextLabel = cleaned;
      }
    }

    if (isFloorLevel && (fr.type === 'column' || fr.type === 'brace') && nI && nJ) {
      const botZ = Math.min(nI.z, nJ.z);
      const topZ = Math.max(nI.z, nJ.z);
      if (topZ - botZ >= 0.1) {
        const resolved = inferColumnStoryName(botZ, topZ, stories, resolvedMinBotZ);
        if (resolved !== nextStory) {
          nextStory = resolved;
        }
      }
    }

    if (nextStory !== fr.story || nextLabel !== fr.label) {
      changed = true;
      return { ...fr, story: nextStory, label: nextLabel };
    }
    return fr;
  });

  if (!changed) return model;
  return {
    ...model,
    stories,
    resultsByCase,
    frames: nextFrames,
  };
}
