import * as THREE from 'three';

/** The mesh Godot rasterises for an element (`cluster_builder_rd.h:245-376`). */
export type ClusterShape = 'box' | 'sphere' | 'cone';

/** The view a cluster tiles, and the view-space ray or point of each tile corner. */
export interface TileColumns {
  readonly camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly tiles: number;
  readonly isPerspective: boolean;
  /** A ray through each tile corner in a perspective view, a view-space point in an orthogonal one. */
  readonly corners: readonly THREE.Vector3[];
}

/** The columns of `tiles` by `rows` tiles of `size` pixels over a view of `width` by `height` pixels. */
export function tileColumns(
  camera: TileColumns['camera'],
  width: number,
  height: number,
  size: number,
  tiles: number,
  rows: number
): TileColumns {
  const isPerspective = (camera as THREE.PerspectiveCamera).isPerspectiveCamera === true;
  const corners = Array.from({ length: (tiles + 1) * (rows + 1) }, (_, at) => {
    const x = (((at % (tiles + 1)) * size) / width) * 2 - 1;
    const y = 1 - ((Math.floor(at / (tiles + 1)) * size) / height) * 2;
    const point = new THREE.Vector3(x, y, -1).applyMatrix4(camera.projectionMatrixInverse);
    return isPerspective ? point.normalize() : point;
  });
  return { camera, width, height, size, tiles, isPerspective, corners };
}

/** Godot's cone mesh overfits its cone (`cluster_builder_rd.cpp:234-256`), and so do these rim points. */
const RIM_POINTS = 16;
const RIM_OVERFIT = 1 / Math.cos(Math.PI / RIM_POINTS);

const tileAxis = new THREE.Vector3();
const point = new THREE.Vector3();

/** An element's volume in view space, placed once for every tile it may cover. */
export class ShapeInView {
  private shape: ClusterShape = 'box';
  private radius = 0;
  private readonly centre = new THREE.Vector3();
  /** A box's or a cone's screen hull in pixels, or none when the volume reaches the camera plane. */
  private outline: [number, number][] = [];

  /** `toView` takes box space to view space. A sphere's radius and a cone's base radius are `half.x`. */
  place(shape: ClusterShape, toView: THREE.Matrix4, half: THREE.Vector3, columns: TileColumns): this {
    this.shape = shape;
    this.centre.setFromMatrixPosition(toView);
    this.radius = half.x * new THREE.Vector3().setFromMatrixColumn(toView, 0).length();
    this.outline = shape === 'sphere' ? [] : screenOutline(volumePoints(shape, toView, half), columns);
    return this;
  }

  /** Whether the volume misses the column of tile `x`, `y`: Godot's raster would draw none of it there. */
  missesTile(columns: TileColumns, x: number, y: number): boolean {
    return this.shape === 'sphere' ? this.sphereMisses(columns, x, y) : this.outlineMisses(columns, x, y);
  }

  /** The sphere against the cone round the tile's corner rays, or the rectangle round its corner points. */
  private sphereMisses(columns: TileColumns, x: number, y: number): boolean {
    const stride = columns.tiles + 1;
    const corners = [x + stride * y, x + 1 + stride * y, x + stride * (y + 1), x + 1 + stride * (y + 1)].map(
      (at) => columns.corners[at]!
    );
    const { centre, radius } = this;
    if (!columns.isPerspective) {
      const xs = corners.map((corner) => corner.x);
      const ys = corners.map((corner) => corner.y);
      const gapX = Math.max(Math.min(...xs) - centre.x, centre.x - Math.max(...xs), 0);
      const gapY = Math.max(Math.min(...ys) - centre.y, centre.y - Math.max(...ys), 0);
      return Math.hypot(gapX, gapY) > radius;
    }
    const distance = centre.length();
    if (distance <= radius) return false;
    tileAxis.set(0, 0, 0);
    for (const corner of corners) tileAxis.add(corner);
    tileAxis.normalize();
    const spread = Math.max(...corners.map((corner) => tileAxis.angleTo(corner)));
    return tileAxis.angleTo(centre) - Math.asin(radius / distance) > spread;
  }

  /** Whether one edge of the outline has the whole tile on its outer side. */
  private outlineMisses(columns: TileColumns, x: number, y: number): boolean {
    const { outline } = this;
    const left = x * columns.size;
    const top = y * columns.size;
    const tile = [
      [left, top],
      [left + columns.size, top],
      [left, top + columns.size],
      [left + columns.size, top + columns.size],
    ];
    return outline.some(([ax, ay], index) => {
      const [bx, by] = outline[(index + 1) % outline.length]!;
      return tile.every(([px, py]) => (bx - ax) * (py! - ay) - (by - ay) * (px! - ax) < 0);
    });
  }
}

/** A box's corners, or a cone's apex and the overfit rim of its base, in view space. */
function volumePoints(shape: ClusterShape, toView: THREE.Matrix4, half: THREE.Vector3): THREE.Vector3[] {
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
    ...Array.from({ length: RIM_POINTS }, (_, index) => {
      const angle = (index / RIM_POINTS) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(angle) * rim, Math.sin(angle) * rim, -half.z).applyMatrix4(toView);
    }),
  ];
}

/** The convex hull of `points` on the screen, or none when one reaches the camera plane. */
function screenOutline(points: THREE.Vector3[], columns: TileColumns): [number, number][] {
  const near = columns.isPerspective ? columns.camera.near : -Infinity;
  if (points.some((corner) => -corner.z < near)) return [];
  const projected = points.map((corner): [number, number] => {
    point.copy(corner).applyMatrix4(columns.camera.projectionMatrix);
    return [(point.x * 0.5 + 0.5) * columns.width, (0.5 - point.y * 0.5) * columns.height];
  });
  return convexHull(projected);
}

/** Andrew's monotone chain, in screen space where y grows downwards. */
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
