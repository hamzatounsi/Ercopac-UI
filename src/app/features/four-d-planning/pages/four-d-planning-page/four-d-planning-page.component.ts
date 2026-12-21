import {
  AfterViewInit, ChangeDetectorRef, Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild
} from '@angular/core';
import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { Subscription, filter, firstValueFrom, forkJoin, interval, last, map, tap } from 'rxjs';

import { CadImportService } from '../../cad/cad-import.service';
import { CadImportProgress, CadModelData } from '../../cad/cad-model';
import { FourDConfigService } from '../../four-d-config.service';
import { FourDPlanningApiService } from '../../four-d-planning-api.service';
import { ComponentAssignment, FourDConfig, Project3DModel, ScheduleTask } from '../../four-d-planning.models';
import { AssemblyIndex, TreeRow } from '../../logic/assembly-index';
import {
  PlanTask, TaskLoad, TimelineSnapshot, TreeFilter, computeStates, dayToDate, effectiveTasks, propagate, snapshot,
  taskLoads, toDay
} from '../../logic/four-d-state';
import { CadViewer, ViewPreset } from '../../viewer/cad-viewer';

type Phase = 'loading' | 'empty' | 'importing' | 'ready' | 'error';
type Mode = 'model' | 'timeline';

const ROW_HEIGHT = 28;
const MAX_FLAT_ROWS = 2000;
const SCHEDULE_REFRESH_MS = 60_000;

interface Lane { task: PlanTask; left: number; width: number; top: number; height: number; }

/**
 * 4D Planning workspace of a project: CAD assembly tree, 3D viewport, component-to-task assignment
 * and the construction time-lapse driven by the planned dates of the existing Gantt.
 */
@Component({
  selector: 'app-four-d-planning-page',
  templateUrl: './four-d-planning-page.component.html',
  styleUrls: ['./four-d-planning-page.component.scss']
})
export class FourDPlanningPageComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('viewerHost', { static: true }) viewerHost!: ElementRef<HTMLDivElement>;
  @ViewChild('viewportWrap', { static: true }) viewportWrap!: ElementRef<HTMLElement>;
  @ViewChild('shell', { static: true }) shell!: ElementRef<HTMLElement>;
  @ViewChild('treeScroll') treeScroll?: ElementRef<HTMLDivElement>;
  @ViewChild('fileInput') fileInput?: ElementRef<HTMLInputElement>;

  readonly rowHeight = ROW_HEIGHT;
  readonly speeds = [1, 7, 14, 30];

  projectId = 0;
  projectName = '';
  config: FourDConfig | null = null;

  phase: Phase = 'loading';
  progressLabel = '';
  progressPercent: number | null = null;
  errorMessage = '';
  notice: { kind: 'info' | 'error'; text: string } | null = null;
  warnings: string[] = [];

  models: Project3DModel[] = [];
  activeModel: Project3DModel | null = null;
  cad: CadModelData | null = null;
  index: AssemblyIndex | null = null;
  triangleCount = 0;
  occurrenceCount = 0;

  // Gantt tasks (source of truth) and assignments
  scheduleTasks: ScheduleTask[] = [];
  planTasks = new Map<number, PlanTask>();
  taskOptions: PlanTask[] = [];
  private explicit = new Int32Array(0);
  private effTask = new Int32Array(0);
  loads: TaskLoad[] = [];
  assignedCount = 0;

  // tree
  expanded = new Set<number>();
  rows: TreeRow[] = [];
  visibleRows: TreeRow[] = [];
  treeOffset = 0;
  search = '';
  treeFilter: TreeFilter = 'all';
  flatTruncated = false;

  // visibility and selection
  private hiddenFlags = new Uint8Array(0);
  private isolateFlags: Uint8Array | null = null;
  selection = new Set<number>();
  selectionGeometry = 0;
  lastClicked: number | null = null;

  // modes
  mode: Mode = 'model';
  colorByAssignment = true;
  showUnassigned = true;
  highlightTaskId: number | null = null;

  // assignment panel
  taskQuery = '';
  pickTaskId: number | null = null;
  busy = false;

  // timeline
  startDay = 0;
  endDay = 0;
  day = 0;
  playing = false;
  speed = 7;
  lanes: Lane[] = [];
  snap: TimelineSnapshot | null = null;
  todayDay = Math.floor(Date.now() / 86_400_000);

  fullscreen = false;

  private viewer: CadViewer | null = null;
  private subs = new Subscription();
  private importSub: Subscription | null = null;
  private applyQueued = false;
  private playHandle = 0;
  private lastFrame = 0;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly api: FourDPlanningApiService,
    private readonly configService: FourDConfigService,
    private readonly cadImport: CadImportService,
    private readonly translate: TranslateService,
    private readonly zone: NgZone,
    private readonly cdr: ChangeDetectorRef
  ) {}

  // ------------------------------------------------------------------ lifecycle

  ngOnInit(): void {
    for (const r of this.route.snapshot.pathFromRoot) {
      const id = r.paramMap.get('id');
      if (id) this.projectId = Number(id);
    }
    this.subs.add(interval(SCHEDULE_REFRESH_MS).subscribe(() => this.refreshSchedule(false)));
  }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.viewer = new CadViewer(this.viewerHost.nativeElement);
    });
    this.viewer!.onPick = (node, additive) => this.zone.run(() => this.onViewportPick(node, additive));
    this.viewer!.onDoublePick = node => this.zone.run(() => {
      if (node !== null) this.viewer?.fit([node]);
    });
    void this.load();
  }

  ngOnDestroy(): void {
    this.stopPlay();
    this.subs.unsubscribe();
    this.importSub?.unsubscribe();
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.viewer?.dispose();
    this.viewer = null;
  }

  /** Planned dates edited in the Gantt (another tab) are picked up when the user comes back. */
  @HostListener('window:focus')
  onWindowFocus(): void {
    this.refreshSchedule(false);
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    this.fullscreen = document.fullscreenElement === this.shell.nativeElement;
  }

  // ------------------------------------------------------------------ loading

  private async load(): Promise<void> {
    this.phase = 'loading';
    try {
      const [config, schedule, models] = await firstValueFrom(forkJoin([
        this.configService.config(),
        this.api.schedule(this.projectId),
        this.api.models(this.projectId)
      ]));
      this.config = config;
      this.setSchedule(schedule);
      this.models = models;
      await this.openBestModel();
    } catch (e) {
      this.fail(e);
    }
  }

  /** Opens the active version, finishing an upload whose processing was interrupted first. */
  private async openBestModel(): Promise<void> {
    const active = this.models.find(m => m.active && m.status === 'READY') ?? null;
    const pending = this.models.find(m => m.status === 'PROCESSING' && (!active || m.versionNumber > active.versionNumber));
    if (pending) {
      const buffer = await this.download(pending);
      await this.processUpload(pending, buffer);
      return;
    }
    if (!active) {
      this.activeModel = null;
      this.phase = 'empty';
      this.updateTimelineRange(true);
      return;
    }
    const buffer = await this.download(active);
    const cad = await this.importCad(buffer, active.originalFileName);
    await this.showModel(active, cad);
  }

  private async download(model: Project3DModel): Promise<ArrayBuffer> {
    this.phase = 'importing';
    this.setProgress({ stage: 'download', loaded: 0, total: model.fileSize });
    return firstValueFrom(this.api.download(this.projectId, model.id).pipe(
      tap(ev => {
        if (ev.type === HttpEventType.DownloadProgress) {
          this.setProgress({ stage: 'download', loaded: ev.loaded, total: ev.total ?? model.fileSize });
        }
      }),
      filter(ev => ev.type === HttpEventType.Response),
      map(ev => (ev as { body: ArrayBuffer }).body),
      last()
    ));
  }

  private importCad(buffer: ArrayBuffer, fileName: string): Promise<CadModelData> {
    this.phase = 'importing';
    return new Promise<CadModelData>((resolve, reject) => {
      this.importSub?.unsubscribe();
      this.importSub = this.cadImport.import(buffer, fileName).subscribe({
        next: ev => ev.type === 'progress' ? this.setProgress(ev.progress) : resolve(ev.model),
        error: reject
      });
    });
  }

  /** Parses a freshly uploaded version, stores its component tree, then shows it. */
  private async processUpload(model: Project3DModel, buffer: ArrayBuffer): Promise<void> {
    const cad = await this.importCad(buffer, model.originalFileName);
    this.setProgress({ stage: 'build' });
    const processed = await firstValueFrom(this.api.storeComponents(this.projectId, model.id, {
      lengthUnit: cad.lengthUnit,
      keys: cad.keys,
      names: cad.names,
      parents: Array.from(cad.parents),
      geometry: Array.from(cad.partOf, p => p >= 0)
    }));
    this.models = await firstValueFrom(this.api.models(this.projectId));
    await this.showModel(processed.model, cad);
    if (processed.carriedOverAssignments || processed.droppedAssignments) {
      this.showNotice('info', this.t('fourD.notice.carriedOver', {
        carried: processed.carriedOverAssignments, dropped: processed.droppedAssignments
      }));
    }
  }

  private async showModel(model: Project3DModel, cad: CadModelData): Promise<void> {
    this.setProgress({ stage: 'build' });
    const assignments = await firstValueFrom(this.api.assignments(this.projectId, model.id));
    this.activeModel = model;
    this.cad = cad;
    this.index = new AssemblyIndex(cad);
    this.warnings = cad.warnings;
    this.hiddenFlags = new Uint8Array(this.index.count);
    this.isolateFlags = null;
    this.selection.clear();
    this.highlightTaskId = null;
    this.expanded = new Set(this.index.roots);
    for (const r of this.index.roots) for (const c of this.index.children(r)) if (this.index.children(c).length < 40) this.expanded.add(c);
    this.applyAssignments(assignments);
    this.zone.runOutsideAngular(() => this.viewer?.load(cad));
    this.triangleCount = this.viewer?.triangleCount ?? 0;
    this.occurrenceCount = this.viewer?.instanceCount ?? 0;
    this.phase = 'ready';
    this.progressPercent = null;
    this.rebuildRows();
    this.updateTimelineRange(true);
    this.scheduleApply();
  }

  private fail(e: unknown): void {
    this.phase = 'error';
    this.errorMessage = this.errorText(e);
  }

  private setProgress(p: CadImportProgress): void {
    switch (p.stage) {
      case 'download':
        this.progressLabel = this.t('fourD.progress.download');
        this.progressPercent = p.total ? Math.round((p.loaded / p.total) * 100) : null;
        break;
      case 'parse':
        this.progressLabel = this.t('fourD.progress.parse');
        this.progressPercent = null;
        break;
      case 'mesh':
        this.progressLabel = this.t('fourD.progress.mesh', { done: p.done, total: p.total });
        this.progressPercent = Math.round((p.done / Math.max(1, p.total)) * 100);
        break;
      default:
        this.progressLabel = this.t('fourD.progress.build');
        this.progressPercent = null;
    }
    this.cdr.markForCheck();
  }

  // ------------------------------------------------------------------ schedule (Gantt)

  refreshSchedule(manual: boolean): void {
    if (!this.projectId) return;
    this.api.schedule(this.projectId).subscribe({
      next: tasks => {
        this.setSchedule(tasks);
        this.recomputeAssignments();
        this.updateTimelineRange(false);
        this.scheduleApply();
        if (manual) this.showNotice('info', this.t('fourD.notice.scheduleRefreshed'));
      },
      error: e => manual && this.showNotice('error', this.errorText(e))
    });
  }

  private setSchedule(tasks: ScheduleTask[]): void {
    this.scheduleTasks = tasks ?? [];
    if (!this.projectName) this.projectName = this.scheduleTasks.find(t => t.projectName)?.projectName ?? '';
    const childCount = new Map<number, number>();
    for (const t of this.scheduleTasks) if (t.parentId) childCount.set(t.parentId, (childCount.get(t.parentId) ?? 0) + 1);
    const byId = new Map(this.scheduleTasks.map(x => [x.id, x]));
    const depthOf = (t: ScheduleTask): number => {
      let d = 0;
      let p = t.parentId;
      while (p && d < 20) { d++; p = byId.get(p)?.parentId ?? null; }
      return d;
    };
    this.planTasks = new Map(this.scheduleTasks.map(t => [t.id, {
      id: t.id,
      name: t.name,
      wbsCode: t.wbsCode ?? null,
      isSummary: (t.taskType ?? '').toUpperCase() === 'SUMMARY' || childCount.has(t.id),
      startDay: toDay(t.plannedStart),
      endDay: toDay(t.plannedEnd),
      percentComplete: t.percentComplete ?? null,
      depth: depthOf(t)
    } as PlanTask]));
    this.taskOptions = this.scheduleTasks.map(t => this.planTasks.get(t.id) as PlanTask);
    if (this.pickTaskId !== null && !this.planTasks.has(this.pickTaskId)) this.pickTaskId = null;
    if (this.highlightTaskId !== null && !this.planTasks.has(this.highlightTaskId)) this.highlightTaskId = null;
  }

  get filteredTaskOptions(): PlanTask[] {
    const q = this.taskQuery.trim().toLowerCase();
    if (!q) return this.taskOptions;
    return this.taskOptions.filter(t => t.name.toLowerCase().includes(q) || (t.wbsCode ?? '').toLowerCase().includes(q));
  }

  // ------------------------------------------------------------------ assignments

  private assignmentByNode = new Map<number, ComponentAssignment>();

  private applyAssignments(list: ComponentAssignment[]): void {
    if (!this.index) return;
    this.explicit = new Int32Array(this.index.count).fill(-1);
    this.assignmentByNode.clear();
    for (const a of list) {
      const node = this.index.keyToNode.get(a.componentKey);
      if (node === undefined) continue;
      this.explicit[node] = a.taskId;
      this.assignmentByNode.set(node, a);
    }
    this.recomputeAssignments();
  }

  private recomputeAssignments(): void {
    if (!this.index) return;
    // assignments to tasks deleted from the Gantt no longer count
    for (let i = 0; i < this.explicit.length; i++) if (this.explicit[i] >= 0 && !this.planTasks.has(this.explicit[i])) this.explicit[i] = -1;
    this.effTask = effectiveTasks(this.index, this.explicit);
    this.loads = taskLoads(this.index, this.effTask, this.planTasks);
    let assigned = 0;
    for (let i = 0; i < this.index.count; i++) if (this.index.hasGeometry(i) && this.effTask[i] >= 0) assigned++;
    this.assignedCount = assigned;
    if (this.treeFilter !== 'all') this.rebuildRows();
    // links changed: the time-lapse lanes (and whether playback is possible) follow immediately, keeping the cursor
    this.updateTimelineRange(false);
  }

  taskOf(node: number): PlanTask | null {
    const id = this.effTask[node];
    return id >= 0 ? this.planTasks.get(id) ?? null : null;
  }

  isExplicit(node: number): boolean {
    return this.explicit[node] >= 0;
  }

  get selectedExplicitCount(): number {
    let n = 0;
    for (const node of this.selection) if (this.explicit[node] >= 0) n++;
    return n;
  }

  get canEdit(): boolean {
    return !!this.activeModel && this.activeModel.status === 'READY' && !this.busy;
  }

  assignSelection(): void {
    if (!this.activeModel || !this.index || this.pickTaskId === null || !this.selection.size) return;
    const taskId = this.pickTaskId;
    const nodes = [...this.selection];
    const keys = nodes.map(n => this.index!.model.keys[n]);
    this.busy = true;
    this.api.assign(this.projectId, this.activeModel.id, taskId, keys).subscribe({
      next: saved => {
        for (const a of saved) {
          const node = this.index!.keyToNode.get(a.componentKey);
          if (node === undefined) continue;
          this.explicit[node] = a.taskId;
          this.assignmentByNode.set(node, a);
        }
        this.busy = false;
        this.recomputeAssignments();
        this.scheduleApply();
        const task = this.planTasks.get(taskId);
        this.showNotice('info', this.t('fourD.notice.assigned', { count: saved.length, task: task ? this.taskLabel(task) : '' }));
      },
      error: e => { this.busy = false; this.showNotice('error', this.errorText(e)); }
    });
  }

  unassignSelection(): void {
    const nodes = [...this.selection].filter(n => this.explicit[n] >= 0);
    this.unassignNodes(nodes);
  }

  unassignNodes(nodes: number[]): void {
    if (!this.activeModel || !this.index || !nodes.length) return;
    this.busy = true;
    this.api.unassign(this.projectId, this.activeModel.id, nodes.map(n => this.index!.model.keys[n])).subscribe({
      next: r => {
        for (const n of nodes) { this.explicit[n] = -1; this.assignmentByNode.delete(n); }
        this.busy = false;
        this.recomputeAssignments();
        this.scheduleApply();
        this.showNotice('info', this.t('fourD.notice.unassigned', { count: r.removed }));
      },
      error: e => { this.busy = false; this.showNotice('error', this.errorText(e)); }
    });
  }

  /** Components explicitly linked to the highlighted task. */
  get highlightedComponents(): number[] {
    if (this.highlightTaskId === null) return [];
    const out: number[] = [];
    for (let i = 0; i < this.explicit.length; i++) if (this.explicit[i] === this.highlightTaskId) out.push(i);
    return out;
  }

  focusTask(taskId: number | null): void {
    this.highlightTaskId = this.highlightTaskId === taskId ? null : taskId;
    if (this.highlightTaskId !== null) this.pickTaskId = this.highlightTaskId;
    if (this.mode === 'timeline' && this.highlightTaskId !== null) this.mode = 'model';
    this.scheduleApply();
    if (this.highlightTaskId !== null && this.index) {
      const geometry: number[] = [];
      for (let i = 0; i < this.index.count; i++) if (this.effTask[i] === this.highlightTaskId && this.index.hasGeometry(i)) geometry.push(i);
      if (geometry.length) this.viewer?.fit(geometry);
    }
  }

  selectTaskComponents(taskId: number): void {
    const nodes = [];
    for (let i = 0; i < this.explicit.length; i++) if (this.explicit[i] === taskId) nodes.push(i);
    this.setSelection(nodes);
    this.highlightTaskId = null;
    this.scheduleApply();
  }

  // ------------------------------------------------------------------ selection

  private onViewportPick(node: number | null, additive: boolean): void {
    if (node === null) {
      if (!additive) this.setSelection([]);
      return;
    }
    if (additive) this.toggleSelection(node);
    else this.setSelection([node]);
    this.revealInTree(node);
  }

  setSelection(nodes: number[]): void {
    this.selection = new Set(nodes);
    this.lastClicked = nodes.length ? nodes[nodes.length - 1] : null;
    this.updateSelectionInfo();
    this.scheduleApply();
  }

  private toggleSelection(node: number): void {
    if (this.selection.has(node)) this.selection.delete(node);
    else this.selection.add(node);
    this.selection = new Set(this.selection);
    this.lastClicked = node;
    this.updateSelectionInfo();
    this.scheduleApply();
  }

  private updateSelectionInfo(): void {
    this.selectionGeometry = this.index ? this.index.geometryUnder(this.selection).length : 0;
  }

  /** Moves the selection one assembly level up (3D picks hit the deepest part). */
  selectParentAssembly(): void {
    if (!this.index || !this.selection.size) return;
    const parents = new Set<number>();
    for (const n of this.selection) {
      const p = this.index.parents[n];
      parents.add(p >= 0 ? p : n);
    }
    this.setSelection([...parents]);
    const first = [...parents][0];
    if (first !== undefined) this.revealInTree(first);
  }

  get selectionNames(): string[] {
    if (!this.index) return [];
    return [...this.selection].slice(0, 4).map(n => this.index!.model.names[n]);
  }

  // ------------------------------------------------------------------ tree

  onRowClick(row: TreeRow, event: MouseEvent): void {
    const node = row.node;
    if (event.shiftKey && this.lastClicked !== null) {
      const a = this.rows.findIndex(r => r.node === this.lastClicked);
      const b = this.rows.findIndex(r => r.node === node);
      if (a >= 0 && b >= 0) {
        const [from, to] = a < b ? [a, b] : [b, a];
        const range = this.rows.slice(from, to + 1).map(r => r.node);
        this.selection = new Set([...this.selection, ...range]);
        this.updateSelectionInfo();
        this.scheduleApply();
        return;
      }
    }
    if (event.ctrlKey || event.metaKey) this.toggleSelection(node);
    else this.setSelection([node]);
  }

  onRowDoubleClick(row: TreeRow): void {
    if (!this.index) return;
    this.viewer?.fit(this.index.geometryUnder([row.node]));
  }

  toggleExpand(row: TreeRow, event: MouseEvent): void {
    event.stopPropagation();
    if (this.expanded.has(row.node)) this.expanded.delete(row.node);
    else this.expanded.add(row.node);
    this.rebuildRows();
  }

  collapseAll(): void {
    this.expanded = new Set(this.index?.roots ?? []);
    this.rebuildRows();
  }

  isHidden(node: number): boolean {
    return this.hiddenFlags[node] === 1;
  }

  toggleHidden(row: TreeRow, event: MouseEvent): void {
    event.stopPropagation();
    this.hiddenFlags[row.node] = this.hiddenFlags[row.node] ? 0 : 1;
    this.scheduleApply();
  }

  hideSelection(): void {
    for (const n of this.selection) this.hiddenFlags[n] = 1;
    this.scheduleApply();
  }

  isolateSelection(): void {
    if (!this.index || !this.selection.size) return;
    this.isolateFlags = new Uint8Array(this.index.count);
    for (const n of this.selection) this.isolateFlags[n] = 1;
    this.scheduleApply();
    this.viewer?.fit(this.index.geometryUnder(this.selection));
  }

  showAll(): void {
    this.hiddenFlags.fill(0);
    this.isolateFlags = null;
    this.highlightTaskId = null;
    this.scheduleApply();
  }

  get isIsolated(): boolean {
    return this.isolateFlags !== null;
  }

  setFilter(f: TreeFilter): void {
    this.treeFilter = f;
    this.rebuildRows();
    this.scheduleApply();
  }

  onSearch(): void {
    this.rebuildRows();
  }

  rebuildRows(): void {
    if (!this.index) { this.rows = []; this.visibleRows = []; return; }
    const index = this.index;
    const q = this.search.trim().toLowerCase();
    this.flatTruncated = false;
    if (!q && this.treeFilter === 'all') {
      this.rows = index.rows(this.expanded);
    } else {
      let candidates: number[];
      if (this.treeFilter === 'assigned') {
        candidates = [];
        for (let i = 0; i < index.count; i++) if (this.explicit[i] >= 0) candidates.push(i);
      } else if (this.treeFilter === 'unassigned') {
        candidates = this.unassignedRoots();
      } else {
        candidates = Array.from(index.preorder);
      }
      if (q) candidates = candidates.filter(n => index.model.names[n].toLowerCase().includes(q));
      if (candidates.length > MAX_FLAT_ROWS) { candidates = candidates.slice(0, MAX_FLAT_ROWS); this.flatTruncated = true; }
      this.rows = candidates.map(node => ({
        node, depth: 0, hasChildren: false, expanded: false, context: index.path(node)
      }));
    }
    this.updateVisibleRows();
  }

  /** Top-most subtrees with geometry and without any assignment: what is left to plan. */
  private unassignedRoots(): number[] {
    const index = this.index as AssemblyIndex;
    const hasAssigned = new Uint8Array(index.count);
    for (let i = index.count - 1; i >= 0; i--) {
      if (this.explicit[i] >= 0) hasAssigned[i] = 1;
      const p = index.parents[i];
      if (p >= 0 && hasAssigned[i]) hasAssigned[p] = 1;
    }
    const out: number[] = [];
    for (const node of index.preorder) {
      if (this.effTask[node] >= 0 || hasAssigned[node] || index.geometryCount[node] === 0) continue;
      const p = index.parents[node];
      if (p < 0 || hasAssigned[p]) out.push(node);
    }
    return out;
  }

  onTreeScroll(): void {
    this.updateVisibleRows();
  }

  private updateVisibleRows(): void {
    const el = this.treeScroll?.nativeElement;
    const top = el ? el.scrollTop : 0;
    const height = el ? el.clientHeight : 600;
    const first = Math.max(0, Math.floor(top / ROW_HEIGHT) - 10);
    const count = Math.ceil(height / ROW_HEIGHT) + 20;
    this.treeOffset = first * ROW_HEIGHT;
    this.visibleRows = this.rows.slice(first, first + count);
  }

  private revealInTree(node: number): void {
    if (!this.index) return;
    if (this.search || this.treeFilter !== 'all') {
      const i = this.rows.findIndex(r => r.node === node);
      if (i >= 0) this.scrollToRow(i);
      return;
    }
    this.index.reveal(node, this.expanded);
    this.rebuildRows();
    const i = this.rows.findIndex(r => r.node === node);
    if (i >= 0) this.scrollToRow(i);
  }

  private scrollToRow(i: number): void {
    setTimeout(() => {
      const el = this.treeScroll?.nativeElement;
      if (!el) return;
      const y = i * ROW_HEIGHT;
      if (y < el.scrollTop || y > el.scrollTop + el.clientHeight - ROW_HEIGHT) el.scrollTop = Math.max(0, y - el.clientHeight / 3);
      this.updateVisibleRows();
    });
  }

  trackRow = (_: number, row: TreeRow): number => row.node;
  trackLane = (_: number, lane: Lane): number => lane.task.id;

  nodeName(node: number): string {
    return this.index?.model.names[node] ?? '';
  }

  geometryCount(node: number): number {
    return this.index?.geometryCount[node] ?? 0;
  }

  // ------------------------------------------------------------------ viewport

  fit(): void {
    if (this.selection.size && this.index) this.viewer?.fit(this.index.geometryUnder(this.selection));
    else this.viewer?.fit(null);
  }

  setView(preset: ViewPreset): void {
    this.viewer?.setView(preset);
  }

  /** The whole workspace goes full screen, so the time-lapse toolbar stays available. */
  toggleFullscreen(): void {
    const el = this.shell.nativeElement;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  }

  toggleColorByAssignment(): void {
    this.colorByAssignment = !this.colorByAssignment;
    this.scheduleApply();
  }

  setMode(mode: Mode): void {
    this.mode = mode;
    if (mode === 'timeline') this.highlightTaskId = null;
    else this.stopPlay();
    this.scheduleApply();
  }

  toggleShowUnassigned(): void {
    this.showUnassigned = !this.showUnassigned;
    this.scheduleApply();
  }

  /** Recomputes the per-node display states, at most once per frame. */
  scheduleApply(): void {
    if (this.applyQueued) return;
    this.applyQueued = true;
    requestAnimationFrame(() => {
      this.applyQueued = false;
      this.applyView();
    });
  }

  private applyView(): void {
    if (!this.index || !this.viewer) return;
    const selFlags = new Uint8Array(this.index.count);
    for (const n of this.selection) selFlags[n] = 1;
    const states = computeStates({
      index: this.index,
      effTask: this.effTask,
      tasks: this.planTasks,
      hidden: propagate(this.index, this.hiddenFlags),
      isolated: this.isolateFlags ? propagate(this.index, this.isolateFlags) : null,
      selected: propagate(this.index, selFlags),
      highlightTaskId: this.highlightTaskId,
      filter: this.treeFilter,
      colorByAssignment: this.colorByAssignment,
      showUnassigned: this.showUnassigned,
      day: this.mode === 'timeline' ? this.day : null
    });
    this.viewer.setAppearance(states);
    if (this.mode === 'timeline') this.snap = snapshot(this.loads, this.day);
  }

  // ------------------------------------------------------------------ timeline

  private updateTimelineRange(reset: boolean): void {
    const scheduled = this.loads.filter(l => l.task.startDay !== null && l.task.endDay !== null).map(l => l.task);
    const source = scheduled.length ? scheduled
      : [...this.planTasks.values()].filter(t => t.startDay !== null && t.endDay !== null);
    if (!source.length) {
      this.startDay = this.endDay = this.day = this.todayDay;
      this.lanes = [];
      return;
    }
    this.startDay = Math.min(...source.map(t => t.startDay as number));
    this.endDay = Math.max(...source.map(t => (t.endDay as number) + 1));
    if (reset || this.day < this.startDay || this.day > this.endDay) this.day = this.startDay;
    const span = Math.max(1, this.endDay - this.startDay);
    const lanesTasks = scheduled;
    const laneHeight = lanesTasks.length ? Math.max(2, Math.min(8, 34 / lanesTasks.length)) : 0;
    this.lanes = lanesTasks.map((task, i) => ({
      task,
      left: ((task.startDay as number) - this.startDay) / span * 100,
      width: Math.max(0.4, ((task.endDay as number) + 1 - (task.startDay as number)) / span * 100),
      top: i * laneHeight,
      height: Math.max(1.5, laneHeight - 1)
    }));
    this.snap = snapshot(this.loads, this.day);
  }

  get hasTimeline(): boolean {
    return this.endDay > this.startDay;
  }

  /** Playback needs at least one Gantt task linked to components; without one the controls stay visible but disabled. */
  get canPlay(): boolean {
    return this.hasTimeline && this.lanes.length > 0;
  }

  get cursorPercent(): number {
    return this.hasTimeline ? ((this.day - this.startDay) / (this.endDay - this.startDay)) * 100 : 0;
  }

  get todayPercent(): number | null {
    if (!this.hasTimeline || this.todayDay < this.startDay || this.todayDay > this.endDay) return null;
    return ((this.todayDay - this.startDay) / (this.endDay - this.startDay)) * 100;
  }

  get currentDate(): Date {
    return dayToDate(this.day);
  }

  formatDay(day: number | null): string {
    if (day === null) return '–';
    return dayToDate(day).toLocaleDateString(this.translate.currentLang || 'en', {
      day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC'
    });
  }

  laneState(lane: Lane): 'done' | 'active' | 'future' {
    const s = lane.task.startDay as number;
    const e = (lane.task.endDay as number) + 1;
    return this.day >= e ? 'done' : this.day >= s ? 'active' : 'future';
  }

  onSlider(value: string): void {
    this.stopPlay();
    if (this.mode !== 'timeline') this.setMode('timeline');
    this.day = Number(value);
    this.scheduleApply();
  }

  togglePlay(): void {
    if (this.playing) { this.stopPlay(); return; }
    if (!this.canPlay) return;
    if (this.mode !== 'timeline') this.setMode('timeline');
    if (this.day >= this.endDay) this.day = this.startDay;
    this.playing = true;
    this.lastFrame = performance.now();
    this.zone.runOutsideAngular(() => {
      const step = (now: number): void => {
        if (!this.playing) return;
        const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
        this.lastFrame = now;
        this.day = Math.min(this.endDay, this.day + dt * this.speed);
        this.applyView();
        if (this.day >= this.endDay) {
          this.zone.run(() => this.stopPlay());
          return;
        }
        // refresh the bound date / progress about 10 times per second
        if (Math.floor(now / 100) !== Math.floor((now - dt * 1000) / 100)) this.zone.run(() => this.cdr.markForCheck());
        this.playHandle = requestAnimationFrame(step);
      };
      this.playHandle = requestAnimationFrame(step);
    });
  }

  restart(): void {
    this.stopPlay();
    this.day = this.startDay;
    if (this.mode !== 'timeline') this.setMode('timeline');
    this.scheduleApply();
  }

  jumpToToday(): void {
    this.stopPlay();
    this.day = Math.max(this.startDay, Math.min(this.endDay, this.todayDay));
    if (this.mode !== 'timeline') this.setMode('timeline');
    this.scheduleApply();
  }

  stopPlay(): void {
    this.playing = false;
    if (this.playHandle) cancelAnimationFrame(this.playHandle);
    this.playHandle = 0;
  }

  // ------------------------------------------------------------------ upload / versions

  openFilePicker(): void {
    if (this.activeModel && !confirm(this.t('fourD.confirm.replace'))) return;
    this.fileInput?.nativeElement.click();
  }

  async onFileChosen(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.config) return;
    const ext = '.' + (file.name.split('.').pop() || '').toLowerCase();
    if (!this.config.acceptedExtensions.includes(ext)) {
      this.showNotice('error', this.t('fourD.error.extension', { list: this.config.acceptedExtensions.join(', ') }));
      return;
    }
    if (file.size === 0 || file.size > this.config.maxUploadBytes) {
      this.showNotice('error', this.t('fourD.error.size', { max: Math.round(this.config.maxUploadBytes / 1048576) }));
      return;
    }
    this.stopPlay();
    try {
      this.phase = 'importing';
      this.progressLabel = this.t('fourD.progress.upload');
      this.progressPercent = 0;
      const buffer = await file.arrayBuffer();
      const model = await firstValueFrom(this.api.upload(this.projectId, file).pipe(
        tap(ev => {
          if (ev.type === HttpEventType.UploadProgress && ev.total) this.progressPercent = Math.round((ev.loaded / ev.total) * 100);
        }),
        filter(ev => ev.type === HttpEventType.Response),
        map(ev => (ev as { body: Project3DModel }).body),
        last()
      ));
      await this.processUpload(model, buffer);
    } catch (e) {
      this.showNotice('error', this.errorText(e));
      // keep showing the previous version when the new one failed
      this.models = await firstValueFrom(this.api.models(this.projectId)).catch(() => this.models);
      this.phase = this.cad ? 'ready' : 'empty';
    }
  }

  deleteActiveModel(): void {
    if (!this.activeModel || !confirm(this.t('fourD.confirm.delete', { version: this.activeModel.versionNumber }))) return;
    this.stopPlay();
    this.busy = true;
    this.api.deleteModel(this.projectId, this.activeModel.id).subscribe({
      next: async () => {
        this.busy = false;
        this.cad = null;
        this.index = null;
        this.activeModel = null;
        this.rows = [];
        this.visibleRows = [];
        try {
          this.models = await firstValueFrom(this.api.models(this.projectId));
          if (!this.models.length) this.zone.runOutsideAngular(() => this.viewer?.load({
            keys: [], names: [], parents: new Int32Array(0), partOf: new Int32Array(0),
            worldMatrices: new Float32Array(0), parts: [], lengthUnit: 'm', upAxis: 'y', importer: 'gltf', warnings: []
          }));
          await this.openBestModel();
        } catch (e) {
          this.fail(e);
        }
      },
      error: e => { this.busy = false; this.showNotice('error', this.errorText(e)); }
    });
  }

  get archivedCount(): number {
    return this.models.filter(m => m.status === 'ARCHIVED').length;
  }

  backToSchedule(): void {
    void this.router.navigate(['/gm/projects', this.projectId, 'schedule']);
  }

  // ------------------------------------------------------------------ helpers

  taskLabel(task: PlanTask): string {
    return task.wbsCode ? `${task.wbsCode} · ${task.name}` : task.name;
  }

  /** Non-breaking spaces showing the WBS level inside a native <select>. */
  taskIndent(task: PlanTask): string {
    return '\u00a0\u00a0\u00a0'.repeat(Math.min(task.depth, 8));
  }

  formatBytes(bytes: number): string {
    return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.translate.instant(key, params);
  }

  private showNotice(kind: 'info' | 'error', text: string): void {
    this.notice = { kind, text };
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => { this.notice = null; }, kind === 'error' ? 8000 : 4000);
  }

  private errorText(e: unknown): string {
    if (e instanceof HttpErrorResponse) {
      if (e.status === 0) return this.t('fourD.error.network');
      if (e.status === 403) return this.t('fourD.error.forbidden');
      const body = e.error;
      if (body && typeof body === 'object' && 'message' in body && body.message) return String(body.message);
      if (e.status === 413) return this.t('fourD.error.size', { max: Math.round((this.config?.maxUploadBytes ?? 0) / 1048576) });
      return this.t('fourD.error.generic');
    }
    return e instanceof Error ? e.message : String(e);
  }
}
