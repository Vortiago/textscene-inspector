import * as THREE from 'three';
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

/** A mapless decal keeps its place and adds no box, as in Godot (`texture_storage.cpp:3316-3486`). */
export class DecalBuffer {
  private readonly order = new DecalOrder<DecalSource>();
  /** Every place's words, which a skipped place keeps from an earlier pack. */
  private readonly places = new Uint32Array(MAX_DECALS * DECAL_DATA_WORDS);
  /** 1 for each place whose decal added a box in the last pack. Written only by `pack`. */
  private readonly isDrawnAt = new Uint8Array(MAX_DECALS);
  /** The words of the sorted decals, a view of `places` that each `pack` replaces. */
  words = this.places.subarray(0, 0);
  /** The boxes of the decals with words, in order. */
  readonly boxes: ClusterBox[] = [];

  /** Packs `decals` for a render from `cameraWorld`. Answers whether any word changed. */
  pack(decals: readonly DecalSource[], cameraWorld: THREE.Matrix4): boolean {
    this.order.sort(decals, cameraWorld);
    const count = this.order.order.length;
    let isChanged = count * DECAL_DATA_WORDS !== this.words.length;
    camera.copy(cameraWorld);
    viewInverse.copy(cameraWorld).invert();
    viewBasis.setFromMatrix4(viewInverse);
    this.boxes.length = 0;
    this.order.order.forEach((index, place) => {
      const decal = this.order.decal(index);
      const isDrawn = hasDrawnMap(decal) ? 1 : 0;
      // A place that stops drawing keeps its words, so only the box it drops tells the cluster.
      if (this.isDrawnAt[place] !== isDrawn) isChanged = true;
      this.isDrawnAt[place] = isDrawn;
      if (!isDrawn) return;
      writeDecal(decal, this.order.fade(index));
      const at = place * DECAL_DATA_WORDS;
      if (!isChanged) isChanged = slotWords.some((word, offset) => word !== this.places[at + offset]);
      this.places.set(slotWords, at);
      this.boxes.push({
        type: ClusterElement.DECAL,
        transform: decal.matrixWorld,
        halfSize: decalExtents(decal.look, new THREE.Vector3()),
      });
    });
    this.words = this.places.subarray(0, count * DECAL_DATA_WORDS);
    return isChanged;
  }
}

/** Scratch for one `writeDecal`, overwritten by the next. */
const slotWords = new Uint32Array(DECAL_DATA_WORDS);
const slotFloats = new Float32Array(slotWords.buffer);
const camera = new THREE.Matrix4();
const viewInverse = new THREE.Matrix4();
const viewBasis = new THREE.Matrix3();
const toDecal = new THREE.Matrix4();
const column = new THREE.Vector3();

function writeDecal(decal: DecalSource, fade: number): void {
  const { look, matrixWorld } = decal;
  slotWords.fill(0);
  slotFloats.set(viewToDecalBox(decal, camera, toDecal).elements, 0);
  slotFloats[19] = look.albedo_mix;
  for (const map of DECAL_MAPS) writeRect(RECT_WORD[map], decal.mapRect(map));
  const { r, g, b, a } = look.modulate;
  slotFloats.set(
    [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b), a * fade, look.emission_energy * fade],
    36
  );
  slotWords[41] = look.cull_mask >>> 0;
  slotFloats[42] = look.upper_fade;
  slotFloats[43] = look.lower_fade;
  if (decal.mapRect('normal')) writeNormalBasis(matrixWorld);
  column.setFromMatrixColumn(matrixWorld, 1).normalize().applyMatrix3(viewBasis).toArray(slotFloats, 56);
  slotFloats[59] = look.normal_fade;
}

function writeRect(at: number, rect: DecalRect | null): void {
  if (rect) slotFloats.set([rect.x, rect.y, rect.width, rect.height], at);
}

/** `normal_xform`: the view basis times the orthonormalised decal basis, as columns (`:3430-3437`). */
function writeNormalBasis(matrixWorld: THREE.Matrix4): void {
  const basis = basisOrthonormalized(basisOfMatrix4(matrixWorld));
  for (let index = 0; index < 3; index++)
    column
      .set(basis[index]!, basis[index + 3]!, basis[index + 6]!)
      .applyMatrix3(viewBasis)
      .toArray(slotFloats, 44 + index * 4);
}

/** The decals one render of a scene shows, and the atlas views they read. A new object for each render. */
export interface ShownDecals {
  readonly sources: readonly DecalSource[];
  /** `decal_atlas_srgb`. */
  readonly atlas: THREE.Texture;
  /** `decal_atlas`: the bytes as stored. */
  readonly linearAtlas: THREE.Texture;
}
