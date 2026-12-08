/**
 * The decals a scene draws with, packed as the texels each lit fragment fetches: Godot's `DecalData`
 * (`texture_storage.cpp:3316-3486`), one row per decal laid out as `decalRowLayout.ts` says, in the
 * view space of the camera that renders them.
 */

import * as THREE from 'three';
import { basisOfMatrix4, basisOrthonormalized } from '../../godot/math/basis.js';
import { sRGBToLinearRGB } from '../../utils/colorSpace.js';
import type { AtlasRect } from '../../resources/textures/atlastexture/types.js';
import {
  DecalOrder,
  hasDrawnMap,
  viewToDecalBox,
  type DecalSource,
} from '../../shaders/spatial/decalOrder.js';
import { RowBuffer } from '../rowTexture/packedRows.js';
import { DECAL_MAPS, DECAL_TEXEL, RECT_TEXEL, type DecalMap } from './decalRowLayout.js';
import {
  highMaskHalf,
  lowMaskHalf,
  SCENE_ROW_TEXELS,
  setMatrixRows,
  setTexel,
} from '../sceneRows/sceneRowTexels.js';

/** Scratch for one `decalTexels`, overwritten by each. */
const camera = new THREE.Matrix4();
const viewInverse = new THREE.Matrix4();
const toDecal = new THREE.Matrix4();
const normal = new THREE.Vector3();
/** The atlas rectangle of each map of the decal being packed, set by `readRects`. */
const rects: Record<DecalMap, AtlasRect | null> = { albedo: null, normal: null, orm: null, emission: null };

/**
 * The rows of the drawn decals, rewritten in place by each `pack`. The mask goes in two 16-bit
 * halves, as a float holds 24 bits exactly.
 */
export class DecalRows extends RowBuffer {
  private readonly order = new DecalOrder<DecalSource>();

  constructor() {
    super(SCENE_ROW_TEXELS * 4);
  }

  /** A decal with no albedo or emission texture draws nothing in Godot, so it gets no row. */
  pack(decals: readonly DecalSource[], cameraWorld: THREE.Matrix4): boolean {
    this.begin();
    camera.copy(cameraWorld);
    viewInverse.copy(cameraWorld).invert();
    this.order.sort(decals, cameraWorld);
    for (const index of this.order.order) {
      const decal = this.order.decal(index);
      if (!hasDrawnMap(decal)) continue;
      readRects(decal);
      this.append(decalTexels(decal, this.order.fade(index)));
    }
    return this.finish();
  }
}

/** @perFrame */
function readRects(decal: DecalSource): void {
  for (let index = 0; index < DECAL_MAPS.length; index++) {
    rects[DECAL_MAPS[index]!] = decal.mapRect(DECAL_MAPS[index]!);
  }
}

/** The texels of the decal being packed, overwritten by each `decalTexels`. */
const row = new Float32Array(SCENE_ROW_TEXELS * 4);

/**
 * Packs `decal` and its `rects` into the row. `fade` is the distance fade, which scales the alpha and the emission energy.
 * @perFrame
 */
function decalTexels(decal: DecalSource, fade: number): Float32Array {
  const { look } = decal;
  setMatrixRows(row, DECAL_TEXEL.toDecal, viewToDecalBox(decal, camera, toDecal).elements);
  const up = normal.setFromMatrixColumn(decal.matrixWorld, 1).normalize().transformDirection(viewInverse);
  setTexel(row, DECAL_TEXEL.up, up.x, up.y, up.z, look.normal_fade);
  for (let index = 0; index < DECAL_MAPS.length; index++)
    setRect(DECAL_MAPS[index]!, rects[DECAL_MAPS[index]!]);
  // Godot's modulate is a linear colour, its alpha untouched (`texture_storage.cpp:3470-3474`).
  const linear = sRGBToLinearRGB(look.modulate.r, look.modulate.g, look.modulate.b);
  setTexel(row, DECAL_TEXEL.modulate, linear[0], linear[1], linear[2], look.modulate.a * fade);
  setTexel(
    row,
    DECAL_TEXEL.maskAndFades,
    lowMaskHalf(look.cull_mask),
    highMaskHalf(look.cull_mask),
    look.upper_fade,
    look.lower_fade
  );
  setTexel(row, DECAL_TEXEL.energyAndMix, look.emission_energy * fade, look.albedo_mix, 0, 0);
  setNormalBasis(decal);
  return row;
}

function setRect(map: DecalMap, rect: AtlasRect | null): void {
  const at = RECT_TEXEL[map];
  if (rect) setTexel(row, at, rect.x, rect.y, rect.width, rect.height);
  else setTexel(row, at, 0, 0, 0, 0);
}

/**
 * The columns of the decal's basis, orthonormalised as `Basis::orthonormalized` does, in view space.
 * The scale drops, so the decal's normal map tilts the normal and does not stretch it. Godot computes
 * it only for a decal with a normal map (`texture_storage.cpp:3430-3437`), and the rest keep zero.
 */
function setNormalBasis({ matrixWorld }: DecalSource): void {
  if (rects.normal === null) {
    for (let i = 0; i < 3; i++) setTexel(row, DECAL_TEXEL.normalBasis + i, 0, 0, 0, 0);
    return;
  }
  const basis = basisOrthonormalized(basisOfMatrix4(matrixWorld));
  for (let i = 0; i < 3; i++) {
    const column = normal.set(basis[i]!, basis[i + 3]!, basis[i + 6]!).transformDirection(viewInverse);
    setTexel(row, DECAL_TEXEL.normalBasis + i, column.x, column.y, column.z, 0);
  }
}
