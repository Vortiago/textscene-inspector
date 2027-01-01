import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { nodeTestRenderer } from '../../testing/nodeTestRenderer.js';
import { installDrawRegions } from './drawOffscreen.js';
import { NormalRoughnessPrepass } from './normalRoughnessPrepass.js';
import { PREPASS_SCOPE, prepassView, type PrepassTimer } from './prepassView.js';

const run: PrepassTimer = (_renderer, draw) => draw();

async function setup() {
  const { renderer } = await nodeTestRenderer();
  installDrawRegions(renderer);
  const camera = new THREE.PerspectiveCamera();
  const prepass = new NormalRoughnessPrepass();
  PREPASS_SCOPE.leaveDraw();
  onTestFinished(() => {
    PREPASS_SCOPE.returnToDraw();
    prepass.dispose();
  });
  return { renderer, camera, prepass };
}

describe('normal-roughness prepass', () => {
  it('preserves the original camera and publishes both outputs only after rendering', async () => {
    const { renderer, camera, prepass } = await setup();
    const world = new THREE.WebGLRenderTarget(32, 16);
    world.depthTexture = new THREE.DepthTexture(32, 16, THREE.FloatType);
    onTestFinished(() => world.dispose());
    renderer.setRenderTarget(world);
    const images: THREE.Texture[] = [];
    const shared = prepass.draw(
      renderer,
      camera,
      (view) => {
        expect(view).toBe(camera);
        expect(prepassView().buffers).toBeNull();
        const target = renderer.getRenderTarget()!;
        expect(target.depthTexture).toBe(world.depthTexture);
        images.push(target.texture);
      },
      run
    );
    expect(shared).toBe(true);
    expect(renderer.getRenderTarget()).toBe(world);
    expect(images).toEqual([prepassView().buffers!.frameNormalRoughness]);
    expect(prepassView().buffers!.frameDepth).toBe(world.depthTexture);
  });

  it('writes shared depth inside the world viewport and scissor as they move between frames', async () => {
    const { renderer, camera, prepass } = await setup();
    const world = new THREE.WebGLRenderTarget(64, 32);
    world.depthTexture = new THREE.DepthTexture(64, 32, THREE.FloatType);
    onTestFinished(() => world.dispose());
    const seen = new THREE.Vector4();
    for (const x of [0, 32]) {
      world.viewport.set(x, 0, 32, 32);
      world.scissor.set(x + 3, 4, 20, 16);
      world.scissorTest = x === 0;
      renderer.setRenderTarget(world);
      const draw = () => {
        const target = renderer.getRenderTarget()!;
        expect(target).not.toBe(world);
        expect(target.depthTexture).toBe(world.depthTexture);
        expect(renderer.getCurrentViewport(seen)).toEqual(world.viewport);
        expect(target.scissorTest).toBe(world.scissorTest);
        expect(target.scissor).toEqual(world.scissor);
      };
      expect(prepass.draw(renderer, camera, draw, run)).toBe(true);
      expect(renderer.getRenderTarget()).toBe(world);
      expect(renderer.getCurrentViewport(seen)).toEqual(world.viewport);
    }
  });

  it.each([0, 4])('keeps a viewport set after binding the world at %i samples', async (samples) => {
    const { renderer, camera, prepass } = await setup();
    const world = new THREE.WebGLRenderTarget(64, 32, { samples });
    if (samples) Object.assign(renderer.properties.get(world) as object, { __useRenderToTexture: false });
    else world.depthTexture = new THREE.DepthTexture(64, 32, THREE.FloatType);
    onTestFinished(() => world.dispose());
    const full = world.viewport.clone();
    const right = new THREE.Vector4(32, 0, 32, 32);
    const seen = new THREE.Vector4();
    renderer.setRenderTarget(world);
    renderer.setViewport(right);
    const crop = new THREE.Vector4(34, 5, 20, 22);
    renderer.setScissor(crop);
    renderer.setScissorTest(true);
    let draws = 0;
    const check = () => {
      draws++;
      expect(renderer.getCurrentViewport(seen)).toEqual(right);
      expect(renderer.getRenderTarget()!.scissor).toEqual(crop);
      expect(renderer.getRenderTarget()!.scissorTest).toBe(true);
    };
    expect(prepass.draw(renderer, camera, check, run)).toBe(!samples);
    expect(draws).toBe(samples || 1);
    expect(renderer.getRenderTarget()).toBe(world);
    expect(renderer.getCurrentViewport(seen)).toEqual(right);
    expect(world.viewport).toEqual(full);
    expect(world.scissorTest).toBe(false);
    expect(world.scissor).toEqual(full);
    prepass.draw(renderer, camera, check, run);
    renderer.setRenderTarget(world);
    expect(renderer.getCurrentViewport(seen)).toEqual(full);
  });

  it('discards a target crop when three resets the canvas state', async () => {
    const { renderer, camera, prepass } = await setup();
    renderer.setSize(64, 32, false);
    const world = new THREE.WebGLRenderTarget(32, 32);
    onTestFinished(() => world.dispose());
    world.scissor.set(0, 0, 16, 32);
    world.scissorTest = true;
    renderer.setRenderTarget(world);
    renderer.resetState();
    const regions: THREE.Vector4[] = [];
    prepass.draw(
      renderer,
      camera,
      () => {
        const target = renderer.getRenderTarget()!;
        expect(target.scissorTest).toBe(false);
        regions.push(target.viewport.clone(), target.scissor.clone());
      },
      run
    );
    const full = new THREE.Vector4(0, 0, 64, 32);
    expect(regions).toEqual([full, full]);
    expect(renderer.getRenderTarget()).toBeNull();
    expect(renderer.getCurrentViewport(new THREE.Vector4())).toEqual(full);
  });

  it('restores the target after a failed draw and can draw the next frame', async () => {
    const { renderer, camera, prepass } = await setup();
    const target = new THREE.WebGLRenderTarget(32, 16);
    onTestFinished(() => target.dispose());
    renderer.setRenderTarget(target);
    renderer.autoClear = true;
    const fail = () => {
      throw new Error('surface failed');
    };
    expect(() => prepass.draw(renderer, camera, fail, run)).toThrow('surface failed');
    expect(prepassView().buffers).toBeNull();
    expect(renderer.getRenderTarget()).toBe(target);
    expect(renderer.autoClear).toBe(true);
    expect(prepass.draw(renderer, camera, () => {}, run)).toBe(false);
    expect(prepassView().buffers!.frameDepth).toBeInstanceOf(THREE.DepthTexture);
  });

  it('uses drawing-buffer pixels on a canvas and releases its target when the reader leaves', async () => {
    const { renderer, camera, prepass } = await setup();
    renderer.setRenderTarget(null);
    renderer.setPixelRatio(2);
    renderer.setSize(32, 24, false);
    const draw = () => prepass.draw(renderer, camera, () => {}, run);
    expect(draw()).toBe(false);
    const buffers = prepassView().buffers!;
    expect(buffers.shape).toEqual({ width: 64, height: 48, samples: 0 });
    let freed = 0;
    buffers.samplePrepasses[0]!.addEventListener('dispose', () => freed++);
    draw();
    expect(prepassView().buffers).toBe(buffers);
    expect(freed).toBe(0);
    prepass.releaseUnused(renderer);
    expect(freed).toBe(1);
    prepass.dispose();
    expect(freed).toBe(1);
  });
});
