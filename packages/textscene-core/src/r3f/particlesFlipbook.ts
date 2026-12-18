/**
 * The flipbook a CanvasItemMaterial with `particles_animation` gives a canvas item: the vertex shader
 * `canvas_item_material.cpp:117-134` generates. It shrinks the item to one cell and windows the UV
 * to the cell `INSTANCE_CUSTOM.z` picks. CPUParticles2D and the 2D mesh nodes share it.
 */

import { clamp, posmod } from '../godot/math/math';
import type { CanvasItemMaterialProperties } from '../resources/materials/canvasitemmaterial/types';

export interface ParticlesFlipbook {
  hFrames: number;
  vFrames: number;
  /** `particles_anim_loop`: wrap past the last cell instead of holding on it. */
  loop: boolean;
}

/** One cell of the sheet: the divisor of the item's size and UV, and the UV offset. */
export interface FlipbookCell {
  hFrames: number;
  vFrames: number;
  uOffset: number;
  vOffset: number;
}

/**
 * A vertex x in Godot's y-down space, shrunk to `cell`.
 * @canonical A vertex x shrunk to a flipbook cell
 * @perFrame
 */
export function cellX(cell: FlipbookCell, x: number): number {
  return x / cell.hFrames;
}

/**
 * @canonical A vertex y shrunk to a flipbook cell
 * @perFrame
 */
export function cellY(cell: FlipbookCell, y: number): number {
  return y / cell.vFrames;
}

/**
 * A U windowed to `cell`.
 * @canonical A U windowed to a flipbook cell
 * @perFrame
 */
export function cellU(cell: FlipbookCell, u: number): number {
  return u / cell.hFrames + cell.uOffset;
}

/**
 * A V in three's V-up space, windowed to `cell`, which Godot windows in its V-down space.
 * @canonical A V windowed to a flipbook cell
 * @perFrame
 */
export function cellV(cell: FlipbookCell, v: number): number {
  return 1 - ((1 - v) / cell.vFrames + cell.vOffset);
}

/** What an item with no flipbook shows: the whole texture at its own size. */
const WHOLE_TEXTURE: FlipbookCell = { hFrames: 1, vFrames: 1, uOffset: 0, vOffset: 0 };

/** The material's flipbook, or null when it has none. */
export function particlesFlipbook(material: CanvasItemMaterialProperties | null): ParticlesFlipbook | null {
  if (!material?.particlesAnimation) return null;
  return {
    hFrames: material.particlesAnimHFrames,
    vFrames: material.particlesAnimVFrames,
    loop: material.particlesAnimLoop,
  };
}

/** Written only by `flipbookCell`. */
const pickedCell: FlipbookCell = { hFrames: 1, vFrames: 1, uOffset: 0, vOffset: 0 };

/**
 * The cell the vertex shader picks for `INSTANCE_CUSTOM.z`, valid until the next call.
 * @perFrame
 */
export function flipbookCell(flipbook: ParticlesFlipbook | null, z: number): Readonly<FlipbookCell> {
  if (!flipbook) return WHOLE_TEXTURE;
  const hFrames = Math.max(1, Math.floor(flipbook.hFrames));
  const vFrames = Math.max(1, Math.floor(flipbook.vFrames));
  const frame = cellIndex(z, hFrames * vFrames, flipbook.loop);
  pickedCell.hFrames = hFrames;
  pickedCell.vFrames = vFrames;
  pickedCell.uOffset = (frame % hFrames) / hFrames;
  pickedCell.vOffset = Math.floor((frame + 0.5) / hFrames) / vFrames;
  return pickedCell;
}

/**
 * `floor(z * total)`, clamped to the cells without a loop and wrapped with one.
 * @perFrame
 */
function cellIndex(z: number, totalFrames: number, loop: boolean): number {
  const frame = Math.floor(z * totalFrames);
  // A non-finite z would poison every UV. The first cell is the one a broken value falls back to.
  if (!Number.isFinite(frame)) return 0;
  if (!loop) return clamp(frame, 0, totalFrames - 1);
  // GLSL `mod` follows the sign of the divisor, so a negative z wraps up.
  return posmod(frame, totalFrames);
}
