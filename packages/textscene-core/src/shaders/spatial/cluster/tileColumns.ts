import type * as THREE from 'three';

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

/** @perFrame */
export const allTiles: TileCoverage = () => true;
