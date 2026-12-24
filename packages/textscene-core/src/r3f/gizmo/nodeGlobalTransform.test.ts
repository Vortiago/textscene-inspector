import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { storedTransform3D } from '../../godot/math/transform3d';
import { cloneWithMaterials, createGLBMesh } from '../../resources/formats/glb/glbProcessing';
import { applyRootScale } from '../../resources/formats/glb/rootScale';
import { placedMeshFrame } from '../../resources/formats/glb/skinnedMeshSpace';
import { nodesGlb } from '../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../resources/formats/glb/testing/noSidecar';
import { skinnedRigGlb } from '../../resources/formats/glb/testing/skinnedRigGlb';
import { flattenGlbObjects, glbRowAt, glbRows } from '../internal/glb-scene-root/glbHierarchy';
import { matrixToTransform3D, realGlobalTransform3D } from '../nodeTreeTransforms';
import { SpaceAnchoredObject } from '../SpaceAnchoredObject';
import { correctionLayer } from '../internal/glb-scene-root/correctionLayer';
import { nodeBasisScale } from '../internal/glb-scene-root/glbNodeUnits';
import { nodeGlobalTransform3D } from './nodeGlobalTransform';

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

/** A skinned mesh of an instance that is turned and scaled, and an object with the same local. */
async function skinnedBody() {
  const model = await createGLBMesh(skinnedRigGlb([0.1, 0.2, 0.3]), NO_SIDECAR);
  const body = glbRows(flattenGlbObjects(model)).find(({ path }) => path.endsWith('/Body'))!;
  const instance = cloneWithMaterials(model);
  turned().add(turned().add(instance));
  const mesh = instance.getObjectByName(body.object.name)!;
  const beside = new THREE.Group();
  mesh.position.set(0.7, 0.1, 0.9);
  beside.position.copy(mesh.position);
  return { mesh, beside };
}

describe('nodeGlobalTransform3D', () => {
  it('composes the locals in float, not in the double of three', () => {
    const child = turned();
    turned().add(child);
    const global = globalOf(child);
    expect(global).toEqual(realGlobalTransform3D(child));
    expect(global).not.toEqual(storedTransform3D(matrixToTransform3D(child.matrixWorld)));
  });

  it('composes a skinned mesh in float too', async () => {
    const { mesh, beside } = await skinnedBody();
    placedMeshFrame(mesh)!.add(beside);
    expect(globalOf(mesh)).toEqual(globalOf(beside));
  });

  it('counts the correction that a relay lays over a skinned mesh', async () => {
    const { mesh, beside } = await skinnedBody();
    const corrected = turned();
    corrected.updateMatrix();
    correctionLayer(mesh).set(matrixToTransform3D(corrected.matrix));
    placedMeshFrame(mesh)!.add(corrected.add(beside));
    expect(globalOf(mesh)).toEqual(globalOf(beside));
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
