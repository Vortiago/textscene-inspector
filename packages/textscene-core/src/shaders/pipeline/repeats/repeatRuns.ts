import type * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import { MAX_REPEATS, repeatsPrevious } from '../../../godot/rendering/surfaceRepeats.js';
import { isMesh } from '../drawable.js';
import type { RepeatedDraw, RepeatedDraws } from './repeatedDraw.js';
import type { SurfaceDraw, SurfaceRepeat } from './surfaceRepeat.js';

/** A draw of a list, with its repeat fields when its material repeats. */
export interface RepeatableDraw extends SurfaceDraw {
  geometry: THREE.BufferGeometry | null;
  repeat?: SurfaceRepeat | null;
}

/**
 * Leaves out each skipped draw, and draws each run through its first (render_forward_clustered.cpp:866-896).
 * @perFrame
 */
export function mergeRepeats(draws: RepeatableDraw[], repeated: RepeatedDraws): void {
  let kept = 0;
  let previous: RepeatableDraw | null = null;
  let run: RepeatedDraw | null = null;
  for (let index = 0; index < draws.length; index++) {
    const draw = draws[index]!;
    if (draw.repeat?.isDrawn === false) continue;
    if (previous && repeatsDraw(previous, draw, run ? run.members.length : 1)) {
      run ??= startRun(previous, repeated);
      run.add(draw.object);
      continue;
    }
    draws[kept++] = draw;
    previous = draw;
    run = null;
  }
  truncate(draws, kept);
}

/** @perFrame */
function startRun(first: RepeatableDraw, repeated: RepeatedDraws): RepeatedDraw {
  const run = repeated.take(first.geometry!, first.material);
  run.start(first.object, first.repeat!.key.lodIndex);
  first.geometry = run.geometry;
  return run;
}

/**
 * Three chooses the primitive from the first object, even with a shared geometry (WebGLRenderer.js:1274).
 * @perFrame
 */
function primitiveOf(object: THREE.Object3D): string {
  if (isMesh(object)) return 'mesh';
  if ((object as THREE.Points).isPoints) return 'points';
  if ((object as THREE.LineSegments).isLineSegments) return 'segments';
  if ((object as THREE.LineLoop).isLineLoop) return 'loop';
  return 'strip';
}

/** @perFrame */
function repeatsDraw(previous: RepeatableDraw, draw: RepeatableDraw, repeats: number): boolean {
  const before = previous.repeat;
  const repeat = draw.repeat;
  if (
    !before ||
    !repeat ||
    previous.material !== draw.material ||
    primitiveOf(previous.object) !== primitiveOf(draw.object) ||
    before.side !== repeat.side ||
    before.ownDepth !== repeat.ownDepth
  )
    return false;
  return repeatsPrevious(before, repeat, repeats, Math.min(MAX_REPEATS, repeat.capacity));
}
