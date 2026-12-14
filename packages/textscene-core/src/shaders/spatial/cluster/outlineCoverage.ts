import * as THREE from 'three';
import { allTiles, type TileCoverage, type TiledView } from './tileColumns.js';
import { CLUSTER_CONE_SIDES } from '../../../godot/rendering/clusterElement.js';

/** The rim points overfit the cone as Godot's cone mesh does. */
const RIM_OVERFIT = 1 / Math.cos(Math.PI / CLUSTER_CONE_SIDES);
const RIM = Array.from({ length: CLUSTER_CONE_SIDES }, (_, index) => {
  const angle = (index / CLUSTER_CONE_SIDES) * Math.PI * 2;
  return new THREE.Vector2(Math.cos(angle), Math.sin(angle));
});
const CAPACITY = Math.max(8, CLUSTER_CONE_SIDES + 1);
const EDGE_WORDS = 4;

function turn(o: THREE.Vector2, a: THREE.Vector2, b: THREE.Vector2): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** Scratch for one screen hull. Mark the element before preparing the next one. */
export class OutlineCoverage {
  private readonly corner = new THREE.Vector3();
  private readonly projected = new THREE.Vector3();
  private readonly sorted = Array.from({ length: CAPACITY }, () => new THREE.Vector2());
  private readonly hull = new Array<THREE.Vector2>(CAPACITY * 2);
  private readonly edges = new Float64Array(CAPACITY * 2 * EDGE_WORDS);
  private used = 0;
  private size = 0;

  /**
   * The extent calculation has already placed the box's corners in view space.
   * @perFrame
   */
  box(corners: readonly THREE.Vector3[], view: TiledView): TileCoverage {
    for (let i = 0; i < corners.length; i++) {
      if (!this.insert(corners[i]!, view, i)) return allTiles;
    }
    return this.outline(corners.length, view.size);
  }

  /** @perFrame */
  cone(toView: THREE.Matrix4, half: THREE.Vector3, view: TiledView): TileCoverage {
    const { corner } = this;
    corner.set(0, 0, half.z).applyMatrix4(toView);
    if (!this.insert(corner, view, 0)) return allTiles;
    const rim = half.x * RIM_OVERFIT;
    for (let i = 0; i < RIM.length; i++) {
      const direction = RIM[i]!;
      corner.set(direction.x * rim, direction.y * rim, -half.z).applyMatrix4(toView);
      if (!this.insert(corner, view, i + 1)) return allTiles;
    }
    return this.outline(RIM.length + 1, view.size);
  }

  /**
   * Keep the projected prefix sorted by x then y. A corner past the near plane needs the whole extent.
   * @perFrame
   */
  private insert(corner: THREE.Vector3, view: TiledView, count: number): boolean {
    const { camera, width, height } = view;
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera && -corner.z < camera.near) return false;
    const { projected, sorted } = this;
    projected.copy(corner).applyMatrix4(camera.projectionMatrix);
    const next = sorted[count]!.set((projected.x * 0.5 + 0.5) * width, (0.5 - projected.y * 0.5) * height);
    let at = count;
    while (at > 0) {
      const previous = sorted[at - 1]!;
      if ((previous.x - next.x || previous.y - next.y) <= 0) break;
      sorted[at--] = previous;
    }
    sorted[at] = next;
    return true;
  }

  /**
   * Andrew's monotone chain. The other chain supplies the last point of this one.
   * @perFrame
   */
  private chain(start: number, step: number, count: number, offset: number): number {
    const { sorted, hull } = this;
    let end = offset;
    for (let i = 0; i < count; i++) {
      const next = sorted[start + i * step]!;
      while (end >= offset + 2 && turn(hull[end - 2]!, hull[end - 1]!, next) <= 0) end--;
      hull[end++] = next;
    }
    return end - 1;
  }

  /** @perFrame */
  private outline(count: number, size: number): TileCoverage {
    const { edges, hull } = this;
    const split = this.chain(0, 1, count, 0);
    const length = this.chain(count - 1, -1, count, split);
    for (let i = 0; i < length; i++) {
      const a = hull[i]!;
      const b = hull[(i + 1) % length]!;
      const at = i * EDGE_WORDS;
      edges[at] = a.x;
      edges[at + 1] = a.y;
      edges[at + 2] = b.x - a.x;
      edges[at + 3] = b.y - a.y;
    }
    this.used = length * EDGE_WORDS;
    this.size = size;
    return this.covers;
  }

  /**
   * Each hull edge has the hull on its left. Reject tiles wholly to its right.
   * @perFrame
   */
  private readonly covers: TileCoverage = (x, y) => {
    const { edges, used, size } = this;
    const halfTile = size / 2;
    const centreX = (x + 0.5) * size;
    const centreY = (y + 0.5) * size;
    for (let edge = 0; edge < used; edge += EDGE_WORDS) {
      const ax = edges[edge]!;
      const ay = edges[edge + 1]!;
      const dx = edges[edge + 2]!;
      const dy = edges[edge + 3]!;
      const reach = dx * (centreY - ay) - dy * (centreX - ax) + halfTile * (Math.abs(dx) + Math.abs(dy));
      if (reach < 0) return false;
    }
    return true;
  };
}
