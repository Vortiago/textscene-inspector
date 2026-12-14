import { describe, expect, it, vi } from 'vitest';
import { createSceneFileWalk, type WalkInput } from './sceneFileWalk';
import { ResourceEventBus, type ResourceType } from '../ResourceEventBus';
import type { ResourceLoader } from '../ResourceLoader';

const MAIN = 'res://main.tscn';
const GLB = 'res://model.glb';
const MATERIAL = 'res://blue.tres';

/** A processor that loads nothing, so each request stays in flight. */
function pendingProcessor() {
  return {
    getCached: vi.fn<() => unknown>(),
    isLoading: () => false,
    pin: vi.fn(),
    unpin: vi.fn(),
    request: vi.fn(),
  };
}

function pendingLoader() {
  const loader = {
    eventBus: new ResourceEventBus(),
    scenes: pendingProcessor(),
    resources: pendingProcessor(),
    glbMeshes: pendingProcessor(),
    loadOutcomes: pendingProcessor(),
  };
  return { loader, walk: createSceneFileWalk(loader as unknown as ResourceLoader, () => {}) };
}

const readOf = (path: string, type: string): WalkInput => ({
  starts: [{ owner: MAIN, reads: [{ path, type }] }],
  failing: null,
});

describe('createSceneFileWalk', () => {
  it.each([
    ['glb', 'glbMeshes', GLB, 'PackedScene'],
    ['resource', 'resources', MATERIAL, 'Material'],
    ['scene', 'scenes', 'res://child.tscn', 'PackedScene'],
  ] as const)(
    'keeps %s loading until its own dependencies are known, including after a change',
    (bus, processor, path, type) => {
      const { loader, walk } = pendingLoader();
      const input = readOf(path, type);
      const reader = loader[processor];
      const state = () => walk.files(input).files[0]?.state;
      loader.loadOutcomes.getCached.mockReturnValue({ isFailed: false });

      expect(state()).toBe('loading');
      const pending = walk.files(input);
      expect(walk.files(input)).toBe(pending);
      expect(reader.request).toHaveBeenCalledTimes(1);
      reader.getCached.mockReturnValue(null);
      loader.eventBus.emit(bus, 'loaded', path);
      expect(state()).toBe('loaded');
      expect(reader.unpin).toHaveBeenCalledWith(path);

      reader.getCached.mockReturnValue(undefined);
      loader.eventBus.emit(bus, 'invalidated', path);
      expect(state()).toBe('loading');
      expect(reader.request).toHaveBeenCalledTimes(2);
      walk.dispose();
      expect(reader.unpin).toHaveBeenCalledTimes(2);
    }
  );

  it('reports a missing model as soon as its failure is known', () => {
    const { loader, walk } = pendingLoader();
    loader.loadOutcomes.getCached.mockReturnValue({ isFailed: true, chain: [GLB], cause: 'missing' });
    expect(walk.files(readOf(GLB, 'PackedScene')).files[0]?.state).toBe('missing');
    walk.dispose();
  });

  it.each<[string, ResourceType, keyof ReturnType<typeof pendingLoader>['loader'], string, string]>([
    ['a glTF', 'glb', 'glbMeshes', GLB, 'PackedScene'],
    ['a text resource', 'resource', 'resources', MATERIAL, 'Material'],
  ])('requests %s again when its load in flight is invalidated', (_what, busType, processor, path, type) => {
    const { loader, walk } = pendingLoader();
    walk.files(readOf(path, type));

    loader.eventBus.emit(busType, 'invalidated', path);

    expect((loader[processor] as ReturnType<typeof pendingProcessor>).request).toHaveBeenCalledTimes(2);
  });
});
