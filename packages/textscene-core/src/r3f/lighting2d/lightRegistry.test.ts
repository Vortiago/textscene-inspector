import { describe, expect, it } from 'vitest';
import { PlacementRegistry } from './lightRegistry';
import { placementId, type ItemPlacement } from './itemLightList';

const ITEM: ItemPlacement = { lightMask: 1, z: 0, layer: 0, takenLights: null };

describe('PlacementRegistry', () => {
  it('moves its version on the first read of a placement, and lists it', () => {
    const registry = new PlacementRegistry();
    registry.declare(ITEM, 'plain');
    expect(registry.version).toBe(1);
    expect(registry.declarations().get(placementId(ITEM))?.reads).toEqual(new Set(['plain']));
  });

  it('keeps its version for a second item that reads the same', () => {
    const registry = new PlacementRegistry();
    registry.declare(ITEM, 'plain');
    const release = registry.declare(ITEM, 'plain');
    release();
    expect(registry.version).toBe(1);
  });

  it('moves its version and drops the placement when the last read is released', () => {
    const registry = new PlacementRegistry();
    const release = registry.declare(ITEM, 'apart');
    release();
    expect(registry.version).toBe(2);
    expect(registry.declarations().size).toBe(0);
  });

  it('ignores a release that runs twice (edge case)', () => {
    const registry = new PlacementRegistry();
    registry.declare(ITEM, 'plain');
    const release = registry.declare(ITEM, 'plain');
    release();
    release();
    expect(registry.declarations().get(placementId(ITEM))?.reads).toEqual(new Set(['plain']));
  });
});
