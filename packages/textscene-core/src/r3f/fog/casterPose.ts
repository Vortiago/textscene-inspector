import type * as THREE from 'three';
import { casterVersionOf } from '../../shaders/shadows/casterInputs.js';
import { visibleInTree } from '../visibleInTree.js';

export class CasterPose {
  /** The values the last update took, `length` of them, then unused space. */
  private values = new Float64Array(64);
  private length = 0;
  /** Where the update in progress writes next. */
  private cursor = 0;
  private hasChanged = false;

  /** Takes the pose of `meshes` that cast, and answers whether it differs from the last one taken. */
  update(meshes: readonly THREE.Mesh[]): boolean {
    this.cursor = 0;
    this.hasChanged = false;
    for (const mesh of meshes) {
      if (!mesh.castShadow || !visibleInTree(mesh)) continue;
      const version = casterVersionOf(mesh);
      if (!version) continue;
      this.take(mesh.id);
      this.take(version);
    }
    const hasChanged = this.hasChanged || this.cursor !== this.length;
    this.length = this.cursor;
    return hasChanged;
  }

  private take(value: number): void {
    if (this.cursor === this.values.length) {
      const grown = new Float64Array(this.values.length * 2);
      grown.set(this.values);
      this.values = grown;
    }
    if (this.cursor >= this.length || this.values[this.cursor] !== value) this.hasChanged = true;
    this.values[this.cursor++] = value;
  }
}
