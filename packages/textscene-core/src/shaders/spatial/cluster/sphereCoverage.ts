import * as THREE from 'three';
import { allTiles, type TileCoverage, type TiledView } from './tileColumns.js';

/** Per tile: the axis and half angle of the cone round its corner rays, or its rectangle when orthogonal. */
const COLUMN_WORDS = 4;

/** Cosine from three's Vector3.angleTo, including its right angle for a zero vector. */
function cosine(axis: THREE.Vector3, lengthSq: number, corner: THREE.Vector3): number {
  const denominator = Math.sqrt(lengthSq * corner.lengthSq());
  return denominator === 0 ? 0 : axis.dot(corner) / denominator;
}

// The cones are in view space. A pan, orbit or moving light leaves them unchanged.
export class SphereColumns {
  private readonly corners: THREE.Vector3[] = [];
  private readonly axis = new THREE.Vector3();
  private readonly inverse = new THREE.Matrix4();
  private width = 0;
  private height = 0;
  private size = 0;
  private isPerspective = false;
  private columns?: Float64Array;

  /**
   * Borrow the columns until the next projection or tile change.
   * @perFrame
   */
  forView(view: TiledView): Float64Array {
    const { camera, width, height, size, tiles, rows } = view;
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
    const words = tiles * rows * COLUMN_WORDS;
    if (this.columns?.length !== words) this.columns = new Float64Array(words);
    this.write(view, isPerspective, this.columns);
    this.width = width;
    this.height = height;
    this.size = size;
    this.isPerspective = isPerspective;
    this.inverse.copy(camera.projectionMatrixInverse);
    return this.columns;
  }

  /**
   * Keep the previous row of corner rays while projecting the next one.
   * @perFrame
   */
  private write(view: TiledView, isPerspective: boolean, columns: Float64Array): void {
    const { camera, tiles, rows, size, width, height } = view;
    const { corners, axis } = this;
    const stride = tiles + 1;
    for (let y = 0; y <= rows; y++) {
      const row = (y & 1) * stride;
      const previous = stride - row;
      const vertical = 1 - ((y * size) / height) * 2;
      for (let x = 0; x <= tiles; x++) {
        const point = (corners[row + x] ??= new THREE.Vector3());
        point.set(((x * size) / width) * 2 - 1, vertical, -1).applyMatrix4(camera.projectionMatrixInverse);
        if (isPerspective) point.normalize();
      }
      if (y === 0) continue;
      for (let x = 0; x < tiles; x++) {
        const a = corners[previous + x]!;
        const d = corners[row + x + 1]!;
        const word = (x + tiles * (y - 1)) * COLUMN_WORDS;
        if (!isPerspective) {
          columns[word] = a.x;
          columns[word + 1] = d.x;
          columns[word + 2] = d.y;
          columns[word + 3] = a.y;
          continue;
        }
        const b = corners[previous + x + 1]!;
        const c = corners[row + x]!;
        axis.set(0, 0, 0).add(a).add(b).add(c).add(d).normalize();
        axis.toArray(columns, word);
        // The widest angle has the smallest cosine. Clamp and take acos once for the tile.
        const lengthSq = axis.lengthSq();
        const least = Math.min(
          cosine(axis, lengthSq, a),
          cosine(axis, lengthSq, b),
          cosine(axis, lengthSq, c),
          cosine(axis, lengthSq, d)
        );
        columns[word + 3] = Math.acos(Math.min(1, Math.max(-1, least)));
      }
    }
  }
}

/** Scratch for one light. The columns outlive a change of pose but belong to a single projection. */
export class SphereCoverage {
  private readonly centre = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private columns: Float64Array = new Float64Array();
  private tiles = 0;
  private radius = 0;
  private angularRadius = 0;

  /**
   * Mark the light before measuring the next one.
   * @perFrame
   */
  sphere(toView: THREE.Matrix4, half: number, view: TiledView, columns: Float64Array): TileCoverage {
    this.columns = columns;
    this.tiles = view.tiles;
    this.centre.setFromMatrixPosition(toView);
    this.radius = half * this.axis.setFromMatrixColumn(toView, 0).length();
    if (!(view.camera as THREE.PerspectiveCamera).isPerspectiveCamera) return this.rectangle;
    const distance = this.centre.length();
    if (distance <= this.radius) return allTiles;
    this.angularRadius = Math.asin(this.radius / distance);
    this.centre.divideScalar(distance);
    return this.cone;
  }

  /** @perFrame */
  private readonly rectangle: TileCoverage = (x, y) => {
    const { columns, centre, tiles } = this;
    const word = (x + tiles * y) * COLUMN_WORDS;
    const gapX = Math.max(columns[word]! - centre.x, centre.x - columns[word + 1]!, 0);
    const gapY = Math.max(columns[word + 2]! - centre.y, centre.y - columns[word + 3]!, 0);
    // The exact distance lies between the larger gap and their sum. Keep hypot at the boundary.
    if (gapX > this.radius || gapY > this.radius) return false;
    if (gapX + gapY < this.radius) return true;
    return Math.hypot(gapX, gapY) <= this.radius;
  };

  /** @perFrame */
  private readonly cone: TileCoverage = (x, y) => {
    const { columns, centre, tiles } = this;
    const word = (x + tiles * y) * COLUMN_WORDS;
    const cosine = columns[word]! * centre.x + columns[word + 1]! * centre.y + columns[word + 2]! * centre.z;
    return Math.acos(Math.min(Math.max(cosine, -1), 1)) - this.angularRadius <= columns[word + 3]!;
  };
}
