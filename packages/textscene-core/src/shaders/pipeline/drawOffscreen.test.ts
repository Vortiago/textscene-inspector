import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { copyDrawRegion, drawOffscreen, installDrawRegions } from './drawOffscreen.js';

async function scene() {
  const { renderer } = await testRenderer();
  installDrawRegions(renderer);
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
  it('copies the active crop after a bind and keeps the copy when the host changes it', async () => {
    const { renderer, world, pass } = await scene();
    const viewport = new THREE.Vector4(16, 0, 40, 32);
    const scissor = new THREE.Vector4(20, 4, 12, 9);
    renderer.setViewport(viewport);
    renderer.setScissor(scissor);
    renderer.setScissorTest(true);
    copyDrawRegion(renderer, pass);
    renderer.setRenderTarget(world);
    expect(pass.viewport).toEqual(viewport);
    expect(pass.scissor).toEqual(scissor);
    expect(pass.scissorTest).toBe(true);
    copyDrawRegion(renderer, pass);
    expect(pass.viewport).toEqual(world.viewport);
    expect(pass.scissor).toEqual(world.scissor);
    expect(pass.scissorTest).toBe(false);
  });

  it('copies a canvas crop in drawing-buffer pixels at a pixel ratio of two', async () => {
    const { renderer, pass } = await scene();
    renderer.setRenderTarget(null);
    renderer.setPixelRatio(2);
    renderer.setSize(64, 32, false);
    renderer.setViewport(2, 3, 23, 12);
    renderer.setScissor(5, 6, 14, 7);
    renderer.setScissorTest(true);
    copyDrawRegion(renderer, pass);
    expect(pass.viewport).toEqual(new THREE.Vector4(4, 6, 46, 24));
    expect(pass.scissor).toEqual(new THREE.Vector4(10, 12, 28, 14));
    expect(pass.scissorTest).toBe(true);
  });

  it('restores the target, crop, layer, mip level and auto clear even when the draw throws', async () => {
    const { renderer, world, pass } = await scene();
    renderer.autoClear = true;
    const crop = new THREE.Vector4(5, 1, 12, 8);
    renderer.setScissor(crop);
    renderer.setScissorTest(true);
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
    copyDrawRegion(renderer, pass);
    expect(pass.scissor).toEqual(crop);
    expect(pass.scissorTest).toBe(true);
  });

  it('returns to each ArrayCamera view on the canvas without changing the canvas viewport', async () => {
    const { renderer, pass } = await scene();
    renderer.setRenderTarget(null);
    renderer.setPixelRatio(2);
    renderer.setSize(64, 32, false);
    const cameras = [0, 64].map((x) => {
      const view = new THREE.PerspectiveCamera();
      view.position.z = 4;
      view.viewport = new THREE.Vector4(x, 0, 64, 64);
      view.updateMatrixWorld();
      return view;
    });
    const world = new THREE.Scene();
    const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    onTestFinished(() => {
      box.material.dispose();
      box.geometry.dispose();
    });
    box.frustumCulled = false;
    world.add(box);
    const seen: THREE.Vector4[] = [];
    box.onBeforeRender = () => {
      drawOffscreen(renderer, () => renderer.setRenderTarget(pass));
      seen.push(renderer.getCurrentViewport(new THREE.Vector4()));
    };
    renderer.render(world, new THREE.ArrayCamera(cameras));
    expect(seen).toEqual(cameras.map((view) => view.viewport));
    expect(renderer.getViewport(new THREE.Vector4())).toEqual(new THREE.Vector4(0, 0, 64, 32));
    renderer.setRenderTarget(null);
    expect(renderer.getCurrentViewport(new THREE.Vector4())).toEqual(new THREE.Vector4(0, 0, 128, 64));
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
      copyDrawRegion(renderer, pass);
      expect(pass.viewport).toEqual(inner);
      return pass.texture;
    });
    expect(result).toBe(pass.texture);
    expect(renderer.getRenderTarget()).toBe(world);
    expect(renderer.getCurrentViewport(seen)).toEqual(outer);
    copyDrawRegion(renderer, pass);
    expect(pass.viewport).toEqual(outer);
    expect(renderer.autoClear).toBe(false);
  });
});
