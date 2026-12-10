import type {
  DeepBeamInput,
  ShearWallSystemInput,
} from '../engine/shearWallDeepBeamSolver';

export type UnitSystem = 'kN-m' | 'tf-m';

export type ShearWallDeepBeamSubMode = 'shear_wall' | 'deep_beam';

export interface ShearWallDeepBeamModel {
  title: string;
  description?: string;
  unitSystem: UnitSystem;
  subMode: ShearWallDeepBeamSubMode;
  wallPresetId: string;
  wallState: Omit<ShearWallSystemInput, 'unitSystem'>;
  beamPresetId: string;
  beamState: Omit<DeepBeamInput, 'unitSystem'>;
}

export interface SavedShearWallRecord {
  id: string;
  name: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  model: ShearWallDeepBeamModel;
  summary: {
    subMode: ShearWallDeepBeamSubMode;
    unitSystem: UnitSystem;
    wallCount: number;
    metricLabel: string;
    detailLabel: string;
  };
}
