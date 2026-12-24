import {
  deleteProjectFromDb,
  getSavedProject,
  listSavedProjects,
  saveProjectToDb,
  toProjectSummary,
  type ProjectSummary,
  type SavedProject,
} from '../utils/projectStorage';

export interface SavedPostCadRecord {
  id: string;
  name: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  summary: {
    source: ProjectSummary['source'];
    designCode: string;
    storyCount: number;
    frameCount: number;
    loadCaseCount: number;
    hasMidasRebar: boolean;
  };
  project: SavedProject;
}

function isoToEpochMs(iso?: string): number {
  if (!iso) return Date.now();
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function savedProjectToRecord(project: SavedProject): SavedPostCadRecord {
  const sum = toProjectSummary(project);
  return {
    id: project.id,
    name: project.name,
    notes: project.notes ?? '',
    createdAt: isoToEpochMs(project.createdAt),
    updatedAt: isoToEpochMs(project.updatedAt),
    summary: {
      source: sum.source,
      designCode: sum.designCode,
      storyCount: sum.storyCount,
      frameCount: sum.frameCount,
      loadCaseCount: sum.loadCaseCount,
      hasMidasRebar: sum.hasMidasRebar,
    },
    project,
  };
}

export async function listPostCadRecords(): Promise<SavedPostCadRecord[]> {
  try {
    const summaries = await listSavedProjects();
    const fullProjects = await Promise.all(
      summaries.map((s) => getSavedProject(s.id).catch(() => null))
    );
    return fullProjects
      .filter((p): p is SavedProject => Boolean(p && p.id && p.model))
      .map(savedProjectToRecord)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function savePostCadRecord(record: SavedPostCadRecord): Promise<void> {
  if (!record || !record.project || !record.project.model) {
    throw new Error('POST-CAD 專案資料結構不完整，無法還原');
  }
  const project: SavedProject = {
    ...record.project,
    id: record.id || record.project.id,
    name: record.name || record.project.name,
    notes: record.notes ?? record.project.notes ?? '',
    createdAt:
      record.project.createdAt || new Date(record.createdAt || Date.now()).toISOString(),
    updatedAt:
      record.project.updatedAt || new Date(record.updatedAt || Date.now()).toISOString(),
  };
  await saveProjectToDb(project);
}

export async function deletePostCadRecord(id: string): Promise<void> {
  await deleteProjectFromDb(id);
}
