import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';

/** Written only by `RepeatedDraw`'s constructor: each draw by the geometry it draws. */
// eslint-disable-next-line no-restricted-syntax -- the constructor writes it, so no read builds a value and perObject does not fit.
const drawsByGeometry = new WeakMap<THREE.BufferGeometry, RepeatedDraw>();

/** A run's draw (render_forward_clustered.cpp:596): the source's buffers, one instance a member. */
export class RepeatedDraw {
  readonly geometry = new THREE.InstancedBufferGeometry();
  /** The instances in draw order: the first is the object three draws, the others leave the list. */
  readonly members: THREE.Object3D[] = [];
  /** The LOD every member draws, as the sort picked it: 0 for the full surface, else its place plus 1. */
  lodIndex = 0;

  constructor(readonly source: THREE.BufferGeometry) {
    drawsByGeometry.set(this.geometry, this);
  }

  /**
   * Starts a new run of `first`, drawing the source's range as it stands.
   * @perFrame
   */
  start(first: THREE.Object3D, lodIndex: number): void {
    truncate(this.members, 0);
    this.lodIndex = lodIndex;
    this.members.push(first);
    this.geometry.index = this.source.index;
    // `copy`, `clearGroups` and a `userData` write replace the object, so a run reads each anew.
    this.geometry.attributes = this.source.attributes;
    this.geometry.groups = this.source.groups;
    this.geometry.userData = this.source.userData;
    this.geometry.drawRange.start = this.source.drawRange.start;
    this.geometry.drawRange.count = this.source.drawRange.count;
    this.geometry.instanceCount = 1;
  }

  /** @perFrame */
  add(member: THREE.Object3D): void {
    this.members.push(member);
    this.geometry.instanceCount = this.members.length;
  }
}

/** The fields three reads to draw a geometry instanced (r187 `WebGLRenderer.js:1345-1350`). */
interface InstancedFields {
  isInstancedBufferGeometry?: boolean;
  instanceCount?: number;
}

type Instanced = InstancedFields & THREE.BufferGeometry;

/** The draw fields a patch found on its geometry, which it puts back when its draw ends. */
class GeometryPatch {
  geometry: Instanced | null = null;
  private isInstancedBufferGeometry: boolean | undefined = undefined;
  private instanceCount: number | undefined = undefined;
  private start = 0;
  private count = 0;

  /** @perFrame */
  save(geometry: Instanced): void {
    this.geometry = geometry;
    this.isInstancedBufferGeometry = geometry.isInstancedBufferGeometry;
    this.instanceCount = geometry.instanceCount;
    this.start = geometry.drawRange.start;
    this.count = geometry.drawRange.count;
  }

  /** @perFrame */
  writeTo(geometry: Instanced): void {
    geometry.isInstancedBufferGeometry = this.isInstancedBufferGeometry;
    geometry.instanceCount = this.instanceCount;
    geometry.setDrawRange(this.start, this.count);
  }
}

/** Written only by `patched` and `unpatch`: the patches of the draws under way, outermost first, pooled. */
const patches: GeometryPatch[] = [];
let patchCount = 0;

/** Written only by `drawRepeatsThroughSources`: each renderer that draws runs through their sources. */
const drawingRenderers = new WeakSet<THREE.WebGLRenderer>();

/**
 * Draws each run as its source, instanced: three keeps no binding state for a geometry it never registered.
 * @canonical Draw a renderer's repeated draws
 * @notPerFrame a renderer installs it once, before any other draw wrapper, so those see the run's geometry
 */
export function drawRepeatsThroughSources(renderer: THREE.WebGLRenderer): void {
  if (drawingRenderers.has(renderer)) return;
  drawingRenderers.add(renderer);
  const draw = renderer.renderBufferDirect.bind(renderer);
  renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    const outer = startDrawnRun(geometry);
    const run = drawnNow;
    const patch = run ? patchedForRun(run) : patchedForAlone(geometry);
    try {
      draw(camera, scene, run?.source ?? geometry, material, object, group);
    } finally {
      endDrawnRun(outer);
      if (patch) unpatch(patch);
    }
  };
}

/** @perFrame */
function patched(geometry: Instanced): GeometryPatch {
  const patch = (patches[patchCount++] ??= new GeometryPatch());
  patch.save(geometry);
  return patch;
}

/** @perFrame */
function unpatch(patch: GeometryPatch): void {
  patch.writeTo(patch.geometry!);
  patch.geometry = null;
  patchCount--;
}

/** @perFrame */
function patchedForRun(run: RepeatedDraw): GeometryPatch {
  const source = run.source as Instanced;
  const patch = patched(source);
  source.isInstancedBufferGeometry = true;
  source.instanceCount = run.members.length;
  source.setDrawRange(run.geometry.drawRange.start, run.geometry.drawRange.count);
  return patch;
}

/**
 * A lone draw of a source an outer run patches, as in a render nested in its draw, draws its own fields.
 * @perFrame
 */
function patchedForAlone(geometry: Instanced): GeometryPatch | null {
  const own = ownFieldsOf(geometry);
  if (!own) return null;
  const patch = patched(geometry);
  own.writeTo(geometry);
  return patch;
}

/**
 * The outermost patch of `geometry`, which found its own fields.
 * @perFrame
 */
function ownFieldsOf(geometry: THREE.BufferGeometry): GeometryPatch | undefined {
  for (let index = 0; index < patchCount; index++)
    if (patches[index]!.geometry === geometry) return patches[index];
  return undefined;
}

/**
 * Whether a run under way draws through `geometry`, so its instanced fields are the run's, not its own.
 * @canonical Whether a geometry is instanced only by the run it draws
 * @perFrame
 */
export function isDrawnAsRun(geometry: THREE.BufferGeometry): boolean {
  return ownFieldsOf(geometry) !== undefined;
}

/** Written only by `startDrawnRun` and `endDrawnRun`: the repeated draw under way. */
let drawnNow: RepeatedDraw | undefined;

/**
 * Makes the run of `geometry`, or none, the draw under way, and returns the one before for `endDrawnRun`.
 * @perFrame
 */
export function startDrawnRun(geometry: THREE.BufferGeometry): RepeatedDraw | undefined {
  const outer = drawnNow;
  drawnNow = drawsByGeometry.get(geometry);
  return outer;
}

/** @perFrame */
export function endDrawnRun(outer: RepeatedDraw | undefined): void {
  drawnNow = outer;
}

/**
 * The members of the repeated draw `object` draws now, in draw order, or null for a draw of `object` alone.
 * @canonical Find the members of the draw under way
 * @perFrame
 */
export function drawnRepeatOf(object: THREE.Object3D): readonly THREE.Object3D[] | null {
  return drawnNow?.members[0] === object ? drawnNow.members : null;
}

/**
 * The repeated draw `geometry` belongs to, or none for a draw of one instance.
 * @canonical Find the repeated draw of a drawn geometry
 * @perFrame
 */
export function repeatedDrawOf(geometry: THREE.BufferGeometry | null): RepeatedDraw | undefined {
  return geometry ? drawsByGeometry.get(geometry) : undefined;
}

/** The draws of one source with one material, and how many of them the list took since its reset. */
class RunPool {
  readonly draws: RepeatedDraw[] = [];
  taken = 0;

  constructor(private readonly source: THREE.BufferGeometry) {}

  /** @perFrame */
  take(): RepeatedDraw {
    return (this.draws[this.taken++] ??= new RepeatedDraw(this.source));
  }

  /** @perFrame */
  release(): void {
    for (let index = 0; index < this.taken; index++) {
      const draw = this.draws[index]!;
      truncate(draw.members, 0);
      draw.geometry.instanceCount = 0;
    }
    this.taken = 0;
  }
}

/** The repeated draws of one list, pooled by source and material so a run keeps its block's words. */
export class RepeatedDraws {
  private readonly poolsOf = perObject((source: THREE.BufferGeometry) =>
    perObject((_material: THREE.Material) => new RunPool(source))
  );
  /** Written only by `take` and `reset`: the pools with a draw taken. */
  private readonly inUse: RunPool[] = [];

  /** @perFrame */
  reset(): void {
    for (let index = 0; index < this.inUse.length; index++) this.inUse[index]!.release();
    truncate(this.inUse, 0);
  }

  /**
   * A draw of `source` with `material` that no run of this list holds since `reset`.
   * @perFrame
   */
  take(source: THREE.BufferGeometry, material: THREE.Material): RepeatedDraw {
    const pool = this.poolsOf(source)(material);
    if (pool.taken === 0) this.inUse.push(pool);
    return pool.take();
  }
}
