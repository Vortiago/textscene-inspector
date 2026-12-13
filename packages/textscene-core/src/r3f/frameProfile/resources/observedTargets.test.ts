import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ObservedTargets } from './observedTargets.js';

function fixture(bound?: THREE.WebGLRenderTarget) {
  const original = {
    setRenderTarget: vi.fn(),
    initRenderTarget: vi.fn(),
    getRenderTarget: () => bound ?? null,
    capabilities: { maxSamples: 4 },
  };
  const renderer = Object.create(original) as THREE.WebGLRenderer;
  const observed = new ObservedTargets(renderer);
  return { original, renderer, observed };
}

describe('ObservedTargets', () => {
  it('uses the direct multisample path unless the renderer excluded the target', () => {
    const { renderer, observed } = fixture();
    const target = new THREE.WebGLRenderTarget(8, 4, { samples: 2, depthBuffer: false });
    const flags = { __useRenderToTexture: true };
    Object.assign(renderer, {
      extensions: { has: (name: string) => name === 'WEBGL_multisampled_render_to_texture' },
      properties: { get: () => flags },
    });
    renderer.initRenderTarget(target);
    expect(observed.snapshot().targetBytes).toBe(8 * 4 * 4);
    flags.__useRenderToTexture = false;
    expect(observed.snapshot().targetBytes).toBe(8 * 4 * 4 * 3);
  });

  it('tracks a bound target and subsequent initialisations, keeping one row per target', () => {
    const first = new THREE.WebGLRenderTarget(2, 4);
    const second = new THREE.WebGLRenderTarget(4, 4);
    const { original, renderer, observed } = fixture(first);
    renderer.setRenderTarget(null);
    renderer.initRenderTarget(second);
    renderer.setRenderTarget(second, 2, 1);

    expect(observed.snapshot().targets.map((item) => item.bytes)).toEqual([128, 64]);
    expect(original.setRenderTarget).toHaveBeenCalledTimes(2);
    expect(original.setRenderTarget).toHaveBeenLastCalledWith(second, 2, 1);
    expect(original.initRenderTarget).toHaveBeenCalledWith(second);
  });

  it('removes disposed storage and follows a resize on the next bind', () => {
    const { renderer, observed } = fixture();
    const target = new THREE.WebGLRenderTarget(10, 2);
    renderer.setRenderTarget(target);
    const before = observed.snapshot();
    target.setSize(20, 20);
    expect(observed.snapshot().targets).toHaveLength(0);
    renderer.setRenderTarget(target);

    expect(before.targetBytes).toBe(160);
    expect(observed.snapshot().targetBytes).toBe(3200);
    target.dispose();
    expect(observed.snapshot().targetBytes).toBe(0);
  });

  it('keeps live targets on separate renderers apart', () => {
    const first = fixture();
    const second = fixture();
    second.renderer.initRenderTarget(new THREE.WebGLRenderTarget(8, 4));
    first.observed.stop();

    expect(first.observed.snapshot().targetBytes).toBe(0);
    expect(second.observed.snapshot().targetBytes).toBe(256);
  });

  it('restores inherited methods and stops collecting through another wrapper', () => {
    const { renderer, observed } = fixture();
    const next = vi.fn(renderer.setRenderTarget);
    renderer.setRenderTarget = next;
    observed.stop();
    const target = new THREE.WebGLRenderTarget(5, 5);
    renderer.setRenderTarget(target);

    expect(Object.hasOwn(renderer, 'initRenderTarget')).toBe(false);
    expect(renderer.setRenderTarget).toBe(next);
    expect(observed.snapshot().targets).toHaveLength(0);
  });
});
