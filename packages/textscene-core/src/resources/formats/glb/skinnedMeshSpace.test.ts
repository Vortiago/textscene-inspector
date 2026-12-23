import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  placedMeshFrame,
  setPlacedMeshSpace,
  godotMatrixWorld,
  placeSkinnedMeshInSkeletonSpace,
  skeletonFrame,
  updateAtPlacedNode,
  updateInSkeletonSpace,
} from './skinnedMeshSpace';
import { markFrameGroup } from './godotNodes';

const rounded = (matrix: THREE.Matrix4): number[] =>
  matrix.elements.map((v) => Math.round(v * 1e6) / 1e6 + 0);

/** A skeleton frame turned and moved in the scene, a Hip bone below it, and a skinned mesh beside the bone. */
function skinnedMeshBesideBone() {
  const frame = new THREE.Group();
  frame.rotation.y = Math.PI / 2;
  frame.position.set(5, 0, 0);
  const hip = new THREE.Bone();
  const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  frame.add(hip, mesh);
  mesh.bind(new THREE.Skeleton([hip]), new THREE.Matrix4());
  const scene = new THREE.Scene();
  scene.add(frame);
  scene.updateMatrixWorld(true);
  placeSkinnedMeshInSkeletonSpace(mesh);
  return { frame, mesh, scene };
}

describe('placeSkinnedMeshInSkeletonSpace', () => {
  it('leaves the mesh where the skeleton puts it, whatever the skeleton frame does', () => {
    const { mesh, scene } = skinnedMeshBesideBone();

    scene.updateMatrixWorld(true);

    expect(rounded(mesh.matrixWorld)).toEqual(rounded(new THREE.Matrix4()));
  });

  it('applies the transform of the mesh in the space of the skeleton, as Godot does below a Skeleton3D', () => {
    const { frame, mesh, scene } = skinnedMeshBesideBone();
    mesh.position.set(2, 0, 0);
    mesh.scale.setScalar(0.7);

    scene.updateMatrixWorld(true);

    const local = new THREE.Matrix4().compose(mesh.position, mesh.quaternion, mesh.scale);
    const expected = frame.matrixWorld.clone().multiply(local).multiply(frame.matrixWorld.clone().invert());
    expect(rounded(mesh.matrixWorld)).toEqual(rounded(expected));
  });

  it('drops the transform the glTF gives the mesh node, which Godot resets when it moves the mesh', () => {
    const frame = new THREE.Group();
    const hip = new THREE.Bone();
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    mesh.position.set(9, 9, 9);
    frame.add(hip, mesh);
    mesh.bind(new THREE.Skeleton([hip]), new THREE.Matrix4());

    placeSkinnedMeshInSkeletonSpace(mesh);

    expect(mesh.position.toArray()).toEqual([0, 0, 0]);
  });
});

describe('placeSkinnedMeshInSkeletonSpace bind matrix', () => {
  it('binds the mesh with the identity, which is the space Godot gives its vertices', () => {
    const { mesh } = skinnedMeshBesideBone();
    mesh.bindMatrix.makeTranslation(3, 0, 0);

    placeSkinnedMeshInSkeletonSpace(mesh);

    expect(rounded(mesh.bindMatrix)).toEqual(rounded(new THREE.Matrix4()));
    expect(rounded(mesh.bindMatrixInverse)).toEqual(rounded(new THREE.Matrix4()));
  });
});

describe('updateInSkeletonSpace', () => {
  const composeAtX2 = function (this: THREE.Object3D) {
    this.matrix.makeTranslation(2, 0, 0);
  };

  it('puts the composed transform below the skeleton frame', () => {
    const { mesh, scene, frame } = skinnedMeshBesideBone();
    mesh.updateMatrix = updateInSkeletonSpace(composeAtX2);
    scene.updateMatrixWorld(true);
    const node = frame.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(2, 0, 0));
    expect(rounded(godotMatrixWorld(mesh, new THREE.Matrix4()))).toEqual(rounded(node));
  });

  it('keeps the composed transform of a mesh with no placement', () => {
    const mesh = new THREE.Mesh();
    mesh.updateMatrix = updateInSkeletonSpace(composeAtX2);
    mesh.updateMatrix();
    expect(mesh.matrix.elements[12]).toBe(2);
  });

  it('keeps the composed transform of a placed mesh that has no parent', () => {
    const { mesh } = skinnedMeshBesideBone();
    mesh.removeFromParent();
    mesh.updateMatrix = updateInSkeletonSpace(composeAtX2);
    mesh.updateMatrix();
    expect(mesh.matrix.elements[12]).toBe(2);
  });
});

describe('updateAtPlacedNode', () => {
  it('stands a child at the node of the mesh', () => {
    const { mesh, scene, frame } = skinnedMeshBesideBone();
    const child = new THREE.Object3D();
    child.updateMatrix = updateAtPlacedNode(mesh)!;
    mesh.add(child);
    scene.updateMatrixWorld(true);
    expect(rounded(child.matrixWorld)).toEqual(rounded(frame.matrixWorld));
  });

  it('keeps the size of the child', () => {
    const { mesh, scene } = skinnedMeshBesideBone();
    const child = new THREE.Object3D();
    child.scale.setScalar(0.5);
    child.updateMatrix = updateAtPlacedNode(mesh)!;
    mesh.add(child);
    scene.updateMatrixWorld(true);
    expect(child.matrixWorld.getMaxScaleOnAxis()).toBeCloseTo(0.5, 6);
  });

  it('gives nothing for a mesh with no placement', () => {
    expect(updateAtPlacedNode(new THREE.Mesh())).toBeUndefined();
  });
});

describe('godotMatrixWorld', () => {
  it('gives the world matrix of an object that is no skinned mesh below a Skeleton3D', () => {
    const object = new THREE.Object3D();
    object.position.set(1, 2, 3);
    object.updateMatrixWorld(true);

    expect(rounded(godotMatrixWorld(object, new THREE.Matrix4()))).toEqual(rounded(object.matrixWorld));
  });

  it('gives a skinned mesh the transform of its node below the Skeleton3D: the frame times its own', () => {
    const { frame, mesh, scene } = skinnedMeshBesideBone();
    mesh.position.set(2, 0, 0);
    scene.updateMatrixWorld(true);

    const expected = frame.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(2, 0, 0));
    expect(rounded(godotMatrixWorld(mesh, new THREE.Matrix4()))).toEqual(rounded(expected));
  });
});

describe('placedMeshFrame', () => {
  it('returns the original skeleton frame after a move', () => {
    const { mesh, frame, scene } = skinnedMeshBesideBone();
    scene.add(mesh);
    expect(placedMeshFrame(mesh)).toBe(frame);
  });
  it('finds no frame for an ordinary mesh', () => {
    expect(placedMeshFrame(new THREE.Mesh())).toBeUndefined();
  });
  it('finds no frame for an empty skin', () => {
    const mesh = new THREE.SkinnedMesh();
    mesh.bind(new THREE.Skeleton(), new THREE.Matrix4());
    placeSkinnedMeshInSkeletonSpace(mesh);
    expect(placedMeshFrame(mesh)).toBeUndefined();
  });
});

describe('setPlacedMeshSpace', () => {
  /** A placed mesh, 2 along x in its own transform, below an object at `spaceX`. */
  function placedBelow(spaceX: number) {
    const { mesh, scene } = skinnedMeshBesideBone();
    mesh.position.x = 2;
    const space = new THREE.Object3D();
    space.position.x = spaceX;
    scene.add(space);
    space.add(mesh);
    const nodeX = () => {
      scene.updateMatrixWorld(true);
      return godotMatrixWorld(mesh, new THREE.Matrix4()).elements[12]! - space.matrixWorld.elements[12]!;
    };
    return { mesh, space, nodeX };
  }

  it('measures the own transform of the mesh from the space', () => {
    const { mesh, space, nodeX } = placedBelow(30);
    setPlacedMeshSpace(mesh, space);
    expect(nodeX()).toBeCloseTo(2, 6);
  });

  it('measures it from the skeleton frame again for null', () => {
    const { mesh, space, nodeX } = placedBelow(30);
    const fromFrame = nodeX();
    setPlacedMeshSpace(mesh, space);
    setPlacedMeshSpace(mesh, null);
    expect(nodeX()).toBeCloseTo(fromFrame, 6);
    expect(fromFrame).not.toBeCloseTo(2, 3);
  });

  it('changes nothing for a mesh with no placement', () => {
    const mesh = new THREE.Mesh();
    mesh.position.x = 2;
    setPlacedMeshSpace(mesh, new THREE.Object3D());
    mesh.updateMatrixWorld(true);
    expect(godotMatrixWorld(mesh, new THREE.Matrix4()).elements[12]).toBe(2);
  });
});

describe('skeletonFrame', () => {
  it("is the parent of the skin's root bone", () => {
    const { frame, mesh } = skinnedMeshBesideBone();

    expect(skeletonFrame(mesh)).toBe(frame);
  });

  it('is null for a skin with no bones', () => {
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    mesh.bind(new THREE.Skeleton([]), new THREE.Matrix4());

    expect(skeletonFrame(mesh)).toBeNull();
  });

  it('is the group the joint names, when more objects than the skin names sit above its bone', () => {
    const skeletonGroup = new THREE.Group();
    markFrameGroup(skeletonGroup, 'Skeleton3D');
    const unnamedAncestor = new THREE.Group();
    const bone = new THREE.Bone();
    bone.userData.textsceneGodot = { joint: { skeleton: 'Skeleton3D', index: 0 } };
    skeletonGroup.add(unnamedAncestor);
    unnamedAncestor.add(bone);
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    mesh.bind(new THREE.Skeleton([bone]), new THREE.Matrix4());

    expect(skeletonFrame(mesh)).toBe(skeletonGroup);
  });

  it('starts from the bone nearest the root when the skin lists a deeper bone first', () => {
    const frame = new THREE.Group();
    const root = new THREE.Bone();
    const child = new THREE.Bone();
    frame.add(root);
    root.add(child);
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    mesh.bind(new THREE.Skeleton([child, root]), new THREE.Matrix4());

    expect(skeletonFrame(mesh)).toBe(frame);
  });
});
