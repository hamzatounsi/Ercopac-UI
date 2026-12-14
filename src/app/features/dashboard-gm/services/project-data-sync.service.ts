import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class ProjectDataSyncService {
  private taskUpdated$ = new Subject<number>();

  /** Appelé quand une tâche est modifiée (Tracker, Schedule, etc.) */
  notifyTaskUpdated(projectId: number): void {
    this.taskUpdated$.next(projectId);
  }

  /** Observable à écouter dans chaque page */
  onTaskUpdated() {
    return this.taskUpdated$.asObservable();
  }
}