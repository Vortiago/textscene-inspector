import * as THREE from 'three';
import type { TileCoverage, TiledView } from './tileColumns.js';
import { maxOf } from '../../../godot/math/extremes.js';

/** Per tile: the axis and half angle of the cone round its corner rays, or its rectangle when orthogonal. */
const COLUMN_WORDS = 4;

/** The column round each tile of `view`, read by `sphereCoverage`. */
export function sphereColumns(view: TiledView): Float64Array {
  const { camera, tiles, rows } = view;
  const isPerspective = (camera as THREE.PerspectiveCamera).isPerspectiveCamera === true;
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
      const four = [corners[at]!, corners[at + 1]!, corners[at + tiles + 1]!, corners[at + tiles + 2]!];
      const word = (x + tiles * y) * COLUMN_WORDS;
      if (!isPerspective) {
        columns.set([four[0]!.x, four[3]!.x, four[3]!.y, four[0]!.y], word);
        continue;
      }
      axis.set(0, 0, 0);
      for (const corner of four) axis.add(corner);
      axis.normalize();
      const spread = maxOf(four.map((corner) => axis.angleTo(corner)));
      columns.set([axis.x, axis.y, axis.z, spread], word);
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
