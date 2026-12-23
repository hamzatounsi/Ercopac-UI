import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

const PMO_BASE_URL = '/api/pmo';

@Injectable({ providedIn: 'root' })
export class PmoService {
  constructor(private http: HttpClient) {}

  getPhases(): Observable<any[]> {
    return this.http.get<any[]>(`${PMO_BASE_URL}/phases`);
  }

  createPhase(phase: any): Observable<any> {
    return this.http.post<any>(`${PMO_BASE_URL}/phases`, phase);
  }

  updatePhase(id: number, phase: any): Observable<any> {
    return this.http.put<any>(`${PMO_BASE_URL}/phases/${id}`, phase);
  }

  deletePhase(id: number): Observable<void> {
    return this.http.delete<void>(`${PMO_BASE_URL}/phases/${id}`);
  }

  getTemplates(): Observable<any[]> {
    return this.http.get<any[]>(`${PMO_BASE_URL}/templates`);
  }

  createTemplate(template: any): Observable<any> {
    return this.http.post<any>(`${PMO_BASE_URL}/templates`, template);
  }

  updateTemplate(id: number, template: any): Observable<any> {
    return this.http.put<any>(`${PMO_BASE_URL}/templates/${id}`, template);
  }

  deleteTemplate(id: number): Observable<void> {
    return this.http.delete<void>(`${PMO_BASE_URL}/templates/${id}`);
  }

  getLessons(): Observable<any[]> {
  return this.http.get<any[]>(`${PMO_BASE_URL}/lessons`);
}

createLesson(lesson: any): Observable<any> {
  return this.http.post<any>(`${PMO_BASE_URL}/lessons`, lesson);
}

updateLesson(id: number, lesson: any): Observable<any> {
  return this.http.put<any>(`${PMO_BASE_URL}/lessons/${id}`, lesson);
}

deleteLesson(id: number): Observable<void> {
  return this.http.delete<void>(`${PMO_BASE_URL}/lessons/${id}`);
}
}