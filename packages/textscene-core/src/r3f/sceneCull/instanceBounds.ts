import * as THREE from 'three';
import type { Aabb } from '../../godot/math/aabb.js';
import { transformBox } from '../../shaders/pipeline/transformBox.js';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import { copyAabb, type InstancePlacement } from '../visibilityRange/placements.js';

const pose = new THREE.Matrix4();
const local = new THREE.Box3();

interface Source {
  readonly placement: InstancePlacement;
  readonly customAabb: Aabb | null;
  readonly extraCullMargin: number;
}

export class InstanceBounds {
  constructor(private readonly source: Source) {}
  private readonly pose = new THREE.Matrix4();
  private readonly local = new THREE.Box3();
  readonly world = new THREE.Box3();
  version = 0;
  view = 0;
  inView: boolean | undefined;

  get hasSurface(): boolean {
    return !this.local.min.equals(this.local.max);
  }

  get custom(): boolean {
    return this.source.customAabb !== null;
  }

  get currentWorldBox(): THREE.Box3 | null {
    return this.view && this.view === ProjectedObjects.viewId && this.inView !== undefined
      ? this.world
      : null;
  }

  /** @perFrame */
  measure(): void {
    const { placement, customAabb: custom, extraCullMargin: margin } = this.source;
    const rigid = placement.rigid;
    if (rigid && !custom && !margin && !rigid.box.isEmpty()) {
      this.update(rigid.node.matrixWorld, rigid.box);
      return;
    }
    if (custom) copyAabb(local, custom);
    else if (!placement.ownAabb(local)) local.makeEmpty();
    if (local.isEmpty() || !placement.nodeMatrixWorld(pose)) {
      if (!this.world.isEmpty()) {
        this.world.makeEmpty();
        this.version++;
      }
      return;
    }
    // renderer_scene_cull.cpp:1988-1992,2046
    if (margin) local.expandByScalar(margin);
    this.update(pose, local);
  }

  /** @perFrame */
  private update(matrix: THREE.Matrix4, box: THREE.Box3): void {
    if (!this.world.isEmpty() && this.pose.equals(matrix) && this.local.equals(box)) return;
    this.pose.copy(matrix);
    this.local.copy(box);
    transformBox(this.world.copy(box), matrix);
    this.version++;
  }
}
