import { describe, expect, it } from 'vitest';
import { cellMatrices, renderInstancedTiles } from './testing/gridMapCorpus';

/** The x of each cell a batch draws, in order. */
const cellXs = (tile: Awaited<ReturnType<typeof renderInstancedTiles>>[number]) =>
  cellMatrices(tile).map((matrix) => matrix.elements[12]);

describe('<GridMap> octants', () => {
  it('draws the cells of one item in two octants as two instances (grid_map.cpp:771-792)', async () => {
    const tiles = await renderInstancedTiles({ cells: '0, 0, 0, 8, 0, 0' });

    expect(tiles.map(cellXs)).toEqual([[1], [17]]);
  });

  it('draws the cells of one octant as one instance', async () => {
    const tiles = await renderInstancedTiles({ cells: '0, 0, 0, 7, 0, 0' });

    expect(tiles.map(cellXs)).toEqual([[1, 15]]);
  });

  it('groups by cell_octant_size', async () => {
    const tiles = await renderInstancedTiles({
      cells: '0, 0, 0, 8, 0, 0',
      gridMapProperties: { cell_octant_size: '16' },
    });

    expect(tiles).toHaveLength(1);
  });

  it('gives each octant draw hooks of its own instance, which picks its mesh LOD', async () => {
    const [first, second] = await renderInstancedTiles({ cells: '0, 0, 0, 8, 0, 0' });

    expect(first!.onBeforeRender).not.toBe(second!.onBeforeRender);
  });
});
