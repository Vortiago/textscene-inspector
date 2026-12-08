/**
 * The one reader for a value a derivation records on a material's `userData` for its patches and
 * draw hooks to read back.
 */

import type * as THREE from 'three';

/**
 * The value `material` records under `key`, or `fallback` for a material that records none.
 * @perFrame
 */
export function recordedOn<T>(material: Pick<THREE.Material, 'userData'>, key: string, fallback: T): T {
  return (material.userData[key] as T | undefined) ?? fallback;
}

/**
 * A uniform that reads the value `material` records under `key` at each upload, so a re-parse that
 * changes only that value needs no recompile.
 */
export function recordedUniform<T>(
  material: Pick<THREE.Material, 'userData'>,
  key: string,
  fallback: T
): THREE.IUniform<T> {
  return {
    get value() {
      return recordedOn(material, key, fallback);
    },
  };
}

/** Where a material records whether it draws in the shadow pass, for the draw hooks to read. */
const CASTS_SHADOW_KEY = 'godotCastsShadow';

/** The `userData` entry that records whether a material draws in the shadow pass. */
export const castsShadowUserData = (castsShadow: boolean) => ({ [CASTS_SHADOW_KEY]: castsShadow });

/**
 * True for Godot's default surface, which is opaque, and for a material that records no shadow pass.
 * @perFrame
 */
export function castsShadowOf(material: Pick<THREE.Material, 'userData'>): boolean {
  return recordedOn(material, CASTS_SHADOW_KEY, true);
}

/**
 * Records whether `material` draws in the shadow pass.
 * @perFrame
 */
export function recordCastsShadow(material: Pick<THREE.Material, 'userData'>, castsShadow: boolean): void {
  Object.assign(material.userData, castsShadowUserData(castsShadow));
}
