import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { storedTransform3D } from '../../godot/math/transform3d';
import { createGLBMesh } from '../../resources/formats/glb/glbProcessing';
import { applyRootScale } from '../../resources/formats/glb/rootScale';
import { nodesGlb } from '../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../resources/formats/glb/testing/noSidecar';
import { skinnedRigGlb } from '../../resources/formats/glb/testing/skinnedRigGlb';
import { flattenGlbObjects, glbRowAt, glbRows } from '../internal/glb-scene-root/glbHierarchy';
import { matrixToTransform3D, realGlobalTransform3D } from '../nodeTreeTransforms';
import { SpaceAnchoredObject } from '../SpaceAnchoredObject';
import { nodeBasisScale, nodeGlobalTransform3D } from './nodeGlobalTransform';

/** `Body` at x 1.5 holds `Child` at y 1. */
const PLAIN = nodesGlb([
  { name: 'Body', mesh: 0, translation: [1.5, 0, 0], children: [1] },
  { name: 'Child', mesh: 0, translation: [0, 1, 0] },
]);

/** The import of `glb` at a baked root scale of 2, and the object of its node at a path. */
async function bakedModel(glb: ArrayBuffer) {
  const root = await createGLBMesh(glb, NO_SIDECAR);
  applyRootScale(root, { scale: 2, bake: true });
  return { objectAt: (path: string) => glbRowAt(glbRows(flattenGlbObjects(root)), path)!.object };
}

function globalOf(object: THREE.Object3D) {
  object.updateWorldMatrix(true, false);
  return nodeGlobalTransform3D(object, nodeBasisScale(object));
}

/** A group turned and scaled, so that a double and a float product round apart. */
function turned(): THREE.Group {
  const group = new THREE.Group();
  group.position.set(0.1, 0.2, 0.3);
  group.rotation.set(0.3, 0.7, 0.1);
  group.scale.set(1.7, 0.3, 2.9);
  return group;
}

describe('nodeBasisScale', () => {
  it.each([
    ['a node', PLAIN, 'Body', 0.5],
    ['a child of it', PLAIN, 'Body/Child', 0.5],
    [
      'a Skeleton3D at the root, which draws no bake',
      skinnedRigGlb([0, 0, 0], { isBare: true }),
      'Skeleton3D',
      1,
    ],
  ])('takes a baked root scale out of %s', async (_, glb, path, scale) => {
    const { objectAt } = await bakedModel(glb);
    expect(nodeBasisScale(objectAt(path))).toBe(scale);
  });

  it('is 1 for a node that a scene adds to the import', async () => {
    const { objectAt } = await bakedModel(PLAIN);
    const added = new THREE.Group();
    objectAt('Body').add(added);
    expect(nodeBasisScale(added)).toBe(1);
  });

  it('is 1 outside a GLB', () => {
    expect(nodeBasisScale(new THREE.Group())).toBe(1);
  });
});

describe('nodeGlobalTransform3D', () => {
  it('composes the locals in float, not in the double of three', () => {
    const child = turned();
    turned().add(child);
    const global = globalOf(child);
    expect(global).toEqual(realGlobalTransform3D(child));
    expect(global).not.toEqual(storedTransform3D(matrixToTransform3D(child.matrixWorld)));
  });

  it('restarts at a top_level node, in the space that holds it', () => {
    const [space, parent, node] = [new THREE.Group(), turned(), new THREE.Group()];
    space.position.x = 3;
    node.position.y = 2;
    parent.add(new SpaceAnchoredObject(space).add(node));
    expect(globalOf(node).origin).toEqual({ x: 3, y: 2, z: 0 });
  });

  it('gives the basis that Godot does under a baked root scale', async () => {
    const { objectAt } = await bakedModel(PLAIN);
    expect(globalOf(objectAt('Body/Child'))).toEqual({
      basis_x: { x: 1, y: 0, z: 0 },
      basis_y: { x: 0, y: 1, z: 0 },
      basis_z: { x: 0, y: 0, z: 1 },
      origin: { x: 3, y: 2, z: 0 },
    });
  });
});
