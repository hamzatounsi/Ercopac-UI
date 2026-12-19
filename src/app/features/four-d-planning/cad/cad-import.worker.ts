/// <reference lib="webworker" />
/**
 * STEP import off the UI thread.
 *
 * 1. readStepAssembly walks the product structure (fast, pure TypeScript) and extracts one small
 *    STEP text per unique part.
 * 2. OCCT (occt-import-js, WebAssembly) tessellates each unique part once.
 * 3. The worker posts geometry + occurrence matrices back with transferable buffers.
 *
 * Files without a readable assembly structure fall back to OCCT's full import (one mesh per
 * occurrence, no instancing).
 */
import { CadModelData, CadPartGeometry, CadWorkerRequest, CadWorkerResponse, transferablesOf } from './cad-model';
import { readStepAssembly, repairText, StepAssemblyError } from './step-assembly';

interface OcctMesh {
  name?: string;
  color?: [number, number, number];
  attributes: { position: { array: ArrayLike<number> }; normal?: { array: ArrayLike<number> } };
  index?: { array: ArrayLike<number> };
}
interface OcctNode { name?: string; meshes?: number[]; children?: OcctNode[]; }
interface OcctResult { success: boolean; root?: OcctNode; meshes: OcctMesh[]; }
interface Occt { ReadStepFile(content: Uint8Array, params: Record<string, unknown> | null): OcctResult; }
type OcctFactory = (overrides: { locateFile: (path: string) => string }) => Promise<Occt>;

const MESH_PARAMS = {
  linearUnit: 'meter',
  linearDeflectionType: 'bounding_box_ratio',
  linearDeflection: 0.002,
  angularDeflectionType: 'angle',
  angularDeflection: 0.5
};

let occtPromise: Promise<Occt> | null = null;

/** Loads the Emscripten glue (classic script) inside this module worker, then the WASM binary. */
function loadOcct(baseUrl: string): Promise<Occt> {
  if (!occtPromise) {
    occtPromise = (async () => {
      const response = await fetch(baseUrl + 'occt-import-js.js');
      if (!response.ok) throw new Error('The CAD kernel could not be downloaded.');
      const source = await response.text();
      // eslint-disable-next-line no-new-func
      const factory = new Function(`${source}\n;return occtimportjs;`)() as OcctFactory;
      return factory({ locateFile: (path: string) => baseUrl + path });
    })().catch(e => {
      occtPromise = null;
      throw e;
    });
  }
  return occtPromise;
}

const post = (message: CadWorkerResponse, transfer: Transferable[] = []): void =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(message, transfer);

addEventListener('message', async ({ data }: MessageEvent<CadWorkerRequest>) => {
  if (!data || data.type !== 'import') return;
  try {
    const ext = (data.fileName.split('.').pop() || '').toLowerCase();
    if (ext !== 'stp' && ext !== 'step') throw new Error('Only STEP files are imported by the CAD worker.');
    post({ type: 'progress', progress: { stage: 'parse' } });
    const occt = loadOcct(data.occtBaseUrl);
    // One character per byte keeps offsets and part extracts byte-exact.
    const text = bytesToLatin1(new Uint8Array(data.buffer));
    let model: CadModelData;
    try {
      model = await importAssembly(text, await occt);
    } catch (e) {
      if (!(e instanceof StepAssemblyError)) throw e;
      model = importWithOcct(new Uint8Array(data.buffer), await occt, e.message);
    }
    post({ type: 'result', model }, transferablesOf(model));
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
});

async function importAssembly(text: string, occt: Occt): Promise<CadModelData> {
  const asm = readStepAssembly(text);
  const parts: CadPartGeometry[] = [];
  const total = asm.parts.length;
  let failed = 0;
  for (let i = 0; i < total; i++) {
    const part = asm.parts[i];
    const latin1 = part.stepText;
    // stepText holds raw bytes as latin1 characters: write them back byte for byte
    const bytes = new Uint8Array(latin1.length);
    for (let k = 0; k < latin1.length; k++) bytes[k] = latin1.charCodeAt(k) & 0xff;
    let geometry: CadPartGeometry | null = null;
    try {
      const result = occt.ReadStepFile(bytes, MESH_PARAMS);
      if (result && result.success && result.meshes.length) geometry = mergeMeshes(part.name, result.meshes, part.color);
    } catch {
      geometry = null;
    }
    if (!geometry) {
      failed++;
      geometry = emptyPart(part.name);
    }
    parts.push(geometry);
    part.stepText = '';
    if (i % 8 === 0 || i === total - 1) post({ type: 'progress', progress: { stage: 'mesh', done: i + 1, total } });
  }
  const warnings = [...asm.warnings];
  if (failed) warnings.push(`${failed} part(s) could not be tessellated and are not displayed.`);
  return {
    keys: asm.keys,
    names: asm.names,
    parents: asm.parents,
    partOf: asm.partOf,
    worldMatrices: asm.worldMatrices,
    parts,
    lengthUnit: asm.lengthUnit,
    upAxis: 'z',
    importer: 'step-assembly',
    warnings
  };
}

/** Full OCCT import: every occurrence becomes its own world-space part (no instancing). */
function importWithOcct(bytes: Uint8Array, occt: Occt, reason: string): CadModelData {
  post({ type: 'progress', progress: { stage: 'mesh', done: 0, total: 1 } });
  const result = occt.ReadStepFile(bytes, MESH_PARAMS);
  if (!result || !result.success || !result.meshes.length) throw new Error('The CAD kernel found no solids in this file.');
  const keys: string[] = [];
  const names: string[] = [];
  const parents: number[] = [];
  const partOf: number[] = [];
  const parts: CadPartGeometry[] = [];
  const walk = (node: OcctNode, parent: number, key: string): void => {
    const index = keys.length;
    keys.push(key);
    names.push(repairText(node.name || 'Assembly'));
    parents.push(parent);
    partOf.push(-1);
    (node.meshes || []).forEach((m, j) => {
      const mesh = result.meshes[m];
      keys.push(`${key}/m${j}`);
      names.push(repairText(mesh.name || node.name || 'Part'));
      parents.push(index);
      partOf.push(parts.length);
      parts.push(mergeMeshes(mesh.name || 'Part', [mesh], null));
    });
    (node.children || []).forEach((c, j) => walk(c, index, `${key}/${j}`));
  };
  if (result.root) walk(result.root, -1, 'o');
  else walk({ name: 'Model', meshes: result.meshes.map((_, i) => i) }, -1, 'o');
  const world = new Float32Array(keys.length * 16);
  for (let i = 0; i < keys.length; i++) { world[i * 16] = world[i * 16 + 5] = world[i * 16 + 10] = world[i * 16 + 15] = 1; }
  post({ type: 'progress', progress: { stage: 'mesh', done: 1, total: 1 } });
  return {
    keys, names, parents: Int32Array.from(parents), partOf: Int32Array.from(partOf), worldMatrices: world, parts,
    lengthUnit: 'm', upAxis: 'z', importer: 'step-occt',
    warnings: [`Simplified import without instancing (${reason})`]
  };
}

function emptyPart(name: string): CadPartGeometry {
  return { name, positions: new Float32Array(0), normals: null, indices: null, vertexColors: null, color: null };
}

/** Merges the meshes OCCT returns for one part into a single indexed geometry. */
function mergeMeshes(name: string, meshes: OcctMesh[], fallback: [number, number, number] | null): CadPartGeometry {
  let vertexCount = 0;
  let indexCount = 0;
  let allNormals = true;
  const colors = new Set<string>();
  for (const m of meshes) {
    vertexCount += m.attributes.position.array.length / 3;
    indexCount += m.index ? m.index.array.length : m.attributes.position.array.length / 3;
    if (!m.attributes.normal) allNormals = false;
    colors.add(String(m.color ?? fallback ?? ''));
  }
  const positions = new Float32Array(vertexCount * 3);
  const normals = allNormals ? new Float32Array(vertexCount * 3) : null;
  const indices = new Uint32Array(indexCount);
  const mixed = colors.size > 1;
  const vertexColors = mixed ? new Float32Array(vertexCount * 3) : null;
  let v = 0;
  let ix = 0;
  for (const m of meshes) {
    const pos = m.attributes.position.array;
    const count = pos.length / 3;
    positions.set(pos as ArrayLike<number>, v * 3);
    if (normals && m.attributes.normal) normals.set(m.attributes.normal.array as ArrayLike<number>, v * 3);
    if (m.index) {
      const src = m.index.array;
      for (let k = 0; k < src.length; k++) indices[ix++] = src[k] + v;
    } else {
      for (let k = 0; k < count; k++) indices[ix++] = v + k;
    }
    if (vertexColors) {
      const c = m.color ?? fallback ?? [0.69, 0.72, 0.75];
      for (let k = 0; k < count; k++) vertexColors.set(c, (v + k) * 3);
    }
    v += count;
  }
  const single = meshes[0]?.color ?? fallback;
  return { name, positions, normals, indices, vertexColors, color: mixed ? null : (single ?? null) };
}

/**
 * True ISO-8859-1 decoding. Browsers map the 'latin1' TextDecoder label to windows-1252, which turns
 * bytes 0x80-0x9F into other code points and breaks byte-exact round trips.
 */
function bytesToLatin1(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[]));
  }
  return parts.join('');
}
