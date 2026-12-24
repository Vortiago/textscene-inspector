import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useSceneAnswer, useSceneRead } from '@textscene/utils/sceneRead';
import { openScene } from '../scene/openScene';
import type { GlbPart, NodeHandle } from '../scene/nodeHandle';
import './sceneLiveTree.js';

const sceneOf = (rootName: string) => `[gd_scene format=3]\n\n[node name="${rootName}" type="Node3D"]\n`;

const open = () => openScene({ source: sceneOf('Main'), provider: { loadResource: async () => null } });

describe('useSceneRead', () => {
  it('keeps the last answer through an edit until the new answer lands', async () => {
    let release = (_name: string) => {};
    const read = async (root: NodeHandle) => {
      if (root.name === 'Main') return root.name;
      return new Promise<string>((resolve) => (release = resolve));
    };
    const scene = open();
    const { result } = renderHook(() => useSceneRead(scene, read));
    await waitFor(() => expect(result.current).toBe('Main'));

    act(() => scene.setSource(sceneOf('Edited')));
    expect(result.current).toBe('Main');

    await act(async () => release('Edited'));
    expect(result.current).toBe('Edited');
  });

  it('reads again on a new mount after a read that failed', async () => {
    const read = vi
      .fn<(root: NodeHandle) => Promise<string>>()
      .mockRejectedValueOnce(new Error('expected a class, got none'))
      .mockResolvedValue('Main');
    const scene = open();
    const first = renderHook(() => useSceneRead(scene, read));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    first.unmount();

    const { result } = renderHook(() => useSceneRead(scene, read));
    await waitFor(() => expect(result.current).toBe('Main'));
  });

  it('reads the tree once for two readers of one text', async () => {
    const read = vi.fn(async (root: NodeHandle) => root.name);
    const scene = open();
    renderHook(() => [useSceneRead(scene, read), useSceneRead(scene, read)]);
    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('walks the tree once for two readers of one revision', async () => {
    const scene = open();
    const getRoot = scene.getNodeOrNull.bind(scene);
    const walks = vi.fn<(revision: number) => void>();
    vi.spyOn(scene, 'getNodeOrNull').mockImplementation((path) => {
      const node = getRoot(path);
      return (
        node &&
        Object.assign(Object.create(node) as NodeHandle, {
          getChildren: () => (walks(scene.revision()), []),
          getGlbParts: () => [],
        })
      );
    });
    const byName = async (root: NodeHandle) => root.name;
    const byPath = async (root: NodeHandle) => root.path;
    renderHook(() => [useSceneRead(scene, byName), useSceneRead(scene, byPath)]);
    await waitFor(() => expect(walks).toHaveBeenCalled());
    const revisions = walks.mock.calls.map(([revision]) => revision);
    expect(revisions).toEqual([...new Set(revisions)]);
  });
});

describe('useSceneRead over a glTF', () => {
  it('reads again once the parts of a node change, and not for a write that keeps them', async () => {
    const scene = open();
    const getRoot = scene.getNodeOrNull.bind(scene);
    let parts: readonly GlbPart[] = [];
    vi.spyOn(scene, 'getNodeOrNull').mockImplementation((path) => {
      const node = getRoot(path);
      const stub = { getChildren: () => [], getGlbParts: () => parts };
      return node && Object.assign(Object.create(node) as NodeHandle, stub);
    });
    const read = vi.fn(async (root: NodeHandle) => root.name);
    renderHook(() => useSceneRead(scene, read));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));

    await act(() => scene.getNode('.').set('visible', false));
    expect(read).toHaveBeenCalledTimes(1);

    parts = [{ name: 'Half', type: 'GLBMesh', parts: [] }];
    await act(() => scene.getNode('.').set('visible', true));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  });
});

describe('useSceneAnswer', () => {
  it('lands no answer for a read that fails over nodes still in the tree', async () => {
    const read = vi
      .fn<(root: NodeHandle) => Promise<string>>()
      .mockRejectedValue(new Error('expected a class, got none'));
    const scene = open();
    const { result } = renderHook(() => useSceneAnswer(scene, read));
    await waitFor(() => expect(result.current).toMatchObject({ value: null, isCurrent: true }));
  });
});
