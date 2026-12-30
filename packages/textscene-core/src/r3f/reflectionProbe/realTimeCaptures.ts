import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { REFLECTION_PROBE_CAPTURE_FACES } from '../../godot/rendering/environment/reflectionProbe.js';

/** The cull mask of each capture render no view has replayed yet, in the order Godot draws them. */
const pendingMasks = perObject((_: THREE.Scene): number[] => []);

/**
 * Notes that `scene` draws a probe that updates ALWAYS for each of `cullMasks` in this frame.
 * @perFrame
 */
export function noteRealTimeProbes(scene: THREE.Scene, cullMasks: readonly number[]): void {
  const pending = pendingMasks(scene);
  let count = 0;
  for (let probe = 0; probe < cullMasks.length; probe++) {
    for (let face = 0; face < REFLECTION_PROBE_CAPTURE_FACES; face++) pending[count++] = cullMasks[probe]!;
  }
  truncate(pending, count);
}

/** Takes a pending render with `cullMask` for an ALWAYS face that draws: false when none is left. */
export function takeRealTimeCapture(scene: THREE.Scene, cullMask: number): boolean {
  const pending = pendingMasks(scene);
  const taken = pending.indexOf(cullMask);
  if (taken === -1) return false;
  pending.copyWithin(taken, taken + 1);
  pending.pop();
  return true;
}

/**
 * Takes the first pending render for a view to replay, and answers its cull mask, undefined with none.
 * @canonical The renders an ALWAYS reflection probe draws in each frame
 */
export function takeNextRealTimeCapture(scene: THREE.Scene): number | undefined {
  return pendingMasks(scene).shift();
}

/** Written only by `noteRealTimeSkyState`, and kept for the scene's life. */
// eslint-disable-next-line no-restricted-syntax -- a scene that is collected drops its state
const skyStates = new WeakMap<THREE.Scene, string>();

/** Notes the state of `scene`'s sky radiance after a step, which the next frame's ALWAYS faces start from. */
export function noteRealTimeSkyState(scene: THREE.Scene, state: string): void {
  skyStates.set(scene, state);
}

/**
 * The state of `scene`'s sky radiance after its last step: equal states give equal ALWAYS captures.
 * @perFrame
 */
export function realTimeSkyState(scene: THREE.Scene): string {
  return skyStates.get(scene) ?? '';
}
