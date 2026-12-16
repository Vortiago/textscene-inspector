import type { ComputeTarget } from './computePasses.js';

/** Whole rows of groups in one layer of groups: the part of a dispatch whose tiles a run holds at once. */
export interface GroupBatch {
  z: number;
  firstRow: number;
  rows: number;
}

/** What the tile pairs of a dispatch hold: their bytes, and the widest and tallest target among them. */
export interface TileFootprint {
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
}

/** Tile targets hold every group of a batch at once; past this a dispatch runs in batches of rows. */
export const TILE_BYTES_AT_MOST = 2 ** 28;

const fits = ({ bytes, width, height }: TileFootprint, sideAtMost: number) =>
  bytes <= TILE_BYTES_AT_MOST && Math.max(width, height) <= sideAtMost;

/**
 * The rows of groups a batch takes: nothing where the whole dispatch fits at once, 0 where one row does not.
 * @param footprintOf the tiles of a dispatch of the groups it is given
 * @notPerFrame found once for each size of a dispatch, which keeps the answer
 */
export function batchRowsOf(
  footprintOf: (groups: readonly [number, number, number]) => TileFootprint,
  [x, y, z]: readonly [number, number, number],
  sideAtMost: number
): number | undefined {
  if (fits(footprintOf([x, y, z]), sideAtMost)) return undefined;
  const row = footprintOf([x, 1, 1]);
  if (!fits(row, sideAtMost)) return 0;
  return Math.min(y, Math.floor(TILE_BYTES_AT_MOST / row.bytes), Math.floor(sideAtMost / row.height));
}

/** Whether a draw runs a batch of groups alone: a point range or a band of rows covers just the batch. */
export function canBatch(target: ComputeTarget): boolean {
  if (target.kind === 'tile' || target.kind === 'scatter') return true;
  return target.kind === 'image' && !target.isEachLayer && !target.layers;
}

/**
 * The `[start, count]` point ranges of `batch`, counted x first as gl_VertexID counts them.
 * @param isPerGroup a draw of a point per group, not per invocation
 * @param ranges where the pairs go; the function returns how many pairs it wrote
 * @perFrame
 */
export function batchPointRanges(
  batch: GroupBatch,
  groups: readonly [number, number, number],
  groupSize: readonly [number, number, number],
  isPerGroup: boolean,
  ranges: number[]
): number {
  const groupsX = groups[0];
  const groupsY = groups[1];
  if (isPerGroup) {
    ranges[0] = groupsX * (batch.firstRow + groupsY * batch.z);
    ranges[1] = groupsX * batch.rows;
    return 1;
  }
  const sizeY = groupSize[1];
  const sizeZ = groupSize[2];
  const columns = groupsX * groupSize[0];
  const rows = groupsY * sizeY;
  for (let layer = 0; layer < sizeZ; layer++) {
    const invocationZ = batch.z * sizeZ + layer;
    ranges[layer * 2] = columns * (batch.firstRow * sizeY + rows * invocationZ);
    ranges[layer * 2 + 1] = columns * batch.rows * sizeY;
  }
  return sizeZ;
}
