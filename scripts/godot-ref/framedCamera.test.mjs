import { describe, expect, it } from 'vitest';
import { framedCamera } from './framedCamera.mjs';
import { EDITOR_CAMERA_DISTANCE } from './run.mjs';

const WIDE = { width: 160, height: 120 };

function distanceOf({ camera, lookAt }) {
  return Math.hypot(...camera.map((axis, index) => axis - lookAt[index]));
}

describe('framedCamera', () => {
  it('looks at the centre of the box, twice as far from one of twice the size', () => {
    const unit = framedCamera({ position: [1, 2, 3], size: [2, 2, 2] }, WIDE);
    const double = framedCamera({ position: [0, 1, 2], size: [4, 4, 4] }, WIDE);
    expect(unit.lookAt).toEqual([2, 3, 4]);
    expect(double.lookAt).toEqual([2, 3, 4]);
    expect(distanceOf(double)).toBeCloseTo(2 * distanceOf(unit), 5);
  });

  it('keeps the editor distance for a point', () => {
    const point = framedCamera({ position: [5, 0, 0], size: [0, 0, 0] }, WIDE);
    expect(point.lookAt).toEqual([5, 0, 0]);
    expect(distanceOf(point)).toBeCloseTo(EDITOR_CAMERA_DISTANCE, 5);
  });

  it('stands further back in a view that is taller than it is wide', () => {
    const bounds = { position: [0, 0, 0], size: [1, 1, 1] };
    const tall = framedCamera(bounds, { width: 60, height: 120 });
    expect(distanceOf(tall)).toBeCloseTo(2 * distanceOf(framedCamera(bounds, WIDE)), 5);
  });
});
