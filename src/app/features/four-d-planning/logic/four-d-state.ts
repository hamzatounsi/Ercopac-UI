import { DisplayState } from '../viewer/cad-viewer';
import { AssemblyIndex } from './assembly-index';

/** Gantt task as used by the 4D views (planned dates as epoch days, end inclusive). */
export interface PlanTask {
  id: number;
  name: string;
  wbsCode: string | null;
  isSummary: boolean;
  startDay: number | null;
  endDay: number | null;
  percentComplete: number | null;
  depth: number;
}

export const DAY_MS = 86_400_000;

/** 'YYYY-MM-DD' -> days since 1970-01-01 (UTC), or null. */
export function toDay(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS) : null;
}

export function dayToDate(day: number): Date {
  return new Date(Math.floor(day) * DAY_MS);
}

/**
 * Effective task of every node: its own assignment, otherwise the nearest assigned ancestor's.
 * Parents precede children, so one forward pass is enough.
 */
export function effectiveTasks(index: AssemblyIndex, explicit: Int32Array): Int32Array {
  const eff = new Int32Array(index.count);
  for (let i = 0; i < index.count; i++) {
    const p = index.parents[i];
    eff[i] = explicit[i] >= 0 ? explicit[i] : (p >= 0 ? eff[p] : -1);
  }
  return eff;
}

/** Flags propagated to the whole subtree (hidden, isolated, selected). */
export function propagate(index: AssemblyIndex, flags: Uint8Array): Uint8Array {
  const out = new Uint8Array(index.count);
  for (let i = 0; i < index.count; i++) {
    const p = index.parents[i];
    out[i] = flags[i] || (p >= 0 ? out[p] : 0);
  }
  return out;
}

export type TreeFilter = 'all' | 'assigned' | 'unassigned';

export interface ViewInputs {
  index: AssemblyIndex;
  effTask: Int32Array;
  tasks: Map<number, PlanTask>;
  hidden: Uint8Array;          // propagated
  isolated: Uint8Array | null; // propagated, null = no isolation
  selected: Uint8Array;        // propagated
  highlightTaskId: number | null;
  filter: TreeFilter;
  colorByAssignment: boolean;
  showUnassigned: boolean;
  /** Timeline cursor in (fractional) epoch days; null = model mode. */
  day: number | null;
}

/** DisplayState of every node for the viewer. */
export function computeStates(v: ViewInputs): Uint8Array {
  const n = v.index.count;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (v.hidden[i] || (v.isolated && !v.isolated[i])) { out[i] = DisplayState.Hidden; continue; }
    const taskId = v.effTask[i];
    const task = taskId >= 0 ? v.tasks.get(taskId) : undefined;
    const scheduled = !!task && task.startDay !== null && task.endDay !== null;

    if (v.day !== null) {
      if (!scheduled) {
        out[i] = v.showUnassigned ? DisplayState.Unassigned : DisplayState.Hidden;
        continue;
      }
      const t = task as PlanTask;
      if (v.day < (t.startDay as number)) { out[i] = DisplayState.Hidden; continue; }
      if (v.selected[i]) { out[i] = DisplayState.Selected; continue; }
      out[i] = v.day < (t.endDay as number) + 1 ? DisplayState.Active : DisplayState.Base;
      continue;
    }

    if (v.selected[i]) { out[i] = DisplayState.Selected; continue; }
    if (v.highlightTaskId !== null) {
      out[i] = taskId === v.highlightTaskId ? DisplayState.Highlight : DisplayState.Dim;
      continue;
    }
    const assigned = taskId >= 0;
    if ((v.filter === 'assigned' && !assigned) || (v.filter === 'unassigned' && assigned)) {
      out[i] = DisplayState.Dim;
      continue;
    }
    out[i] = v.colorByAssignment ? (assigned ? DisplayState.Assigned : DisplayState.Unassigned) : DisplayState.Base;
  }
  return out;
}

export interface TaskLoad {
  task: PlanTask;
  /** Geometry occurrences installed by this task. */
  components: number;
}

/** Tasks that carry geometry, with their occurrence counts. */
export function taskLoads(index: AssemblyIndex, effTask: Int32Array, tasks: Map<number, PlanTask>): TaskLoad[] {
  const counts = new Map<number, number>();
  for (let i = 0; i < index.count; i++) {
    if (!index.hasGeometry(i) || effTask[i] < 0) continue;
    counts.set(effTask[i], (counts.get(effTask[i]) ?? 0) + 1);
  }
  const out: TaskLoad[] = [];
  for (const [id, components] of counts) {
    const task = tasks.get(id);
    if (task) out.push({ task, components });
  }
  return out.sort((a, b) => (a.task.startDay ?? 1e9) - (b.task.startDay ?? 1e9) || a.task.id - b.task.id);
}

export interface TimelineSnapshot {
  /** Planned (simulated) share of linked components installed at the cursor, 0..100. */
  plannedPercent: number;
  /** Recorded % complete from the Gantt, weighted by linked components, 0..100 (not time-dependent). */
  recordedPercent: number | null;
  active: { task: PlanTask; plannedPercent: number }[];
  installed: number;
  total: number;
}

/** Planned progress at a timeline day, kept apart from the progress recorded in the Gantt. */
export function snapshot(loads: TaskLoad[], day: number): TimelineSnapshot {
  let total = 0;
  let installed = 0;
  let recordedWeighted = 0;
  let recordedWeight = 0;
  const active: { task: PlanTask; plannedPercent: number }[] = [];
  for (const { task, components } of loads) {
    if (task.startDay === null || task.endDay === null) continue;
    total += components;
    const span = task.endDay + 1 - task.startDay;
    const f = day <= task.startDay ? 0 : day >= task.endDay + 1 ? 1 : (day - task.startDay) / Math.max(span, 1);
    installed += f * components;
    if (f > 0 && f < 1) active.push({ task, plannedPercent: Math.round(f * 100) });
    if (task.percentComplete !== null) {
      recordedWeighted += task.percentComplete * components;
      recordedWeight += components;
    }
  }
  return {
    plannedPercent: total ? Math.round((installed / total) * 100) : 0,
    recordedPercent: recordedWeight ? Math.round(recordedWeighted / recordedWeight) : null,
    active,
    installed: Math.round(installed),
    total
  };
}
