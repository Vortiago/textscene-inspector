import type * as THREE from 'three';
import { InstanceFrustum } from '../../godot/rendering/instanceFrustum.js';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import type { InstanceBounds } from './instanceBounds.js';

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
    if (this.rows.length * 6 > this.data.length) {
      const larger = new Float64Array(Math.max(this.data.length * 2, 6 * 16));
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
    row.bounds.inView = undefined;
    if (this.data.length > 6 * 16 && this.rows.length * 6 <= this.data.length / 4)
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
      const version = bounds.version;
      bounds.measure();
      bounds.view = viewId;
      if (version !== bounds.version) this.updates++;
      if (bounds.world.isEmpty()) {
        bounds.inView = undefined;
        continue;
      }
      if (row.version !== bounds.version) {
        bounds.world.min.toArray(data, 6 * i);
        bounds.world.max.toArray(data, 6 * i + 3);
        row.version = bounds.version;
      }
      this.tested++;
      bounds.inView = frustum.intersects(data, 6 * i);
      if (bounds.inView) this.inside++;
    }
  }
}
