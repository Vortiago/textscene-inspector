import * as THREE from 'three';
import { sameWordsAt } from '../template/sameWordsAt.js';
import { basisOfMatrix4, basisOrthonormalized } from '../../godot/math/basis.js';
import { srgbToLinear } from '../../godot/math/color.js';
import { ClusterElement } from '../../godot/rendering/clusterElement.js';
import type { ClusterBox } from './cluster/cluster.js';
import {
  decalExtents,
  DecalOrder,
  hasDrawnMap,
  viewToDecalBox,
  type DecalMap,
  type DecalRect,
  type DecalSource,
} from './decalOrder.js';
import { DECAL_DATA_WORDS } from '../../godot/rendering/lightData.js';
import { MAX_DECALS } from '../../godot/rendering/decalAtlas.js';

const RECT_WORD: Readonly<Record<DecalMap, number>> = { albedo: 20, normal: 24, orm: 28, emission: 32 };
const DECAL_MAPS = Object.keys(RECT_WORD) as readonly DecalMap[];

const TRANSFORM_WORDS = 16;
const NORMAL_WORD = 56;

export class DecalBuffer {
  readonly order = new DecalOrder<DecalSource>();
  private readonly places = new Uint32Array(MAX_DECALS * DECAL_DATA_WORDS);
  /** 1 for each place whose decal added a box in the last pack. Written only by `pack`. */
  private readonly isDrawnAt = new Uint8Array(MAX_DECALS);
  /** The sorted rows share a view of `places` until the row count changes. */
  words = this.places.subarray(0, 0);
  /** A decal without albedo or emission has a row and no box. */
  readonly boxes: ClusterBox[] = [];

  private readonly slotWords = new Uint32Array(DECAL_DATA_WORDS);
  private readonly slotFloats = new Float32Array(this.slotWords.buffer);
  private readonly camera = new THREE.Matrix4();
  private readonly viewInverse = new THREE.Matrix4();
  private readonly viewBasis = new THREE.Matrix3();
  private readonly toDecal = new THREE.Matrix4();
  private readonly column = new THREE.Vector3();

  /** Packs `decals` for a render from `cameraWorld`. Answers whether any word changed. */
  pack(decals: readonly DecalSource[], cameraWorld: THREE.Matrix4): boolean {
    const { camera, viewInverse, viewBasis, slotWords } = this;
    this.order.sort(decals, cameraWorld);
    const count = this.order.order.length;
    const length = count * DECAL_DATA_WORDS;
    let isChanged = length !== this.words.length;
    camera.copy(cameraWorld);
    viewInverse.copy(cameraWorld).invert();
    viewBasis.setFromMatrix4(viewInverse);
    this.boxes.length = 0;
    for (let place = 0; place < count; place++) {
      const index = this.order.order[place]!;
      const decal = this.order.decal(index);
      const isDrawn = hasDrawnMap(decal) ? 1 : 0;
      // Removing the last albedo or emission map can drop the box without changing its row.
      if (this.isDrawnAt[place] !== isDrawn) isChanged = true;
      this.isDrawnAt[place] = isDrawn;
      const at = place * DECAL_DATA_WORDS;
      this.writeProjection(decal);
      if (isDrawn) this.writeSurface(decal, this.order.fade(index));
      else this.keepSurface(at);
      if (!isChanged) isChanged = !sameWordsAt(this.places, at, slotWords);
      this.places.set(slotWords, at);
      if (!isDrawn) continue;
      this.boxes.push({
        type: ClusterElement.DECAL,
        transform: decal.matrixWorld,
        halfSize: decalExtents(decal.look, new THREE.Vector3()),
      });
    }
    if (this.words.length !== length) this.words = this.places.subarray(0, length);
    return isChanged;
  }

  // texture_storage.cpp:3388-3420
  private writeProjection(decal: DecalSource): void {
    const { slotFloats, camera, toDecal, column, viewBasis } = this;
    slotFloats.set(viewToDecalBox(decal, camera, toDecal).elements, 0);
    column
      .setFromMatrixColumn(decal.matrixWorld, 1)
      .normalize()
      .applyMatrix3(viewBasis)
      .toArray(slotFloats, NORMAL_WORD);
    slotFloats[59] = decal.look.normal_fade;
  }

  private keepSurface(at: number): void {
    for (let i = TRANSFORM_WORDS; i < NORMAL_WORD; i++) this.slotWords[i] = this.places[at + i]!;
  }

  private writeSurface(decal: DecalSource, fade: number): void {
    const { slotWords, slotFloats } = this;
    const { look, matrixWorld } = decal;
    slotWords.fill(0, TRANSFORM_WORDS, NORMAL_WORD);
    slotFloats[19] = look.albedo_mix;
    for (const map of DECAL_MAPS) this.writeRect(RECT_WORD[map], decal.mapRect(map));
    const { r, g, b, a } = look.modulate;
    slotFloats[36] = srgbToLinear(r);
    slotFloats[37] = srgbToLinear(g);
    slotFloats[38] = srgbToLinear(b);
    slotFloats[39] = a * fade;
    slotFloats[40] = look.emission_energy * fade;
    slotWords[41] = look.cull_mask >>> 0;
    slotFloats[42] = look.upper_fade;
    slotFloats[43] = look.lower_fade;
    if (decal.mapRect('normal')) this.writeNormalBasis(matrixWorld);
  }

  private writeRect(at: number, rect: DecalRect | null): void {
    if (!rect) return;
    const { slotFloats } = this;
    slotFloats[at] = rect.x;
    slotFloats[at + 1] = rect.y;
    slotFloats[at + 2] = rect.width;
    slotFloats[at + 3] = rect.height;
  }

  /** `normal_xform`: the view basis times the orthonormalised decal basis, as columns (`:3430-3437`). */
  private writeNormalBasis(matrixWorld: THREE.Matrix4): void {
    const { column, viewBasis, slotFloats } = this;
    const basis = basisOrthonormalized(basisOfMatrix4(matrixWorld));
    for (let index = 0; index < 3; index++)
      column
        .set(basis[index]!, basis[index + 3]!, basis[index + 6]!)
        .applyMatrix3(viewBasis)
        .toArray(slotFloats, 44 + index * 4);
  }
}

/** The decals one render of a scene shows, and the atlas views they read. A new object for each render. */
export interface ShownDecals {
  readonly sources: readonly DecalSource[];
  /** `decal_atlas_srgb`. */
  readonly atlas: THREE.Texture;
  /** `decal_atlas`: the bytes as stored. */
  readonly linearAtlas: THREE.Texture;
}
