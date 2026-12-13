import * as THREE from 'three';
import {
  MAX_SHADOW_CULL_PLANES,
  SHADOW_SILHOUETTES,
  skipsShadowEdge,
} from '../../../godot/rendering/lights/shadowCasterCull.js';
import { cameraFrustum } from '../../pipeline/cameraFrustum.js';
import { drawsGodotRows } from '../../pipeline/godotRows.js';
import { CasterVolume } from '../casterVolume.js';

// three orders the planes right, left, bottom, top, far, near (Frustum.js:104-123).
const GODOT_ORDER = [5, 4, 1, 3, 0, 2];
const TURNED_ORDER = [5, 4, 1, 2, 0, 3];
const projection = new THREE.Frustum();
const towardLight = new THREE.Vector3();
const third = new THREE.Vector3();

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
    for (let i = 0; i < order.length; i++) this.planes[i]!.copy(source[order[i]!]!);
    const near = camera.reversedDepth ? 1 : camera.coordinateSystem === THREE.WebGPUCoordinateSystem ? 0 : -1;
    const far = camera.reversedDepth ? 0 : 1;
    for (let i = 0; i < this.corners.length; i++) {
      this.corners[i]!.set(i & 2 ? 1 : -1, i & 1 ? -top : top, i & 4 ? near : far).unproject(camera);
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

/** The camera volume extended towards a directional light (rendering_light_culler.cpp:231-314). */
export class DirectionalCasterCull {
  private readonly planes = Array.from({ length: MAX_SHADOW_CULL_PLANES }, () => new THREE.Plane());
  private count = 0;

  /**
   * three's planes face inwards, so we use the direction towards the light for the facing test.
   * @perFrame
   */
  set(view: ShadowView | null, light: THREE.Vector3, target: THREE.Vector3): void {
    this.count = 0;
    if (!view) return;
    towardLight.subVectors(light, target).normalize();
    let mask = 0;
    for (let i = 0; i < view.planes.length; i++) {
      const plane = view.planes[i]!;
      if (plane.normal.dot(towardLight) > 0) {
        this.planes[this.count++]!.copy(plane);
        mask |= 1 << i;
      }
    }
    const winding = SHADOW_SILHOUETTES[mask]!;
    for (let i = 0; i < winding.length; i++) {
      const a = view.corners[winding[i]!]!;
      const b = view.corners[winding[(i + 1) % winding.length]!]!;
      third.copy(a).add(towardLight);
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
export class DirectionalCasterVolume extends CasterVolume {
  constructor(private readonly cull: DirectionalCasterCull) {
    super();
  }

  override intersectsBox(box: THREE.Box3): boolean {
    for (let i = 0; i < this.planes.length; i++) if (furthest(this.planes[i]!, box) <= 0) return false;
    return this.cull.holds(box);
  }
}
