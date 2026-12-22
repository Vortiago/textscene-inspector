interface Plane {
  readonly normal: { readonly x: number; readonly y: number; readonly z: number };
  readonly constant: number;
}

/** One xyz minimum and one xyz maximum (renderer_scene_cull.h:199-209). */
export const INSTANCE_BOUNDS_STRIDE = 6;

// Four sides plus near and far, each with an extreme corner (renderer_scene_cull.h:157-226).
const CAMERA_PLANES = 6;
const PLANE_COMPONENTS = 4;
const CORNER_AXES = INSTANCE_BOUNDS_STRIDE / 2;

export class InstanceFrustum {
  private readonly planes = new Float64Array(CAMERA_PLANES * PLANE_COMPONENTS);
  private readonly corners = new Uint8Array(CAMERA_PLANES * CORNER_AXES);

  /** @perFrame */
  set(planes: readonly Plane[]): void {
    for (let i = 0; i < CAMERA_PLANES; i++) {
      const { normal, constant } = planes[i]!;
      const plane = PLANE_COMPONENTS * i;
      const corner = CORNER_AXES * i;
      this.planes[plane] = normal.x;
      this.planes[plane + 1] = normal.y;
      this.planes[plane + 2] = normal.z;
      this.planes[plane + 3] = constant;
      // The view planes face inward here.
      this.corners[corner] = normal.x < 0 ? 0 : 3;
      this.corners[corner + 1] = normal.y < 0 ? 1 : 4;
      this.corners[corner + 2] = normal.z < 0 ? 2 : 5;
    }
  }

  /** @perFrame */
  intersects(bounds: Float64Array, offset: number): boolean {
    const { planes, corners } = this;
    for (let i = 0, j = 0; i < planes.length; i += PLANE_COMPONENTS, j += CORNER_AXES) {
      const distance =
        planes[i]! * bounds[offset + corners[j]!]! +
        planes[i + 1]! * bounds[offset + corners[j + 1]!]! +
        planes[i + 2]! * bounds[offset + corners[j + 2]!]! +
        planes[i + 3]!;
      if (distance <= 0) return false;
    }
    return true;
  }
}
