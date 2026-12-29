import * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import { basisOfMatrix4 } from '../../godot/math/basis.js';
import { storedVector3 } from '../../godot/math/real.js';
import {
  affineInverseTransform3D,
  multiplyTransform3D,
  storedTransform3D,
  transform3DOf,
  type Transform3D,
} from '../../godot/math/transform3d.js';
import { DECAL_MIN_SIZE } from '../../godot/scene/decal.js';
import { distanceFade } from '../../godot/rendering/distanceFade.js';
import type { Rgba } from '../../godot/math/math.js';
import { MAX_DECALS } from '../../godot/rendering/decalAtlas.js';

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

/** The decal's half size, `decal_extents` (`texture_storage.cpp:3367`). */
export function decalExtents({ size }: DecalLook, target: THREE.Vector3): THREE.Vector3 {
  return target
    .set(Math.max(size.x, DECAL_MIN_SIZE), Math.max(size.y, DECAL_MIN_SIZE), Math.max(size.z, DECAL_MIN_SIZE))
    .multiplyScalar(0.5);
}

/** Nearest first less each sorting offset (`texture_storage.cpp:3328-3365`). Reused by each `sort`. */
export class DecalOrder<D extends DecalSource> {
  private readonly cameraOrigin = new THREE.Vector3();
  private readonly decalOrigin = new THREE.Vector3();
  private readonly candidates: D[] = [];
  private readonly distances: number[] = [];
  private readonly depths: number[] = [];
  /** The candidates' indices, sorted by depth. */
  readonly order: number[] = [];
  private readonly byDepth = (a: number, b: number): number => this.depths[a]! - this.depths[b]!;

  /** @perFrame */
  clear(): void {
    truncate(this.candidates, 0);
    truncate(this.distances, 0);
    truncate(this.depths, 0);
    truncate(this.order, 0);
  }

  /** Sorts `decals` for a render from `cameraWorld`. Tree order breaks a tie, as the sort is stable. */
  sort(decals: readonly D[], cameraWorld: THREE.Matrix4): void {
    const { cameraOrigin, decalOrigin } = this;
    cameraOrigin.setFromMatrixPosition(cameraWorld);
    this.clear();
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

/** The box `[0, 1]` in x and z and `[-1, 1]` in y: `uv_xform` (`texture_storage.cpp:3319-3321`). */
const UV_TRANSFORM = transform3DOf([2, 0, 0, 0, 1, 0, 0, 0, 2], { x: -1, y: 0, z: -1 });

/**
 * The view-space point to box matrix in float32 (`texture_storage.cpp:3389-3398`), into `target`.
 * @perFrame
 */
export function viewToDecalBox(
  { matrixWorld, look }: DecalSource,
  cameraWorld: THREE.Matrix4,
  target: THREE.Matrix4
): THREE.Matrix4 {
  const { x, y, z } = storedVector3(decalExtents(look, extents));
  const scale = transform3DOf([x, 0, 0, 0, y, 0, 0, 0, z], { x: 0, y: 0, z: 0 });
  const toView = affineInverseTransform3D(storedTransform3DOf(cameraWorld));
  const toBox = [storedTransform3DOf(matrixWorld), scale, UV_TRANSFORM].reduce(multiplyTransform3D, toView);
  return matrix4Of(affineInverseTransform3D(toBox), target);
}

/** Scratch for one `viewToDecalBox`, overwritten by the next. */
const extents = new THREE.Vector3();

function storedTransform3DOf({ elements: e }: THREE.Matrix4): Transform3D {
  return storedTransform3D(
    transform3DOf(basisOfMatrix4({ elements: e }), { x: e[12]!, y: e[13]!, z: e[14]! })
  );
}

/** @perFrame */
function matrix4Of({ basis_x: r0, basis_y: r1, basis_z: r2, origin: o }: Transform3D, target: THREE.Matrix4) {
  return target.set(r0.x, r0.y, r0.z, o.x, r1.x, r1.y, r1.z, o.y, r2.x, r2.y, r2.z, o.z, 0, 0, 0, 1);
}
