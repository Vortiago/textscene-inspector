import * as THREE from 'three';
import type { ClusterShape, TileCoverage, TiledView } from './tileColumns.js';
import { CLUSTER_CONE_SIDES } from '../../../godot/rendering/clusterElement.js';

/** The rim points overfit the cone as Godot's cone mesh does. */
const RIM_OVERFIT = 1 / Math.cos(Math.PI / CLUSTER_CONE_SIDES);

const point = new THREE.Vector3();

/** A box or a cone against each tile: whether no edge of its screen hull has the whole tile outside. */
export function outlineCoverage(
  shape: Exclude<ClusterShape, 'sphere'>,
  toView: THREE.Matrix4,
  half: THREE.Vector3,
  view: TiledView
): TileCoverage {
  const hull = screenHull(volumePoints(shape, toView, half), view);
  if (!hull) return () => true;
  const edges = new Float64Array(hull.length * 4);
  hull.forEach(([ax, ay], index) => {
    const [bx, by] = hull[(index + 1) % hull.length]!;
    edges.set([ax, ay, bx - ax, by - ay], index * 4);
  });
  const halfTile = view.size / 2;
  return (x, y) => {
    const centreX = (x + 0.5) * view.size;
    const centreY = (y + 0.5) * view.size;
    for (let edge = 0; edge < edges.length; edge += 4) {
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

/** A box's corners, or a cone's apex and the overfit rim of its base, in view space. */
function volumePoints(shape: Exclude<ClusterShape, 'sphere'>, toView: THREE.Matrix4, half: THREE.Vector3) {
  if (shape === 'box') {
    return [0, 1, 2, 3, 4, 5, 6, 7].map((corner) =>
      new THREE.Vector3(
        corner & 1 ? half.x : -half.x,
        corner & 2 ? half.y : -half.y,
        corner & 4 ? half.z : -half.z
      ).applyMatrix4(toView)
    );
  }
  const rim = half.x * RIM_OVERFIT;
  return [
    new THREE.Vector3(0, 0, half.z).applyMatrix4(toView),
    ...Array.from({ length: CLUSTER_CONE_SIDES }, (_, index) => {
      const angle = (index / CLUSTER_CONE_SIDES) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(angle) * rim, Math.sin(angle) * rim, -half.z).applyMatrix4(toView);
    }),
  ];
}

/** The convex hull of `points` on the screen in pixels, or none when one reaches the camera plane. */
function screenHull(points: THREE.Vector3[], view: TiledView): [number, number][] | null {
  const isPerspective = (view.camera as THREE.PerspectiveCamera).isPerspectiveCamera === true;
  if (isPerspective && points.some((corner) => -corner.z < view.camera.near)) return null;
  const projected = points.map((corner): [number, number] => {
    point.copy(corner).applyMatrix4(view.camera.projectionMatrix);
    return [(point.x * 0.5 + 0.5) * view.width, (0.5 - point.y * 0.5) * view.height];
  });
  return convexHull(projected);
}

/** Andrew's monotone chain: each edge has the hull on its left, as `outlineCoverage` reads it. */
function convexHull(points: [number, number][]): [number, number][] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: number[], a: number[], b: number[]) =>
    (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!);
  const chain = (ordered: [number, number][]) => {
    const hull: [number, number][] = [];
    for (const next of ordered) {
      while (hull.length >= 2 && turn(hull.at(-2)!, hull.at(-1)!, next) <= 0) hull.pop();
      hull.push(next);
    }
    return hull.slice(0, -1);
  };
  return [...chain(sorted), ...chain([...sorted].reverse())];
}
