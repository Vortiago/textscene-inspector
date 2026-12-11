import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** Written once a frame by the probes' driver, and cleared when it unmounts. */
const awaitingOf = perObject((_gl: THREE.WebGLRenderer): { isAwaiting: boolean } => ({ isAwaiting: false }));

/** @perFrame */
export function noteProbesAwaitingCapture(gl: THREE.WebGLRenderer, isAwaiting: boolean): void {
  awaitingOf(gl).isAwaiting = isAwaiting;
}

/**
 * Whether a visible probe of `gl`'s view has no capture yet, so its frame is not whole.
 * @perFrame
 */
export function areProbesAwaitingCapture(gl: THREE.WebGLRenderer): boolean {
  return awaitingOf(gl).isAwaiting;
}
