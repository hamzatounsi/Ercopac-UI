import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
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

interface RiskRow {
  code: string;
  description: string;
  owner: string;
  score: number;
  level: 'low' | 'med' | 'hi' | 'crit';
  value: number;
  due: string | null;
  state: string;
}

interface HeatCell {
  impact: number;
  prob: number;
  count: number;
  level: string;
}

interface PhaseRow {
  code: string;
  name: string;
  budget: number;
  actual: number;
  forecast: number;
  eac: number;
  variance: number;
  cpi: number | null;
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

  // ✅ Section active (le clic sur les cartes)
  activeSection: 'schedule' | 'finance' | 'risks' = 'schedule';

  activities: ActivityRow[] = [];

  // KPIs schedule
  actualProgress = 0;
  plannedProgress = 0;
  spi = 0;
  finishSlip = 0;
  delayedCount = 0;
  thisWeekCount = 0;
  forecastFinish: string | null = null;
  baselineFinish: string | null = null;

  // Finance
  sales = 0;
  budget = 0;
  actualCost = 0;
  commitment = 0;
  eac = 0;
  variance = 0;
  cpi = 0;
  margin = 0;
  overduePay = 0;
  phases: PhaseRow[] = [];
  received = 0;
  expected = 0;

  // Risks
  riskTotal = 0;
  riskCritical = 0;
  riskHigh = 0;
  riskNet = 0;
  riskOverdue = 0;
  opportunityTotal = 0;
  opportunityNet = 0;
  contingency = 0;
  risks: RiskRow[] = [];
  heatCells: HeatCell[] = [];

  // Tabs schedule
  activeTab: 'delayed' | 'week' = 'delayed';

  today = new Date();
  statusAsOf = this.today.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });

  constructor(
    private route: ActivatedRoute,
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

  selectSection(s: 'schedule' | 'finance' | 'risks'): void {
    this.activeSection = s;
  }

  // ─── Project ────────────────────────────────────────────────
  private loadProject(): void {
    this.loading = true;
    this.dashboard.getProjects().subscribe({
      next: (projects) => {
        const project = (projects ?? []).find(p => p.id === this.projectId);
        if (project) {
          this.projectName = project.name || `Project #${this.projectId}`;
          this.budget = Number(project.projectBudget) || 0;
          this.eac = Number(project.estimatedCost) || 0;
     // ✅ APRÈS (avec cast any pour éviter les erreurs TS)
this.sales = Number((project as any).contractValue ?? (project as any).salesValue) || 0;
this.actualCost = Number((project as any).actualCost) || 0;
          this.variance = this.budget - this.eac;
          this.cpi = this.eac > 0 ? +(this.budget / this.eac).toFixed(2) : 0;
          this.margin = this.budget > 0 ? +((this.variance / this.budget) * 100).toFixed(1) : 0;
          this.baselineFinish = project.plannedEnd ?? null;
        }
        this.loading = false;
      },
      error: () => { this.loading = false; }
    });
  }

  // ─── Activities (schedule) ─────────────────────────────────
  private loadActivities(): void {
    this.timelineService.getProjectSchedule(this.projectId).subscribe({
      next: (tasks: any[]) => {
        const all = tasks ?? [];

        // Phases = SUMMARY tasks
        this.phases = all
          .filter(t => (t.taskType || '').toUpperCase() === 'SUMMARY')
          .map(t => {
            const b = Number(t.budget) || 0;
            const a = Number(t.actualCost) || 0;
            const f = Number(t.estimatedCost) || 0;
            const e = a + f;
            return {
              code: t.wbsCode || '',
              name: t.name || '',
              budget: b,
              actual: a,
              forecast: f,
              eac: e,
              variance: b - e,
              cpi: e > 0 ? +(b / e).toFixed(2) : null
            };
          });

        // Activities
        this.activities = all
          .filter(t => (t.taskType || '').toUpperCase() === 'ACTIVITY')
          .map(t => {
            const baselineEnd = t.baselineEnd ?? t.plannedEnd ?? null;
            const forecastEnd = t.actualEnd ?? t.plannedEnd ?? baselineEnd;
            const progress = Number(t.percentComplete) || 0;

            let slip = 0;
            if (baselineEnd && forecastEnd) {
              slip = Math.max(0, Math.round((new Date(forecastEnd).getTime() - new Date(baselineEnd).getTime()) / 86400000));
            }

            let overdueDays = 0;
            if (baselineEnd && progress < 100) {
              overdueDays = Math.max(0, Math.round((this.today.getTime() - new Date(baselineEnd).getTime()) / 86400000));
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
      error: () => { this.activities = []; this.computeKpis(); }
    });
  }

  // ─── Risks ─────────────────────────────────────────────────
  private loadRisks(): void {
    this.riskService.getSummary(this.projectId).subscribe({
      next: (s: any) => {
        this.riskTotal = s.total || 0;
        this.riskCritical = s.critical || 0;
        this.riskHigh = s.high || 0;
        this.riskNet = s.netExposureScore || 0;
        this.riskOverdue = s.overdue || 0;
        this.opportunityTotal = s.opportunityCount || 0;
        this.opportunityNet = s.opportunityExposure || 0;
        this.contingency = s.contingency || 0;
      },
      error: () => {}
    });

    this.riskService.getRisks(this.projectId).subscribe({
      next: (rows: any[]) => {
        const items = (rows ?? []).filter(r => r.state !== 'closed');
        this.risks = items
          .map(r => {
            const impact = Math.max(1, Math.min(5, parseInt(r.impact || '1', 10) || 1));
            const probScore = Math.max(1, Math.min(5, Math.ceil((Number(r.probability) || 10) / 20)));
            const score = impact * probScore;
            const level = score >= 17 ? 'crit' : score >= 10 ? 'hi' : score >= 5 ? 'med' : 'low';
            return {
              code: r.riskCode || `R-${String(r.id).padStart(2, '0')}`,
              description: r.description || '',
              owner: r.ownerDept || r.resourceTypeCode || '—',
              score,
              level: level as RiskRow['level'],
              value: Number(r.impactCost ?? r.financialImpact ?? r.netExposure ?? 0) || 0,
              due: r.dueDate || null,
              state: r.state || 'new'
            };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, 8);

        // Heatmap 5x5 (impact × probabilité)
        const cells: HeatCell[] = [];
        for (let p = 5; p >= 1; p--) {
          for (let i = 1; i <= 5; i++) {
            const rv = i * p;
            const level = rv >= 17 ? 'crit' : rv >= 10 ? 'hi' : rv >= 5 ? 'med' : 'low';
            const count = this.risks.filter(r => {
              const ri = Math.max(1, Math.min(5, parseInt(r.description ? '1' : '1', 10) || 1));
              return false; // remplacé ci-dessous
            }).length;
            cells.push({ impact: i, prob: p, count: 0, level });
          }
        }
        // Recalcul propre du comptage
        const rawItems = (rows ?? []).filter(r => r.state !== 'closed' && r.riskType !== 'opportunity');
        cells.forEach(c => {
          c.count = rawItems.filter(r => {
            const impact = Math.max(1, Math.min(5, parseInt(r.impact || '1', 10) || 1));
            const probScore = Math.max(1, Math.min(5, Math.ceil((Number(r.probability) || 10) / 20)));
            return impact === c.impact && probScore === c.prob;
          }).length;
        });
        this.heatCells = cells;
      },
      error: () => { this.risks = []; this.heatCells = []; }
    });
  }

  // ─── KPIs ──────────────────────────────────────────────────
  private computeKpis(): void {
    const open = this.activities.filter(a => a.progress < 100);
    const all = this.activities;

    this.actualProgress = all.length
      ? Math.round(all.reduce((s, a) => s + a.progress, 0) / all.length)
      : 0;

    const elapsed = all.filter(a => a.baselineEnd && new Date(a.baselineEnd) <= this.today).length;
    this.plannedProgress = all.length ? Math.round((elapsed / all.length) * 100) : 0;

    this.spi = this.plannedProgress > 0 ? +(this.actualProgress / this.plannedProgress).toFixed(2) : 0;
    this.delayedCount = open.filter(a => a.baselineEnd && new Date(a.baselineEnd) < this.today).length;

    this.thisWeekCount = open.filter(a => {
      if (!a.forecastEnd) return false;
      const diff = (new Date(a.forecastEnd).getTime() - this.today.getTime()) / 86400000;
      return diff >= 0 && diff <= 7;
    }).length;

    const maxForecast = open.reduce((m, a) => {
      if (!a.forecastEnd) return m;
      const d = new Date(a.forecastEnd);
      return !m || d > m ? d : m;
    }, null as Date | null);
    this.forecastFinish = maxForecast ? this.fmt(maxForecast) : null;

    if (maxForecast && this.baselineFinish) {
      this.finishSlip = Math.max(0, Math.round((maxForecast.getTime() - new Date(this.baselineFinish).getTime()) / 86400000));
    } else {
      this.finishSlip = 0;
    }
  }

  // ─── Tabs schedule ─────────────────────────────────────────
  setTab(t: 'delayed' | 'week'): void { this.activeTab = t; }

  get delayedRows(): ActivityRow[] {
    return this.activities.filter(a => a.progress < 100 && a.baselineEnd && new Date(a.baselineEnd) < this.today);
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

  // ─── Helpers ───────────────────────────────────────────────
  heatClass(level: string): string { return 'hm-' + level; }
  riskLevelClass(level: string): string { return 'rv-' + level; }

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