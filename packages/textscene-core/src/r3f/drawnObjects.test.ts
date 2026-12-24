import { describe, expect, it } from 'vitest';
import { Group, type Object3D } from 'three';
import { createGLBMesh } from '../resources/formats/glb/glbProcessing';
import { NO_SIDECAR } from '../resources/formats/glb/testing/noSidecar';
import { RIG_GLB } from '../resources/formats/glb/testing/rigGlb';
import { skinnedRigGlb } from '../resources/formats/glb/testing/skinnedRigGlb';
import { lookupDrawnObjects } from './drawnObjects';
import { flattenGlbObjects, glbRows } from './internal/glb-scene-root/glbHierarchy';
import { glbRegistryOf } from './internal/glb-scene-root/glbRegistry';

const rigRows = async (glb = RIG_GLB) => glbRows(flattenGlbObjects(await createGLBMesh(glb, NO_SIDECAR)));

/** The objects of a view that draws `glb` at `Root/Rig`. */
async function rigView(glb = RIG_GLB) {
  const objects = new Map<string, Object3D>();
  const rows = await rigRows(glb);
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

  it('finds the node that keeps the place of a skinned mesh, not the mesh', async () => {
    const { objects, rows } = await rigView(skinnedRigGlb([0, 0.5, 0], { bodyChild: true }));
    const found = lookupDrawnObjects(objects, ['Root/Rig/Armature/Body'], null).objects[0];
    expect(found).toBe(rows.find((row) => row.path === 'Armature/Body/Cap')!.object.parent);
  });

  it('finds the object of a GLB that loads again, in a registry of the same size', async () => {
    const { objects } = await rigView();
    const paths = ['Root/Rig/Armature/Skeleton3D/Hip/Sword'];
    const first = lookupDrawnObjects(objects, paths, null);
    const reloaded = await rigRows();
    glbRegistryOf(objects).register('Root/Rig', reloaded);
    const found = lookupDrawnObjects(objects, paths, first).objects[0];
    expect(found).toBe(reloaded.find((row) => row.path === 'Armature/Skeleton3D/Hip/Sword')!.object);
  });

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
