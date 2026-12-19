/** API types of the 4D Planning module (mirror fourd.dto.FourDDtos on the backend). */

export interface FourDConfig {
  enabled: boolean;
  maxUploadBytes: number;
  acceptedExtensions: string[];
}

export type ModelStatus = 'PROCESSING' | 'READY' | 'ARCHIVED';

export interface Project3DModel {
  id: number;
  projectId: number;
  versionNumber: number;
  status: ModelStatus;
  active: boolean;
  originalFileName: string;
  fileFormat: 'STEP' | 'GLB';
  fileSize: number;
  sha256: string;
  componentCount: number | null;
  lengthUnit: string | null;
  uploadedByName: string | null;
  uploadedAt: string;
  processedAt: string | null;
}

export interface ComponentTreeRequest {
  lengthUnit: string;
  keys: string[];
  names: string[];
  parents: number[];
  geometry: boolean[];
}

export interface ProcessedModel {
  model: Project3DModel;
  carriedOverAssignments: number;
  droppedAssignments: number;
}

export interface ComponentAssignment {
  id: number;
  componentKey: string;
  componentName: string;
  componentHasGeometry: boolean;
  taskId: number;
  taskName: string;
  wbsCode: string | null;
  plannedStart: string | null;
  plannedEnd: string | null;
}

/** Fields of GET /api/projects/{id}/schedule used here (the Gantt stays the source of truth). */
export interface ScheduleTask {
  id: number;
  parentId: number | null;
  projectName?: string | null;
  name: string;
  wbsCode?: string | null;
  taskType?: string | null;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  percentComplete?: number | null;
  outlineLevel?: number | null;
  displayOrder?: number | null;
}
