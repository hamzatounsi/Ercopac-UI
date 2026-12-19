/**
 * Format-independent CAD scene handed from the importers (STEP worker, GLB loader) to the viewer.
 *
 * Geometry is stored once per unique part and referenced by every occurrence (instancing), so a
 * large plant with repeated equipment keeps a small memory footprint.
 */

export interface CadPartGeometry {
  name: string;
  /** xyz triplets in metres, in the part's local frame. */
  positions: Float32Array;
  normals: Float32Array | null;
  indices: Uint32Array | null;
  /** Per-vertex rgb when the part mixes colours; otherwise null and `color` applies. */
  vertexColors: Float32Array | null;
  /** sRGB 0..1 as written in the CAD file. */
  color: [number, number, number] | null;
}

export interface CadModelData {
  /** Node i: stable key (scoped to the file version), display name and parent index (-1 = root). */
  keys: string[];
  names: string[];
  parents: Int32Array;
  /** Part referenced by node i, or -1 for a pure assembly node. */
  partOf: Int32Array;
  /** 16 floats per node, column-major, metres, model frame (only read where partOf >= 0). */
  worldMatrices: Float32Array;
  parts: CadPartGeometry[];
  /** Length unit declared by the source file (informational; geometry is already in metres). */
  lengthUnit: string;
  /** 'z' for CAD (STEP), 'y' for glTF. */
  upAxis: 'y' | 'z';
  importer: 'step-assembly' | 'step-occt' | 'gltf';
  warnings: string[];
}

export type CadImportProgress =
  | { stage: 'download'; loaded: number; total: number }
  | { stage: 'parse' }
  | { stage: 'mesh'; done: number; total: number }
  | { stage: 'build' };

/** Messages of the CAD import worker. */
export interface CadWorkerRequest {
  type: 'import';
  buffer: ArrayBuffer;
  fileName: string;
  /** Absolute URL of the folder holding occt-import-js.js and .wasm. */
  occtBaseUrl: string;
}

export type CadWorkerResponse =
  | { type: 'progress'; progress: CadImportProgress }
  | { type: 'result'; model: CadModelData }
  | { type: 'error'; message: string };

/** Transferable buffers of a model, so posting it from the worker does not copy geometry. */
export function transferablesOf(model: CadModelData): ArrayBuffer[] {
  const out: ArrayBuffer[] = [model.parents.buffer as ArrayBuffer, model.partOf.buffer as ArrayBuffer,
    model.worldMatrices.buffer as ArrayBuffer];
  for (const p of model.parts) {
    out.push(p.positions.buffer as ArrayBuffer);
    if (p.normals) out.push(p.normals.buffer as ArrayBuffer);
    if (p.indices) out.push(p.indices.buffer as ArrayBuffer);
    if (p.vertexColors) out.push(p.vertexColors.buffer as ArrayBuffer);
  }
  return [...new Set(out)];
}
