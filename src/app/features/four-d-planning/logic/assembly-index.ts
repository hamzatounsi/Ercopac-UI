import { CadModelData } from '../cad/cad-model';

export interface TreeRow {
  node: number;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** Extra context shown in flat (search / filter) lists. */
  context?: string;
}

/**
 * Navigation structure over a CadModelData: children (CSR), depth-first preorder so a subtree is a
 * contiguous slice, and the number of geometry occurrences below each node. Parents always have a
 * smaller index than their children, which every importer guarantees.
 */
export class AssemblyIndex {
  readonly count: number;
  readonly parents: Int32Array;
  readonly depth: Uint16Array;
  readonly preorder: Int32Array;
  /** Position of each node in preorder; its subtree is preorder[pre[n] .. subtreeEnd[n]). */
  readonly pre: Int32Array;
  readonly subtreeEnd: Int32Array;
  /** Geometry occurrences in the subtree (self included). */
  readonly geometryCount: Int32Array;
  readonly keyToNode = new Map<string, number>();
  readonly roots: number[] = [];
  private readonly childStart: Int32Array;
  private readonly childList: Int32Array;

  constructor(readonly model: CadModelData) {
    const n = model.keys.length;
    this.count = n;
    this.parents = model.parents;
    const counts = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) {
      const p = model.parents[i];
      if (p >= 0) counts[p + 1]++;
      else this.roots.push(i);
      this.keyToNode.set(model.keys[i], i);
    }
    for (let i = 0; i < n; i++) counts[i + 1] += counts[i];
    this.childStart = counts;
    this.childList = new Int32Array(Math.max(0, counts[n]));
    const fill = counts.slice(0, n);
    for (let i = 0; i < n; i++) {
      const p = model.parents[i];
      if (p >= 0) this.childList[fill[p]++] = i;
    }

    this.depth = new Uint16Array(n);
    this.geometryCount = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const p = model.parents[i];
      this.depth[i] = p >= 0 ? this.depth[p] + 1 : 0;
    }
    for (let i = n - 1; i >= 0; i--) {
      if (model.partOf[i] >= 0) this.geometryCount[i]++;
      const p = model.parents[i];
      if (p >= 0) this.geometryCount[p] += this.geometryCount[i];
    }

    this.preorder = new Int32Array(n);
    this.pre = new Int32Array(n);
    this.subtreeEnd = new Int32Array(n);
    let cursor = 0;
    const stack: number[] = [];
    for (let r = this.roots.length - 1; r >= 0; r--) stack.push(this.roots[r]);
    while (stack.length) {
      const node = stack.pop() as number;
      this.pre[node] = cursor;
      this.preorder[cursor++] = node;
      const kids = this.children(node);
      for (let k = kids.length - 1; k >= 0; k--) stack.push(kids[k]);
    }
    for (let i = n - 1; i >= 0; i--) {
      const node = this.preorder[i];
      const kids = this.children(node);
      this.subtreeEnd[node] = kids.length ? this.subtreeEnd[kids[kids.length - 1]] : i + 1;
    }
  }

  children(node: number): Int32Array {
    return this.childList.subarray(this.childStart[node], this.childStart[node + 1]);
  }

  hasGeometry(node: number): boolean {
    return this.model.partOf[node] >= 0;
  }

  /** Geometry occurrences under the given nodes (deduplicated). */
  geometryUnder(nodes: Iterable<number>): number[] {
    const out = new Set<number>();
    for (const node of nodes) {
      for (let i = this.pre[node]; i < this.subtreeEnd[node]; i++) {
        const d = this.preorder[i];
        if (this.model.partOf[d] >= 0) out.add(d);
      }
    }
    return [...out];
  }

  /** Path of names from the root, for tooltips and flat lists. */
  path(node: number, separator = ' › '): string {
    const names: string[] = [];
    for (let n = this.parents[node]; n >= 0; n = this.parents[n]) names.push(this.model.names[n]);
    return names.reverse().join(separator);
  }

  /** Visible rows of the tree for a set of expanded nodes. */
  rows(expanded: Set<number>): TreeRow[] {
    const out: TreeRow[] = [];
    const visit = (node: number): void => {
      const kids = this.children(node);
      const open = expanded.has(node);
      out.push({ node, depth: this.depth[node], hasChildren: kids.length > 0, expanded: open });
      if (open) for (const k of kids) visit(k);
    };
    for (const r of this.roots) visit(r);
    return out;
  }

  /** Expands every ancestor of a node, so it becomes visible in the tree. */
  reveal(node: number, expanded: Set<number>): void {
    for (let n = this.parents[node]; n >= 0; n = this.parents[n]) expanded.add(n);
  }
}
