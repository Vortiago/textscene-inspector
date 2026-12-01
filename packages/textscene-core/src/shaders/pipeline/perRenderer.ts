import type * as THREE from 'three';

/**
 * A value built once for each renderer. A build that throws stores nothing, so the next ask builds again.
 *
 * @canonical A cache keyed by a renderer in the shader module
 *   The shader module cannot import `utils/perObject` (ADR-0072), so it keys its passes here.
 */
export function perRenderer<T>(
  build: (renderer: THREE.WebGLRenderer) => T
): (renderer: THREE.WebGLRenderer) => T {
  const built = new WeakMap<THREE.WebGLRenderer, { value: T }>();
  return (renderer) => {
    const stored = built.get(renderer);
    if (stored) return stored.value;
    const value = build(renderer);
    built.set(renderer, { value });
    return value;
  };
}
