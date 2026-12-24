import { describe, expect, it } from 'vitest';
import { INSTANCE_BOUNDS_STRIDE, InstanceFrustum } from './instanceFrustum.js';

const plane = (x: number, y: number, z: number, constant: number) => ({ normal: { x, y, z }, constant });
const planes = [
  plane(1, 0, 0, 1),
  plane(-1, 0, 0, 1),
  plane(0, 1, 0, 1),
  plane(0, -1, 0, 1),
  plane(0, 0, 1, 1),
  plane(0, 0, -1, 1),
];

describe('InstanceFrustum', () => {
  it('selects the right endpoint for each axis and excludes tangencies as in renderer_scene_cull.h:221', () => {
    const frustum = new InstanceFrustum();
    frustum.set(planes);
    const boxes = new Float64Array([
      -1, -1, -1, 1, 1, 1, 1, 0, 0, 2, 1, 1, -2, -1, -1, -1, 0, 0, -5, -5, -5, 5, 5, 5,
    ]);
    expect(frustum.intersects(boxes, 0)).toBe(true);
    expect(frustum.intersects(boxes, INSTANCE_BOUNDS_STRIDE)).toBe(false);
    expect(frustum.intersects(boxes, 2 * INSTANCE_BOUNDS_STRIDE)).toBe(false);
    expect(frustum.intersects(boxes, 3 * INSTANCE_BOUNDS_STRIDE)).toBe(true);
    boxes[INSTANCE_BOUNDS_STRIDE] = 1 - 1e-8;
    expect(frustum.intersects(boxes, INSTANCE_BOUNDS_STRIDE)).toBe(true);
  });

  it('changes plane signs between views without changing the packed coordinates', () => {
    const frustum = new InstanceFrustum();
    const box = new Float64Array([0, -1, 0, 0.5, 0, 1]);
    frustum.set([plane(1, -1, 1, -2), ...planes.slice(1)]);
    expect(frustum.intersects(box, 0)).toBe(true);
    frustum.set([plane(-1, 1, -1, 1), ...planes.slice(1)]);
    expect(frustum.intersects(box, 0)).toBe(true);
    frustum.set([plane(-1, 1, -1, -2), ...planes.slice(1)]);
    expect(frustum.intersects(box, 0)).toBe(false);
  });

  it('rejects a box beyond either depth plane even if it spans the screen', () => {
    const frustum = new InstanceFrustum();
    frustum.set(planes);
    const box = (near: number, far: number) => new Float64Array([-5, -5, near, 5, 5, far]);
    expect(frustum.intersects(box(-4, -2), 0)).toBe(false);
    expect(frustum.intersects(box(2, 4), 0)).toBe(false);
    expect(frustum.intersects(box(0, 0), 0)).toBe(true);
  });
});
