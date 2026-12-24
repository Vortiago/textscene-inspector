import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cloneWithMaterials, createGLBMesh } from '../../resources/formats/glb/glbProcessing.js';
import { meshInstanceSurfaces, skinnedSurfaces } from '../../resources/formats/glb/meshInstances.js';
import { applyRootScale } from '../../resources/formats/glb/rootScale.js';
import {
  godotMatrixWorld,
  setPlacedMeshCorrection,
  setPlacedMeshSpace,
} from '../../resources/formats/glb/skinnedMeshSpace.js';
import { NO_SIDECAR } from '../../resources/formats/glb/testing/noSidecar.js';
import { skinnedRigGlb } from '../../resources/formats/glb/testing/skinnedRigGlb.js';
import { godotSurfacesGeometry } from '../../resources/meshes/godotSurface.js';
import { storedSkinBounds } from '../../resources/meshes/arraymesh/meshAabb.js';
import { partsPlacement } from '../visibilityRange/placements.js';
import { InstanceBounds } from './instanceBounds.js';
import { SkinnedBounds } from './skinnedBounds.js';

function surface(stored?: string) {
  return {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: [0, 1, 2],
    bones: {
      indices: new Uint16Array([0, 1, 2, 0, 0, 1, 2, 0, 0, 1, 2, 0]),
      weights: new Float32Array([1, 0, 0, 0, 0.8, 0.2, 0, 0, 0.5, 0.5, 0, 0]),
    },
    bounds: stored ? storedSkinBounds(stored) : undefined,
  };
}

function rig() {
  return new THREE.Skeleton([new THREE.Bone(), new THREE.Bone(), new THREE.Bone()]);
}

it('leaves a skinned GLB primitive without positions out of the measured box', () => {
  const geometry = godotSurfacesGeometry([surface()]);
  geometry.deleteAttribute('position');
  const mesh = new THREE.SkinnedMesh(geometry);
  const skeleton = rig();
  mesh.bind(skeleton);
  const bounds = new SkinnedBounds(geometry, skeleton, 3, { mesh, owner: mesh });
  expect(bounds.current().isEmpty()).toBe(true);
});

it('skips only the generated surface that addresses a missing bind', () => {
  const far = surface();
  far.positions = far.positions.map((x, i) => (i % 3 === 0 ? x + 100 : x));
  far.bones.indices[0] = 7;
  const geometry = godotSurfacesGeometry([surface(), far]);
  const skeleton = rig();
  skeleton.bones[1]!.matrixWorld.makeTranslation(4, 0, 0);
  const box = new SkinnedBounds(geometry, skeleton, 3).current();
  expect(box.min.x).toBe(0);
  expect(box.max.x).toBeCloseTo(5);
});

it('retains a stored surface box beside one computed from vertex weights', () => {
  const geometry = godotSurfacesGeometry([surface('{ "aabb": AABB(-9, 0, 0, 1, 1, 1) }'), surface()]);
  const skeleton = rig();
  skeleton.bones[1]!.matrixWorld.makeTranslation(4, 0, 0);
  const box = new SkinnedBounds(geometry, skeleton, 3).current();
  expect(box.min.x).toBe(-9);
  expect(box.max.x).toBeCloseTo(5);
});

it('grows the posed box in local space and keeps two poses of one geometry independent', () => {
  const geometry = godotSurfacesGeometry([surface()]);
  const first = rig();
  const skin = new SkinnedBounds(geometry, first, 3);
  const other = new SkinnedBounds(geometry, rig(), 3);
  const node = new THREE.Group();
  node.scale.x = 2;
  node.updateMatrixWorld();
  const bounds = new InstanceBounds({
    placement: partsPlacement({ current: node }, [geometry], skin),
    customAabb: null,
    extraCullMargin: 1,
  });
  bounds.measure();
  expect(bounds.world.max.x).toBeCloseTo(4);
  first.bones[1]!.matrixWorld.makeTranslation(4, 0, 0);
  // A joint with zero weight moves no corner, even if every vertex names it.
  first.bones[2]!.matrixWorld.makeTranslation(50, 0, 0);
  bounds.measure();
  expect(bounds.world.max.x).toBeCloseTo(12);
  const version = bounds.version;
  expect(other.current().max.x).toBeCloseTo(1);
  bounds.measure();
  expect(bounds.version).toBe(version);
  first.bones[1]!.matrixWorld.identity();
  bounds.measure();
  expect(bounds.world.max.x).toBeCloseTo(4);
});

it('uses the stored bone boxes, skips unused bones and retains surfaces with no bone boxes', () => {
  const geometry = godotSurfacesGeometry([
    surface(`{ "aabb": AABB(0, 0, 0, 1, 1, 1),
      "bone_aabbs": [AABB(2, 0, 0, 1, 1, 1), AABB(0, 0, 0, -1, -1, -1)] }`),
    surface('{ "aabb": AABB(-5, 0, 0, 1, 1, 1) }'),
  ]);
  const skeleton = rig();
  skeleton.bones[0]!.matrixWorld.makeTranslation(4, 0, 0);
  skeleton.bones[1]!.matrixWorld.makeTranslation(100, 0, 0);
  const both = new SkinnedBounds(geometry, skeleton, 3);
  expect(both.current().min.x).toBe(-5);
  expect(both.current().max.x).toBe(7);
  const short = new SkinnedBounds(geometry, skeleton, 1);
  expect(short.current().min.x).toBe(-5);
  expect(short.current().max.x).toBe(0);
  const unbound = new SkinnedBounds(geometry, skeleton, 0);
  expect(unbound.current().max.x).toBe(1);
});

describe.each([
  ['one surface below an armature', 2, {}],
  ['two surfaces below an armature', 2, { primitives: 2 }],
  ['one surface at the root', 0, { isBare: true }],
  ['two surfaces at the root', 0, { isBare: true, primitives: 2 }],
])('the box of an imported mesh of %s', (_, armatureY, options) => {
  /** The rig at x 10 with a baked root scale of 0.5. */
  async function halfSizeRig() {
    const template = await createGLBMesh(skinnedRigGlb([0, armatureY, 0], options), NO_SIDECAR);
    applyRootScale(template, { scale: 0.5, bake: true });
    const root = cloneWithMaterials(template);
    root.position.x = 10;
    const scene = new THREE.Scene().add(root);
    scene.updateMatrixWorld(true);
    const owner = root.getObjectByName('Body')!;
    const bounds = skinnedSurfaces(owner).map(
      (mesh) => new SkinnedBounds(mesh.geometry, mesh.skeleton, 1, { mesh, owner })
    );
    return { scene, owner, bounds };
  }

  /** The least and the greatest x and y of `boxes`. */
  const cornersOf = (boxes: readonly THREE.Box3[]) =>
    boxes.map(({ min, max }) => [min.x, min.y, max.x, max.y].map((value) => Math.round(value * 1e4) / 1e4));

  function cornersCulled(owner: THREE.Object3D, bounds: readonly SkinnedBounds[]) {
    const node = godotMatrixWorld(owner, new THREE.Matrix4());
    return cornersOf(bounds.map((skin) => skin.current().clone().applyMatrix4(node)));
  }

  const cornersDrawn = (owner: THREE.Object3D) =>
    cornersOf(
      meshInstanceSurfaces(owner).map((surface) => {
        const mesh = surface as unknown as THREE.SkinnedMesh;
        const vertices = [0, 1, 2].map((i) => mesh.getVertexPosition(i, new THREE.Vector3()));
        return new THREE.Box3().setFromPoints(vertices).applyMatrix4(mesh.matrixWorld);
      })
    );

  it.each<[string, (owner: THREE.Object3D, scene: THREE.Scene) => void]>([
    ['at rest', () => {}],
    ['with a transform of its own', (owner) => owner.position.set(3, 1, 0)],
    [
      'under the correction of a relay',
      (owner) => setPlacedMeshCorrection(owner, new THREE.Matrix4().makeTranslation(0, 4, 0)),
    ],
    ['in world space', (owner, scene) => setPlacedMeshSpace(owner, scene)],
  ])('holds what it draws %s', async (_place, place) => {
    const { scene, owner, bounds } = await halfSizeRig();
    place(owner, scene);
    scene.updateMatrixWorld(true);
    expect(cornersCulled(owner, bounds)).toEqual(cornersDrawn(owner));
  });

  // mesh_storage.cpp:805-807
  it('is the box of its vertices where a bone draws them all in one point (edge case)', async () => {
    const { scene, owner, bounds } = await halfSizeRig();
    skinnedSurfaces(owner)[0]!.skeleton.bones[0]!.scale.setScalar(0);
    scene.updateMatrixWorld(true);
    const y = armatureY / 2;
    expect(cornersCulled(owner, bounds)).toEqual(bounds.map(() => [10, y, 10.5, y + 0.5]));
  });
});
