import type * as THREE from 'three';

/** A run of indices, as a geometry's draw range and its groups each hold one. */
type IndexRange = Pick<THREE.GeometryGroup, 'start' | 'count'>;

/** The indices one draw reads in place of its geometry's own, and its group's when three draws one. */
interface DrawnRange {
  /** Null while no draw reads other indices. */
  geometry: THREE.BufferGeometry | null;
  group: IndexRange | null;
  isSkipped: boolean;
  /** The ranges not on the geometry and the group now: `swapRange` changes each with the one that is. */
  readonly heldRange: IndexRange;
  readonly heldGroup: IndexRange;
}

/** One for each render inside a render. Written by the functions below, and empty between frames. */
const rangeAtDepth: DrawnRange[] = [];
let depth = 0;

/**
 * Makes the next draw of `geometry`, or of its `group`, read `range`, until `restoreDrawnRange`.
 * @canonical Draw a part of a geometry's indices
 * @perFrame
 */
export function drawRange(geometry: THREE.BufferGeometry, group: IndexRange | null, range: IndexRange): void {
  const drawn = rangeInProgress();
  drawn.geometry = geometry;
  drawn.group = group;
  drawn.isSkipped = false;
  copyRange(drawn.heldRange, range);
  copyRange(drawn.heldGroup, range);
  swapRange(drawn);
}

/**
 * Makes the next draw of `geometry` no draw at all, until `restoreDrawnRange`.
 * @canonical Pass over one draw of three's
 * @perFrame
 */
export function skipDraw(geometry: THREE.BufferGeometry): void {
  const drawn = rangeInProgress();
  if (drawn.geometry !== geometry) drawRange(geometry, null, geometry.drawRange);
  drawn.isSkipped = true;
  // The empty range tells a draw hook installed over the pass-over that the draw draws nothing.
  geometry.drawRange.count = 0;
}

/**
 * Gives the geometry its own ranges back. A geometry that a clone or an overlay shares draws again.
 * @canonical End a drawn range or a skipped draw
 * @perFrame
 */
export function restoreDrawnRange(): void {
  const drawn = rangeInProgress();
  swapRange(drawn);
  drawn.geometry = null;
  drawn.group = null;
  drawn.isSkipped = false;
}

/** @perFrame */
function rangeInProgress(): DrawnRange {
  return (rangeAtDepth[depth] ??= emptyRange());
}

/** @notPerFrame a depth builds its range once */
function emptyRange(): DrawnRange {
  return {
    geometry: null,
    group: null,
    isSkipped: false,
    heldRange: { start: 0, count: 0 },
    heldGroup: { start: 0, count: 0 },
  };
}

/** @perFrame */
function copyRange(target: IndexRange, { start, count }: IndexRange): void {
  target.start = start;
  target.count = count;
}

/** @perFrame */
function swapRange({ geometry, group, heldRange, heldGroup }: DrawnRange): void {
  if (geometry) swapIndices(geometry.drawRange, heldRange);
  if (group) swapIndices(group, heldGroup);
}

/** @perFrame */
function swapIndices(a: IndexRange, b: IndexRange): void {
  const { start, count } = a;
  copyRange(a, b);
  b.start = start;
  b.count = count;
}

/** Written only by `installDrawnRange`. An entry goes with its renderer. */
const installedRenderers = new WeakSet<THREE.WebGLRenderer>();

/**
 * Makes `renderer` pass over a skipped draw, and keep a draw's range from a render inside it.
 * @notPerFrame a renderer installs its drawn range once
 */
export function installDrawnRange(renderer: THREE.WebGLRenderer): void {
  if (installedRenderers.has(renderer)) return;
  installedRenderers.add(renderer);
  passOverSkippedDraws(renderer);
  scopeRangesToRender(renderer);
}

/**
 * three sets a program and binds attributes for an empty range too (r187 `WebGLRenderer.js:1252-1258`).
 * @notPerFrame a renderer installs the pass-over once
 */
function passOverSkippedDraws(renderer: THREE.WebGLRenderer): void {
  const draw = renderer.renderBufferDirect.bind(renderer);
  renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    const drawn = rangeInProgress();
    if (drawn.isSkipped && drawn.geometry === geometry) return;
    draw(camera, scene, geometry, material, object, group);
  };
}

/**
 * A render inside a draw finds each geometry whole, and leaves the draw its range.
 * @notPerFrame a renderer installs the scope once
 */
function scopeRangesToRender(renderer: THREE.WebGLRenderer): void {
  const render = renderer.render.bind(renderer);
  renderer.render = (scene, camera) => {
    swapRange(rangeInProgress());
    depth++;
    try {
      render(scene, camera);
    } finally {
      // A draw that threw had no after-hook.
      restoreDrawnRange();
      depth--;
      swapRange(rangeInProgress());
    }
  };
}
