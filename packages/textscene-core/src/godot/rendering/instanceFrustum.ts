interface Plane {
  readonly normal: { readonly x: number; readonly y: number; readonly z: number };
  readonly constant: number;
}

// renderer_scene_cull.h:157-226
export class InstanceFrustum {
  private readonly planes = new Float64Array(6 * 4);
  private readonly corners = new Uint8Array(6 * 3);

  /** @perFrame */
  set(planes: readonly Plane[]): void {
    for (let i = 0; i < 6; i++) {
      const { normal, constant } = planes[i]!;
      this.planes[4 * i] = normal.x;
      this.planes[4 * i + 1] = normal.y;
      this.planes[4 * i + 2] = normal.z;
      this.planes[4 * i + 3] = constant;
      // The view planes face inward here.
      this.corners[3 * i] = normal.x < 0 ? 0 : 3;
      this.corners[3 * i + 1] = normal.y < 0 ? 1 : 4;
      this.corners[3 * i + 2] = normal.z < 0 ? 2 : 5;
    }
  }

  /** @perFrame */
  intersects(bounds: Float64Array, offset: number): boolean {
    const { planes, corners } = this;
    for (let i = 0, j = 0; i < 24; i += 4, j += 3) {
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
