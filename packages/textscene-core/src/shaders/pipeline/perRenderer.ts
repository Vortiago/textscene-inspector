import type * as THREE from 'three';

/** A build that throws stores nothing, so the next ask builds again. */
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
