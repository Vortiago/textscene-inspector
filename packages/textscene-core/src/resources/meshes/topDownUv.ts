import type * as THREE from 'three';

const TOP_DOWN_UV_KEY = 'textsceneTopDownUv';

/** Marks `geometry`'s `uv` as top-down, as a glTF surface keeps it: a Godot mesh's runs bottom-up. */
export function markTopDownUv(geometry: THREE.BufferGeometry): void {
  geometry.userData[TOP_DOWN_UV_KEY] = true;
}

/**
 * Whether `geometry`'s `uv` runs top-down, as `markTopDownUv` marks it.
 * @perFrame
 */
export function hasTopDownUv(geometry: THREE.BufferGeometry): boolean {
  return geometry.userData[TOP_DOWN_UV_KEY] === true;
}
