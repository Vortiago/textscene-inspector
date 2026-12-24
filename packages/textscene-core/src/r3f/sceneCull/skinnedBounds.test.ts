import { expect, it } from 'vitest';
import * as THREE from 'three';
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
