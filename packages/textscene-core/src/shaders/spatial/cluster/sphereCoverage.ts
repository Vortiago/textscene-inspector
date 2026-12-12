import * as THREE from 'three';
import type { TileCoverage, TiledView } from './tileColumns.js';

/** Per tile: the axis and half angle of the cone round its corner rays, or its rectangle when orthogonal. */
const COLUMN_WORDS = 4;

// The cones are in view space. A pan, orbit or moving light leaves them unchanged.
export class SphereColumns {
  private readonly inverse = new THREE.Matrix4();
  private width = 0;
  private height = 0;
  private size = 0;
  private isPerspective = false;
  private columns?: Float64Array;

  forView(view: TiledView): Float64Array {
    const { camera, width, height, size } = view;
    const isPerspective = (camera as THREE.PerspectiveCamera).isPerspectiveCamera === true;
    if (
      this.columns &&
      this.width === width &&
      this.height === height &&
      this.size === size &&
      this.isPerspective === isPerspective &&
      this.inverse.equals(camera.projectionMatrixInverse)
    )
      return this.columns;
    this.columns = sphereColumns(view, isPerspective);
    this.width = width;
    this.height = height;
    this.size = size;
    this.isPerspective = isPerspective;
    this.inverse.copy(camera.projectionMatrixInverse);
    return this.columns;
  }
}

function sphereColumns(view: TiledView, isPerspective: boolean): Float64Array {
  const { camera, tiles, rows } = view;
  const corners = Array.from({ length: (tiles + 1) * (rows + 1) }, (_, at) => {
    const x = (((at % (tiles + 1)) * view.size) / view.width) * 2 - 1;
    const y = 1 - ((Math.floor(at / (tiles + 1)) * view.size) / view.height) * 2;
    const point = new THREE.Vector3(x, y, -1).applyMatrix4(camera.projectionMatrixInverse);
    return isPerspective ? point.normalize() : point;
  });
  const columns = new Float64Array(tiles * rows * COLUMN_WORDS);
  const axis = new THREE.Vector3();
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < tiles; x++) {
      const at = x + (tiles + 1) * y;
      const a = corners[at]!;
      const b = corners[at + 1]!;
      const c = corners[at + tiles + 1]!;
      const d = corners[at + tiles + 2]!;
      const word = (x + tiles * y) * COLUMN_WORDS;
      if (!isPerspective) {
        columns[word] = a.x;
        columns[word + 1] = d.x;
        columns[word + 2] = d.y;
        columns[word + 3] = a.y;
        continue;
      }
      axis.set(0, 0, 0).add(a).add(b).add(c).add(d).normalize();
      axis.toArray(columns, word);
      columns[word + 3] = Math.max(axis.angleTo(a), axis.angleTo(b), axis.angleTo(c), axis.angleTo(d));
    }
  return columns;
}

/** A sphere against each tile's cone or rectangle: four planes would keep it past a tile's corner. */
export function sphereCoverage(
  toView: THREE.Matrix4,
  half: number,
  view: TiledView,
  columns: Float64Array
): TileCoverage {
  const centre = new THREE.Vector3().setFromMatrixPosition(toView);
  const radius = half * new THREE.Vector3().setFromMatrixColumn(toView, 0).length();
  if (!(view.camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
    return (x, y) => {
      const word = (x + view.tiles * y) * COLUMN_WORDS;
      const gapX = Math.max(columns[word]! - centre.x, centre.x - columns[word + 1]!, 0);
      const gapY = Math.max(columns[word + 2]! - centre.y, centre.y - columns[word + 3]!, 0);
      return Math.hypot(gapX, gapY) <= radius;
    };
  }
  const distance = centre.length();
  if (distance <= radius) return () => true;
  const angularRadius = Math.asin(radius / distance);
  centre.divideScalar(distance);
  return (x, y) => {
    const word = (x + view.tiles * y) * COLUMN_WORDS;
    const cosine = columns[word]! * centre.x + columns[word + 1]! * centre.y + columns[word + 2]! * centre.z;
    return Math.acos(Math.min(Math.max(cosine, -1), 1)) - angularRadius <= columns[word + 3]!;
  };
}
