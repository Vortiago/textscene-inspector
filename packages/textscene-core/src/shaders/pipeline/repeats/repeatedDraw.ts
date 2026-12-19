import * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';

/** Written only by `RepeatedDraw`'s constructor: each draw by the geometry it draws. */
// eslint-disable-next-line no-restricted-syntax -- the constructor writes it, so no read builds a value and perObject does not fit.
const drawsByGeometry = new WeakMap<THREE.BufferGeometry, RepeatedDraw>();

/** A run's draw (render_forward_clustered.cpp:596): the source's buffers, one instance a member. */
export class RepeatedDraw {
  readonly geometry = new THREE.InstancedBufferGeometry();
  /** The instances in draw order: the first is the object three draws, the others leave the list. */
  readonly members: THREE.Object3D[] = [];

  constructor(readonly source: THREE.BufferGeometry) {
    const { geometry } = this;
    // One object, so an attribute the source gains later draws here too.
    geometry.attributes = source.attributes;
    geometry.groups = source.groups;
    geometry.userData = source.userData;
    drawsByGeometry.set(geometry, this);
  }

  /**
   * Starts a new run of `first`, drawing the source's range as it stands.
   * @perFrame
   */
  start(first: THREE.Object3D): void {
    truncate(this.members, 0);
    this.members.push(first);
    this.geometry.index = this.source.index;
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
    const outer = hasNotedOuter ? notedOuter : drawnNow;
    hasNotedOuter = false;
    notedOuter = undefined;
    const run = drawsByGeometry.get(geometry);
    const source = (run?.source ?? geometry) as InstancedFields & THREE.BufferGeometry;
    const { isInstancedBufferGeometry, instanceCount } = source;
    const { start, count } = source.drawRange;
    if (run) {
      source.isInstancedBufferGeometry = true;
      source.instanceCount = run.members.length;
      source.setDrawRange(run.geometry.drawRange.start, run.geometry.drawRange.count);
    }
    try {
      draw(camera, scene, source, material, object, group);
    } finally {
      drawnNow = outer;
      if (run) {
        source.isInstancedBufferGeometry = isInstancedBufferGeometry;
        source.instanceCount = instanceCount;
        source.setDrawRange(start, count);
      }
    }
  };
}

/** Written by `noteDrawnGeometry`, and put back when a draw ends: the repeated draw under way. */
let drawnNow: RepeatedDraw | undefined;
/** Written by `noteOuterRun`, and taken by the next draw: the run to put back when that draw ends. */
let notedOuter: RepeatedDraw | undefined;
let hasNotedOuter = false;

/**
 * Notes the draw under way before its nodes update (`WebGLNodesHandler.js:315`), and returns the one before.
 * @perFrame
 */
export function noteDrawnGeometry(geometry: THREE.BufferGeometry): RepeatedDraw | undefined {
  const outer = drawnNow;
  drawnNow = drawsByGeometry.get(geometry);
  return outer;
}

/**
 * Puts `outer` back when the next draw ends, so a render nested in a draw leaves the outer run under way.
 * @perFrame
 */
export function noteOuterRun(outer: RepeatedDraw | undefined): void {
  notedOuter = outer;
  hasNotedOuter = true;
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

/** The repeated draws of one list, kept from frame to frame so each keeps its geometry's GL state. */
export class RepeatedDraws {
  /** Written only by `take`: the draws of each source, and how many this list took since `reset`. */
  private readonly bySource = new WeakMap<THREE.BufferGeometry, RepeatedDraw[]>();
  private readonly taken = new Map<THREE.BufferGeometry, number>();

  /** @perFrame */
  reset(): void {
    this.taken.clear();
  }

  /**
   * A draw of `source` that no run of this list holds since `reset`.
   * @perFrame
   */
  take(source: THREE.BufferGeometry): RepeatedDraw {
    const index = this.taken.get(source) ?? 0;
    this.taken.set(source, index + 1);
    let draws = this.bySource.get(source);
    if (!draws) this.bySource.set(source, (draws = []));
    return (draws[index] ??= new RepeatedDraw(source));
  }
}
