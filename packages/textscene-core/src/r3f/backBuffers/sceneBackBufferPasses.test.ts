import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackBufferMount } from './SceneBackBuffers.js';
import { sceneBackBuffers } from './sceneBackBufferPasses.js';

const state = vi.hoisted(() => ({
  mount: undefined as BackBufferMount | undefined,
  hasStarted: false,
  textures: { color: null, depth: null, normalRoughness: null },
}));
vi.mock('./SceneBackBuffers.js', () => ({ backBufferMountOf: () => state.mount }));
vi.mock('../screenSpaceEffects/normalRoughnessPrepass.js', () => ({
  handPathNormalRoughnessDraws: () => () => null,
}));
vi.mock('../../shaders/spatial/backBuffers.js', async () => {
  const { Object3D } = await import('three');
  return {
    createBackBuffers: () => ({
      first: new Object3D(),
      last: new Object3D(),
      textures: state.textures,
      get hasStarted() {
        return state.hasStarted;
      },
      dispose: () => {},
    }),
  };
});

const mounted = (): BackBufferMount => ({ gl: {} as THREE.WebGLRenderer, invalidate: vi.fn() });

describe("a scene's back buffers", () => {
  beforeEach(() => {
    state.mount = undefined;
    state.hasStarted = false;
  });

  it('are nothing for a scene that no view mounts, so its readers bind defaults', () => {
    expect(sceneBackBuffers(new THREE.Scene())).toBeUndefined();
  });

  it('are nothing in the frame that makes them, which asks for the next frame (edge case)', () => {
    state.mount = mounted();

    expect(sceneBackBuffers(new THREE.Scene())).toBeUndefined();
    expect(state.mount.invalidate).toHaveBeenCalledOnce();
  });

  it('are nothing for a later surface of the render that made them (edge case)', () => {
    const scene = new THREE.Scene();
    state.mount = mounted();
    sceneBackBuffers(scene);

    expect(sceneBackBuffers(scene)).toBeUndefined();
  });

  it('are the textures once a render has reached their passes', () => {
    const scene = new THREE.Scene();
    state.mount = mounted();
    sceneBackBuffers(scene);
    state.hasStarted = true;

    expect(sceneBackBuffers(scene)).toBe(state.textures);
  });
});
