import * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { nodeTestRenderer } from '../../../testing/nodeTestRenderer.js';
import { testRenderer } from '../../../testing/recordingWebGL.js';
import { atlasColourOf } from '../../spatial/shadowAtlasDepth.js';
import { DepthCopy } from './depthCopy.js';

function observedCopy() {
  let sampler!: TextureNode;
  const reads: THREE.Texture[] = [];
  const copy = new DepthCopy((depth) => {
    depth.traverse((node) => {
      if ((node as TextureNode).isTextureNode) sampler = node as TextureNode;
    });
    depth.onObjectUpdate(() => {
      reads.push(sampler.value);
    });
    return atlasColourOf('float', depth);
  });
  return { copy, sampler, reads };
}

describe('DepthCopy', () => {
  it('loads one stored depth texel at a time without comparison filtering', async () => {
    const { renderer } = await nodeTestRenderer();
    const shader = vi.spyOn(renderer.getContext(), 'shaderSource');
    const copy = new DepthCopy((depth) => atlasColourOf('bytes', depth));
    const target = new THREE.WebGLRenderTarget(16, 8);
    const source = new THREE.DepthTexture(16, 8);
    source.compareFunction = THREE.LessCompare;
    copy.draw(renderer, source, target);
    const fragment = shader.mock.calls.map(([, code]) => code).find((code) => code.includes('gl_FragCoord'));
    const sampler = fragment?.match(/\buniform\s+(?:\w+\s+)?sampler2D\s+(\w+)/)?.[1];
    expect(sampler).toBeDefined();
    expect(fragment).toMatch(new RegExp(`\\btexelFetch\\s*\\(\\s*${sampler}\\s*,`));
    expect(source.compareFunction).toBe(THREE.LessCompare);
  });

  it('rejects a renderer without a nodes handler before changing targets', async () => {
    const { renderer } = await testRenderer();
    const { copy, sampler } = observedCopy();
    const placeholder = sampler.value;
    const target = new THREE.WebGLRenderTarget(4, 4);
    expect(() => copy.draw(renderer, new THREE.DepthTexture(4, 4), target)).toThrow(
      'expected a nodes handler'
    );
    expect(renderer.getRenderTarget()).toBeNull();
    expect(sampler.value).toBe(placeholder);
  });

  it('reuses the program for another texture down to a single texel', async () => {
    const { renderer } = await nodeTestRenderer();
    const { copy, sampler, reads } = observedCopy();
    const placeholder = sampler.value;
    renderer.info.autoReset = false;
    for (const side of [8, 1]) {
      const target = new THREE.WebGLRenderTarget(side, side);
      const source = new THREE.DepthTexture(side, side);
      copy.draw(renderer, source, target);
      expect(reads.at(-1)).toBe(source);
      expect(sampler.value).toBe(placeholder);
      expect(renderer.getRenderTarget()).toBe(target);
    }
    expect(renderer.info.render.calls).toBe(2);
    expect(renderer.info.programs).toHaveLength(1);
  });
});
