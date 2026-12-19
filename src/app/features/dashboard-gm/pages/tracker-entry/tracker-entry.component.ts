  import { Component, OnInit } from '@angular/core';
  import { Router } from '@angular/router';
  import { GmDashboardService } from '../../services/gm-dashboard.service';
  import { ProjectDashboardRow } from '../../models/project-dashboard-row.model';
  import { CommonModule } from '@angular/common';
  import { FormsModule } from '@angular/forms';

  @Component({
    selector: 'app-tracker-entry',
    standalone: true,
    imports: [CommonModule, FormsModule],
    templateUrl: './tracker-entry.component.html',
    styleUrls: ['./tracker-entry.component.scss']
  })
  export class TrackerEntryComponent implements OnInit {
    projects: ProjectDashboardRow[] = [];
    search = '';
    loading = true;
    lastProjectId: number | null = null;

    constructor(
      private router: Router,
      private gmDashboardService: GmDashboardService
    ) {}

    ngOnInit(): void {
      const saved = Number(localStorage.getItem('lastProjectId'));
      this.lastProjectId = Number.isSafeInteger(saved) && saved > 0 ? saved : null;

      this.gmDashboardService.getProjects().subscribe({
        next: projects => { this.projects = projects ?? []; this.loading = false; },
        error: () => { this.projects = []; this.loading = false; }
      });
    }

    get filteredProjects(): ProjectDashboardRow[] {
      const term = this.search.trim().toLowerCase();
      const list = term
        ? this.projects.filter(p => this.label(p).toLowerCase().includes(term) || this.code(p).toLowerCase().includes(term))
        : [...this.projects];
      // le dernier projet ouvert remonte en tête
      return list.sort((a, b) => Number(b.id === this.lastProjectId) - Number(a.id === this.lastProjectId));
    }

    label(p: ProjectDashboardRow): string { return p.name ?? `Project ${p.id}`; }
    code(p: any): string { return p.code ?? p.projectCode ?? ''; }
    progress(p: any): number | null {
      const v = p.progress ?? p.percentComplete ?? p.avgProgress;
      return typeof v === 'number' ? Math.max(0, Math.min(100, Math.round(v))) : null;
    }
    status(p: any): string { return p.status ?? ''; }
    initials(p: ProjectDashboardRow): string {
      return this.label(p).split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('');
    }

    open(projectId: number): void {
      try { localStorage.setItem('lastProjectId', String(projectId)); } catch {}
      void this.router.navigate(['/gm/projects', projectId, 'tracker']);
    }

    trackById(_: number, p: ProjectDashboardRow): number { return p.id; }
  }