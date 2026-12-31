import * as THREE from 'three';
import { wrapSceneRender } from './drawScope.js';
import { describe, expect, it, onTestFinished } from 'vitest';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { PrepassBuffers } from './prepassBuffers.js';

const shape = { width: 64, height: 32, samples: 0 };

describe('the buffers of one prepass', () => {
  it('borrows the world depth and exposes both outputs without a resolve', () => {
    const world = new THREE.WebGLRenderTarget(shape.width, shape.height);
    world.depthTexture = new THREE.DepthTexture(shape.width, shape.height, THREE.FloatType);
    const buffers = new PrepassBuffers(shape, world.depthTexture);
    expect(buffers.resolved).toBeNull();
    expect(buffers.frameDepth).toBe(world.depthTexture);
    expect(buffers.frameNormalRoughness).toBe(buffers.samplePrepasses[0]!.texture);
    buffers.dispose();
    expect(world.depthTexture.renderTarget).toBe(world);
    world.dispose();
  });

  it('can still draw without a depth texture on a host target', () => {
    const buffers = new PrepassBuffers(shape, null);
    expect(buffers.frameDepth.renderTarget).toBe(buffers.samplePrepasses[0]);
    expect(buffers.frameDepth.type).toBe(THREE.FloatType);
    buffers.dispose();
  });

  it.each([2, 4, 8])('resolves %i independent sample pairs into one pair of textures', async (samples) => {
    const { renderer } = await testRenderer();
    const buffers = new PrepassBuffers({ ...shape, samples }, null);
    const targets = buffers.samplePrepasses;
    expect(new Set(targets.map((target) => target.depthTexture)).size).toBe(samples);
    expect(new Set(targets.map((target) => target.texture)).size).toBe(samples);
    expect(buffers.frameDepth).toMatchObject({ type: THREE.FloatType, format: THREE.RedFormat });
    expect(buffers.frameNormalRoughness).toMatchObject({
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
    });
    expect(buffers.resolved?.textures).toEqual([buffers.frameNormalRoughness, buffers.frameDepth]);
    renderer.info.autoReset = false;
    renderer.info.reset();
    const sources = new Set<THREE.Texture>();
    onTestFinished(
      wrapSceneRender(renderer, (render) => (mesh, camera) => {
        if (mesh instanceof THREE.Mesh && mesh.material instanceof THREE.ShaderMaterial) {
          for (const uniform of Object.values(mesh.material.uniforms)) {
            if (uniform.value instanceof THREE.Texture) sources.add(uniform.value);
          }
        }
        return render(mesh, camera);
      })
    );
    buffers.resolve(renderer);
    expect(sources.size).toBe(2 * samples);
    for (const target of targets) {
      expect(sources.has(target.texture)).toBe(true);
      expect(sources.has(target.depthTexture!)).toBe(true);
    }
    expect(renderer.info.render.calls).toBe(1);
    expect(renderer.getRenderTarget()).toBe(buffers.resolved);
    const freed: THREE.WebGLRenderTarget[] = [];
    for (const target of [...targets, buffers.resolved!])
      target.addEventListener('dispose', () => freed.push(target));
    buffers.dispose();
    expect(freed).toHaveLength(samples + 1);
    expect(new Set(freed)).toEqual(new Set([...targets, buffers.resolved]));
  });
});
