import * as THREE from 'three';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { nodeTestRenderer } from '../../../testing/nodeTestRenderer.js';
import { testRenderer } from '../../../testing/recordingWebGL.js';
import { refillAtlasColour } from './refillAtlasColour.js';
import {
  holdPositionalShadowAtlas,
  positionalShadowAtlas,
  releasePositionalShadowAtlas,
} from './shadowAtlasTarget.js';

function heldAtlas() {
  const view = {};
  holdPositionalShadowAtlas(view, 64);
  onTestFinished(() => releasePositionalShadowAtlas(view));
  const atlas = positionalShadowAtlas();
  atlas.viewport.set(3, 5, 7, 9);
  atlas.scissor.copy(atlas.viewport);
  atlas.scissorTest = false;
  return atlas;
}

function beforeDraw<T>(calls: { calls: T[]; invocationCallOrder: number[] }, draw: number): T[] {
  return calls.calls.filter((_, i) => calls.invocationCallOrder[i]! < draw);
}

describe('refillAtlasColour', () => {
  const area = new THREE.Box2(new THREE.Vector2(8, 16), new THREE.Vector2(23, 47));

  it('scissors to the touched texels and returns to the previous target', async () => {
    const { renderer } = await nodeTestRenderer();
    const atlas = heldAtlas();
    renderer.setRenderTarget(atlas);
    renderer.setRenderTarget(null);
    const gl = renderer.getContext();
    const scissor = vi.spyOn(gl, 'scissor');
    const viewport = vi.spyOn(gl, 'viewport');
    const enable = vi.spyOn(gl, 'enable');
    const disable = vi.spyOn(gl, 'disable');
    const draw = vi.spyOn(gl, 'drawArrays');
    refillAtlasColour(renderer, area);
    expect(draw).toHaveBeenCalledOnce();
    const at = draw.mock.invocationCallOrder[0]!;
    expect(beforeDraw(enable.mock, at)).toContainEqual([gl.SCISSOR_TEST]);
    expect(beforeDraw(disable.mock, at)).not.toContainEqual([gl.SCISSOR_TEST]);
    expect(beforeDraw(scissor.mock, at).at(-1)).toEqual([8, 16, 16, 32]);
    expect(beforeDraw(viewport.mock, at).at(-1)).toEqual([0, 0, 64, 64]);
    expect(renderer.getRenderTarget()).toBeNull();
    expect(atlas.viewport.toArray()).toEqual([3, 5, 7, 9]);
    expect(atlas.scissor.toArray()).toEqual([3, 5, 7, 9]);
  });

  it.each(['new', 'bound'])('restores a %s atlas and the renderer if the pass cannot draw', async (state) => {
    const { renderer } = await testRenderer();
    const atlas = heldAtlas();
    if (state === 'bound') renderer.setRenderTarget(atlas);
    const previous = renderer.getRenderTarget();
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const attach = vi.spyOn(gl, 'framebufferTexture2D');
    const {
      autoClear,
      info: { autoReset },
    } = renderer;
    const { scissorTest } = atlas;
    expect(() => refillAtlasColour(renderer, area)).toThrow('expected a nodes handler');
    const depth = renderer.properties.get(atlas.depthTexture!) as { __webglTexture: WebGLTexture };
    expect(attach).toHaveBeenCalledWith(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, null, 0);
    expect(attach.mock.lastCall?.slice(0, 3)).toEqual([
      gl.DRAW_FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_2D,
    ]);
    expect(depth.__webglTexture).toBeDefined();
    expect(attach.mock.lastCall?.[3]).toBe(depth.__webglTexture);
    expect(attach.mock.lastCall?.[4]).toBe(0);
    expect(renderer.autoClear).toBe(autoClear);
    expect(renderer.info.autoReset).toBe(autoReset);
    expect(atlas.scissorTest).toBe(scissorTest);
    expect(renderer.getRenderTarget()).toBe(previous);
  });

  it('restores the bound slot after copying only the top corner texel', async () => {
    const { renderer } = await nodeTestRenderer();
    const atlas = heldAtlas();
    renderer.setRenderTarget(atlas);
    const scissor = vi.spyOn(renderer.getContext(), 'scissor');
    const corner = new THREE.Vector2(63, 63);
    refillAtlasColour(renderer, new THREE.Box2(corner, corner));
    expect(scissor).toHaveBeenCalledWith(63, 63, 1, 1);
    expect(scissor).toHaveBeenLastCalledWith(3, 5, 7, 9);
    expect(renderer.getRenderTarget()).toBe(atlas);
  });
});
