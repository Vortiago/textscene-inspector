import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HzBuffer } from './hzBuffer';
import { buildOccluderBvh, OccluderBvh } from './occluderBvh';
import { castOcclusionBuffer, occlusionBufferSize, occlusionJitter } from './raycastBuffer';

describe('the occlusion buffer size (renderer_viewport.cpp:302-313)', () => {
  it('gives 512 rays to each thread, in the viewport aspect', () => {
    expect(occlusionBufferSize(1152, 648, 512, 4)).toEqual([60, 33]);
  });

  it('keeps at least one pixel for each 32x32 of the viewport', () => {
    expect(occlusionBufferSize(100, 100, 1, 1)).toEqual([3, 3]);
  });

  it('keeps at most one pixel for each 2x2 of the viewport', () => {
    expect(occlusionBufferSize(64, 64, 512, 8)).toEqual([32, 32]);
  });
});

describe('RaycastOcclusionCull::_get_jitter (raycast_occlusion_cull.cpp:537-586)', () => {
  it('is none on the first frame of each nine', () => {
    expect(occlusionJitter(9, 0, 2, 10)).toBe(0);
  });

  it('moves a whole pixel at 0.66 of its size on frame 1', () => {
    expect(occlusionJitter(1, 0, 2, 10)).toBeCloseTo(-0.066, 6);
    expect(occlusionJitter(1, 1, 2, 10)).toBeCloseTo(-0.066, 6);
  });

  it('moves half a pixel on frame 8', () => {
    expect(occlusionJitter(8, 0, 2, 10)).toBeCloseTo(0.033, 6);
    expect(occlusionJitter(8, 1, 4, 10)).toBeCloseTo(0.066, 6);
  });
});

/** A camera at the origin looking down -z, 90 degrees square, near 0.1 and far 100. */
function camera(): THREE.PerspectiveCamera {
  const view = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  view.updateMatrixWorld();
  return view;
}

/** A square of side 40 at depth `z`, facing +z. */
function wallAt(z: number): OccluderBvh {
  const vertices = Float32Array.of(-20, -20, z, 20, -20, z, 20, 20, z, -20, 20, z);
  return new OccluderBvh(
    buildOccluderBvh(vertices, Uint32Array.of(0, 1, 2, 0, 2, 3), new THREE.Matrix4().elements)
  );
}

function cast(bvh: OccluderBvh | null, view: THREE.Camera = camera()): HzBuffer {
  const buffer = new HzBuffer();
  buffer.resize(4, 4);
  castOcclusionBuffer(buffer, bvh, view.matrixWorld.elements, view.projectionMatrix.elements, 0);
  return buffer;
}

describe('RaycastOcclusionCull::buffer_update (raycast_occlusion_cull.cpp:595-617)', () => {
  it('holds the distance along each pixel ray to the occluder', () => {
    const depths = cast(wallAt(-5)).mips[0]!;
    const corner = Math.hypot(0.75, 0.75, 1) * 5;
    expect(depths[0]).toBeCloseTo(corner, 4);
    expect(depths[5]).toBeCloseTo(Math.hypot(0.25, 0.25, 1) * 5, 4);
  });

  it('holds the far distance and 5% where a ray hits nothing', () => {
    expect(cast(wallAt(-500)).mips[0]![5]).toBeCloseTo(105, 4);
  });

  it('holds the far distance and 5% with no occluder', () => {
    expect(cast(null).mips[0]![5]).toBeCloseTo(105, 4);
  });

  it('starts each ray at the near plane', () => {
    expect(cast(wallAt(-0.05)).mips[0]![5]).toBeCloseTo(105, 4);
  });

  it('casts parallel rays from an orthogonal camera', () => {
    const view = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
    view.updateMatrixWorld();
    const depths = cast(wallAt(-5), view).mips[0]!;
    expect(depths[0]).toBeCloseTo(5, 4);
    expect(depths[5]).toBeCloseTo(5, 4);
  });

  it('builds the mips from the cast', () => {
    const buffer = cast(wallAt(-5));
    expect(buffer.mips[2]![0]).toBeCloseTo(Math.hypot(0.75, 0.75, 1) * 5, 4);
  });

  it('casts nothing into the empty buffer of a viewport under 4 pixels', () => {
    const buffer = new HzBuffer();
    buffer.resize(...occlusionBufferSize(1, 1, 512, 8));
    const view = camera();
    castOcclusionBuffer(buffer, wallAt(-5), view.matrixWorld.elements, view.projectionMatrix.elements, 0);
    expect(buffer.isEmpty).toBe(true);
  });
});
