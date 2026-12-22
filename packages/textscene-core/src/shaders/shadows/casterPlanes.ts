import * as THREE from 'three';
import { vector3DotOf } from '../../godot/math/vector.js';
import {
  MAX_SHADOW_CULL_PLANES,
  SHADOW_SILHOUETTES,
  skipsShadowEdge,
} from '../../godot/rendering/lights/shadowCasterCull.js';
import { cameraFrustum } from '../pipeline/cameraFrustum.js';
import { drawsGodotRows } from '../pipeline/godotRows.js';

// three orders the planes right, left, bottom, top, far, near (Frustum.js:104-123).
const GODOT_ORDER = [5, 4, 1, 3, 0, 2];
const TURNED_ORDER = [5, 4, 1, 2, 0, 3];
const projection = new THREE.Frustum();
const third = new THREE.Vector3();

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

  /** rendering_light_culler.cpp:350-414 */
  seesLight(origin: THREE.Vector3, range: number, end: THREE.Vector3 | null, radius: number): boolean {
    for (let index = 0; index < this.planes.length; index++) {
      const plane = this.planes[index]!;
      const distance = plane.distanceToPoint(origin);
      if (distance > 0) continue;
      if (distance <= -range || (end && plane.distanceToPoint(end) <= -radius)) return false;
    }
    return true;
  }
}

/** The largest distance from an inward-facing plane to a point in the box. */
export function furthest(plane: THREE.Plane, box: THREE.Box3): number {
  const { x, y, z } = plane.normal;
  return (
    x * (x > 0 ? box.max.x : box.min.x) +
    y * (y > 0 ? box.max.y : box.min.y) +
    z * (z > 0 ? box.max.z : box.min.z) +
    plane.constant
  );
}

export class CasterPlanes {
  private readonly planes = Array.from({ length: MAX_SHADOW_CULL_PLANES }, () => new THREE.Plane());
  private count = 0;

  /** three's planes face inwards (rendering_light_culler.cpp:240-314, :350-470). */
  set(view: ShadowView | null, light: THREE.Vector3, directional: boolean): void {
    this.count = 0;
    if (!view) return;
    let mask = 0;
    for (let i = 0; i < view.planes.length; i++) {
      const plane = view.planes[i]!;
      if ((directional ? vector3DotOf(plane.normal, light) : plane.distanceToPoint(light)) > 0) {
        this.planes[this.count++]!.copy(plane);
        mask |= 1 << i;
      }
    }
    const winding = SHADOW_SILHOUETTES[mask]!;
    for (let i = 0; i < winding.length; i++) {
      const a = view.corners[winding[i]!]!;
      const b = view.corners[winding[(i + 1) % winding.length]!]!;
      if (directional) {
        third.copy(a).add(light);
        realPoint(third);
      } else third.copy(light);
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
