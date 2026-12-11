import type * as THREE from 'three';

/** Written only by a fade's swap of a surface, before each render. Unset is an unfaded instance. */
// eslint-disable-next-line no-restricted-syntax -- a removed host is collected with its entry
const fades = new WeakMap<THREE.Object3D, number>();

export function setInstanceFade(host: object, fade: number): void {
  fades.set(host as THREE.Object3D, fade);
}

/** Written only by `followInstanceFade`: a draw that stands in for its holder's, by the holder. */
// eslint-disable-next-line no-restricted-syntax -- a removed draw is collected with its entry
const holders = new WeakMap<THREE.Object3D, THREE.Object3D>();

/** `draw` fades as `holder` does at each draw, as a point draw its host adds. */
export function followInstanceFade(draw: THREE.Object3D, holder: THREE.Object3D): void {
  holders.set(draw, holder);
}

/** @perFrame */
export function instanceFadeOf(object: THREE.Object3D): number {
  return fades.get(holders.get(object) ?? object) ?? 1;
}
