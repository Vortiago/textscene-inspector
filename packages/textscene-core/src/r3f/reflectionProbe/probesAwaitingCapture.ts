import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** The worlds of `gl`'s view with a probe awaiting capture. Written once a frame by each world's driver. */
const awaitingOf = perObject((_gl: THREE.WebGLRenderer): Set<THREE.Scene> => new Set());

/** @perFrame */
export function noteProbesAwaitingCapture(
  gl: THREE.WebGLRenderer,
  world: THREE.Scene,
  isAwaiting: boolean
): void {
  const awaiting = awaitingOf(gl);
  if (isAwaiting) awaiting.add(world);
  else awaiting.delete(world);
}

/**
 * Whether a visible probe in any world of `gl`'s view has no capture yet, so its frame is not whole.
 * @perFrame
 */
export function areProbesAwaitingCapture(gl: THREE.WebGLRenderer): boolean {
  return awaitingOf(gl).size > 0;
}
