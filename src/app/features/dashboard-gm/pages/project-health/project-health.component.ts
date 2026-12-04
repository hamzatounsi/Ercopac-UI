import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { GmDashboardService } from '../../services/gm-dashboard.service';
import { GmRiskService } from '../../services/gm-risk.service';
import { GmProjectTimelineService } from '../../services/gm-project-timeline.service';

interface ActivityRow {
  wbs: string;
  name: string;
  dept: string;
  baselineEnd: string | null;
  forecastEnd: string | null;
  progress: number;
  slip: number;
  overdueDays: number;
}

@Component({
  selector: 'app-project-health',
  templateUrl: './project-health.component.html',
  styleUrls: ['./project-health.component.scss']
})
export class ProjectHealthComponent implements OnInit {
  projectId!: number;
  projectName = '';
  loading = false;

  activities: ActivityRow[] = [];

  // KPIs
  actualProgress = 0;
  plannedProgress = 0;
  spi = 0;
  finishSlip = 0;
  delayedCount = 0;
  thisWeekCount = 0;
  forecastFinish: string | null = null;
  baselineFinish: string | null = null;

  // Finance
  budget = 0;
  eac = 0;
  variance = 0;
  margin = 0;

  // Risques
  riskTotal = 0;
  riskCritical = 0;
  riskHigh = 0;
  riskNet = 0;

  // Tabs
  activeTab: 'delayed' | 'week' = 'delayed';

  today = new Date();

statusAsOf = this.today.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private dashboard: GmDashboardService,
    private riskService: GmRiskService,
    private timelineService: GmProjectTimelineService
  ) {}

  ngOnInit(): void {
    this.projectId = Number(this.route.snapshot.paramMap.get('id'));
    this.loadProject();
    this.loadActivities();
    this.loadRisks();
  }

  private loadProject(): void {
    this.loading = true;
    this.dashboard.getProjects().subscribe({
      next: (projects) => {
        const project = (projects ?? []).find(p => p.id === this.projectId);
        if (project) {
          this.projectName = project.name || `Project #${this.projectId}`;
          this.budget = Number(project.projectBudget) || 0;
          this.eac = Number(project.estimatedCost) || 0;
          this.variance = this.budget - this.eac;
          this.margin = this.budget > 0 ? +((this.variance / this.budget) * 100).toFixed(1) : 0;
          // ✅ APRÈS
this.baselineFinish = project.plannedEnd ?? null;
        }
        this.loading = false;
      },
      error: () => { this.loading = false; }
    });
  }
private loadActivities(): void {
  this.timelineService.getProjectSchedule(this.projectId).subscribe({
    next: (tasks: any[]) => {
      // ✅ Filtrer uniquement les ACTIVITY (pas SUMMARY ni MILESTONE)
      this.activities = (tasks ?? [])
        .filter(t => {
          const type = (t.taskType || '').toUpperCase();
          return type === 'ACTIVITY';
        })
        .map(t => {
          const baselineEnd = t.baselineEnd ?? t.plannedEnd ?? null;
          const forecastEnd = t.actualEnd ?? t.plannedEnd ?? baselineEnd;
          const progress = Number(t.percentComplete) || 0;

          // ✅ Calcul du slip
          let slip = 0;
          if (baselineEnd && forecastEnd) {
            const baseline = new Date(baselineEnd);
            const forecast = new Date(forecastEnd);
            slip = Math.max(0, Math.round((forecast.getTime() - baseline.getTime()) / 86400000));
          }

          // ✅ Calcul des jours de retard
          let overdueDays = 0;
          if (baselineEnd && progress < 100) {
            const baseline = new Date(baselineEnd);
            overdueDays = Math.max(0, Math.round((this.today.getTime() - baseline.getTime()) / 86400000));
          }

          return {
            wbs: t.wbsCode || '',
            name: t.name || '',
            dept: t.departmentCode || '—',
            baselineEnd,
            forecastEnd,
            progress,
            slip,
            overdueDays
          };
        });

      this.computeKpis();
    },
    error: () => { 
      this.activities = []; 
      this.computeKpis(); 
    }
  });
}

  private loadRisks(): void {
    this.riskService.getSummary(this.projectId).subscribe({
      next: (s: any) => {
        this.riskTotal = s.total || 0;
        this.riskCritical = s.critical || 0;
        this.riskHigh = s.high || 0;
        this.riskNet = s.netExposureScore || 0;
      },
      error: () => {}
    });
  }
private computeKpis(): void {
  const open = this.activities.filter(a => a.progress < 100);
  const all = this.activities;

  // ✅ ACTUAL PROGRESS = moyenne des activités (pas l'inverse)
  this.actualProgress = all.length
    ? Math.round(all.reduce((s, a) => s + a.progress, 0) / all.length)
    : 0;

  // ✅ PLANNED PROGRESS = % d'activités dont la baseline end est PASSÉE
  const elapsed = all.filter(a => a.baselineEnd && new Date(a.baselineEnd) <= this.today).length;
  this.plannedProgress = all.length ? Math.round((elapsed / all.length) * 100) : 0;

  // ✅ SPI = actual / planned (pas l'inverse)
  this.spi = this.plannedProgress > 0 ? +(this.actualProgress / this.plannedProgress).toFixed(2) : 0;

  // ✅ DELAYED = activités avec baseline end < today ET progress < 100
  this.delayedCount = open.filter(a => a.baselineEnd && new Date(a.baselineEnd) < this.today).length;

  // ✅ THIS WEEK = activités avec forecast end dans les 7 prochains jours
  this.thisWeekCount = open.filter(a => {
    if (!a.forecastEnd) return false;
    const diff = (new Date(a.forecastEnd).getTime() - this.today.getTime()) / 86400000;
    return diff >= 0 && diff <= 7;
  }).length;

  // ✅ FORECAST FINISH = max des forecast end des activités ouvertes
  const maxForecast = open.reduce((m, a) => {
    if (!a.forecastEnd) return m;
    const d = new Date(a.forecastEnd);
    return !m || d > m ? d : m;
  }, null as Date | null);
  this.forecastFinish = maxForecast ? this.fmt(maxForecast) : null;

  // ✅ FINISH SLIP = jours entre baseline finish et forecast finish
  if (maxForecast && this.baselineFinish) {
    this.finishSlip = Math.max(0, Math.round((maxForecast.getTime() - new Date(this.baselineFinish).getTime()) / 86400000));
  } else {
    this.finishSlip = 0;
  }
}

  // Tabs
  setTab(t: 'delayed' | 'week'): void { this.activeTab = t; }

 get delayedRows(): ActivityRow[] {
  return this.activities.filter(a => 
    a.progress < 100 && 
    a.baselineEnd && 
    new Date(a.baselineEnd) < this.today
  );
}

get weekRows(): ActivityRow[] {
  return this.activities.filter(a => {
    if (!a.forecastEnd) return false;
    const diff = (new Date(a.forecastEnd).getTime() - this.today.getTime()) / 86400000;
    return diff >= 0 && diff <= 7;
  });
}

get tableRows(): ActivityRow[] {
  return this.activeTab === 'delayed' ? this.delayedRows : this.weekRows;
}

  fmtMoney(n: number): string {
    const a = Math.abs(n);
    const sign = n < 0 ? '−' : '';
    if (a >= 1_000_000) return sign + (a / 1_000_000).toFixed(1) + 'M';
    if (a >= 1_000) return sign + Math.round(a / 1_000) + 'K';
    return sign + String(Math.round(a));
  }

  private fmt(d: Date): string {
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`;
  }
}