/**
 * The decals a scene draws with, packed as the texels each lit fragment fetches: Godot's `DecalData`
 * (`texture_storage.cpp:3316-3486`), one row per decal laid out as `decalRowLayout.ts` says, in the
 * view space of the camera that renders them.
 */

import * as THREE from 'three';
import { basisOrthonormalized } from '../../godot/math/basis.js';
import { sRGBToLinearRGB } from '../../utils/colorSpace.js';
import type { AtlasRect } from '../../resources/textures/atlastexture/types.js';
import {
  decalExtents,
  DecalOrder,
  hasDrawnMap,
  type DecalLook,
  type DecalSource,
} from '../../shaders/spatial/decals.js';
import { RowBuffer } from '../rowTexture/packedRows.js';
import { DECAL_MAPS, DECAL_TEXEL, RECT_TEXEL, type DecalMap } from './decalRowLayout.js';
import {
  highMaskHalf,
  lowMaskHalf,
  SCENE_ROW_TEXELS,
  setMatrixRows,
  setTexel,
} from '../sceneRows/sceneRowTexels.js';

export type { DecalLook };
export { MAX_DECALS } from '../../shaders/spatial/decals.js';

/** What the shader reads of one decal. */
export type DrawnDecal = DecalSource;

/** The box `[0, 1]` in x and z and `[-1, 1]` in y, as `uv_xform` maps it (`texture_storage.cpp:3319-3321`). */
const UV_TRANSFORM = new THREE.Matrix4().set(2, 0, 0, -1, 0, 1, 0, 0, 0, 0, 2, -1, 0, 0, 0, 1);

/** Scratch for one `decalTexels`, overwritten by each. */
const viewInverse = new THREE.Matrix4();
const toDecal = new THREE.Matrix4();
const boxScale = new THREE.Matrix4();
const extents = new THREE.Vector3();
const normal = new THREE.Vector3();
/** The atlas rectangle of each map of the decal being packed, set by `readRects`. */
const rects: Record<DecalMap, AtlasRect | null> = { albedo: null, normal: null, orm: null, emission: null };

/**
 * The rows of the drawn decals, rewritten in place by each `pack`. The mask goes in two 16-bit
 * halves, as a float holds 24 bits exactly.
 */
export class DecalRows extends RowBuffer {
  private readonly order = new DecalOrder<DrawnDecal>();

  constructor() {
    super(SCENE_ROW_TEXELS * 4);
  }

  /**
   * Packs the decals `DecalOrder` keeps for a render from `cameraWorld`. A decal with neither an
   * albedo nor an emission texture takes a place in Godot and draws nothing, so it gets no row here.
   * Answers whether any row changed.
   */
  pack(decals: readonly DrawnDecal[], cameraWorld: THREE.Matrix4): boolean {
    this.begin();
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

function readRects(decal: DrawnDecal): void {
  for (const map of DECAL_MAPS) rects[map] = decal.mapRect(map);
}

/** The texels of the decal being packed, overwritten by each `decalTexels`. */
const row = new Float32Array(SCENE_ROW_TEXELS * 4);

/** Packs `decal` and its `rects` into the row. `fade` is the distance fade, which scales the alpha and the emission energy. */
function decalTexels(decal: DrawnDecal, fade: number): Float32Array {
  const { look } = decal;
  setMatrixRows(row, DECAL_TEXEL.toDecal, toDecalMatrix(decal).elements);
  const up = normal.setFromMatrixColumn(decal.matrixWorld, 1).normalize().transformDirection(viewInverse);
  setTexel(row, DECAL_TEXEL.up, up.x, up.y, up.z, look.normal_fade);
  for (const map of DECAL_MAPS) setRect(map, rects[map]);
  // Godot's modulate is a linear colour, its alpha untouched (`texture_storage.cpp:3470-3474`).
  const [r, g, b] = sRGBToLinearRGB(look.modulate.r, look.modulate.g, look.modulate.b);
  setTexel(row, DECAL_TEXEL.modulate, r, g, b, look.modulate.a * fade);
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
function setNormalBasis({ matrixWorld }: DrawnDecal): void {
  if (rects.normal === null) {
    for (let i = 0; i < 3; i++) setTexel(row, DECAL_TEXEL.normalBasis + i, 0, 0, 0, 0);
    return;
  }
  const e = matrixWorld.elements;
  const basis = basisOrthonormalized([e[0]!, e[4]!, e[8]!, e[1]!, e[5]!, e[9]!, e[2]!, e[6]!, e[10]!]);
  for (let i = 0; i < 3; i++) {
    const column = normal.set(basis[i]!, basis[i + 3]!, basis[i + 6]!).transformDirection(viewInverse);
    setTexel(row, DECAL_TEXEL.normalBasis + i, column.x, column.y, column.z, 0);
  }
}

/** The view-space point to box coordinate matrix (`texture_storage.cpp:3367-3372`). */
function toDecalMatrix({ matrixWorld, look }: DrawnDecal): THREE.Matrix4 {
  boxScale.makeScale(...decalExtents(look, extents).toArray());
  return toDecal.copy(viewInverse).multiply(matrixWorld).multiply(boxScale).multiply(UV_TRANSFORM).invert();
}
