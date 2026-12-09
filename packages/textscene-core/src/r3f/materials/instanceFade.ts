import type * as THREE from 'three';

/** Written only by a fade's swap of a surface, before each render. Unset is an unfaded instance. */
// eslint-disable-next-line no-restricted-syntax -- a removed host is collected with its entry
const fades = new WeakMap<THREE.Object3D, number>();

export function setInstanceFade(host: object, fade: number): void {
  fades.set(host as THREE.Object3D, fade);
}

/** @perFrame */
export function instanceFadeOf(object: THREE.Object3D): number {
  return fades.get(object) ?? 1;
}
