/**
 * One StandardMaterial3D → one three material description: the class and its prop bag.
 * `build.ts` and `<StandardMaterialSlot>` read only this, so both mean the same thing.
 * Each adapter binds textures first (`textureBinding.ts`). It value-imports `three`, so `index.ts`
 * never imports it.
 */

import * as THREE from 'three';
import { BillboardMode } from '../../../godot/rendering/materials/billboardMode';
import { recordedOn } from '../../../r3f/materials/recordedOnMaterial';

// Godot's default COLOR buffer is white (`mesh_storage.cpp:86-97`). three declares it on
// ShaderMaterial alone, so another class reads (0,0,0) and blacks out albedo. On the
// prototype, as `copy` drops it, and here, as this module mints every material that can
// read the default.
(THREE.Material.prototype as { defaultAttributeValues?: Record<string, number[]> }).defaultAttributeValues = {
  color: [1, 1, 1],
};

/** Which three material class a feature set needs. */
export type StandardMaterialClass = 'basic' | 'standard' | 'physical';

/** Where a derived material records the surface state the draw hooks read per draw group. */
const BILLBOARD_KEY = 'godotBillboard';

/** A surface's billboard: `billboard_mode` and `billboard_keep_scale`. */
interface SurfaceBillboard {
  readonly mode: number;
  readonly keepScale: boolean;
}

/** The billboard of Godot's default surface and of any material this derivation did not build. */
const NO_BILLBOARD: SurfaceBillboard = Object.freeze({
  mode: BillboardMode.BILLBOARD_DISABLED,
  keepScale: false,
});

/**
 * The billboard a material was derived with.
 * @perFrame
 */
export function billboardOf(material: THREE.Material): SurfaceBillboard {
  return recordedOn(material, BILLBOARD_KEY, NO_BILLBOARD);
}
