import * as THREE from 'three';
import { basisOfMatrix4, basisOrthonormalized } from '../../godot/math/basis.js';
import { distanceFade } from '../../godot/rendering/distanceFade.js';
import { srgbToLinear } from '../../godot/math/color.js';
import type { Rgba } from '../../godot/math/math.js';
import { ClusterElement, type ClusterBox } from './cluster/cluster.js';

/** The four textures of a Decal, each an entry of the decal atlas. */
export type DecalMap = 'albedo' | 'normal' | 'orm' | 'emission';

/** What a decal reads of its node, in Godot's property names. */
export interface DecalLook {
  readonly size: { readonly x: number; readonly y: number; readonly z: number };
  readonly modulate: Rgba;
  readonly albedo_mix: number;
  readonly emission_energy: number;
  readonly normal_fade: number;
  readonly upper_fade: number;
  readonly lower_fade: number;
  readonly cull_mask: number;
  readonly distance_fade_enabled: boolean;
  readonly distance_fade_begin: number;
  readonly distance_fade_length: number;
  readonly sorting_offset: number;
}

/** A texture's place in the decal atlas, in fractions of the atlas: an `AtlasRect`. */
export interface DecalRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A Decal node as the renderer reads it. */
export interface DecalSource {
  readonly matrixWorld: THREE.Matrix4;
  readonly look: DecalLook;
  /** Where the atlas holds the decal's texture for `map`, null for a map the decal lacks. */
  mapRect(map: DecalMap): DecalRect | null;
}

/** `max_decals` (`texture_storage.h:348`). */
export const MAX_DECALS = 512;

/** `Decal::set_size` floors each component here (`decal.cpp:33-36`). */
const MIN_SIZE = 0.001;

/** The decal's half size, `decal_extents` (`texture_storage.cpp:3367`). */
export function decalExtents({ size }: DecalLook, target: THREE.Vector3): THREE.Vector3 {
  return target
    .set(Math.max(size.x, MIN_SIZE), Math.max(size.y, MIN_SIZE), Math.max(size.z, MIN_SIZE))
    .multiplyScalar(0.5);
}

/** Nearest first less each sorting offset (`texture_storage.cpp:3328-3365`). Reused by each `sort`. */
export class DecalOrder<D extends DecalSource> {
  private readonly candidates: D[] = [];
  private readonly distances: number[] = [];
  private readonly depths: number[] = [];
  /** The candidates' indices, sorted by depth. */
  readonly order: number[] = [];
  private readonly byDepth = (a: number, b: number): number => this.depths[a]! - this.depths[b]!;

  /** Sorts `decals` for a render from `cameraWorld`. Tree order breaks a tie, as the sort is stable. */
  sort(decals: readonly D[], cameraWorld: THREE.Matrix4): void {
    cameraOrigin.setFromMatrixPosition(cameraWorld);
    this.candidates.length = this.distances.length = this.depths.length = this.order.length = 0;
    for (const decal of decals) {
      if (this.candidates.length === MAX_DECALS) break;
      const distance = cameraOrigin.distanceTo(decalOrigin.setFromMatrixPosition(decal.matrixWorld));
      if (isPastFade(decal.look, distance) || isFlat(decal)) continue;
      this.order.push(this.candidates.length);
      this.candidates.push(decal);
      this.distances.push(distance);
      this.depths.push(distance - decal.look.sorting_offset);
    }
    this.order.sort(this.byDepth);
  }

  decal(index: number): D {
    return this.candidates[index]!;
  }

  /** The factor the decal's distance fade multiplies its alpha and its emission by. */
  fade(index: number): number {
    const { look } = this.candidates[index]!;
    return look.distance_fade_enabled
      ? distanceFade(look.distance_fade_begin, look.distance_fade_length, this.distances[index]!)
      : 1;
  }
}

const cameraOrigin = new THREE.Vector3();
const decalOrigin = new THREE.Vector3();

function isPastFade(look: DecalLook, distance: number): boolean {
  return look.distance_fade_enabled && distance > look.distance_fade_begin + look.distance_fade_length;
}

/** A collapsed box has no inverse to project through: Godot's would be all NaN, which draws nothing. */
function isFlat({ matrixWorld }: DecalSource): boolean {
  return matrixWorld.determinant() === 0;
}

/** Without an albedo or emission texture Godot writes no row (`:3394-3399`). */
export function hasDrawnMap(decal: DecalSource): boolean {
  return decal.mapRect('albedo') !== null || decal.mapRect('emission') !== null;
}

/** `DecalData` (`light_data_inc.glsl`), in std430 words. */
export const DECAL_WORDS = 60;

const RECT_WORD: Readonly<Record<DecalMap, number>> = { albedo: 20, normal: 24, orm: 28, emission: 32 };
const DECAL_MAPS = Object.keys(RECT_WORD) as readonly DecalMap[];

/** A mapless decal keeps its place and adds no box, as in Godot (`texture_storage.cpp:3316-3486`). */
export class DecalBuffer {
  private readonly order = new DecalOrder<DecalSource>();
  /** Every place's words, which a skipped place keeps from an earlier pack. */
  private readonly places = new Uint32Array(MAX_DECALS * DECAL_WORDS);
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
    let isChanged = count * DECAL_WORDS !== this.words.length;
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
      const at = place * DECAL_WORDS;
      if (!isChanged) isChanged = slotWords.some((word, offset) => word !== this.places[at + offset]);
      this.places.set(slotWords, at);
      this.boxes.push({
        type: ClusterElement.DECAL,
        transform: decal.matrixWorld,
        halfSize: decalExtents(decal.look, new THREE.Vector3()),
      });
    });
    this.words = this.places.subarray(0, count * DECAL_WORDS);
    return isChanged;
  }
}

/** The box `[0, 1]` in x and z and `[-1, 1]` in y, as `uv_xform` maps it (`texture_storage.cpp:3319`). */
const UV_TRANSFORM = new THREE.Matrix4().set(2, 0, 0, -1, 0, 1, 0, 0, 0, 0, 2, -1, 0, 0, 0, 1);

/** The view-space point to box coordinate matrix (`texture_storage.cpp:3367-3372`), into `target`. */
export function viewToDecalBox(
  { matrixWorld, look }: DecalSource,
  viewInverse: THREE.Matrix4,
  target: THREE.Matrix4
): THREE.Matrix4 {
  boxScale.makeScale(...decalExtents(look, extents).toArray());
  return target.copy(viewInverse).multiply(matrixWorld).multiply(boxScale).multiply(UV_TRANSFORM).invert();
}

/** Scratch for one `writeDecal`, overwritten by the next. */
const slotWords = new Uint32Array(DECAL_WORDS);
const slotFloats = new Float32Array(slotWords.buffer);
const viewInverse = new THREE.Matrix4();
const viewBasis = new THREE.Matrix3();
const toDecal = new THREE.Matrix4();
const boxScale = new THREE.Matrix4();
const extents = new THREE.Vector3();
const column = new THREE.Vector3();

function writeDecal(decal: DecalSource, fade: number): void {
  const { look, matrixWorld } = decal;
  slotWords.fill(0);
  slotFloats.set(viewToDecalBox(decal, viewInverse, toDecal).elements, 0);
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
