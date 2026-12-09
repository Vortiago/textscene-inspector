import type * as THREE from 'three';

/** Where a material records whether it draws in the shadow pass, for the draw hooks to read. */
const CASTS_SHADOW_KEY = 'godotCastsShadow';

/** The `userData` entry that records whether a material draws in the shadow pass. */
export const castsShadowUserData = (castsShadow: boolean) => ({ [CASTS_SHADOW_KEY]: castsShadow });

/**
 * True for Godot's default surface, which is opaque, and for a material that records no shadow pass.
 * @perFrame
 */
export function castsShadowOf(material: Pick<THREE.Material, 'userData'>): boolean {
  return (material.userData[CASTS_SHADOW_KEY] as boolean | undefined) ?? true;
}
