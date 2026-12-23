import * as THREE from 'three';
import { hasSurface, type Aabb } from '../../godot/math/aabb.js';
import { transformStoredBox } from '../../shaders/pipeline/transformBox.js';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import { copyAabb, type InstancePlacement } from '../visibilityRange/placements.js';

/** Written by InstanceBounds.measure and valid until the next measurement. */
const scratchPose = new THREE.Matrix4();
const scratchLocal = new THREE.Box3();
const extent = new THREE.Vector3();

// renderer_scene_cull.cpp:1679,2046, transform_3d.h:209-231
function orderInvertedBox({ min, max }: THREE.Box3): boolean {
  if (!hasSurface(extent.subVectors(max, min))) return false;
  extent.copy(min);
  min.min(max);
  max.max(extent);
  return true;
}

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
  isInView: boolean | undefined;

  /** Undefined until both the local box and the pose are available. */
  hasSurface: boolean | undefined;

  get currentWorldBox(): THREE.Box3 | null {
    return this.view && this.view === ProjectedObjects.viewId && this.isInView !== undefined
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
    if (!placement.nodeMatrixWorld(scratchPose)) return this.clear(undefined);
    if (custom) copyAabb(scratchLocal, custom);
    else if (!placement.ownAabb(scratchLocal)) return this.clear(undefined);
    // renderer_scene_cull.cpp:1988-1992,2046
    if (margin) scratchLocal.expandByScalar(margin);
    if (scratchLocal.isEmpty() && !orderInvertedBox(scratchLocal)) return this.clear(false);
    this.update(scratchPose, scratchLocal);
  }

  private clear(hasSurface: false | undefined): void {
    this.hasSurface = hasSurface;
    if (this.world.isEmpty()) return;
    this.world.makeEmpty();
    this.version++;
  }

  /** @perFrame */
  private update(matrix: THREE.Matrix4, box: THREE.Box3): void {
    if (!this.world.isEmpty() && this.pose.equals(matrix) && this.local.equals(box)) return;
    this.pose.copy(matrix);
    this.local.copy(box);
    // renderer_scene_cull.cpp:1679
    this.hasSurface = !box.min.equals(box.max);
    // Lamp ties can turn on the last bit of the same box the cull indexes.
    transformStoredBox(this.world.copy(box), matrix);
    this.version++;
  }
}
