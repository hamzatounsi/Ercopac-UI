import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { GmDashboardService } from '../../services/gm-dashboard.service';
import { GmProjectTimelineService } from '../../services/gm-project-timeline.service';
import { Subject } from 'rxjs';
import { ProjectDataSyncService } from '../../services/project-data-sync.service';

type TrackerStatus = 'todo' | 'inprogress' | 'done' | 'late';

interface TrackerItem {
  id: number;
  wbs: string;
  name: string;
  dept: string;
  resource: string;            // 🆕 PM, ME, ...
  person: string;              // 🆕 personne assignée
  supplierId: number | null;   // 🆕 fournisseur
  supplierName: string;        // 🆕
  isMilestone: boolean;
  start: string | null;
  end: string | null;
  duration: number;
  progress: number;
  status: TrackerStatus;
  late: boolean;
  dueThisWeek: boolean;
}

interface TrackerGroup {
  code: string;
  name: string;
  items: TrackerItem[];
}

interface FilterOption { code: string; label: string; count: number; } // 🆕

@Component({
  selector: 'app-project-tracker',
  templateUrl: './project-tracker.component.html',
  styleUrls: ['./project-tracker.component.scss']
})
export class ProjectTrackerComponent implements OnInit {
  projectId!: number;
  projectName = '';
  projectCode = '';            // 🆕 "Barilla Novara · 26002"
  loading = false;

  items: TrackerItem[] = [];
  groups: TrackerGroup[] = [];

  visibleGroups: TrackerGroup[] = [];
  shownCount = 0;
  donePercent = 0;

  searchTerm = '';
  resourceTypeFilter = 'All';
  departmentFilter = 'All';    // 🆕
  supplierFilter = 'All';      // 🆕
  statusFilter: 'all' | 'week' | 'late' | 'inprogress' | 'todo' | 'done' = 'all';

  resourceTypes: FilterOption[] = [];   // 🆕 type changé
  departments: FilterOption[] = [];     // 🆕
  suppliers: FilterOption[] = [];       // 🆕
  counts = { all: 0, week: 0, late: 0, inprogress: 0, todo: 0, done: 0 };

  today = new Date();

  constructor(
    private route: ActivatedRoute,
    private dashboard: GmDashboardService,
    private timelineService: GmProjectTimelineService,
    private syncService: ProjectDataSyncService
  ) {}

  ngOnInit(): void {
    this.projectId = Number(this.route.snapshot.paramMap.get('id'));
    this.loadProject();
    this.loadTasks();
  }

  private loadProject(): void {
    this.dashboard.getProjects().subscribe({
      next: (projects) => {
        const p = (projects ?? []).find(x => x.id === this.projectId);
        this.projectName = p?.name || `Project #${this.projectId}`;
       this.projectCode = p?.code || '';   // ✅ 'reference' retiré  // 🆕
      },
      error: () => { this.projectName = `Project #${this.projectId}`; }
    });
  }

  private loadTasks(): void {
    this.loading = true;
    this.timelineService.getProjectSchedule(this.projectId).subscribe({
      next: (tasks: any[]) => {
        const all = tasks ?? [];
        const summaries = all.filter(t => (t.taskType || '').toUpperCase() === 'SUMMARY');

        this.items = all
          .filter(t => {
            const type = (t.taskType || '').toUpperCase();
            return type === 'ACTIVITY' || type === 'MILESTONE';
          })
          .map(t => this.toItem(t))
          .sort((a, b) => this.wbsCompare(a.wbs, b.wbs));

        const groupMap = new Map<string, TrackerGroup>();
        this.items.forEach(item => {
          const parent = this.findParentSummary(item.wbs, summaries);
          const code = parent ? (parent.wbsCode || '') : '—';
          const name = parent ? (parent.name || '') : 'Other activities';
          if (!groupMap.has(code)) groupMap.set(code, { code, name, items: [] });
          groupMap.get(code)!.items.push(item);
        });
        this.groups = [...groupMap.values()].sort((a, b) => this.wbsCompare(a.code, b.code));

        this.computeFilterOptions();   // 🆕 remplace computeResourceTypes
        this.computeCounts();
        this.recomputeVisibleGroups();
        this.loading = false;
      },
      error: (err) => {
        console.error('[Tracker] Failed to load tasks', err);
        this.loading = false;
      }
    });
  }

  recomputeVisibleGroups(): void {
    const search = this.searchTerm.trim().toLowerCase();
    this.visibleGroups = this.groups
      .map(g => ({
        code: g.code,
        name: g.name,
        items: g.items.filter(i => this.matchesFilters(i, search))
      }))
      .filter(g => g.items.length > 0);

    this.shownCount = this.visibleGroups.reduce((s, g) => s + g.items.length, 0);
    this.donePercent = this.counts.all ? Math.round((this.counts.done / this.counts.all) * 100) : 0;
  }

  private toItem(t: any): TrackerItem {
    const isMilestone = (t.taskType || '').toUpperCase() === 'MILESTONE';
    const start = t.baselineStart ?? t.plannedStart ?? t.actualStart ?? null;
    const end = t.baselineEnd ?? t.plannedEnd ?? t.actualEnd ?? null;
    const progress = Number(t.percentComplete) || 0;
    const duration = Number(t.durationDays) || 0;

    const late = !!(end && progress < 100 && new Date(end) < this.today);
    const dueThisWeek = !!(end && !late && progress < 100 &&
      (new Date(end).getTime() - this.today.getTime()) / 86400000 <= 7);

    let status: TrackerStatus = 'todo';
    if (progress >= 100) status = 'done';
    else if (progress > 0) status = 'inprogress';
    if (late) status = 'late';

    const dept = (t.departmentCode || '').toUpperCase() || '—';

    return {
      id: t.id,
      wbs: t.wbsCode || '',
      name: t.name || '',
      dept,
      // 🆕 fallback : si pas de resourceType en base, on dérive du département
      resource: (t.resourceType || t.resourceCode || dept).toUpperCase() || '—',
      person: t.assignedTo || t.personName || t.resourceName || '',   // 🆕
      supplierId: t.supplierId ?? null,                               // 🆕
      supplierName: t.supplierName || t.supplier?.name || 'No supplier (internal)', // 🆕
      isMilestone,
      start,
      end,
      duration,
      progress,
      status,
      late,
      dueThisWeek
    };
  }

  private findParentSummary(wbs: string, summaries: any[]): any | null {
    if (!wbs) return null;
    const parts = wbs.split('.');
    for (let i = parts.length - 1; i > 0; i--) {
      const parentCode = parts.slice(0, i).join('.');
      const found = summaries.find(s => (s.wbsCode || '') === parentCode);
      if (found) return found;
    }
    return null;
  }

  private wbsCompare(a: string, b: string): number {
    const pa = (a || '').split('.').map(Number);
    const pb = (b || '').split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const va = pa[i] ?? 0, vb = pb[i] ?? 0;
      if (va !== vb) return va - vb;
    }
    return 0;
  }

  // 🆕 Options des 3 dropdowns (Resource type / Department / Supplier)
  private computeFilterOptions(): void {
    const tally = (fn: (i: TrackerItem) => string) => {
      const m = new Map<string, number>();
      this.items.forEach(i => {
        const k = fn(i);
        if (k && k !== '—') m.set(k, (m.get(k) || 0) + 1);
      });
      return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
        .map(([code, count]) => ({ code, label: code, count }));
    };

    this.resourceTypes = [
      { code: 'All', label: 'All', count: this.items.length },
      ...tally(i => i.resource)
    ];
    this.departments = [
      { code: 'All', label: 'All', count: this.items.length },
      ...tally(i => i.dept)
    ];

    const sup = new Map<string, { name: string; count: number }>();
    this.items.forEach(i => {
      if (i.supplierId != null) {
        const key = String(i.supplierId);
        const e = sup.get(key);
        if (e) e.count++; else sup.set(key, { name: i.supplierName, count: 1 });
      }
    });
    this.suppliers = [
      { code: 'All', label: 'All', count: this.items.length },
      ...[...sup.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name))
        .map(([code, v]) => ({ code, label: v.name, count: v.count }))
    ];
  }

  private computeCounts(): void {
    this.counts = {
      all: this.items.length,
      week: this.items.filter(i => i.dueThisWeek).length,
      late: this.items.filter(i => i.late).length,
      inprogress: this.items.filter(i => i.status === 'inprogress').length,
      todo: this.items.filter(i => i.status === 'todo').length,
      done: this.items.filter(i => i.status === 'done').length
    };
  }

  private matchesFilters(item: TrackerItem, search: string): boolean {
    if (this.resourceTypeFilter !== 'All' && item.resource !== this.resourceTypeFilter) return false;
    if (this.departmentFilter !== 'All' && item.dept !== this.departmentFilter) return false;      // 🆕
    if (this.supplierFilter !== 'All' && String(item.supplierId ?? '') !== this.supplierFilter) return false; // 🆕
    if (this.statusFilter === 'week' && !item.dueThisWeek) return false;
    if (this.statusFilter === 'late' && !item.late) return false;
    if (this.statusFilter === 'inprogress' && item.status !== 'inprogress') return false;
    if (this.statusFilter === 'todo' && item.status !== 'todo') return false;
    if (this.statusFilter === 'done' && item.status !== 'done') return false;
    if (search && !item.name.toLowerCase().includes(search)
      && !item.wbs.toLowerCase().includes(search)
      && !item.dept.toLowerCase().includes(search)
      && !item.resource.toLowerCase().includes(search)
      && !item.person.toLowerCase().includes(search)              // 🆕
      && !item.supplierName.toLowerCase().includes(search)) return false; // 🆕
    return true;
  }

  setStatus(s: 'all' | 'week' | 'late' | 'inprogress' | 'todo' | 'done'): void {
    this.statusFilter = s;
    this.recomputeVisibleGroups();
  }
  setResource(code: string): void { this.resourceTypeFilter = code; this.recomputeVisibleGroups(); }
  setDepartment(code: string): void { this.departmentFilter = code; this.recomputeVisibleGroups(); } // 🆕
  setSupplierFilter(code: string): void { this.supplierFilter = code; this.recomputeVisibleGroups(); } // 🆕
  onSearch(): void { this.recomputeVisibleGroups(); }

  trackByGroup(_: number, group: TrackerGroup): string { return group.code; }
  trackByItem(_: number, item: TrackerItem): number { return item.id; }

  fmtDateISO(value: string | null): string {
    if (!value) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // 🆕 Remplissage bleu de la progress bar (partie gauche du knob)
  progressFill(item: TrackerItem): string {
    return `linear-gradient(to right, #2563eb ${item.progress}%, #e2e8f0 ${item.progress}%)`;
  }

  setProgress(item: TrackerItem, value: number): void {
    const safe = Math.max(0, Math.min(100, Math.round(value)));
    item.progress = safe;
    this.persist(item, { percentComplete: safe });
  }
  shiftProgress(item: TrackerItem, delta: number): void {
    this.setProgress(item, item.progress + delta);
  }
  setStart(item: TrackerItem, value: string): void {
    item.start = value || null;
    this.persist(item, { baselineStart: value || undefined });
  }
  setEnd(item: TrackerItem, value: string): void {
    item.end = value || null;
    this.persist(item, { baselineEnd: value || undefined });
  }
  markReached(item: TrackerItem): void {
    const today = new Date().toISOString().split('T')[0];
    item.progress = 100;
    item.status = 'done';
    this.persist(item, {
      percentComplete: 100,
      actualStart: today,
      actualEnd: today,
      baselineStart: item.start || today,
      baselineEnd: item.start || today
    });
  }

  // 🆕 Affectation d'un fournisseur sur une activité
  setSupplier(item: TrackerItem, value: string): void {
    const id = value === '' ? null : Number(value);
    const s = this.suppliers.find(x => x.code === value);
    item.supplierId = id;
    item.supplierName = s?.label ?? 'No supplier (internal)';
    this.computeFilterOptions();
    this.recomputeVisibleGroups();
    // TODO back : activer quand l'API supportera supplierId
    // this.timelineService.updateTask(this.projectId, item.id, { supplierId: id } as any).subscribe();
  }

  private persist(item: TrackerItem, patch: Record<string, any>): void {
    // ✅ PAYLOAD MINIMAL : uniquement le pourcentage (inchangé)
    const payload = {
      percentComplete: item.progress
    };

    this.timelineService.updateTask(this.projectId, item.id, payload as any).subscribe({
      next: (updated: any) => {
        Object.assign(item, this.toItem({ ...item, ...updated }));
        this.computeFilterOptions();   // 🆕
        this.computeCounts();
        this.recomputeVisibleGroups();
        this.syncService.notifyTaskUpdated(this.projectId);
      },
      error: (err) => console.error('[Tracker] update failed', err)
    });
  }

  refreshTracker$ = new Subject<void>();

  statusLabel(item: TrackerItem): string {
    if (item.status === 'done') return 'Done';
    if (item.status === 'late') return 'Late';
    if (item.status === 'inprogress') return 'In progress';
    return 'To do';
  }
}