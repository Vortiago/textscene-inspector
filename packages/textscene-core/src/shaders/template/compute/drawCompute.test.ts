import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { registerNodesHandler } from '../../pipeline/nodeObject';
import {
  compilePassMesh,
  drawCompute,
  drawPassMesh,
  setBlockMembers,
  setPassUniform,
  wordTarget,
} from './drawCompute';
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

describe('compilePassMesh', () => {
  /** A renderer that records the state each `compileAsync` call sees. */
  function compilingRenderer() {
    const seen: { target: unknown; toneMapping: THREE.ToneMapping; outputColorSpace: string }[] = [];
    let target: THREE.WebGLRenderTarget | null = null;
    const gl = {
      toneMapping: THREE.ACESFilmicToneMapping,
      outputColorSpace: THREE.SRGBColorSpace,
      getRenderTarget: () => target,
      setRenderTarget: (next: THREE.WebGLRenderTarget | null) => (target = next),
      compileAsync() {
        seen.push({ target, toneMapping: gl.toneMapping, outputColorSpace: gl.outputColorSpace });
        return Promise.resolve();
      },
    };
    registerNodesHandler(gl as unknown as THREE.WebGLRenderer, {} as never);
    return { gl: gl as unknown as THREE.WebGLRenderer, seen };
  }

  it('builds the program for the target the dispatch draws into, with the stored output', async () => {
    const { gl, seen } = compilingRenderer();
    const target = wordTarget(4, 1);
    await compilePassMesh(gl, new THREE.Mesh(), target);
    expect(seen).toEqual([
      { target, toneMapping: THREE.NoToneMapping, outputColorSpace: THREE.LinearSRGBColorSpace },
    ]);
    target.dispose();
  });

  it("gives back the caller's target and output", async () => {
    const { gl } = compilingRenderer();
    const target = wordTarget(4, 1);
    await compilePassMesh(gl, new THREE.Mesh(), target);
    expect([gl.getRenderTarget(), gl.toneMapping, gl.outputColorSpace]).toEqual([
      null,
      THREE.ACESFilmicToneMapping,
      THREE.SRGBColorSpace,
    ]);
    target.dispose();
  });
});

describe('drawCompute', () => {
  it('writes the elements of an array member of a block', () => {
    const levels = { array: [0, 0, 0] };
    const draw = {
      mesh: new THREE.Mesh(),
      uniforms: new Map([['params.levels', levels]]),
      textures: new Map(),
    };
    const gl = { toneMapping: THREE.NoToneMapping, setRenderTarget() {}, render() {} };
    registerNodesHandler(gl as unknown as THREE.WebGLRenderer, {} as never);
    drawCompute(gl as unknown as THREE.WebGLRenderer, draw as never, { 'params.levels': [1, 0.5] }, null);
    expect(levels.array).toEqual([1, 0.5, 0]);
  });
});

describe('drawPassMesh', () => {
  it("draws into a mip level through that level's viewport, and gives the target's back", () => {
    const target = new THREE.WebGLRenderTarget(16, 8);
    const seen: number[][] = [];
    const gl = {
      toneMapping: THREE.NoToneMapping,
      setRenderTarget() {},
      render: () => seen.push(target.viewport.toArray()),
    };
    registerNodesHandler(gl as unknown as THREE.WebGLRenderer, {} as never);
    drawPassMesh(gl as unknown as THREE.WebGLRenderer, new THREE.Mesh(), target, 0, 2);
    expect([seen, target.viewport.toArray()]).toEqual([[[0, 0, 4, 2]], [0, 0, 16, 8]]);
  });
});
