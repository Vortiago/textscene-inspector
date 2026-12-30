/**
 * The collection half of the y-sort pass: which items one flat sort holds, and the sort y of each.
 */
import { describe, expect, it } from 'vitest';
import { collectSortRootRows, collectYSortedItems, sortedRowY, Y_SORT_ROOT } from './ySortItems';
import type { TscnNode } from '../parser/types';

import './nodes/index';

function node(name: string, type: string, properties: object, children: TscnNode[] = []): TscnNode {
  return { name, type, properties, rawProperties: {}, children } as unknown as TscnNode;
}

const root = (children: TscnNode[]) => node('Root', 'Node2D', { y_sort_enabled: true }, children);

describe('sortedRowY', () => {
  it.each([
    [8.5, true, 9],
    [-8.5, true, -8],
    [8.5, false, 8.5],
  ])('sorts a tile row at %s, snap %s, on %s', (y, snapsToPixel, sortY) => {
    expect(sortedRowY(y, snapsToPixel)).toBe(sortY);
  });
});

describe('collectYSortedItems', () => {
  it('rounds the origin of each item of the chain in a viewport that snaps (renderer_canvas_cull.cpp:131)', () => {
    const inner = node('Inner', 'Node2D', { position: { x: 0, y: 10.4 } });
    const outer = node('Outer', 'Node2D', { y_sort_enabled: true, position: { x: 0, y: 20.4 } }, [inner]);
    const sortYs = (snapsToPixel: boolean) =>
      collectYSortedItems(root([outer]), Y_SORT_ROOT, 0, [], {
        path: 'Root',
        patches: new Map(),
        snapsToPixel,
      }).map(({ sortY }) => sortY);
    expect(sortYs(true)).toEqual([20, 30]);
    expect(sortYs(false)).toEqual([expect.closeTo(20.4), expect.closeTo(30.8)]);
  });

  it("merges a y-sorted TileMapLayer's children into the sort, lifted past the layer", () => {
    const prop = node('Prop', 'Node2D', { position: { x: 0, y: 5 } });
    const layer = node('Ground', 'TileMapLayer', { y_sort_enabled: true, position: { x: 0, y: 40 } }, [prop]);
    const items = collectYSortedItems(root([layer]), Y_SORT_ROOT, 0);
    expect(items.map((item) => [item.kind, item.node?.name, item.sortY])).toEqual([
      ['tileGroup', 'Ground', 40],
      ['node', 'Prop', 45],
    ]);
    expect(items[1]!.liftedPast).toEqual([layer]);
  });

  it("sorts a scene tile's instance on the pose of its placed root in the layer", () => {
    const tile = {
      ...node('@SceneTile@2_1', 'Node', {}),
      isUnowned: true,
      placedPose: { a: 1, b: 0, c: 0, d: 1, tx: 85, ty: 51 },
    };
    const layer = node('Ground', 'TileMapLayer', { y_sort_enabled: true, position: { x: 0, y: 40 } }, [tile]);
    const items = collectYSortedItems(root([layer]), Y_SORT_ROOT, 0);
    expect(items.map((item) => [item.node?.name, item.sortY])).toEqual([
      ['Ground', 40],
      ['@SceneTile@2_1', 40 + 51],
    ]);
  });

  it('gives a Node3D child the sort y of its parent, not the NaN of its Vector3 rotation', () => {
    const marker = node('Marker', 'Node3D', {
      position: { x: 0, y: 7, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    });
    const [item] = collectYSortedItems(root([marker]), Y_SORT_ROOT, 0);
    expect(item!.sortY).toBe(0);
  });

  it('sorts a TileMapLayer at its own origin, since its `y_sort_origin` moves only its rows', () => {
    const layer = node('Ground', 'TileMapLayer', {
      y_sort_enabled: true,
      y_sort_origin: 16,
      position: { x: 0, y: 40 },
    });
    const [item] = collectYSortedItems(root([layer]), Y_SORT_ROOT, 0);
    expect(item!.sortY).toBe(40);
  });

  it('sorts on the live pose a pass pushes, and keeps the authored node for the renderer', () => {
    const pushed = node('Pushed', 'Node2D', { position: { x: 0, y: 5 } });
    const patches = new Map([['Root/Pushed', { position: { x: 0, y: 90 } }]]);
    const [item] = collectYSortedItems(root([pushed]), Y_SORT_ROOT, 0, [], {
      path: 'Root',
      patches,
      snapsToPixel: false,
    });
    expect(item!.sortY).toBe(90);
    expect(item!.node).toBe(pushed);
  });
});

describe('collectSortRootRows', () => {
  it('lists the rows of a y-sorted TileMapLayer as one tileGroup item at the sort origin, without its children', () => {
    const prop = node('Prop', 'Node2D', {});
    const layer = node('Ground', 'TileMapLayer', { y_sort_enabled: true, tile_set: 'ExtResource("1")' }, [
      prop,
    ]);
    const item = collectSortRootRows(layer);
    expect([item?.kind, item?.tileData?.tileSetRef, item?.sortY]).toEqual([
      'tileGroup',
      'ExtResource("1")',
      0,
    ]);
    expect(item?.node?.children).toEqual([]);
  });

  it("draws the rows as a child canvas item, with none of the layer's transform", () => {
    const layer = node('Ground', 'TileMapLayer', {
      y_sort_enabled: true,
      position: { x: 30, y: 40 },
      z_index: 3,
    });
    expect(collectSortRootRows(layer)?.node?.properties).toMatchObject({
      position: { x: 0, y: 0 },
      z_index: 0,
    });
  });

  it.each([
    ['a TileMapLayer that is not y-sorted', node('Ground', 'TileMapLayer', {})],
    ['a y-sorted Node2D', node('World', 'Node2D', { y_sort_enabled: true })],
  ])('lists no rows for %s', (_, sortRoot) => {
    expect(collectSortRootRows(sortRoot)).toBeNull();
  });
});
