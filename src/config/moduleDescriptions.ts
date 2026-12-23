import { PLATFORM_MODULES, type ModuleId } from '../modules/registry';

export interface ModuleDescriptionEntry {
  name: string;
  codeStandard: string;
  description: string;
  capabilities: string[];
}

export type ModuleDescriptionsMap = Record<ModuleId, ModuleDescriptionEntry>;

function buildDefaultModuleDescriptions(): ModuleDescriptionsMap {
  const map = {} as ModuleDescriptionsMap;
  for (const mod of PLATFORM_MODULES) {
    map[mod.id] = {
      name: mod.name,
      codeStandard: mod.codeStandard,
      description: mod.description,
      capabilities: [...mod.capabilities],
    };
  }
  return map;
}

export const DEFAULT_MODULE_DESCRIPTIONS: ModuleDescriptionsMap =
  buildDefaultModuleDescriptions();

export function cloneModuleDescriptions(
  source: ModuleDescriptionsMap
): ModuleDescriptionsMap {
  return {
    seismic: {
      ...source.seismic,
      capabilities: [...source.seismic.capabilities],
    },
    wind: {
      ...source.wind,
      capabilities: [...source.wind.capabilities],
    },
    frame: {
      ...source.frame,
      capabilities: [...source.frame.capabilities],
    },
    fem3d: {
      ...source.fem3d,
      capabilities: [...source.fem3d.capabilities],
    },
    dynamics: {
      ...source.dynamics,
      capabilities: [...source.dynamics.capabilities],
    },
    shearwall: {
      ...source.shearwall,
      capabilities: [...source.shearwall.capabilities],
    },
    steel: {
      ...source.steel,
      capabilities: [...source.steel.capabilities],
    },
    pipe: {
      ...source.pipe,
      capabilities: [...source.pipe.capabilities],
    },
    postcad: {
      ...source.postcad,
      capabilities: [...source.postcad.capabilities],
    },
  };
}

export function isModuleDescriptionDifferentFromDefault(
  moduleId: ModuleId,
  entry: ModuleDescriptionEntry
): boolean {
  const def = DEFAULT_MODULE_DESCRIPTIONS[moduleId];
  if (
    entry.name !== def.name ||
    entry.codeStandard !== def.codeStandard ||
    entry.description !== def.description ||
    entry.capabilities.length !== def.capabilities.length
  ) {
    return true;
  }
  return entry.capabilities.some((cap, idx) => cap !== def.capabilities[idx]);
}
