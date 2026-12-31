import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { testRenderer } from '../../../testing/recordingWebGL.js';
import { layeredTarget } from './layeredTargets.js';

const SLICES = [0, 1, 2, 3] as const;

function depthSlices() {
  const target = new THREE.WebGLArrayRenderTarget(16, 8, 4);
  onTestFinished(() => target.dispose());
  return target;
}

describe('drawing the four layers of a depth image', () => {
  it('reuses the framebuffers until the array is resized', async () => {
    const { renderer } = await testRenderer();
    const target = depthSlices();
    const first = layeredTarget(renderer, target, 0, SLICES);
    expect(layeredTarget(renderer, target, 0, SLICES)).toBe(first);
    target.setSize(24, 12, 4);
    expect(renderer.properties.has(first)).toBe(false);
    const next = layeredTarget(renderer, target, 0, SLICES);
    expect([next.width, next.height]).toEqual([24, 12]);
    expect(next).not.toBe(first);
  });

  it('reattaches the layers to the restored context on their next draw', async () => {
    const { renderer } = await testRenderer();
    const target = depthSlices();
    layeredTarget(renderer, target, 0, SLICES);
    renderer.domElement.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    const next = layeredTarget(renderer, target, 0, SLICES);
    expect(renderer.properties.has(target.texture)).toBe(true);
    expect(renderer.properties.has(next)).toBe(true);
    expect(layeredTarget(renderer, target, 0, SLICES)).toBe(next);
    target.dispose();
    expect(renderer.properties.has(next)).toBe(false);
  });

  it('attaches the same array to separate storage in two renderers', async () => {
    const { renderer: page } = await testRenderer();
    const { renderer: preview } = await testRenderer();
    const target = depthSlices();
    const first = layeredTarget(page, target, 0, SLICES);
    const second = layeredTarget(preview, target, 0, SLICES);
    expect(preview.properties.has(second)).toBe(true);
    expect(page.properties.has(first)).toBe(true);
    expect(layeredTarget(page, target, 0, SLICES)).toBe(first);
    target.dispose();
    expect(page.properties.has(first)).toBe(false);
    expect(preview.properties.has(second)).toBe(false);
  });
});
