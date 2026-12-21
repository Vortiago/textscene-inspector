import { act, renderHook } from '@testing-library/react';
import { useRebindKey } from '../../animation/useRebindKey';
import { useGlbRegistry } from '../../contexts/GlbRegistryContext';
import { SelectionProvider, useSelection, type SelectionContextValue } from '../../contexts/SelectionContext';
import { trackTargetFinder } from '../../animation/trackTargets';
import { describe, expect, it } from 'vitest';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { RIG_GLB } from '../../../resources/formats/glb/testing/rigGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { flattenGlbObjects, glbRows } from './glbHierarchy';
import { GlbRegistry } from './glbRegistry';

async function mount(registry: GlbRegistry, path: string, selection?: SelectionContextValue) {
  const entries = flattenGlbObjects(await createGLBMesh(RIG_GLB, NO_SIDECAR));
  return registry.register(path, glbRows(entries), selection);
}

describe('mounted GLB paths', () => {
  it('rebinds a waiting player on registration without a loader event', async () => {
    const bound = { current: { clips: [], targets: [], isStale: () => false } };
    const { result } = renderHook(
      () => ({
        key: useRebindKey(bound),
        objects: useSelection().nodeObjectMap,
        registry: useGlbRegistry(),
      }),
      { wrapper: SelectionProvider }
    );
    const { objects, registry, key } = result.current;
    const find = trackTargetFinder(objects);
    bound.current.isStale = () => find('Rig/Armature') !== null;
    await act(async () => {
      await mount(registry, 'Other');
    });
    expect(result.current.key).toBe(key);
    await act(async () => {
      await mount(registry, 'Rig');
    });
    expect(result.current.key).toBe(key + 1);
  });

  it('shadows the outer root even on a miss, restoring it on unmount', async () => {
    const registry = new GlbRegistry();
    const { result } = renderHook(useSelection, { wrapper: SelectionProvider });
    const selection = result.current;
    const find = trackTargetFinder(selection.nodeObjectMap, registry);
    const old = await mount(registry, 'Root', selection);
    const first = find('Root/Armature')!;
    expect(selection.objectPathMap.get(first)).toBe('Root/Armature');
    const remove = await mount(registry, 'Root', selection);
    old();
    expect(selection.objectPathMap.has(first)).toBe(false);
    expect(selection.nodeObjectMap.get('Root/Armature')).toBe(find('Root/Armature'));
    const skeleton = find('Root/Armature/Skeleton3D');
    expect(skeleton).toBeTruthy();
    const inner = await mount(registry, 'Root/Armature');
    expect(find('Root/Armature/Armature')).toBeTruthy();
    expect(find('Root/Armature/Skeleton3D')).toBeNull();
    inner();
    expect(find('Root/Armature/Skeleton3D')).toBe(skeleton);
    remove();
    expect(find('Root/Armature')).toBeNull();
  });
});
