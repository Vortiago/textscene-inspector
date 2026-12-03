import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { setBlockMembers, setPassUniform, wordTarget } from './drawCompute';
import type { ComputeDraw } from './emitComputePass';

/** A draw that reads only `params.shape` and `compute_dispatch`. */
function drawReading() {
  const shape = { value: 0 as unknown };
  const dispatch = { value: null as unknown };
  const uniforms = new Map<string, unknown>([
    ['params.shape', shape],
    ['compute_dispatch', dispatch],
  ]);
  return { draw: { uniforms } as unknown as ComputeDraw, shape, dispatch };
}

describe('setPassUniform', () => {
  it('sets the uniform the pass reads', () => {
    const { draw, dispatch } = drawReading();
    const size = new THREE.Vector3(4, 4, 8);
    setPassUniform(draw, 'compute_dispatch', size);
    expect(dispatch.value).toBe(size);
  });

  it('skips a name no reachable statement reads, which has no uniform', () => {
    const { draw } = drawReading();
    expect(() => setPassUniform(draw, 'compute_unread', 1)).not.toThrow();
  });
});

describe('setBlockMembers', () => {
  it('sets each member as the uniform of the block, and skips the unread ones', () => {
    const { draw, shape } = drawReading();
    setBlockMembers(draw, 'params', { shape: 3, size: new THREE.Vector3() });
    expect(shape.value).toBe(3);
  });
});

describe('wordTarget', () => {
  it('holds four unsigned 32-bit words a texel, read without filtering', () => {
    const target = wordTarget(8, 2);
    const { texture } = target;
    expect([target.width, target.height, texture.internalFormat, texture.type, texture.magFilter]).toEqual([
      8,
      2,
      'RGBA32UI',
      THREE.UnsignedIntType,
      THREE.NearestFilter,
    ]);
    target.dispose();
  });
});
