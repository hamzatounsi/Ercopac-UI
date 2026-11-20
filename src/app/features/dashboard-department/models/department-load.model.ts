import { DepartmentTimelineColumn } from './department-timeline-column.model';

export interface LoadCell {
  label: string;
  startDate: string;
  endDate: string;
  resourcesNeeded: number;
  totalHours: number;
  capacity: number;
  status: 'OK' | 'AT_CAPACITY' | 'OVER_CAPACITY';
}

export interface LoadRow {
  resourceType: string;
  resourceTypeLabel: string;
  peakResourcesNeeded: number;
  totalHours: number;
  cells: LoadCell[];
}

export interface DepartmentLoadResponse {
  departmentCode: string;
  timelineView: string;
  timelineColumns: DepartmentTimelineColumn[];
  rows: LoadRow[];
  totalPeakResourcesNeeded: number;
  totalHours: number; // Note: si ton backend renvoie un nombre, mets `number` ici
}