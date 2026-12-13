import * as THREE from 'three';
import { basisOrthonormalize, basisSetColumn, type MutableBasis } from '../../../godot/math/basis.js';
import { vector3DotOf, vector3NormalizeInto } from '../../../godot/math/vector.js';
import type { LightAxes } from './fitDirectionalShadowBox.js';
import {
  MAX_SHADOW_CULL_PLANES,
  SHADOW_SILHOUETTES,
  skipsShadowEdge,
} from '../../../godot/rendering/lights/shadowCasterCull.js';
import { cameraFrustum } from '../../pipeline/cameraFrustum.js';
import { drawsGodotRows } from '../../pipeline/godotRows.js';
import { DIRECTIONAL_SHADOW_MAX_SPLITS } from '../../../godot/rendering/lights/directionalShadow.js';
import { CasterVolume, type CasterSplits } from '../casterVolume.js';

// three orders the planes right, left, bottom, top, far, near (Frustum.js:104-123).
const GODOT_ORDER = [5, 4, 1, 3, 0, 2];
const TURNED_ORDER = [5, 4, 1, 2, 0, 3];
const projection = new THREE.Frustum();
const towardLight = new THREE.Vector3();
const third = new THREE.Vector3();

/** Scratch for one light's culling direction. */
const basis: MutableBasis = [0, 0, 0, 0, 0, 0, 0, 0, 0];

/**
 * Light3D disables scale (light_3d.cpp:497) before the culler normalizes its Z column
 * (rendering_light_culler.cpp:109-110). At a parallel edge a single bit can change the facing test.
 * @perFrame
 */
function faceLight(axes: LightAxes): void {
  basisSetColumn(basis, 0, axes.x);
  basisSetColumn(basis, 1, axes.y);
  basisSetColumn(basis, 2, axes.z);
  for (let i = 0; i < basis.length; i++) basis[i] = Math.fround(basis[i]!);
  basisOrthonormalize(basis);
  vector3NormalizeInto(towardLight, basis[2], basis[5], basis[8]);
}

/**
 * A unit step from a far corner loses low bits in real_t (rendering_light_culler.cpp:275-284).
 * @perFrame
 */
function realPoint(point: THREE.Vector3): void {
  point.set(Math.fround(point.x), Math.fround(point.y), Math.fround(point.z));
}

/** The viewing camera's world-space planes and corners, shared by all the lights of one fit. */
export class ShadowView {
  readonly corners = Array.from({ length: 8 }, () => new THREE.Vector3());
  readonly planes = GODOT_ORDER.map(() => new THREE.Plane());

  /** @perFrame */
  set(camera: THREE.Camera): this {
    const source = cameraFrustum(camera, projection).planes;
    // renderInGodotRows reverses clip Y. The silhouette table needs both the planes and corners upright.
    const turned = drawsGodotRows(camera);
    const order = turned ? TURNED_ORDER : GODOT_ORDER;
    const top = turned ? -1 : 1;
    for (let i = 0; i < order.length; i++) {
      const plane = this.planes[i]!.copy(source[order[i]!]!);
      realPoint(plane.normal);
    }
    const near = camera.reversedDepth ? 1 : camera.coordinateSystem === THREE.WebGPUCoordinateSystem ? 0 : -1;
    const far = camera.reversedDepth ? 0 : 1;
    for (let i = 0; i < this.corners.length; i++) {
      const corner = this.corners[i]!.set(i & 2 ? 1 : -1, i & 1 ? -top : top, i & 4 ? near : far).unproject(
        camera
      );
      realPoint(corner);
    }
    return this;
  }
}

/** The largest distance from an inward-facing plane to a point in the box. */
function furthest(plane: THREE.Plane, box: THREE.Box3): number {
  const { x, y, z } = plane.normal;
  return (
    x * (x > 0 ? box.max.x : box.min.x) +
    y * (y > 0 ? box.max.y : box.min.y) +
    z * (z > 0 ? box.max.z : box.min.z) +
    plane.constant
  );
}

/** Each light and viewport starts a different pass. The instance retains no light or viewport. */
let nextPass = 0;

/** The camera volume extended towards a directional light (rendering_light_culler.cpp:231-314). */
export class DirectionalCasterCull implements CasterSplits {
  readonly splits = Array.from(
    { length: DIRECTIONAL_SHADOW_MAX_SPLITS },
    (_, i) => new DirectionalCasterVolume(this, i)
  );
  pass = 0;
  private splitCount = 0;
  private readonly planes = Array.from({ length: MAX_SHADOW_CULL_PLANES }, () => new THREE.Plane());
  private count = 0;

  /** three walks all slots synchronously after updateMatrices (WebGLShadowMap.js:291-358). */
  beginPass(splitCount: number): void {
    this.pass = splitCount > 1 ? ++nextPass : 0;
    this.splitCount = splitCount;
  }

  /** A placed instance needs its world box and the common planes just once per light. */
  slotsFor(box: THREE.Box3): number {
    if (!this.holds(box)) return 0;
    let slots = 0;
    for (let i = 0; i < this.splitCount; i++) {
      if (this.splits[i]!.holdsSplit(box)) slots |= 1 << i;
    }
    return slots;
  }

  /**
   * three's planes face inwards, so we use the direction towards the light for the facing test.
   * @perFrame
   */
  set(view: ShadowView | null, axes: LightAxes): void {
    this.pass = 0;
    this.count = 0;
    if (!view) return;
    faceLight(axes);
    let mask = 0;
    for (let i = 0; i < view.planes.length; i++) {
      const plane = view.planes[i]!;
      if (vector3DotOf(plane.normal, towardLight) > 0) {
        this.planes[this.count++]!.copy(plane);
        mask |= 1 << i;
      }
    }
    const winding = SHADOW_SILHOUETTES[mask]!;
    for (let i = 0; i < winding.length; i++) {
      const a = view.corners[winding[i]!]!;
      const b = view.corners[winding[(i + 1) % winding.length]!]!;
      third.copy(a).add(towardLight);
      realPoint(third);
      if (skipsShadowEdge(a.distanceTo(b), b.distanceTo(third), a.distanceTo(third))) continue;
      this.planes[this.count++]!.setFromCoplanarPoints(a, b, third);
    }
  }

  /** Boundary contact passes this test (rendering_light_culler.cpp:138-144). */
  holds(box: THREE.Box3): boolean {
    for (let i = 0; i < this.count; i++) if (furthest(this.planes[i]!, box) < 0) return false;
    return true;
  }
}

/** Each split tests the same light volume, then its own stricter planes (renderer_scene_cull.h:210-225). */
class DirectionalCasterVolume extends CasterVolume {
  constructor(
    private readonly cull: DirectionalCasterCull,
    slot: number
  ) {
    super(cull, 1 << slot);
  }

  holdsSplit(box: THREE.Box3): boolean {
    for (let i = 0; i < this.planes.length; i++) if (furthest(this.planes[i]!, box) <= 0) return false;
    return true;
  }

  override intersectsBox(box: THREE.Box3): boolean {
    return this.holdsSplit(box) && this.cull.holds(box);
  }
}
