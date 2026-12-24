import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  placedMeshFrame,
  placedMeshPose,
  setPlacedMeshCorrection,
  setPlacedMeshSpace,
  leavePlacedMeshSpace,
  godotMatrixWorld,
  skeletonFrame,
  updateAtPlacedNode,
  updateInSkeletonSpace,
  vertexScaleOf,
} from './skinnedMeshSpace';
import { GLTF_MODE_TRIANGLES } from '../../../godot/import/gltf';
import { cloneWithMaterials, createGLBMesh } from './glbProcessing';
import { markFrameGroup } from './godotNodes';
import { meshInstanceSurfaces, skinnedSurfaces, type MeshSurface } from './meshInstances';
import { applyRootScale } from './rootScale';
import { NO_SIDECAR } from './testing/noSidecar';
import { skinnedRigGlb } from './testing/skinnedRigGlb';
import { placeSkinnedMesh } from './testing/placeSkinnedMesh';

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
  placeSkinnedMesh(mesh);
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

    placeSkinnedMesh(mesh);

    expect(mesh.position.toArray()).toEqual([0, 0, 0]);
  });
});

describe('placeSkinnedMeshInSkeletonSpace bind matrix', () => {
  it('binds the mesh with the identity, which is the space Godot gives its vertices', () => {
    const { mesh } = skinnedMeshBesideBone();
    mesh.bindMatrix.makeTranslation(3, 0, 0);

    placeSkinnedMesh(mesh);

    expect(rounded(mesh.bindMatrix)).toEqual(rounded(new THREE.Matrix4()));
    expect(rounded(mesh.bindMatrixInverse)).toEqual(rounded(new THREE.Matrix4()));
  });
});

/** A rig with its armature at y 2, instanced at x 10 with a baked root scale. */
async function instancedRig(options: Parameters<typeof skinnedRigGlb>[1], scale: number) {
  const template = await createGLBMesh(skinnedRigGlb([0, 2, 0], options), NO_SIDECAR);
  applyRootScale(template, { scale, bake: true });
  const root = cloneWithMaterials(template);
  root.position.x = 10;
  const scene = new THREE.Scene().add(root);
  scene.updateMatrixWorld(true);
  const mesh = root.getObjectByName('Body')!;
  return { scene, mesh, size: placedMeshFrame(mesh)?.matrixWorld.getMaxScaleOnAxis() ?? 1 };
}

const surfacesWithoutWeights = (mesh: THREE.Object3D) =>
  meshInstanceSurfaces(mesh).filter((surface) => !('isSkinnedMesh' in surface));

/** The least and the greatest x and y that a surface without weights draws. */
function drawnCorners({ geometry, matrixWorld }: MeshSurface): number[] {
  const { min, max } = new THREE.Box3()
    .setFromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute)
    .applyMatrix4(matrixWorld);
  return [min.x, min.y, max.x, max.y].map((value) => Math.round(value * 1e5) / 1e5);
}

const [LINE_STRIP, POINTS] = [3, 0];

// Each corner is where Godot 4.6.3 draws a surface without weights (measured with blend shapes).
describe.each([
  [
    'a mesh that mixes skinned surfaces with others',
    { unskinnedModes: [GLTF_MODE_TRIANGLES, LINE_STRIP, POINTS] },
  ],
  ['a mesh of one surface without weights', { primitives: 0, unskinnedModes: [GLTF_MODE_TRIANGLES] }],
  [
    'a mesh of several surfaces without weights',
    { primitives: 0, unskinnedModes: [GLTF_MODE_TRIANGLES, LINE_STRIP] },
  ],
])('%s', (_, surfaces) => {
  describe.each([
    ['below an armature', {}, 1, [10, 2, 11, 3], [6, 3, 8, 5], [8, -5, 9, -4]],
    ['at half its size', {}, 0.5, [10, 1, 10.5, 1.5], [6, 2, 7, 3], [8, -5, 8.5, -4.5]],
    [
      'at half its size with no armature',
      { isBare: true },
      0.5,
      [10, 0, 10.5, 0.5],
      [6, 1, 7, 2],
      [8, -5, 8.5, -4.5],
    ],
  ])('%s', (_place, rig, scale, atRest, moved, topLevel) => {
    const open = () => instancedRig({ ...surfaces, ...rig }, scale);
    const cornersOf = (mesh: THREE.Object3D) => surfacesWithoutWeights(mesh).map(drawnCorners);
    const each = (corners: number[]) => surfaces.unskinnedModes.map(() => corners);

    it('draws at the skeleton at rest', async () => {
      const { mesh } = await open();
      expect(cornersOf(mesh)).toEqual(each(atRest));
    });

    it('moves with the node', async () => {
      const { scene, mesh, size } = await open();
      mesh.position.set(-4, 1, 0).divideScalar(size);
      mesh.scale.setScalar(2);
      scene.updateMatrixWorld();
      expect(cornersOf(mesh)).toEqual(each(moved));
    });

    it('draws in world space as a top_level node', async () => {
      const { scene, mesh, size } = await open();
      const space = new THREE.Object3D();
      space.scale.setScalar(size);
      scene.add(space.add(mesh));
      setPlacedMeshSpace(mesh, space);
      mesh.position.set(8, -5, 0).divideScalar(size);
      scene.updateMatrixWorld();
      expect(cornersOf(mesh)).toEqual(each(topLevel));
    });
  });
});

describe('a surface without weights beside a skinned one', () => {
  const MIXED = { isBare: true, unskinnedModes: [GLTF_MODE_TRIANGLES] };

  it('keeps its place in the node as its own matrix, which the box of the mesh reads', async () => {
    const { scene, mesh } = await instancedRig(MIXED, 0.5);
    const [surface] = surfacesWithoutWeights(mesh);
    const ownMatrix = rounded(new THREE.Matrix4().makeScale(0.5, 0.5, 0.5));
    // A visibility range measures the box before the first update of the scene.
    expect(rounded(surface!.matrix)).toEqual(ownMatrix);
    mesh.position.set(-4, 1, 0);
    scene.updateMatrixWorld();
    expect(rounded(surface!.matrix)).toEqual(ownMatrix);
  });

  it('has its drawn matrix as its Godot one', async () => {
    const [surface] = surfacesWithoutWeights((await instancedRig(MIXED, 0.5)).mesh);
    expect(godotMatrixWorld(surface!, new THREE.Matrix4())).toEqual(surface!.matrixWorld);
  });
});

// three SkinnedMesh.js:138
describe('the bounds three sorts a placed mesh by', () => {
  /** The rig with the bounds that three gives each skinned surface in the first frame. */
  async function boundedRig(primitives = 1) {
    const { scene, mesh } = await instancedRig({ primitives }, 1);
    const surfaces = skinnedSurfaces(mesh);
    for (const surface of surfaces) surface.computeBoundingSphere();
    const model = scene.children[0]!;
    return {
      model,
      mesh,
      surfaces,
      nextFrame(edit: () => void) {
        edit();
        scene.updateMatrixWorld();
      },
    };
  }

  /** The sphere three gives the surface where its bones stand now. */
  function freshBounds(surface: THREE.SkinnedMesh): THREE.Sphere {
    const fresh = surface.clone();
    fresh.computeBoundingSphere();
    return fresh.boundingSphere!;
  }

  function expectFresh(surface: THREE.SkinnedMesh) {
    const { center, radius } = surface.boundingSphere!;
    const fresh = freshBounds(surface);
    expect(center.distanceTo(fresh.center)).toBeCloseTo(0);
    expect(radius).toBeCloseTo(fresh.radius);
  }

  it.each([1, 2])('move with the instance, for each of %d surfaces', async (primitives) => {
    const { model, surfaces, nextFrame } = await boundedRig(primitives);
    nextFrame(() => model.position.set(-20, 3, 0));
    expect(surfaces).toHaveLength(primitives);
    surfaces.forEach(expectFresh);
  });

  it('move with the armature in the instance', async () => {
    const { model, surfaces, nextFrame } = await boundedRig();
    nextFrame(() => model.getObjectByName('Armature')!.position.set(0, 9, 0));
    surfaces.forEach(expectFresh);
  });

  it('move with an overlay of the mesh', async () => {
    const { model, mesh, surfaces, nextFrame } = await boundedRig();
    const overlay = surfaces[0]!.clone();
    mesh.add(overlay);
    nextFrame(() => model.position.set(-20, 3, 0));
    expectFresh(overlay);
  });

  it('let a ray find the mesh where its instance moved', async () => {
    const { model, surfaces, nextFrame } = await boundedRig();
    const [surface] = surfaces;
    const middle = freshBounds(surface!).center.clone();
    const isHitAt = ({ x, y }: THREE.Vector3) => {
      const ray = new THREE.Raycaster(new THREE.Vector3(x - 0.1, y - 0.1, 10), new THREE.Vector3(0, 0, -1));
      return ray.intersectObject(surface!).length > 0;
    };
    expect(isHitAt(middle)).toBe(true);
    nextFrame(() => model.position.set(-20, 3, 0));
    expect(isHitAt(middle)).toBe(false);
    expect(isHitAt(freshBounds(surface!).center)).toBe(true);
  });

  it('stay with a mesh below another, which moves its own', async () => {
    const { model, mesh, nextFrame } = await boundedRig();
    const { mesh: inner } = await instancedRig({}, 1);
    const [surface] = skinnedSurfaces(inner);
    surface!.computeBoundingSphere();
    const { center } = surface!.boundingSphere!.clone();
    mesh.add(inner);
    nextFrame(() => model.position.set(-20, 3, 0));
    expect(surface!.boundingSphere!.center).toEqual(center);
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

  it('stands a child at the node of a mesh that no bone moves, whose own scale holds the root scale', async () => {
    const rig = { isBare: true, primitives: 0, unskinnedModes: [GLTF_MODE_TRIANGLES] };
    const { scene, mesh } = await instancedRig(rig, 0.5);
    const child = new THREE.Object3D();
    child.updateMatrix = updateAtPlacedNode(mesh)!;
    mesh.position.set(-4, 1, 0);
    mesh.add(child);
    scene.updateMatrixWorld(true);
    expect(rounded(child.matrixWorld)).toEqual(rounded(new THREE.Matrix4().makeTranslation(6, 1, 0)));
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
    placeSkinnedMesh(mesh);
    expect(placedMeshFrame(mesh)).toBeUndefined();
  });
});

describe('placedMeshPose', () => {
  it('gives the skeleton frame and the own transform of the mesh', () => {
    const { mesh, frame, scene } = skinnedMeshBesideBone();
    mesh.position.x = 2;
    scene.updateMatrixWorld(true);
    const { space, own } = placedMeshPose(mesh)!;
    expect(space).toBe(frame);
    expect(rounded(own)).toEqual(rounded(new THREE.Matrix4().makeTranslation(2, 0, 0)));
  });

  it('gives the space of a mesh that left its skeleton frame', () => {
    const { mesh } = skinnedMeshBesideBone();
    const space = new THREE.Object3D();
    setPlacedMeshSpace(mesh, space);
    expect(placedMeshPose(mesh)!.space).toBe(space);
  });

  it('gives nothing for an ordinary mesh (edge case)', () => {
    expect(placedMeshPose(new THREE.Mesh())).toBeUndefined();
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

  it('changes nothing for a mesh with no placement', () => {
    const mesh = new THREE.Mesh();
    mesh.position.x = 2;
    setPlacedMeshSpace(mesh, new THREE.Object3D());
    mesh.updateMatrixWorld(true);
    expect(godotMatrixWorld(mesh, new THREE.Matrix4()).elements[12]).toBe(2);
  });
});

describe('leavePlacedMeshSpace', () => {
  function placedInSpace() {
    const { frame, mesh } = skinnedMeshBesideBone();
    const space = new THREE.Object3D();
    space.position.x = 30;
    space.updateMatrixWorld(true);
    setPlacedMeshSpace(mesh, space);
    const nodeX = () => godotMatrixWorld(mesh, new THREE.Matrix4()).elements[12];
    return { frame, mesh, space, nodeX };
  }

  it('measures the own transform of the mesh from the skeleton frame again', () => {
    const { mesh, space, nodeX } = placedInSpace();
    expect(nodeX()).toBe(30);
    leavePlacedMeshSpace(mesh, space);
    expect(nodeX()).toBe(5);
  });

  it('keeps a mesh in the space that another writer gave it since', () => {
    const { mesh, nodeX } = placedInSpace();
    leavePlacedMeshSpace(mesh, new THREE.Object3D());
    expect(nodeX()).toBe(30);
  });

  it('changes nothing for a mesh with no placement', () => {
    const mesh = new THREE.Mesh();
    leavePlacedMeshSpace(mesh, new THREE.Object3D());
    expect(placedMeshFrame(mesh)).toBeUndefined();
  });
});

describe('setPlacedMeshCorrection', () => {
  const doubled = new THREE.Matrix4().makeScale(2, 2, 2).setPosition(3, 0, 0);

  /** A placed mesh 1 along the x axis of its frame, which points along -z in the world. */
  function meshAlongFrame() {
    const { scene, mesh, frame } = skinnedMeshBesideBone();
    mesh.position.x = 1;
    const alongFrame = () => {
      scene.updateMatrixWorld(true);
      return -godotMatrixWorld(mesh, new THREE.Matrix4()).elements[14]!;
    };
    return { mesh, frame, alongFrame };
  }

  it('lays the correction outside the own transform of the mesh', () => {
    const { mesh, alongFrame } = meshAlongFrame();
    setPlacedMeshCorrection(mesh, doubled);
    expect(alongFrame()).toBeCloseTo(5, 6);
  });

  it('draws the vertices, which stand in the frame, through the correction', () => {
    const { mesh, frame, alongFrame } = meshAlongFrame();
    setPlacedMeshCorrection(mesh, doubled);
    alongFrame();
    const drawn = new THREE.Vector3(1, 0, 0).applyMatrix4(frame.matrixWorld).applyMatrix4(mesh.matrixWorld);
    expect(-drawn.z).toBeCloseTo(7, 6);
  });

  it('gives the mesh its own place back for null', () => {
    const { mesh, alongFrame } = meshAlongFrame();
    setPlacedMeshCorrection(mesh, doubled);
    setPlacedMeshCorrection(mesh, null);
    expect(alongFrame()).toBeCloseTo(1, 6);
  });

  it('moves a surface without weights with the skinned one', async () => {
    const { scene, mesh, size } = await instancedRig(
      { isBare: true, unskinnedModes: [GLTF_MODE_TRIANGLES] },
      1
    );
    const [surface] = surfacesWithoutWeights(mesh);
    const [left, bottom] = drawnCorners(surface!);
    setPlacedMeshCorrection(mesh, new THREE.Matrix4().makeTranslation(3 / size, 0, 0));
    scene.updateMatrixWorld();
    expect(drawnCorners(surface!).slice(0, 2)).toEqual([left! + 3, bottom]);
  });

  it('changes nothing for a mesh with no placement', () => {
    const mesh = new THREE.Mesh();
    setPlacedMeshCorrection(mesh, doubled);
    mesh.updateMatrixWorld(true);
    expect(godotMatrixWorld(mesh, new THREE.Matrix4())).toEqual(new THREE.Matrix4());
  });
});

describe('vertexScaleOf', () => {
  /** The node object and the surfaces of `Body`, in a rig at a baked root scale of 0.5. */
  async function halfSizeBody(surfaces: Parameters<typeof skinnedRigGlb>[1]) {
    const rig = await createGLBMesh(skinnedRigGlb([0, 0, 0], { isBare: true, ...surfaces }), NO_SIDECAR);
    applyRootScale(rig, { scale: 0.5, bake: true });
    return cloneWithMaterials(rig).getObjectByName('Body')!;
  }

  it('is the baked scale for a skinned mesh, whose bones hold it', async () => {
    expect(vertexScaleOf(await halfSizeBody({}))).toBe(0.5);
  });

  it('is the baked scale for a skinned surface of several, and 1 for one that holds it itself', async () => {
    const body = await halfSizeBody({ unskinnedModes: [4] });
    expect(meshInstanceSurfaces(body).map(vertexScaleOf)).toEqual([0.5, 1]);
  });

  it('is 1 for a mesh with no placement (edge case)', () => {
    expect(vertexScaleOf(new THREE.Mesh())).toBe(1);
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
