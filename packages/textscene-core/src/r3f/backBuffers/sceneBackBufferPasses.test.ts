import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackBufferMount } from './SceneBackBuffers.js';
import { sceneBackBuffers } from './sceneBackBufferPasses.js';

const mount = vi.hoisted(() => ({ current: undefined as BackBufferMount | undefined }));
vi.mock('./SceneBackBuffers.js', () => ({ backBufferMountOf: () => mount.current }));
vi.mock('../screenSpaceEffects/normalRoughnessPrepass.js', () => ({
  handPathNormalRoughnessDraws: () => () => null,
}));

const mounted = (): BackBufferMount => ({ gl: {} as THREE.WebGLRenderer, invalidate: vi.fn() });

describe("a scene's back buffers", () => {
  beforeEach(() => {
    mount.current = undefined;
  });

  it('are nothing for a scene that no view mounts, so its readers bind defaults', () => {
    expect(sceneBackBuffers(new THREE.Scene())).toBeUndefined();
  });

  it('are nothing in the frame that makes them, as their passes start with the next (edge case)', () => {
    mount.current = mounted();

    expect(sceneBackBuffers(new THREE.Scene())).toBeUndefined();
    expect(mount.current.invalidate).toHaveBeenCalledOnce();
  });

  it('are the textures their passes fill from the next frame on', () => {
    const scene = new THREE.Scene();
    mount.current = mounted();
    sceneBackBuffers(scene);

    expect(sceneBackBuffers(scene)).toBe(mount.current.made!.textures);
    mount.current.made!.dispose();
  });
});
