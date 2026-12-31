import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { drawOffscreen, installScissorTracking } from './drawOffscreen.js';

async function scene() {
  const { renderer } = await testRenderer();
  installScissorTracking(renderer);
  const world = new THREE.WebGLArrayRenderTarget(64, 32, 4);
  const pass = new THREE.WebGLRenderTarget(16, 16);
  onTestFinished(() => {
    pass.dispose();
    world.dispose();
  });
  renderer.setRenderTarget(world, 3, 1);
  return { renderer, world, pass };
}

describe('drawOffscreen', () => {
  it('restores the target, layer, mip level and auto clear even when the draw throws', async () => {
    const { renderer, world, pass } = await scene();
    renderer.autoClear = true;
    const draw = () => {
      expect(renderer.autoClear).toBe(false);
      renderer.setRenderTarget(pass);
      throw new Error('no program');
    };
    expect(() => drawOffscreen(renderer, draw)).toThrow('no program');
    expect(renderer.autoClear).toBe(true);
    expect(renderer.getRenderTarget()).toBe(world);
    expect(renderer.getActiveCubeFace()).toBe(3);
    expect(renderer.getActiveMipmapLevel()).toBe(1);
  });

  it('keeps the active viewport of each nested draw and leaves auto clear off', async () => {
    const { renderer, world, pass } = await scene();
    const outer = new THREE.Vector4(32, 0, 32, 32);
    const inner = new THREE.Vector4(2, 3, 10, 10);
    const seen = new THREE.Vector4();
    renderer.autoClear = false;
    renderer.setViewport(outer);
    const result = drawOffscreen(renderer, () => {
      renderer.setRenderTarget(pass);
      renderer.setViewport(inner);
      drawOffscreen(renderer, () => renderer.setRenderTarget(null));
      expect(renderer.getRenderTarget()).toBe(pass);
      expect(renderer.getCurrentViewport(seen)).toEqual(inner);
      return pass.texture;
    });
    expect(result).toBe(pass.texture);
    expect(renderer.getRenderTarget()).toBe(world);
    expect(renderer.getCurrentViewport(seen)).toEqual(outer);
    expect(renderer.autoClear).toBe(false);
  });
});
