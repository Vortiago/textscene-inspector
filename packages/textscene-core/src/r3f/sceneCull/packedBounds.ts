import type * as THREE from 'three';
import { INSTANCE_BOUNDS_STRIDE, InstanceFrustum } from '../../godot/rendering/instanceFrustum.js';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import type { InstanceBounds } from './instanceBounds.js';

/** Reserve a small block on first use so mounting a handful of meshes takes one allocation. */
const MIN_ROWS = 16;
const MIN_CAPACITY = INSTANCE_BOUNDS_STRIDE * MIN_ROWS;

interface Row {
  index: number;
  bounds: InstanceBounds;
  version: number;
}

export class PackedBounds {
  private readonly frustum = new InstanceFrustum();
  private readonly rows: Row[] = [];
  private data = new Float64Array(0);
  updates = 0;
  tested = 0;
  inside = 0;

  /** @notPerFrame on mount, including objects arriving after the first draw */
  add(bounds: InstanceBounds): () => void {
    const row = { index: this.rows.length, bounds, version: -1 };
    this.rows.push(row);
    if (this.rows.length * INSTANCE_BOUNDS_STRIDE > this.data.length) {
      const larger = new Float64Array(Math.max(this.data.length * 2, MIN_CAPACITY));
      larger.set(this.data);
      this.data = larger;
    }
    return () => this.remove(row);
  }

  /** The last instance fills the hole. A save replacing one mesh leaves every other row in place. */
  private remove(row: Row): void {
    if (row.index < 0) return;
    const last = this.rows.pop()!;
    if (row !== last) {
      last.index = row.index;
      last.version = -1;
      this.rows[row.index] = last;
    }
    row.index = -1;
    row.bounds.isInView = undefined;
    if (this.data.length > MIN_CAPACITY && this.rows.length * INSTANCE_BOUNDS_STRIDE <= this.data.length / 4)
      this.data = this.data.slice(0, this.data.length / 2);
  }

  /** @perFrame */
  cull(view: THREE.Frustum): void {
    const { rows, data, frustum } = this;
    frustum.set(view.planes);
    const viewId = ProjectedObjects.viewId;
    this.updates = 0;
    this.tested = 0;
    this.inside = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const { bounds } = row;
      bounds.measure();
      bounds.view = viewId;
      if (!bounds.hasSurface) {
        if (row.version !== -1) {
          row.version = -1;
          this.updates++;
        }
        // A missing placement falls back to the mesh. Godot skips a measured box without a surface.
        bounds.isInView = bounds.hasSurface;
        continue;
      }
      const offset = INSTANCE_BOUNDS_STRIDE * i;
      // A shadow or LOD query may have measured this change before the camera scan.
      if (row.version !== bounds.version) {
        bounds.world.min.toArray(data, offset);
        bounds.world.max.toArray(data, offset + 3);
        row.version = bounds.version;
        this.updates++;
      }
      this.tested++;
      bounds.isInView = frustum.intersects(data, offset);
      if (bounds.isInView) this.inside++;
    }
  }
}
