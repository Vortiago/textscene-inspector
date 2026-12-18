import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HzBuffer, type OcclusionView } from './hzBuffer';

/** A camera at the origin looking down -z, 90 degrees square, near 0.1 and far 100. */
function viewFrom(position = new THREE.Vector3()): OcclusionView {
  const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  camera.position.copy(position);
  camera.updateMatrixWorld();
  return {
    position: camera.position,
    inverseTransform: camera.matrixWorldInverse.elements,
    projection: camera.projectionMatrix.elements,
    near: 0.1,
    isOrthogonal: false,
  };
}

/** A buffer whose every pixel holds `depth`. */
function filledBuffer(width: number, height: number, depth: number): HzBuffer {
  const buffer = new HzBuffer();
  buffer.resize(width, height);
  buffer.mips[0]!.fill(depth);
  buffer.updateMips(1);
  return buffer;
}

const bounds = (min: [number, number, number], max: [number, number, number]) =>
  Float32Array.of(...min, ...max);

describe('HZBuffer::resize (renderer_scene_occlusion_cull.cpp:56-110)', () => {
  it('halves each mip down to one pixel', () => {
    const buffer = new HzBuffer();
    buffer.resize(60, 33);
    expect(buffer.sizes).toEqual([
      [60, 33],
      [30, 16],
      [15, 8],
      [7, 4],
      [3, 2],
      [1, 1],
    ]);
  });

  it('starts every pixel at FLT_MAX', () => {
    const buffer = new HzBuffer();
    buffer.resize(4, 4);
    expect(buffer.mips[0]![5]).toBe(Math.fround(3.4028234663852886e38));
  });
});

describe('HZBuffer::update_mips (renderer_scene_occlusion_cull.cpp:112-160)', () => {
  it('keeps the farthest depth of each 2x2 block', () => {
    const buffer = new HzBuffer();
    buffer.resize(4, 2);
    buffer.mips[0]!.set([1, 2, 3, 4, 5, 6, 7, 8]);
    buffer.updateMips(1);
    expect(Array.from(buffer.mips[1]!)).toEqual([6, 8]);
  });

  it('takes the third column into the last pixel of an odd width', () => {
    const buffer = new HzBuffer();
    buffer.resize(3, 2);
    buffer.mips[0]!.set([1, 2, 9, 4, 5, 6]);
    buffer.updateMips(1);
    expect(Array.from(buffer.mips[1]!)).toEqual([9]);
  });
});

describe('HZBuffer::_is_occluded (renderer_scene_occlusion_cull.h:56-161)', () => {
  it('hides a box behind the depth of every pixel it covers', () => {
    const buffer = filledBuffer(16, 16, 5);
    expect(buffer.isOccluded(bounds([-1, -1, -12], [1, 1, -10]), viewFrom())).toBe(true);
  });

  it('shows a box in front of the depth', () => {
    const buffer = filledBuffer(16, 16, 5);
    expect(buffer.isOccluded(bounds([-1, -1, -4], [1, 1, -3]), viewFrom())).toBe(false);
  });

  it('shows a box through one far pixel it covers', () => {
    const buffer = filledBuffer(16, 16, 5);
    buffer.mips[0]![8 * 16 + 8] = 50;
    buffer.updateMips(1);
    expect(buffer.isOccluded(bounds([-1, -1, -12], [1, 1, -10]), viewFrom())).toBe(false);
  });

  it('shows a box around the camera', () => {
    const buffer = filledBuffer(16, 16, 0.5);
    expect(buffer.isOccluded(bounds([-1, -1, -1], [1, 1, 1]), viewFrom())).toBe(false);
  });

  it('shows a box whose closest point is nearer than the near plane', () => {
    const buffer = filledBuffer(16, 16, 0.01);
    expect(buffer.isOccluded(bounds([-1, -1, -0.05], [1, 1, -0.02]), viewFrom())).toBe(false);
  });

  it('shows everything while the buffer is empty', () => {
    expect(new HzBuffer().isOccluded(bounds([-1, -1, -12], [1, 1, -10]), viewFrom())).toBe(false);
  });

  it('shows a box that would take more than 512 samples to reach the mip that hides it', () => {
    const buffer = filledBuffer(256, 256, 5);
    buffer.mips[0]![128 * 256 + 40] = 50;
    buffer.updateMips(1);
    expect(buffer.isOccluded(bounds([-6, -6, -12], [9, 9, -10]), viewFrom())).toBe(false);
  });
});

describe('HZBuffer::is_occluded with the jitter timeout (renderer_scene_occlusion_cull.h:172-198)', () => {
  it('keeps a box shown for 9 frames after it was last seen', () => {
    const buffer = filledBuffer(16, 16, 50);
    buffer.isJittered = true;
    const box = bounds([-1, -1, -12], [1, 1, -10]);
    const timeout = { occlusionTimeout: 0 };
    expect(buffer.isOccludedAfterTimeout(box, viewFrom(), timeout)).toBe(false);
    buffer.mips[0]!.fill(5);
    buffer.updateMips(9);
    expect(buffer.isOccludedAfterTimeout(box, viewFrom(), timeout)).toBe(false);
    buffer.updateMips(10);
    expect(buffer.isOccludedAfterTimeout(box, viewFrom(), timeout)).toBe(true);
  });

  it('hides at once without the jitter', () => {
    const buffer = filledBuffer(16, 16, 5);
    const timeout = { occlusionTimeout: 0 };
    expect(buffer.isOccludedAfterTimeout(bounds([-1, -1, -12], [1, 1, -10]), viewFrom(), timeout)).toBe(true);
  });
});
