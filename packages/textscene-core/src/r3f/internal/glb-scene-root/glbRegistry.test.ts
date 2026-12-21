import { Matrix4, Vector3 } from 'three';
import { godotMatrixWorld } from '../../../resources/formats/glb/skinnedMeshSpace';
import { act, renderHook } from '@testing-library/react';
import { useRebindKey } from '../../animation/useRebindKey';
import { useGlbRegistry } from '../../contexts/GlbRegistryContext';
import { SelectionProvider, useSelection } from '../../contexts/SelectionContext';
import { trackTargetFinder } from '../../animation/trackTargets';
import { describe, expect, it } from 'vitest';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { RIG_GLB } from '../../../resources/formats/glb/testing/rigGlb';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { flattenGlbObjects, glbRows } from './glbHierarchy';
import { glbPaths, glbScenePath, GlbRegistry } from './glbRegistry';

async function mount(registry: GlbRegistry, path: string, data = RIG_GLB) {
  const entries = flattenGlbObjects(await createGLBMesh(data, NO_SIDECAR));
  const rows = glbRows(entries);
  const tables = glbPaths(path, entries, rows);
  const remove = registry.register(path, tables);
  return { rows, tables, remove };
}

describe('mounted GLB paths', () => {
  it('resolves imported nodes and frames, excluding bone and part rows', async () => {
    const registry = new GlbRegistry();
    const { rows, tables } = await mount(registry, 'Root/Rig');
    const rig = glbScenePath('Root/Rig', 'Armature/Skeleton3D');
    const node = registry.glbNodeAt(rig + '/Body');
    expect(node?.rootPath).toBe('Root/Rig');
    expect(node?.kind).toBe('node');
    expect(node?.kind === 'node' && node.object).toBe(rows.find((row) => row.path.endsWith('/Body'))!.object);
    for (const [path, kind] of [
      [rig, 'skeleton'],
      [rig + '/Hip', 'boneAttachment'],
    ]) {
      const frame = registry.glbNodeAt(path!);
      expect(frame?.kind).toBe(kind);
      expect(frame && frame.kind !== 'node' && frame.frame.host).toBe(
        rows.find((row) => tables.scenePath(row.path) === path)!.object
      );
    }
    expect(registry.glbNodeAt(tables.scenePath(rows.find((row) => row.kind === 'bone')!.path))).toBeNull();
    const multi = await mount(registry, 'Root/Multi', nodesGlb([{ name: 'Mesh', mesh: 1 }]));
    const part = multi.rows.find((row) => row.kind === 'part')!;
    expect(registry.glbNodeAt(multi.tables.scenePath(part.path))).toBeNull();
  });

  it('moves the holder and its child independently of the mesh both rows select after a replacement', async () => {
    const registry = new GlbRegistry();
    const old = await mount(registry, 'Rig');
    const fresh = await mount(registry, 'Rig', skinnedRigGlb([0, 0, 0], { bodyChild: true }));
    old.remove();
    const selection = new Map(fresh.rows.map((row) => [fresh.tables.scenePath(row.path), row.object]));
    const find = trackTargetFinder(selection, registry);
    const holderPath = 'Rig/Armature/Body';
    const meshPath = 'Rig/Armature/Skeleton3D/Body';
    const holder = find(holderPath)!;
    const cap = find(holderPath + '/Cap')!;
    const mesh = find(meshPath)!;
    expect(cap.parent).toBe(holder);
    holder.position.x = 7;
    expect(cap.getWorldPosition(new Vector3()).x).toBeCloseTo(7);
    expect(mesh.position.x).toBe(0);
    expect(godotMatrixWorld(mesh, new Matrix4()).elements[12]).toBeCloseTo(0);
    expect(selection.get(holderPath)).toBe(mesh);
    expect(selection.get(meshPath)).toBe(mesh);
    fresh.remove();
    expect(registry.glbNodeAt('Rig/Armature')).toBeNull();
  });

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
    await mount(registry, 'Root');
    const inner = await mount(registry, 'Root/Armature');
    expect(registry.glbNodeAt('Root/Armature/Armature')?.rootPath).toBe('Root/Armature');
    expect(registry.glbNodeAt('Root/Armature/Skeleton3D')).toBeNull();
    inner.remove();
    expect(registry.glbNodeAt('Root/Armature/Skeleton3D')?.rootPath).toBe('Root');
  });
});
