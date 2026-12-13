import type * as THREE from 'three';

type Matrix = THREE.Matrix3 | THREE.Matrix4;

function matches(current: readonly number[], previous: Float64Array): boolean {
  for (let i = 0; i < current.length; i++) if (!Object.is(current[i], previous[i])) return false;
  return true;
}

/**
 * Uniforms retain results. Compare components to catch in-place edits and keep old results intact.
 * @canonical Reuse the last value computed from the components of a matrix
 */
export function matrixResult<M extends Matrix, T>(compute: (source: M) => T): (source: M) => T {
  const elements = new Float64Array(16);
  let size = 0;
  let result: T;
  return /** @perFrame */ (source) => {
    const next = source.elements;
    if (size === next.length && matches(next, elements)) return result;
    const updated = compute(source);
    elements.set(next);
    size = next.length;
    result = updated;
    return updated;
  };
}
