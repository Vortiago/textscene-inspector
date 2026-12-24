import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { identityTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import { cloneWithMaterials, createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { godotMatrixWorld, setPlacedMeshSpace } from '../../../resources/formats/glb/skinnedMeshSpace';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { publishDeclaredPose } from '../../animation/declaredPose';
import { updateAsDrawnFrame } from '../../testing/drawnFrame';
import { correctorOf } from './corrector';
import { worldVertex } from './glbGraph.testkit';

const shifted = (x: number): Transform3D => ({ ...identityTransform3D(), origin: { x, y: 0, z: 0 } });
const originOf = (matrix: THREE.Matrix4) => new THREE.Vector3().setFromMatrixPosition(matrix).toArray();

/** The skinned mesh `Body`, below an Armature that is turned a quarter about Z at y 0.5. */
async function mountedBody() {
  const root = cloneWithMaterials(await createGLBMesh(skinnedRigGlb([0, 0.5, 0]), NO_SIDECAR));
  root.getObjectByName('Armature')!.rotation.z = Math.PI / 2;
  updateAsDrawnFrame(root);
  const mesh = root.getObjectByName('Body') as THREE.SkinnedMesh;
  const correct = correctorOf(mesh);
  return {
    mesh,
    vertexUnder(correction: Transform3D | undefined) {
      correct(correction);
      updateAsDrawnFrame(root);
      return worldVertex(mesh, 0).toArray();
    },
    nodeOrigin: () => originOf(godotMatrixWorld(mesh, new THREE.Matrix4())),
  };
}

describe('correctorOf', () => {
  it('lays the correction outside the local an object holds now', () => {
    const object = new THREE.Object3D();
    publishDeclaredPose(object, () => {});
    correctorOf(object)({ ...shifted(2), basis_x: { x: 3, y: 0, z: 0 } });
    object.position.x = 5;
    object.updateMatrix();
    expect(originOf(object.matrix)).toEqual([17, 0, 0]);
    expect(object.position.x).toBe(5);
  });

  it('moves a skinned mesh along the axes of its skeleton', async () => {
    const { vertexUnder, nodeOrigin } = await mountedBody();
    const [x, y, z] = vertexUnder(undefined);
    const moved = vertexUnder(shifted(2));
    expect(moved).toEqual([x, y! + 2, z].map((value) => expect.closeTo(value!)));
    expect(nodeOrigin()).toEqual([0, 2.5, 0].map((value) => expect.closeTo(value)));
  });

  it('gives a skinned mesh its skeleton space back', async () => {
    const { vertexUnder, nodeOrigin } = await mountedBody();
    const resting = vertexUnder(undefined);
    vertexUnder(shifted(2));
    expect(vertexUnder(undefined)).toEqual(resting);
    expect(nodeOrigin()).toEqual([0, 0.5, 0]);
  });

  it('moves a top_level skinned mesh in the space that holds it, and leaves it there', async () => {
    const { mesh, vertexUnder, nodeOrigin } = await mountedBody();
    const anchor = new THREE.Object3D();
    anchor.position.x = 10;
    updateAsDrawnFrame(anchor);
    setPlacedMeshSpace(mesh, anchor);
    vertexUnder(shifted(2));
    expect(nodeOrigin()).toEqual([12, 0, 0]);
    vertexUnder(undefined);
    expect(nodeOrigin()).toEqual([10, 0, 0]);
  });

  it('keeps the correction of a skinned mesh whose space an edit changes', async () => {
    const { mesh, vertexUnder, nodeOrigin } = await mountedBody();
    vertexUnder(shifted(2));
    const anchor = new THREE.Object3D();
    setPlacedMeshSpace(mesh, anchor);
    mesh.updateMatrix();
    expect(nodeOrigin()).toEqual([2, 0, 0]);
  });
});
