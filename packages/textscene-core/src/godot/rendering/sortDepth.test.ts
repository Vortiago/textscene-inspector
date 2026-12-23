import { describe, expect, it } from 'vitest';
import { DEFAULT_SORTING } from '../scene/geometryInstance';
import { instanceSortDepth, type InstanceSorting, type SortedInstance, type SortView } from './sortDepth';

/** A camera at z = 5 that looks down -z, with its near plane 0.05 ahead. */
const view = (isOrthogonal: boolean): SortView => ({
  isOrthogonal,
  position: { x: 0, y: 0, z: 5 },
  forward: { x: 0, y: 0, z: -1 },
  near: 0.05,
});

/** A box from (0, -1, -1) to (2, 1, 1), round the point (1, 0, 0), on a node at (3, 0, -2). */
const instance = (sorting: Partial<InstanceSorting> = {}): SortedInstance => ({
  box: { min: { x: 0, y: -1, z: -1 }, max: { x: 2, y: 1, z: 1 } },
  origin: { x: 3, y: 0, z: -2 },
  sorting: { ...DEFAULT_SORTING, ...sorting },
});

describe('instanceSortDepth', () => {
  it('measures a perspective view from the camera to the centre of the box', () => {
    expect(instanceSortDepth(instance(), view(false))).toBeCloseTo(Math.sqrt(26), 6);
  });

  it('takes the offset off the distance', () => {
    expect(instanceSortDepth(instance({ offset: 0.5 }), view(false))).toBeCloseTo(Math.sqrt(26) - 0.5, 6);
  });

  it('measures to the node origin when the box centre is off', () => {
    expect(instanceSortDepth(instance({ usesAabbCenter: false }), view(false))).toBeCloseTo(Math.sqrt(58), 6);
  });

  it('goes negative for an offset past the camera distance', () => {
    expect(instanceSortDepth(instance({ offset: 10 }), view(false))).toBeCloseTo(Math.sqrt(26) - 10, 6);
  });

  it('measures an orthogonal view from the near plane to the corner nearest the camera', () => {
    // The corner at z = 1 is 4 ahead of the camera, so 3.95 past the near plane.
    expect(instanceSortDepth(instance({ offset: -0.5 }), view(true))).toBeCloseTo(4.45, 6);
  });

  it('measures an orthogonal view to the node origin when the box centre is off', () => {
    expect(instanceSortDepth(instance({ usesAabbCenter: false }), view(true))).toBeCloseTo(6.95, 6);
  });

  it('takes the corner on the far side of each axis the camera looks down the positive way of', () => {
    const alongX: SortView = {
      isOrthogonal: true,
      position: { x: -4, y: 0, z: 0 },
      forward: { x: 1, y: 0, z: 0 },
      near: 1,
    };

    // The box's least x is 4 ahead of the camera, so 3 past the near plane.
    expect(instanceSortDepth(instance(), alongX)).toBeCloseTo(3, 6);
  });
});
