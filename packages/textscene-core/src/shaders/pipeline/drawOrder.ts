import type * as THREE from 'three';
import type { OpaqueDrawKey } from '../../godot/rendering/drawSort.js';

/** Where a material records its priority and ranks, for the opaque sort to read. */
const DRAW_ORDER_KEY = 'godotDrawOrder';

/** A material that records nothing keeps three's own order, so its ranks are zero. */
const NO_DRAW_ORDER: OpaqueDrawKey = Object.freeze({ priority: 0, shaderRank: 0, materialRank: 0 });

/** The `userData` entry that records the draw order of a material. */
export const drawOrderUserData = (order: OpaqueDrawKey) => ({ [DRAW_ORDER_KEY]: order });

/**
 * The `render_priority` and the two ranks `materialUseOrder` gives a material, or none.
 * @perFrame
 */
export function drawOrderOf(material: Pick<THREE.Material, 'userData'>): OpaqueDrawKey {
  return (material.userData[DRAW_ORDER_KEY] as OpaqueDrawKey | undefined) ?? NO_DRAW_ORDER;
}

// sprite_3d.cpp:311
/**
 * A draw's `render_priority`: a Sprite3D or Label3D holds its own in the render order.
 * @perFrame
 */
export function drawPriority(renderOrder: number, { priority }: OpaqueDrawKey): number {
  return renderOrder + priority;
}
