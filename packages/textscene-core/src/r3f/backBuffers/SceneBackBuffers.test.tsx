import { renderHook } from '@testing-library/react';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { backBufferMountOf, useSceneBackBuffers } from './SceneBackBuffers';

const three = vi.hoisted(() => ({ gl: {}, invalidate: () => {} }));
vi.mock('@react-three/fiber', () => ({
  useThree: (select: (state: typeof three) => unknown) => select(three),
}));

describe('useSceneBackBuffers', () => {
  it("mounts the scene's buffers on the view's renderer", () => {
    const scene = new THREE.Scene();

    renderHook(() => useSceneBackBuffers(scene));

    expect(backBufferMountOf(scene)).toEqual({ gl: three.gl, invalidate: three.invalidate });
  });

  it('frees the buffers the scene made and drops its mount when the view unmounts', () => {
    const scene = new THREE.Scene();
    const { unmount } = renderHook(() => useSceneBackBuffers(scene));
    const dispose = vi.fn();
    backBufferMountOf(scene)!.made = {
      textures: { color: null, depth: null, normalRoughness: null },
      hasStarted: false,
      dispose,
    };

    unmount();

    expect([dispose.mock.calls.length, backBufferMountOf(scene)]).toEqual([1, undefined]);
  });

  it('mounts nothing for no scene (edge case)', () => {
    const { unmount } = renderHook(() => useSceneBackBuffers(null));

    expect(unmount).not.toThrow();
  });
});
