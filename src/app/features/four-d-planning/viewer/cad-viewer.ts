import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CadModelData } from '../cad/cad-model';

/** How one node is drawn. Values index the colour table below. */
export enum DisplayState {
  Hidden = 0,
  Base = 1,
  Active = 2,       // task in progress at the timeline date (orange)
  Unassigned = 3,   // no task linked
  Selected = 4,
  Highlight = 5,    // components of the task picked in the side panel
  Assigned = 6,     // "colour by assignment" in model mode
  Dim = 7
}

const STATE_COLORS: Record<number, THREE.Color | null> = {
  [DisplayState.Base]: null,
  [DisplayState.Active]: new THREE.Color('#f28c28'),
  [DisplayState.Unassigned]: new THREE.Color('#b9bfc8'),
  [DisplayState.Selected]: new THREE.Color('#2f7bf6'),
  [DisplayState.Highlight]: new THREE.Color('#12a37f'),
  [DisplayState.Assigned]: new THREE.Color('#4f9d69'),
  [DisplayState.Dim]: new THREE.Color('#dde1e7')
};

export type ViewPreset = 'iso' | 'top' | 'front' | 'side';

/**
 * three.js viewport for a CadModelData. One InstancedMesh per unique part: geometry is uploaded to
 * the GPU once however often a part repeats. Per-occurrence visibility uses a zero-scale instance
 * matrix (hidden instances are neither drawn nor pickable) and per-occurrence colour uses instance
 * colours. Frames are rendered on demand only.
 */
export class CadViewer {
  onPick: ((node: number | null, additive: boolean) => void) | null = null;
  onDoublePick: ((node: number | null) => void) | null = null;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.01, 10000);
  private readonly controls: OrbitControls;
  private readonly root = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private grid: THREE.GridHelper | null = null;
  private model: CadModelData | null = null;
  private meshes: THREE.InstancedMesh[] = [];
  /** Per part: node index of each instance. */
  private instanceNodes: Int32Array[] = [];
  /** Per part: instance matrices as loaded (restored when an instance is shown again). */
  private baseMatrices: Float32Array[] = [];
  private baseColors: THREE.Color[] = [];
  private lastStates: Uint8Array | null = null;
  private renderQueued = false;
  private disposed = false;
  private down: { x: number; y: number } | null = null;
  private modelRadius = 10;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    host.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f98, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(0.6, 1, 0.4);
    this.camera.add(sun);
    this.scene.add(this.camera);
    this.scene.add(this.root);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener('change', () => this.requestRender());

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('dblclick', this.onDblClick);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
  }

  /** Triangles drawn when everything is visible (for the info panel). */
  triangleCount = 0;
  instanceCount = 0;

  load(model: CadModelData): void {
    this.clear();
    this.model = model;
    this.root.rotation.set(model.upAxis === 'z' ? -Math.PI / 2 : 0, 0, 0);

    const nodesByPart: number[][] = model.parts.map(() => []);
    for (let n = 0; n < model.partOf.length; n++) {
      const p = model.partOf[n];
      if (p >= 0) nodesByPart[p].push(n);
    }
    const m = new THREE.Matrix4();
    let triangles = 0;
    let instances = 0;
    model.parts.forEach((part, p) => {
      const nodes = nodesByPart[p];
      if (!nodes.length || !part.positions.length) {
        this.meshes.push(null as unknown as THREE.InstancedMesh);
        this.instanceNodes.push(new Int32Array(0));
        this.baseMatrices.push(new Float32Array(0));
        this.baseColors.push(new THREE.Color(1, 1, 1));
        return;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
      if (part.normals) geometry.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3));
      if (part.indices) geometry.setIndex(new THREE.BufferAttribute(part.indices, 1));
      if (!part.normals) geometry.computeVertexNormals();
      if (part.vertexColors) geometry.setAttribute('color', new THREE.BufferAttribute(part.vertexColors, 3));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff, metalness: 0.15, roughness: 0.65, vertexColors: !!part.vertexColors,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.InstancedMesh(geometry, material, nodes.length);
      mesh.name = part.name;
      const base = new THREE.Color(1, 1, 1);
      if (part.color && !part.vertexColors) base.setRGB(part.color[0], part.color[1], part.color[2], THREE.SRGBColorSpace);
      else if (!part.vertexColors) base.set('#aab2bd');
      nodes.forEach((node, i) => {
        m.fromArray(model.worldMatrices, node * 16);
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, base);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.computeBoundingBox();
      this.root.add(mesh);
      this.meshes.push(mesh);
      this.instanceNodes.push(Int32Array.from(nodes));
      this.baseMatrices.push(Float32Array.from(mesh.instanceMatrix.array as Float32Array));
      this.baseColors.push(base);
      triangles += (part.indices ? part.indices.length : part.positions.length / 3) / 3 * nodes.length;
      instances += nodes.length;
    });
    this.triangleCount = Math.round(triangles);
    this.instanceCount = instances;
    this.root.updateMatrixWorld(true);
    this.addGrid();
    this.fit(null);
  }

  /** Applies one DisplayState per node (only geometry nodes are read). */
  setAppearance(states: Uint8Array): void {
    if (!this.model) return;
    const previous = this.lastStates;
    const zero = 0;
    this.meshes.forEach((mesh, p) => {
      if (!mesh) return;
      const nodes = this.instanceNodes[p];
      const matrices = mesh.instanceMatrix.array as Float32Array;
      const base = this.baseMatrices[p];
      let matrixDirty = false;
      let colorDirty = false;
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const s = states[node];
        if (previous && previous[node] === s) continue;
        const wasHidden = previous ? previous[node] === DisplayState.Hidden : false;
        if (s === DisplayState.Hidden) {
          matrices.fill(zero, i * 16, i * 16 + 16);
          matrixDirty = true;
          continue;
        }
        if (wasHidden || !previous) {
          matrices.set(base.subarray(i * 16, i * 16 + 16), i * 16);
          matrixDirty = true;
        }
        mesh.setColorAt(i, STATE_COLORS[s] ?? this.baseColors[p]);
        colorDirty = true;
      }
      if (matrixDirty) mesh.instanceMatrix.needsUpdate = true;
      if (colorDirty && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    this.lastStates = Uint8Array.from(states);
    this.requestRender();
  }

  /** Frames the given nodes (their geometry descendants are passed by the caller) or the whole model. */
  fit(geometryNodes: number[] | null): void {
    const box = this.boundsOf(geometryNodes);
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const r = Math.max(sphere.radius, 0.05);
    if (!geometryNodes) this.modelRadius = r;
    const dir = this.camera.position.clone().sub(this.controls.target);
    if (dir.lengthSq() < 1e-9 || !geometryNodes) dir.set(1, 0.8, 1.2);
    dir.normalize();
    const dist = r / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.05;
    this.camera.near = Math.max(dist / 1000, 0.005);
    this.camera.far = dist + this.modelRadius * 20;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, dist);
    this.controls.update();
    this.requestRender();
  }

  setView(preset: ViewPreset): void {
    const target = this.controls.target.clone();
    const dist = this.camera.position.distanceTo(target);
    const dirs: Record<ViewPreset, THREE.Vector3> = {
      iso: new THREE.Vector3(1, 0.8, 1.2),
      top: new THREE.Vector3(0, 1, 0.0001),
      front: new THREE.Vector3(0, 0.15, 1),
      side: new THREE.Vector3(1, 0.15, 0)
    };
    this.camera.position.copy(target).addScaledVector(dirs[preset].normalize(), dist);
    this.controls.update();
    this.requestRender();
  }

  /** Node under a viewport position, ignoring hidden occurrences. */
  pick(clientX: number, clientY: number): number | null {
    if (!this.model) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.meshes.filter(Boolean), false);
    for (const hit of hits) {
      const p = this.meshes.indexOf(hit.object as THREE.InstancedMesh);
      if (p < 0 || hit.instanceId === undefined) continue;
      const node = this.instanceNodes[p][hit.instanceId];
      if (this.lastStates && this.lastStates[node] === DisplayState.Hidden) continue;
      return node;
    }
    return null;
  }

  requestRender(): void {
    if (this.renderQueued || this.disposed) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      if (!this.disposed) this.renderer.render(this.scene, this.camera);
    });
  }

  dispose(): void {
    this.disposed = true;
    this.resizeObserver.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('dblclick', this.onDblClick);
    this.controls.dispose();
    this.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    el.remove();
  }

  // ------------------------------------------------------------------ internals

  private clear(): void {
    for (const mesh of this.meshes) {
      if (!mesh) continue;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
      this.root.remove(mesh);
    }
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      (this.grid.material as THREE.Material).dispose();
      this.grid = null;
    }
    this.meshes = [];
    this.instanceNodes = [];
    this.baseMatrices = [];
    this.baseColors = [];
    this.lastStates = null;
    this.model = null;
  }

  private boundsOf(nodes: number[] | null): THREE.Box3 {
    const box = new THREE.Box3();
    if (!this.model) return box;
    const wanted = nodes ? new Set(nodes) : null;
    const m = new THREE.Matrix4();
    const tmp = new THREE.Box3();
    this.meshes.forEach((mesh, p) => {
      if (!mesh) return;
      const local = mesh.geometry.boundingBox as THREE.Box3;
      const list = this.instanceNodes[p];
      for (let i = 0; i < list.length; i++) {
        if (wanted && !wanted.has(list[i])) continue;
        m.fromArray(this.baseMatrices[p], i * 16).premultiply(this.root.matrixWorld);
        box.union(tmp.copy(local).applyMatrix4(m));
      }
    });
    return box;
  }

  private addGrid(): void {
    const box = this.boundsOf(null);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.z) * 1.4;
    const step = Math.pow(10, Math.floor(Math.log10(Math.max(span / 20, 0.01))));
    const divisions = Math.min(400, Math.max(10, Math.round(span / step)));
    this.grid = new THREE.GridHelper(divisions * step, divisions, 0x9aa3ad, 0xd5dae0);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.45;
    const center = box.getCenter(new THREE.Vector3());
    this.grid.position.set(center.x, box.min.y - Math.max(size.y * 0.002, 0.001), center.z);
    this.scene.add(this.grid);
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (!this.down || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y);
    this.down = null;
    if (moved > 4) return;
    this.onPick?.(this.pick(e.clientX, e.clientY), e.shiftKey || e.ctrlKey || e.metaKey);
  };

  private readonly onDblClick = (e: MouseEvent): void => {
    this.onDoublePick?.(this.pick(e.clientX, e.clientY));
  };
}
