import { Injectable } from '@angular/core';
import { HttpClient, HttpEvent } from '@angular/common/http';
import { Observable } from 'rxjs';
import { API_PROJECTS_URL } from 'src/app/core/config/api.config';
import {
  ComponentAssignment, ComponentTreeRequest, ProcessedModel, Project3DModel, ScheduleTask
} from './four-d-planning.models';

@Injectable({ providedIn: 'root' })
export class FourDPlanningApiService {
  constructor(private http: HttpClient) {}

  private base(projectId: number): string {
    return `${API_PROJECTS_URL}/${projectId}/four-d/models`;
  }

  /** Existing Gantt schedule: tasks, WBS and planned dates. */
  schedule(projectId: number): Observable<ScheduleTask[]> {
    return this.http.get<ScheduleTask[]>(`${API_PROJECTS_URL}/${projectId}/schedule`);
  }

  models(projectId: number): Observable<Project3DModel[]> {
    return this.http.get<Project3DModel[]>(this.base(projectId));
  }

  upload(projectId: number, file: File): Observable<HttpEvent<Project3DModel>> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<Project3DModel>(this.base(projectId), form, { reportProgress: true, observe: 'events' });
  }

  download(projectId: number, modelId: number): Observable<HttpEvent<ArrayBuffer>> {
    return this.http.get(`${this.base(projectId)}/${modelId}/file`, {
      responseType: 'arraybuffer', reportProgress: true, observe: 'events'
    });
  }

  storeComponents(projectId: number, modelId: number, tree: ComponentTreeRequest): Observable<ProcessedModel> {
    return this.http.put<ProcessedModel>(`${this.base(projectId)}/${modelId}/components`, tree);
  }

  deleteModel(projectId: number, modelId: number): Observable<void> {
    return this.http.delete<void>(`${this.base(projectId)}/${modelId}`);
  }

  assignments(projectId: number, modelId: number): Observable<ComponentAssignment[]> {
    return this.http.get<ComponentAssignment[]>(`${this.base(projectId)}/${modelId}/assignments`);
  }

  assign(projectId: number, modelId: number, taskId: number, componentKeys: string[]): Observable<ComponentAssignment[]> {
    return this.http.put<ComponentAssignment[]>(`${this.base(projectId)}/${modelId}/assignments`, { taskId, componentKeys });
  }

  unassign(projectId: number, modelId: number, componentKeys: string[]): Observable<{ removed: number }> {
    return this.http.post<{ removed: number }>(`${this.base(projectId)}/${modelId}/assignments/remove`, { componentKeys });
  }
}
