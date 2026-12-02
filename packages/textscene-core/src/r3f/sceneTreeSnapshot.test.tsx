import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useTreeSnapshot } from '@textscene/utils/sceneRead';
import { openScene, type Scene } from '../scene/openScene';
import './sceneLiveTree.js';

const sceneOf = (rootName: string) => `[gd_scene format=3]\n\n[node name="${rootName}" type="Node3D"]\n`;

const open = () => openScene({ source: sceneOf('Main'), provider: { loadResource: async () => null } });

describe('useTreeSnapshot', () => {
  it('reads once across renders that change no tree', () => {
    const read = vi.fn((scene: Scene) => scene.getNode('.').name);
    const scene = open();
    const { result, rerender } = renderHook(() => useTreeSnapshot(scene, read));
    const readsAtMount = read.mock.calls.length;
    rerender();
    rerender();
    expect(result.current).toBe('Main');
    expect(read).toHaveBeenCalledTimes(readsAtMount);
  });

  it('reads again once the tree changes', () => {
    const read = vi.fn((scene: Scene) => scene.getNode('.').name);
    const scene = open();
    const { result } = renderHook(() => useTreeSnapshot(scene, read));
    act(() => scene.setSource(sceneOf('Edited')));
    expect(result.current).toBe('Edited');
  });

  it('reads with no scene', () => {
    const { result } = renderHook(() => useTreeSnapshot(undefined, nameOrNone));
    expect(result.current).toBe('none');
  });
});

const nameOrNone = (scene: Scene | undefined) => scene?.getNode('.').name ?? 'none';
