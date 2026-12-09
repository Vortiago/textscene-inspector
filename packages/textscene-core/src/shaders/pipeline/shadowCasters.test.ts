import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { casterViewportNow, drawShadowCaster } from './shadowCasters.js';

/** A renderer whose viewport starts at `start` and whose draw reads the caster viewport. */
function viewportRenderer(start: readonly number[]) {
  const seen: (readonly number[] | null)[] = [];
  const state = { viewport: (_viewport: THREE.Vector4) => {} };
  const renderer = {
    state,
    getContext: () => ({ VIEWPORT: 0x0ba2, getParameter: () => Int32Array.from(start) }),
    renderBufferDirect: () => seen.push(casterViewportNow()?.toArray() ?? null),
  } as unknown as THREE.WebGLRenderer;
  return { renderer, seen, state };
}

function drawCaster(renderer: THREE.WebGLRenderer): void {
  const caster = new THREE.MeshBasicMaterial();
  const geometry = new THREE.BufferGeometry();
  const group = null as unknown as THREE.GeometryGroup;
  drawShadowCaster(renderer, new THREE.Camera(), geometry, caster, new THREE.Mesh(geometry), group);
}

describe('casterViewportNow', () => {
  it('is the size of the viewport three set before the caster draw', () => {
    const { renderer, seen } = viewportRenderer([0, 0, 4096, 4096]);
    drawCaster(renderer);
    renderer.state.viewport(new THREE.Vector4(2048, 0, 2048, 2048));
    drawCaster(renderer);
    expect(seen).toEqual([
      [4096, 4096],
      [2048, 2048],
    ]);
  });

  it('is null outside a caster draw', () => {
    const { renderer } = viewportRenderer([0, 0, 64, 64]);
    drawCaster(renderer);
    expect(casterViewportNow()).toBeNull();
  });
});
