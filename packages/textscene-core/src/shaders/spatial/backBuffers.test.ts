import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createBackBuffers, type BackBuffers } from './backBuffers.js';

const camera = new THREE.PerspectiveCamera();

/** three reaching `buffers`' first sentinel while it draws into `target`. */
function reachFirst(buffers: BackBuffers, target: THREE.WebGLRenderTarget | null): void {
  const renderer = { getRenderTarget: () => target } as unknown as THREE.WebGLRenderer;
  const { mesh } = buffers.first as unknown as { mesh: THREE.Mesh };
  mesh.onBeforeRender(
    renderer,
    new THREE.Scene(),
    camera,
    mesh.geometry,
    mesh.material as THREE.Material,
    new THREE.Group()
  );
}

/** The target three makes for its transmission pass (r187 `WebGLRenderer.js:2029-2040`). */
function transmissionTarget(): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(1, 1, { generateMipmaps: true, samples: 4 });
  target.resolveDepthBuffer = false;
  return target;
}

describe('the back buffers of a scene', () => {
  it('have not started before a render reaches them', () => {
    expect(createBackBuffers().hasStarted).toBe(false);
  });

  it('have started once a render reaches their first sentinel', () => {
    const buffers = createBackBuffers();

    reachFirst(buffers, null);

    expect(buffers.hasStarted).toBe(true);
  });

  it("have not started when only three's transmission pass reaches them (edge case)", () => {
    const buffers = createBackBuffers();

    reachFirst(buffers, transmissionTarget());

    expect(buffers.hasStarted).toBe(false);
  });
});
