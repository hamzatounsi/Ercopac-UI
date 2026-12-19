import { Component, OnInit } from '@angular/core';
import { GmDashboardService } from '../../../dashboard-gm/services/gm-dashboard.service';
import { GmRiskService } from '../../../dashboard-gm/services/gm-risk.service';

interface ProjectRow {
  id: number;
  name: string;
  code: string;
  pm: string;
  customer: string;
  country: string;
  progress: number;       // % réel
  plannedProgress: number; // % attendu à date (time-based)
  spi: number | null;
  plannedEnd: string | null;
  slipDays: number;
  delayedActivities: number;
  riskLevel: string;
  status: 'Done' | 'Critical' | 'Late' | 'In progress';
  budget: number;
  estimatedCost: number;
}

@Component({
  selector: 'app-portfolio-health',
  templateUrl: './portfolio-health.component.html',
  styleUrls: ['./portfolio-health.component.scss']
})
export class PortfolioHealthComponent implements OnInit {
  loading = false;
  rows: ProjectRow[] = [];
  filtered: ProjectRow[] = [];

  // Filtres
  projectFilter = '';
  pmFilter = '';
  countryFilter = '';
  customerFilter = '';
  projects: string[] = [];
  pms: string[] = [];
  countries: string[] = [];
  customers: string[] = [];

  // Tabs
  activeTab: 'projects' | 'delayed' | 'week' = 'projects';

  // KPIs globaux
  total = 0;
  notCompleted = 0;
  actualProgress = 0;
  plannedProgress = 0;
  portfolioSpi = '—';
  onScheduleCount = 0;
  lateCount = 0;
  maxSlip = 0;
  delayedTotal = 0;
  milestones30 = 0;

  // Finance
  totalBudget = 0;
  totalEac = 0;
  variance = 0;
  cpi = 0;
  margin = 0;
  overduePay = 0; // TODO: API finance

  // Risques
  riskTotal = 0;
  riskCritical = 0;
  riskHigh = 0;
  riskNet = 0;
  riskOverdue = 0;
  riskProjects = 0;

  today = new Date();
  statusAsOf = this.today.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });

  constructor(
    private dashboard: GmDashboardService,
    private riskService: GmRiskService
  ) {}

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading = true;
    this.dashboard.getProjects().subscribe({
      next: (list) => {
        const projects = list ?? [];
        this.projects = projects.map(p => p.name).filter((n): n is string => !!n).sort();
        this.pms = this.distinct(projects, 'projectManagerName');
        this.countries = this.distinct(projects, 'country');
        this.customers = this.distinct(projects, 'customer');
        this.rows = projects.map(p => this.toRow(p));
        this.applyFilters();
        this.loadRisks();
        this.loading = false;
      },
      error: () => { this.loading = false; }
    });
  }

  private distinct(arr: any[], f: string): string[] {
    return [...new Set(arr.map(x => x[f]).filter(Boolean))].sort();
  }

  private toRow(p: any): ProjectRow {
    const progress = Number(p.progressPercent) || 0;
    const start = p.plannedStart ? new Date(p.plannedStart) : null;
    const end = p.plannedEnd ? new Date(p.plannedEnd) : null;

    // Progress planifié à date (time-based)
    let planned = 0;
    if (start && end && end > start) {
      const totalMs = end.getTime() - start.getTime();
      const elapsed = Math.min(Math.max(this.today.getTime() - start.getTime(), 0), totalMs);
      planned = Math.round((elapsed / totalMs) * 100);
    }

    const slip = end && progress < 100
      ? Math.max(0, Math.round((this.today.getTime() - end.getTime()) / 86400000))
      : 0;

    // TODO: remplacer par un vrai compteur d'activités retardées (API /activities?status=late)
    const delayed = slip > 0 ? Math.round(slip / 6) : 0;

    const spi = planned > 0 ? +(progress / planned).toFixed(2) : null;

    let status: ProjectRow['status'] = 'In progress';
    if (progress >= 100) status = 'Done';
    else if (slip > 30 || (slip > 0 && (p.riskLevel === 'HIGH' || p.riskLevel === 'CRITICAL'))) status = 'Critical';
    else if (slip > 0) status = 'Late';

    return {
      id: p.id, name: p.name, code: p.code || '',
      pm: p.projectManagerName || '', customer: p.customer || '', country: p.country || '',
      progress, plannedProgress: planned, spi,
      plannedEnd: p.plannedEnd, slipDays: slip, delayedActivities: delayed,
      riskLevel: p.riskLevel || '', status,
      budget: Number(p.projectBudget) || 0,
      estimatedCost: Number(p.estimatedCost) || 0
    };
  }

  applyFilters(): void {
    this.filtered = this.rows.filter(r =>
      (!this.projectFilter || r.name === this.projectFilter) &&
      (!this.pmFilter || r.pm === this.pmFilter) &&
      (!this.countryFilter || r.country === this.countryFilter) &&
      (!this.customerFilter || r.customer === this.customerFilter)
    );
    this.computeKpis();
  }

  reset(): void {
    this.projectFilter = this.pmFilter = this.countryFilter = this.customerFilter = '';
    this.applyFilters();
  }

  private computeKpis(): void {
    const src = this.filtered;
    this.total = src.length;
    this.notCompleted = src.filter(r => r.progress < 100).length;
    this.actualProgress = this.total ? Math.round(src.reduce((s, r) => s + r.progress, 0) / this.total) : 0;
    this.plannedProgress = this.total ? Math.round(src.reduce((s, r) => s + r.plannedProgress, 0) / this.total) : 0;
    this.onScheduleCount = src.filter(r => r.slipDays === 0).length;
    this.lateCount = src.filter(r => r.slipDays > 0 && r.progress < 100).length;
    this.maxSlip = src.reduce((m, r) => Math.max(m, r.slipDays), 0);
    this.delayedTotal = src.reduce((s, r) => s + r.delayedActivities, 0);
    this.milestones30 = src.filter(r => {
      if (!r.plannedEnd) return false;
      const d = new Date(r.plannedEnd);
      const diff = (d.getTime() - this.today.getTime()) / 86400000;
      return diff >= 0 && diff <= 30;
    }).length;

    // SPI portfolio = on-schedule / total
    this.portfolioSpi = this.total ? `${this.onScheduleCount} / ${this.total}` : '—';

    // Finance
    this.totalBudget = src.reduce((s, r) => s + r.budget, 0);
    this.totalEac = src.reduce((s, r) => s + r.estimatedCost, 0);
    this.variance = this.totalBudget - this.totalEac;
    this.cpi = this.totalEac > 0 ? +(this.totalBudget / this.totalEac).toFixed(2) : 0;
    this.margin = this.totalBudget > 0 ? +((this.variance / this.totalBudget) * 100).toFixed(1) : 0;

    // Risques (agrégés depuis loadRisks)
    this.riskTotal = this.rows.reduce((s, r) => s + (r as any)._riskTotal || 0, 0);
    this.riskCritical = this.rows.reduce((s, r) => s + (r as any)._riskCritical || 0, 0);
    this.riskHigh = this.rows.reduce((s, r) => s + (r as any)._riskHigh || 0, 0);
    this.riskNet = this.rows.reduce((s, r) => s + (r as any)._riskNet || 0, 0);
    this.riskProjects = this.rows.filter(r => (r as any)._riskTotal > 0).length;
  }

  private loadRisks(): void {
    this.rows.forEach(r => { (r as any)._riskTotal = 0; (r as any)._riskCritical = 0; (r as any)._riskHigh = 0; (r as any)._riskNet = 0; });
    this.rows.forEach(r => {
      this.riskService.getSummary(r.id).subscribe({
        next: (s: any) => {
          (r as any)._riskTotal = s.total || 0;
          (r as any)._riskCritical = s.critical || 0;
          (r as any)._riskHigh = s.high || 0;
          (r as any)._riskNet = s.netExposureScore || 0;
          this.computeKpis();
        },
        error: () => {}
      });
    });
  }

  // Tabs
  setTab(t: 'projects' | 'delayed' | 'week'): void { this.activeTab = t; }

  get delayedRows(): ProjectRow[] { return this.filtered.filter(r => r.slipDays > 0); }
  get weekRows(): ProjectRow[] {
    return this.filtered.filter(r => {
      if (!r.plannedEnd) return false;
      const diff = (new Date(r.plannedEnd).getTime() - this.today.getTime()) / 86400000;
      return diff >= 0 && diff <= 7;
    });
  }
  get tableRows(): ProjectRow[] {
    if (this.activeTab === 'delayed') return this.delayedRows;
    if (this.activeTab === 'week') return this.weekRows;
    return this.filtered;
  }

  // Helpers affichage
  fmtMoney(n: number): string {
    const a = Math.abs(n);
    if (a >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
    if (a >= 1_000) return Math.round(n / 1_000) + 'K';
    return String(Math.round(n));
  }
  fmtPctBar(r: ProjectRow): string { return `${r.progress}% | ${r.plannedProgress}%`; }
statusClass(status: string): string {
  if (!status) return '';
  const s = status.toLowerCase();
  if (s === 'completed' || s === 'done') return 'badge-success';
  if (s === 'in_progress' || s === 'inprogress' || s === 'in progress') return 'badge-warning';
  if (s === 'at_risk' || s === 'late' || s === 'critical') return 'badge-danger';
  return 'badge-neutral';
}
}