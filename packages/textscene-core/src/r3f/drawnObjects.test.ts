import { describe, expect, it } from 'vitest';
import { Group, type Object3D } from 'three';
import { createGLBMesh } from '../resources/formats/glb/glbProcessing';
import { NO_SIDECAR } from '../resources/formats/glb/testing/noSidecar';
import { RIG_GLB } from '../resources/formats/glb/testing/rigGlb';
import { lookupDrawnObjects } from './drawnObjects';
import { flattenGlbObjects, glbRows } from './internal/glb-scene-root/glbHierarchy';
import { glbRegistryOf } from './internal/glb-scene-root/glbRegistry';

/** The objects of a view that draws the rig GLB at `Root/Rig`. */
async function rigView() {
  const objects = new Map<string, Object3D>();
  const rows = glbRows(flattenGlbObjects(await createGLBMesh(RIG_GLB, NO_SIDECAR)));
  glbRegistryOf(objects).register('Root/Rig', rows);
  return { objects, rows };
}

describe('lookupDrawnObjects', () => {
  it.each(['Armature', 'Armature/Skeleton3D', 'Armature/Skeleton3D/Hip', 'Armature/Skeleton3D/Hip/Sword'])(
    'finds the object that draws the imported node %s',
    async (path) => {
      const { objects, rows } = await rigView();
      const found = lookupDrawnObjects(objects, [`Root/Rig/${path}`], null).objects;
      expect(found[0]).toBe(rows.find((row) => row.path === path)!.object);
    }
  );

  it('finds nothing for a bone, which is no node, and for null', async () => {
    const { objects } = await rigView();
    const paths = ['Root/Rig/Armature/Skeleton3D/Hip@1', null];
    expect(lookupDrawnObjects(objects, paths, null).objects).toEqual([null, null]);
  });

  it('keeps the lookup until an object leaves the scene', () => {
    const [wrapper, node, next] = [new Group(), new Group(), new Group()];
    node.name = next.name = 'Node';
    wrapper.add(node);
    const objects = new Map<string, Object3D>([['Root/Node', wrapper]]);
    const paths = ['Root/Node'];
    const first = lookupDrawnObjects(objects, paths, null);
    expect(lookupDrawnObjects(objects, paths, first)).toBe(first);
    wrapper.remove(node).add(next);
    expect(lookupDrawnObjects(objects, paths, first).objects[0]).toBe(next);
  });
});
