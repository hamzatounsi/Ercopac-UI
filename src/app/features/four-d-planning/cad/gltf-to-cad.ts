import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CadModelData, CadPartGeometry } from './cad-model';

/**
 * Converts a binary glTF (.glb) into the viewer's CadModelData. glTF scene nodes become the
 * assembly tree; meshes sharing a geometry are drawn instanced. Keys are child-index paths, stable
 * for a given file version.
 */
export async function importGlb(buffer: ArrayBuffer): Promise<CadModelData> {
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) =>
    new GLTFLoader().parse(buffer, '', g => resolve(g as unknown as { scene: THREE.Group }),
      e => reject(new Error((e as unknown as { message?: string })?.message || 'Invalid glTF file.'))));
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);

  const keys: string[] = [];
  const names: string[] = [];
  const parents: number[] = [];
  const partOf: number[] = [];
  const matrices: number[] = [];
  const parts: CadPartGeometry[] = [];
  const partByGeometry = new Map<string, number>();

  const partFor = (mesh: THREE.Mesh): number => {
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const id = `${geometry.uuid}|${material?.uuid ?? ''}`;
    const hit = partByGeometry.get(id);
    if (hit !== undefined) return hit;
    const g = geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) return -1;
    const positions = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) positions.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
    const nrm = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
    let normals: Float32Array | null = null;
    if (nrm) {
      normals = new Float32Array(nrm.count * 3);
      for (let i = 0; i < nrm.count; i++) normals.set([nrm.getX(i), nrm.getY(i), nrm.getZ(i)], i * 3);
    }
    const col = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    let vertexColors: Float32Array | null = null;
    if (col) {
      vertexColors = new Float32Array(col.count * 3);
      for (let i = 0; i < col.count; i++) vertexColors.set([col.getX(i), col.getY(i), col.getZ(i)], i * 3);
    }
    const indices = g.index ? Uint32Array.from(g.index.array as ArrayLike<number>) : null;
    const c = material?.color ? material.color.clone().convertLinearToSRGB() : null;
    const index = parts.length;
    parts.push({
      name: mesh.name || 'Part', positions, normals, indices, vertexColors,
      color: c ? [c.r, c.g, c.b] : null
    });
    partByGeometry.set(id, index);
    return index;
  };

  const pushNode = (key: string, name: string, parent: number, part: number, m: THREE.Matrix4 | null): number => {
    const index = keys.length;
    keys.push(key);
    names.push(name);
    parents.push(parent);
    partOf.push(part);
    const e = m ? m.elements : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (let i = 0; i < 16; i++) matrices.push(e[i]);
    return index;
  };

  const walk = (obj: THREE.Object3D, parent: number, key: string): void => {
    const mesh = (obj as THREE.Mesh).isMesh ? obj as THREE.Mesh : null;
    const index = pushNode(key, obj.name || (mesh ? 'Part' : 'Group'), parent, mesh ? partFor(mesh) : -1,
      mesh ? obj.matrixWorld : null);
    obj.children.forEach((child, i) => walk(child, index, `${key}/${i}`));
  };
  walk(scene, -1, 'g');

  if (!parts.length) throw new Error('No 3D geometry found in the file.');
  return {
    keys, names,
    parents: Int32Array.from(parents),
    partOf: Int32Array.from(partOf),
    worldMatrices: Float32Array.from(matrices),
    parts,
    lengthUnit: 'm',
    upAxis: 'y',
    importer: 'gltf',
    warnings: []
  };
}
