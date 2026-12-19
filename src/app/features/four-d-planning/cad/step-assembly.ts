/**
 * Lightweight STEP (ISO 10303-21, AP203/AP214/AP242) assembly reader.
 *
 * OCCT's XCAF transfer flattens every assembly occurrence into its own world-space mesh. For large
 * assemblies (the reference sorter has 331 unique solids but 31 000+ occurrences) that is both very
 * slow and very memory hungry. This reader only walks the product structure:
 *
 *   PRODUCT_DEFINITION  <- NEXT_ASSEMBLY_USAGE_OCCURRENCE -> PRODUCT_DEFINITION
 *   NAUO <- PRODUCT_DEFINITION_SHAPE <- CONTEXT_DEPENDENT_SHAPE_REPRESENTATION -> placement
 *   PRODUCT_DEFINITION <- PRODUCT_DEFINITION_SHAPE <- SHAPE_DEFINITION_REPRESENTATION -> geometry
 *
 * and returns:
 *  - one "part" per product definition that carries geometry, as a small standalone STEP text that
 *    OCCT tessellates once (repeated geometry is therefore meshed once and drawn instanced);
 *  - the expanded occurrence tree with a stable key per node and the world matrix (metres) of every
 *    node that references a part.
 *
 * Pure TypeScript with no DOM dependency: it runs in the CAD Web Worker and in Node tests.
 */

export type StepArg = string | number | null | StepRef | StepTyped | StepArg[];
export interface StepRef { r: number; }
export interface StepTyped { t: string; v: StepArg[]; }

export interface StepPart {
  /** Product definition entity id, unique within the file. */
  pdId: number;
  name: string;
  /** sRGB 0..1 colour resolved from STYLED_ITEM, when the file defines one. */
  color: [number, number, number] | null;
  /** Standalone STEP text holding only this part's geometry representations. */
  stepText: string;
}

export interface StepAssembly {
  /** Node arrays (index = node index, parents always precede children). */
  keys: string[];
  names: string[];
  parents: Int32Array;
  /** Index into parts, or -1. */
  partOf: Int32Array;
  /** 16 floats (column-major, metres) per node; only meaningful where partOf >= 0. */
  worldMatrices: Float32Array;
  parts: StepPart[];
  lengthUnit: string;
  warnings: string[];
}

export class StepAssemblyError extends Error {}

const MAX_NODES = 400_000;

// ---------------------------------------------------------------- entity index

class EntityIndex {
  readonly text: string;
  private start = new Int32Array(1 << 16);
  private end = new Int32Array(1 << 16);
  private typeName: (string | undefined)[] = [];
  readonly byType = new Map<string, number[]>();
  readonly complexIds: number[] = [];
  schema = "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));";
  private argCache = new Map<number, StepArg[]>();

  constructor(text: string) {
    this.text = text;
    const schema = /FILE_SCHEMA\s*\([^;]*\);/i.exec(text.slice(0, 20000));
    if (schema) this.schema = schema[0];
    const data = text.search(/\bDATA\s*;/i);
    if (data < 0) throw new StepAssemblyError('Not a STEP file: no DATA section.');
    this.scan(data + 5);
  }

  private grow(id: number): void {
    let size = this.start.length;
    while (size <= id) size *= 2;
    if (size === this.start.length) return;
    const s = new Int32Array(size); s.set(this.start); this.start = s;
    const e = new Int32Array(size); e.set(this.end); this.end = e;
  }

  private scan(from: number): void {
    const t = this.text;
    const n = t.length;
    let i = from;
    while (i < n) {
      const c = t.charCodeAt(i);
      if (c === 35 /* # */) {
        let j = i + 1;
        let id = 0;
        while (j < n) { const d = t.charCodeAt(j) - 48; if (d < 0 || d > 9) break; id = id * 10 + d; j++; }
        while (j < n && t.charCodeAt(j) !== 61 /* = */) j++;
        const s = j + 1;
        let k = s;
        let inString = false;
        for (; k < n; k++) {
          const ch = t.charCodeAt(k);
          if (inString) { if (ch === 39) inString = false; }      // '' escapes toggle twice: fine
          else if (ch === 39) inString = true;
          else if (ch === 59 /* ; */) break;
        }
        this.grow(id);
        this.start[id] = s;
        this.end[id] = k;
        const type = this.readType(s, k);
        this.typeName[id] = type;
        if (type === '') this.complexIds.push(id);
        else {
          let list = this.byType.get(type);
          if (!list) { list = []; this.byType.set(type, list); }
          list.push(id);
        }
        i = k + 1;
      } else if (c === 69 /* E */ && t.startsWith('ENDSEC', i)) {
        break;
      } else if (c === 47 /* / */ && t.charCodeAt(i + 1) === 42 /* * */) {
        const close = t.indexOf('*/', i + 2);
        i = close < 0 ? n : close + 2;
      } else {
        i++;
      }
    }
  }

  private readType(s: number, e: number): string {
    const t = this.text;
    let i = s;
    while (i < e && t.charCodeAt(i) <= 32) i++;
    if (t.charCodeAt(i) === 40 /* ( */) return '';
    const b = i;
    while (i < e) { const c = t.charCodeAt(i); if (c === 40 || c <= 32) break; i++; }
    return t.slice(b, i).toUpperCase();
  }

  has(id: number): boolean { return id > 0 && id < this.start.length && this.end[id] > 0; }
  type(id: number): string { return this.typeName[id] ?? ''; }
  raw(id: number): string { return this.text.slice(this.start[id], this.end[id]); }

  /** Arguments of a simple entity. */
  args(id: number): StepArg[] {
    const cached = this.argCache.get(id);
    if (cached) return cached;
    if (!this.has(id)) return [];
    const raw = this.raw(id);
    const open = raw.indexOf('(');
    const parsed = open < 0 ? [] : (new ArgParser(raw, open).parseList());
    if (this.argCache.size < 200_000) this.argCache.set(id, parsed);
    return parsed;
  }

  /** Parts of a complex entity: TYPE -> arguments. */
  complex(id: number): Map<string, StepArg[]> {
    const out = new Map<string, StepArg[]>();
    if (!this.has(id)) return out;
    const raw = this.raw(id);
    const p = new ArgParser(raw, raw.indexOf('(') + 1);
    for (;;) {
      p.skipWs();
      if (p.pos >= raw.length || raw[p.pos] === ')') break;
      const name = p.readKeyword();
      p.skipWs();
      out.set(name, raw[p.pos] === '(' ? p.parseList() : []);
    }
    return out;
  }

  /** Every #id referenced in an entity's text. */
  refs(id: number): number[] {
    const out: number[] = [];
    const raw = this.raw(id);
    const re = /#(\d+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw))) out.push(+m[1]);
    return out;
  }
}

class ArgParser {
  constructor(private readonly s: string, public pos: number) {}

  skipWs(): void { while (this.pos < this.s.length && this.s.charCodeAt(this.pos) <= 32) this.pos++; }

  readKeyword(): string {
    const b = this.pos;
    while (this.pos < this.s.length && /[A-Za-z0-9_]/.test(this.s[this.pos])) this.pos++;
    return this.s.slice(b, this.pos).toUpperCase();
  }

  parseList(): StepArg[] {
    const out: StepArg[] = [];
    this.pos++; // (
    for (;;) {
      this.skipWs();
      const c = this.s[this.pos];
      if (c === undefined) return out;
      if (c === ')') { this.pos++; return out; }
      if (c === ',') { this.pos++; continue; }
      out.push(this.parseValue());
    }
  }

  private parseValue(): StepArg {
    const s = this.s;
    const c = s[this.pos];
    if (c === "'") {
      let r = '';
      this.pos++;
      for (;;) {
        const q = s.indexOf("'", this.pos);
        if (q < 0) { r += s.slice(this.pos); this.pos = s.length; return r; }
        r += s.slice(this.pos, q);
        if (s[q + 1] === "'") { r += "'"; this.pos = q + 2; } else { this.pos = q + 1; return decodeStepString(r); }
      }
    }
    if (c === '#') {
      this.pos++;
      const b = this.pos;
      while (this.pos < s.length && s.charCodeAt(this.pos) >= 48 && s.charCodeAt(this.pos) <= 57) this.pos++;
      return { r: +s.slice(b, this.pos) };
    }
    if (c === '(') return this.parseList();
    if (c === '$' || c === '*') { this.pos++; return null; }
    if (c === '.') {
      const e = s.indexOf('.', this.pos + 1);
      const v = s.slice(this.pos, e + 1);
      this.pos = e + 1;
      return v;
    }
    if (/[A-Za-z_]/.test(c)) {
      const t = this.readKeyword();
      this.skipWs();
      return { t, v: s[this.pos] === '(' ? this.parseList() : [] };
    }
    const b = this.pos;
    while (this.pos < s.length && !/[,)\s]/.test(s[this.pos])) this.pos++;
    return Number(s.slice(b, this.pos));
  }
}

/** Decodes the ISO 10303-21 \X2\...\X0\ and \X\hh escapes used for non-ASCII names. */
function decodeStepString(v: string): string {
  if (v.indexOf('\\') < 0) return v;
  return v
    .replace(/\\X2\\([0-9A-Fa-f]+)\\X0\\/g, (_, hex: string) => {
      let r = '';
      for (let i = 0; i + 4 <= hex.length; i += 4) r += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
      return r;
    })
    .replace(/\\X\\([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\S\\(.)/g, (_, ch: string) => String.fromCharCode(ch.charCodeAt(0) + 128));
}

/**
 * STEP files are read byte-for-byte (latin1) so offsets and part extracts stay exact. Names are then
 * reinterpreted as UTF-8, repeatedly, which also repairs names an exporter encoded twice ("Â·" -> "·").
 */
export function repairText(value: string): string {
  let s = value;
  for (let pass = 0; pass < 3; pass++) {
    if (!/[\u00C2-\u00F4][\u0080-\u00BF]/.test(s) || /[^\u0000-\u00FF]/.test(s)) break;
    const bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    try { s = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { break; }
  }
  return s;
}

const ref = (a: StepArg | undefined): number => (a && typeof a === 'object' && !Array.isArray(a) && 'r' in a ? a.r : 0);
const str = (a: StepArg | undefined): string => (typeof a === 'string' ? a : '');
const list = (a: StepArg | undefined): StepArg[] => (Array.isArray(a) ? a : []);

// ---------------------------------------------------------------- matrices (column-major 4x4)

type Mat = Float64Array;
const identity = (): Mat => { const m = new Float64Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };

function mul(a: Mat, b: Mat): Mat {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

/** Inverse of a rigid (rotation + translation) matrix. */
function invRigid(m: Mat): Mat {
  const o = identity();
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[c * 4 + r] = m[r * 4 + c];
  for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
  return o;
}

// ---------------------------------------------------------------- reader

export function readStepAssembly(text: string): StepAssembly {
  const ix = new EntityIndex(text);
  const warnings: string[] = [];
  const ids = (type: string): number[] => ix.byType.get(type) ?? [];

  // ---- units: factor (to metres) per representation context
  const unitCache = new Map<number, number>();
  const unitFactor = (unitId: number, depth = 0): number => {
    if (!ix.has(unitId) || depth > 5) return NaN;
    const parts = ix.type(unitId) === '' ? ix.complex(unitId) : new Map([[ix.type(unitId), ix.args(unitId)]]);
    if (!parts.has('LENGTH_UNIT') && ix.type(unitId) === '') return NaN;
    const si = parts.get('SI_UNIT');
    if (si) {
      if (str(si[1]).toUpperCase() !== '.METRE.') return NaN;
      const prefix: Record<string, number> = { '.MILLI.': 1e-3, '.CENTI.': 1e-2, '.DECI.': 1e-1, '.KILO.': 1e3, '.MICRO.': 1e-6 };
      return prefix[str(si[0]).toUpperCase()] ?? 1;
    }
    const cbu = parts.get('CONVERSION_BASED_UNIT');
    if (cbu) {
      const measure = ref(cbu[1]);
      const ma = ix.args(measure);
      const v = ma[0];
      const value = typeof v === 'number' ? v : (v && typeof v === 'object' && 't' in v && typeof v.v[0] === 'number' ? v.v[0] : NaN);
      return value * unitFactor(ref(ma[1]), depth + 1);
    }
    return NaN;
  };
  const contextFactor = (ctxId: number): number => {
    const hit = unitCache.get(ctxId);
    if (hit !== undefined) return hit;
    let f = 1e-3;
    if (ix.type(ctxId) === '') {
      const g = ix.complex(ctxId).get('GLOBAL_UNIT_ASSIGNED_CONTEXT');
      for (const u of list(g?.[0])) {
        const v = unitFactor(ref(u));
        if (Number.isFinite(v)) { f = v; break; }
      }
    }
    unitCache.set(ctxId, f);
    return f;
  };
  const repFactor = (repId: number): number => contextFactor(ref(ix.args(repId)[2]));

  // ---- placements
  const placement = (axisId: number, factor: number): Mat => {
    const m = identity();
    if (ix.type(axisId) !== 'AXIS2_PLACEMENT_3D') return m;
    const a = ix.args(axisId);
    const vec = (id: number, def: number[]): number[] => {
      const v = list(ix.args(id)[1]).map(Number);
      return v.length >= 3 && v.every(Number.isFinite) ? v.slice(0, 3) : def;
    };
    const loc = vec(ref(a[1]), [0, 0, 0]);
    let z = ref(a[2]) ? vec(ref(a[2]), [0, 0, 1]) : [0, 0, 1];
    let x = ref(a[3]) ? vec(ref(a[3]), [1, 0, 0]) : [1, 0, 0];
    const norm = (v: number[]): number[] => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    z = norm(z);
    const d = x[0] * z[0] + x[1] * z[1] + x[2] * z[2];
    x = norm([x[0] - d * z[0], x[1] - d * z[1], x[2] - d * z[2]]);
    if (!Number.isFinite(x[0]) || Math.hypot(x[0], x[1], x[2]) < 0.5) x = Math.abs(z[0]) < 0.9 ? norm([1 - z[0] * z[0], -z[0] * z[1], -z[0] * z[2]]) : norm([-z[1] * z[0], 1 - z[1] * z[1], -z[1] * z[2]]);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    m.set([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, loc[0] * factor, loc[1] * factor, loc[2] * factor, 1]);
    return m;
  };

  // ---- product definitions and their names
  const pdName = (pdId: number): string => {
    const formation = ref(ix.args(pdId)[2]);
    const product = ref(ix.args(formation)[2]);
    const pa = ix.args(product);
    return repairText(str(pa[1]) || str(pa[0]) || `Part ${pdId}`).trim();
  };

  // PDS: definition -> PDS ids
  const pdsByDefinition = new Map<number, number>();
  for (const id of ids('PRODUCT_DEFINITION_SHAPE')) pdsByDefinition.set(ref(ix.args(id)[2]), id);

  // SDR: PDS -> shape representation
  const repByPds = new Map<number, number>();
  const sdrByPds = new Map<number, number>();
  for (const id of ids('SHAPE_DEFINITION_REPRESENTATION')) {
    const a = ix.args(id);
    repByPds.set(ref(a[0]), ref(a[1]));
    sdrByPds.set(ref(a[0]), id);
  }

  // CDSR: PDS(of NAUO) -> representation relationship
  const relByPds = new Map<number, number>();
  for (const id of ids('CONTEXT_DEPENDENT_SHAPE_REPRESENTATION')) {
    const a = ix.args(id);
    relByPds.set(ref(a[1]), ref(a[0]));
  }

  // Plain (non-transformed) representation relationships link a part SR to its geometry reps.
  // rep -> [other rep, relationship entity]
  const linkedReps = new Map<number, [number, number][]>();
  const link = (a: number, b: number, rel: number): void => {
    if (!a || !b) return;
    for (const [x, y] of [[a, b], [b, a]]) {
      let l = linkedReps.get(x);
      if (!l) { l = []; linkedReps.set(x, l); }
      l.push([y, rel]);
    }
  };
  for (const type of ['SHAPE_REPRESENTATION_RELATIONSHIP', 'REPRESENTATION_RELATIONSHIP']) {
    for (const id of ids(type)) {
      const a = ix.args(id);
      link(ref(a[2]), ref(a[3]), id);
    }
  }
  for (const id of ix.complexIds) {
    const c = ix.complex(id);
    const rr = c.get('REPRESENTATION_RELATIONSHIP');
    if (rr && !c.has('REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION')) link(ref(rr[2]), ref(rr[3]), id);
  }

  // ---- colours: styled geometric item -> rgb
  const colorOfItem = new Map<number, [number, number, number]>();
  const predefined: Record<string, [number, number, number]> = {
    red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1], yellow: [1, 1, 0], magenta: [1, 0, 1],
    cyan: [0, 1, 1], black: [0, 0, 0], white: [1, 1, 1]
  };
  const findColour = (styles: number[]): [number, number, number] | null => {
    const seen = new Set<number>();
    const queue = [...styles];
    while (queue.length && seen.size < 64) {
      const id = queue.shift() as number;
      if (seen.has(id) || !ix.has(id)) continue;
      seen.add(id);
      const type = ix.type(id);
      if (type === 'COLOUR_RGB') {
        const a = ix.args(id);
        return [Number(a[1]), Number(a[2]), Number(a[3])];
      }
      if (type === 'DRAUGHTING_PRE_DEFINED_COLOUR') return predefined[str(ix.args(id)[0]).toLowerCase()] ?? null;
      queue.push(...ix.refs(id));
    }
    return null;
  };
  for (const type of ['STYLED_ITEM', 'OVER_RIDING_STYLED_ITEM']) {
    for (const id of ids(type)) {
      const a = ix.args(id);
      const item = ref(a[2]);
      if (!item || colorOfItem.has(item)) continue;
      const c = findColour(list(a[1]).map(ref));
      if (c) colorOfItem.set(item, c);
    }
  }

  // ---- geometry representations of a product definition
  const NON_GEOMETRY = new Set(['AXIS2_PLACEMENT_3D', 'MAPPED_ITEM', 'CARTESIAN_POINT', 'DIRECTION']);
  const hasGeometryItems = (repId: number): boolean =>
    list(ix.args(repId)[1]).some(it => ix.has(ref(it)) && !NON_GEOMETRY.has(ix.type(ref(it))));
  const shapeRepOfPd = (pdId: number): number => repByPds.get(pdsByDefinition.get(pdId) ?? 0) ?? 0;
  /** Geometry representations of a product definition, and the entities that root them for OCCT. */
  const geometryOfPd = (pdId: number): { reps: number[]; seeds: number[] } => {
    const pds = pdsByDefinition.get(pdId) ?? 0;
    const sr = repByPds.get(pds) ?? 0;
    const sdr = sdrByPds.get(pds) ?? 0;
    if (!sr || !sdr) return { reps: [], seeds: [] };
    const reps: number[] = [];
    const seeds = [sdr];
    if (hasGeometryItems(sr)) reps.push(sr);
    for (const [other, rel] of linkedReps.get(sr) ?? []) {
      if (other !== sr && !reps.includes(other) && hasGeometryItems(other)) { reps.push(other); seeds.push(rel); }
    }
    return { reps, seeds };
  };

  // ---- assembly graph
  const nauos = ids('NEXT_ASSEMBLY_USAGE_OCCURRENCE');
  if (!nauos.length) throw new StepAssemblyError('The file has no assembly structure (NEXT_ASSEMBLY_USAGE_OCCURRENCE).');
  const childrenOf = new Map<number, number[]>();
  const isChild = new Set<number>();
  for (const id of nauos) {
    const a = ix.args(id);
    const parent = ref(a[3]);
    const child = ref(a[4]);
    if (!parent || !child) continue;
    let l = childrenOf.get(parent);
    if (!l) { l = []; childrenOf.set(parent, l); }
    l.push(id);
    isChild.add(child);
  }
  const roots = ids('PRODUCT_DEFINITION').filter(pd => !isChild.has(pd) && childrenOf.has(pd));
  if (!roots.length) throw new StepAssemblyError('No root assembly found in the STEP product structure.');

  // local matrix of an occurrence (child -> parent), metres
  let missingPlacements = 0;
  const localMatrix = new Map<number, Mat>();
  const occurrenceMatrix = (nauo: number): Mat => {
    const hit = localMatrix.get(nauo);
    if (hit) return hit;
    let m = identity();
    const a = ix.args(nauo);
    const parentSr = shapeRepOfPd(ref(a[3]));
    const rel = relByPds.get(pdsByDefinition.get(nauo) ?? 0) ?? 0;
    if (rel && ix.type(rel) === '') {
      const c = ix.complex(rel);
      const rr = c.get('REPRESENTATION_RELATIONSHIP');
      const tr = ref(c.get('REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION')?.[0]);
      if (rr && tr && ix.type(tr) === 'ITEM_DEFINED_TRANSFORMATION') {
        const rep1 = ref(rr[2]);
        const rep2 = ref(rr[3]);
        const t = ix.args(tr);
        const item1 = ref(t[2]);
        const item2 = ref(t[3]);
        const f1 = repFactor(rep1);
        const f2 = repFactor(rep2);
        // rep_1 is normally the child; a few exporters write the parent first.
        m = rep1 === parentSr && rep2 !== parentSr
          ? mul(placement(item1, f1), invRigid(placement(item2, f2)))
          : mul(placement(item2, f2), invRigid(placement(item1, f1)));
      } else {
        missingPlacements++;
      }
    } else {
      missingPlacements++;
    }
    localMatrix.set(nauo, m);
    return m;
  };

  // ---- parts (one per product definition with geometry)
  const partIndexOfPd = new Map<number, number>();
  const parts: StepPart[] = [];
  const partOfPd = (pdId: number): number => {
    const hit = partIndexOfPd.get(pdId);
    if (hit !== undefined) return hit;
    const { reps, seeds } = geometryOfPd(pdId);
    let index = -1;
    if (reps.length) {
      let color: [number, number, number] | null = null;
      for (const rep of reps) {
        for (const it of list(ix.args(rep)[1])) {
          const c = colorOfItem.get(ref(it));
          if (c) { color = c; break; }
        }
        if (color) break;
      }
      index = parts.length;
      parts.push({ pdId, name: pdName(pdId), color, stepText: extractStep(ix, seeds) });
    }
    partIndexOfPd.set(pdId, index);
    return index;
  };

  // ---- expand the occurrence tree (depth first, iterative)
  const keys: string[] = [];
  const names: string[] = [];
  const parentsArr: number[] = [];
  const partArr: number[] = [];
  const worlds: number[] = [];
  const pushNode = (key: string, name: string, parent: number, pd: number, world: Mat): number => {
    if (keys.length >= MAX_NODES) {
      throw new StepAssemblyError(`The assembly expands to more than ${MAX_NODES.toLocaleString()} occurrences; it is too large for the web viewer.`);
    }
    const index = keys.length;
    keys.push(key);
    names.push(name);
    parentsArr.push(parent);
    const part = partOfPd(pd);
    partArr.push(part);
    if (part >= 0) for (let i = 0; i < 16; i++) worlds.push(world[i]);
    else for (let i = 0; i < 16; i++) worlds.push(0);
    return index;
  };

  interface Frame { pd: number; index: number; key: string; world: Mat; depth: number; ancestors: Set<number>; }
  const stack: Frame[] = [];
  for (const root of roots) {
    const index = pushNode(`p${root}`, pdName(root), -1, root, identity());
    stack.push({ pd: root, index, key: `p${root}`, world: identity(), depth: 0, ancestors: new Set([root]) });
    while (stack.length) {
      const f = stack.pop() as Frame;
      const children = childrenOf.get(f.pd) ?? [];
      // push in reverse so that the first child is processed first (keeps file order)
      const created: Frame[] = [];
      for (const nauo of children) {
        const child = ref(ix.args(nauo)[4]);
        if (f.ancestors.has(child)) { warnings.push(`Cyclic assembly reference ignored at #${nauo}.`); continue; }
        const world = mul(f.world, occurrenceMatrix(nauo));
        const key = `${f.key}/${nauo}`;
        const index = pushNode(key, pdName(child), f.index, child, world);
        if (childrenOf.has(child)) {
          const anc = new Set(f.ancestors); anc.add(child);
          created.push({ pd: child, index, key, world, depth: f.depth + 1, ancestors: anc });
        }
      }
      for (let i = created.length - 1; i >= 0; i--) stack.push(created[i]);
    }
  }

  if (missingPlacements) warnings.push(`${missingPlacements} occurrence(s) had no readable placement and were placed at their parent's origin.`);
  if (!parts.length) throw new StepAssemblyError('No solid geometry was found in the assembly.');

  const rootRep = shapeRepOfPd(roots[0]);
  const f = rootRep ? repFactor(rootRep) : 1e-3;
  const lengthUnit = f === 1e-3 ? 'mm' : f === 1 ? 'm' : f === 1e-2 ? 'cm' : Math.abs(f - 0.0254) < 1e-9 ? 'in' : `${f} m`;

  return {
    keys,
    names,
    parents: Int32Array.from(parentsArr),
    partOf: Int32Array.from(partArr),
    worldMatrices: Float32Array.from(worlds),
    parts,
    lengthUnit,
    warnings
  };
}

/**
 * Builds a standalone STEP file holding one part: its SHAPE_DEFINITION_REPRESENTATION (which roots the
 * product, product definition and shape representation) plus the relationships to its geometry
 * representations, with every entity they reference.
 */
function extractStep(ix: EntityIndex, seeds: number[]): string {
  const seen = new Set<number>();
  const stack = [...seeds];
  while (stack.length) {
    const id = stack.pop() as number;
    if (seen.has(id) || !ix.has(id)) continue;
    seen.add(id);
    for (const r of ix.refs(id)) if (!seen.has(r)) stack.push(r);
  }
  const sorted = [...seen].sort((a, b) => a - b);
  let out = "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Projectum part extract'),'2;1');\n" +
    "FILE_NAME('part.stp','',(''),(''),'','','');\n" + ix.schema + '\nENDSEC;\nDATA;\n';
  for (const id of sorted) out += `#${id}=${ix.raw(id).trim()};\n`;
  return out + 'ENDSEC;\nEND-ISO-10303-21;\n';
}
