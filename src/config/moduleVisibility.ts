import type { ModuleId } from '../modules/registry';

export type PublishedModulesMap = Record<ModuleId, boolean>;

export const DEFAULT_PUBLISHED_MODULES: PublishedModulesMap = {
  seismic: true,
  wind: true,
  frame: true,
  fem3d: true,
  dynamics: true,
  shearwall: true,
  steel: true,
  pipe: true,
  postcad: true,
};
