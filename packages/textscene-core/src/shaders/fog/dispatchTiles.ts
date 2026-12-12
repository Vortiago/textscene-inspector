import type * as THREE from 'three';

/** A rectangle of texels in the atlas of a grid's layers. */
export interface AtlasTile {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The texels of a dispatch of `kernel` froxels from `corner`: a tile per layer, cut at the grid. */
export function dispatchTiles(
  grid: THREE.Vector3,
  layersAcross: number,
  corner: THREE.Vector3,
  kernel: THREE.Vector3
): AtlasTile[] {
  const [x0, y0, z0] = [Math.max(0, corner.x), Math.max(0, corner.y), Math.max(0, corner.z)];
  const width = Math.min(corner.x + kernel.x, grid.x) - x0;
  const height = Math.min(corner.y + kernel.y, grid.y) - y0;
  const zEnd = Math.min(corner.z + kernel.z, grid.z);
  if (width <= 0 || height <= 0) return [];
  const tiles: AtlasTile[] = [];
  for (let z = z0; z < zEnd; z++) {
    const column = z % layersAcross;
    const row = Math.floor(z / layersAcross);
    tiles.push({ x: column * grid.x + x0, y: row * grid.y + y0, width, height });
  }
  return tiles;
}
