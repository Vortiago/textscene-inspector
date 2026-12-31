import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

type Matrix = THREE.Matrix3 | THREE.Matrix4;

// The sign of zero can change a packed word even when the matrix compares equal.
/** @perFrame */
export function sameMatrixElements(current: readonly number[], previous: Float64Array): boolean {
  for (let i = 0; i < current.length; i++) if (!Object.is(current[i], previous[i])) return false;
  return true;
}

/**
 * Uniforms retain results. Compare components to catch in-place edits and keep old results intact.
 * @canonical Reuse the last value computed from a matrix's components for each live camera
 */
export function matrixResult<M extends Matrix, T>(
  compute: (source: M, camera: THREE.Camera) => T
): (camera: THREE.Camera, source: M) => T {
  const stateFor = perObject((_camera: THREE.Camera) => ({
    elements: new Float64Array(16),
    size: 0,
    result: undefined as T | undefined,
  }));
  return /** @perFrame */ (camera, source) => {
    const state = stateFor(camera);
    const next = source.elements;
    if (state.size === next.length && sameMatrixElements(next, state.elements)) return state.result!;
    const updated = compute(source, camera);
    state.elements.set(next);
    state.size = next.length;
    state.result = updated;
    return updated;
  };
}
