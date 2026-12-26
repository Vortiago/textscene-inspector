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

function allocatedAtlas(renderer: THREE.WebGLRenderer) {
  const view = {};
  holdPositionalShadowAtlas(view, 64);
  onTestFinished(() => releasePositionalShadowAtlas(view));
  const atlas = positionalShadowAtlas();
  atlas.viewport.set(3, 5, 7, 9);
  atlas.scissor.copy(atlas.viewport);
  renderer.setRenderTarget(atlas);
  return atlas;
}

describe('refillAtlasColour', () => {
  const area = new THREE.Box2(new THREE.Vector2(8, 16), new THREE.Vector2(23, 47));

  it('scissors to the touched texels and returns to the previous target', async () => {
    const { renderer } = await nodeTestRenderer();
    const atlas = allocatedAtlas(renderer);
    renderer.setRenderTarget(null);
    const scissor = vi.spyOn(renderer.getContext(), 'scissor');
    refillAtlasColour(renderer, area);
    expect(scissor).toHaveBeenCalledWith(8, 16, 16, 32);
    expect(renderer.getRenderTarget()).toBeNull();
    expect(atlas.viewport.toArray()).toEqual([3, 5, 7, 9]);
    expect(atlas.scissor.toArray()).toEqual([3, 5, 7, 9]);
  });

  it('restores the attachment and renderer state if the pass cannot draw', async () => {
    const { renderer } = await testRenderer();
    const atlas = allocatedAtlas(renderer);
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const attach = vi.spyOn(gl, 'framebufferTexture2D');
    const depth = renderer.properties.get(atlas.depthTexture!) as { __webglTexture: WebGLTexture };
    const {
      autoClear,
      info: { autoReset },
    } = renderer;
    const { scissorTest } = atlas;
    expect(() => refillAtlasColour(renderer, area)).toThrow('expected a nodes handler');
    expect(attach).toHaveBeenCalledWith(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, null, 0);
    expect(attach).toHaveBeenLastCalledWith(
      gl.DRAW_FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_2D,
      depth.__webglTexture,
      0
    );
    expect(renderer.autoClear).toBe(autoClear);
    expect(renderer.info.autoReset).toBe(autoReset);
    expect(atlas.scissorTest).toBe(scissorTest);
    expect(renderer.getRenderTarget()).toBe(atlas);
  });

  it('restores the bound slot after copying only the top corner texel', async () => {
    const { renderer } = await nodeTestRenderer();
    const atlas = allocatedAtlas(renderer);
    const scissor = vi.spyOn(renderer.getContext(), 'scissor');
    const corner = new THREE.Vector2(63, 63);
    refillAtlasColour(renderer, new THREE.Box2(corner, corner));
    expect(scissor).toHaveBeenCalledWith(63, 63, 1, 1);
    expect(scissor).toHaveBeenLastCalledWith(3, 5, 7, 9);
    expect(renderer.getRenderTarget()).toBe(atlas);
  });
});
