import * as THREE from 'three';
import { outlineCoverage } from './outlineCoverage.js';
import { sphereCoverage } from './sphereCoverage.js';

/** The mesh Godot rasterises for an element (`cluster_builder_rd.h:245-376`). */
export type ClusterShape = 'box' | 'sphere' | 'cone';

/** The view a cluster tiles, in pixels and in tiles. */
export interface TiledView {
  readonly camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly tiles: number;
  readonly rows: number;
}

/** Whether an element reaches tile `x`, `y`. */
export type TileCoverage = (x: number, y: number) => boolean;

/** Which tiles the element's shape reaches, from its box space to view space `toView`. */
export function tileCoverage(
  shape: ClusterShape,
  toView: THREE.Matrix4,
  half: THREE.Vector3,
  view: TiledView,
  columns: () => Float64Array
): TileCoverage {
  return shape === 'sphere'
    ? sphereCoverage(toView, half.x, view, columns())
    : outlineCoverage(shape, toView, half, view);
}
