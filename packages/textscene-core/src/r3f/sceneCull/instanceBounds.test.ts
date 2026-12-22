import * as THREE from 'three';
import { expect, it } from 'vitest';
import { centredAabb, type Aabb } from '../../godot/math/aabb.js';
import { measuredPlacement } from '../visibilityRange/placements.js';
import { InstanceBounds } from './instanceBounds.js';

it('keeps both rigid inputs live and grows the local box before transforming it', () => {
  const node = new THREE.Group();
  node.scale.x = 3;
  node.updateMatrixWorld();
  const box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  const source = {
    placement: { ...measuredPlacement({ current: node }, box), rigid: { node, box } },
    customAabb: null,
    extraCullMargin: 0,
  };
  const bounds = new InstanceBounds(source);
  bounds.measure();
  expect(bounds.world.max.x).toBe(3);
  const version = bounds.version;
  bounds.measure();
  expect(bounds.version).toBe(version);
  node.position.x = 4;
  node.updateMatrixWorld();
  bounds.measure();
  expect(bounds.world.max.x).toBe(7);
  box.max.x = 2;
  bounds.measure();
  expect(bounds.world.max.x).toBe(10);
  source.extraCullMargin = 1;
  bounds.measure();
  expect(bounds.world.max.x).toBe(13);
  expect(box.max.x).toBe(2);
  box.makeEmpty();
  bounds.measure();
  expect(bounds.world.isEmpty()).toBe(true);
  expect(bounds.currentWorldBox).toBeNull();
});

it('forgets a removed pose and measures the replacement even at the same transform', () => {
  const node: { current: THREE.Object3D | null } = { current: new THREE.Group() };
  const box = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 2, 3));
  const bounds = new InstanceBounds({
    placement: measuredPlacement(node, box),
    customAabb: null,
    extraCullMargin: 0,
  });
  bounds.measure();
  expect(bounds.world.equals(box)).toBe(true);
  node.current = null;
  bounds.measure();
  expect(bounds.world.isEmpty()).toBe(true);
  const removed = bounds.version;
  bounds.measure();
  expect(bounds.version).toBe(removed);
  node.current = new THREE.Group();
  bounds.measure();
  expect(bounds.world.equals(box)).toBe(true);
  expect(bounds.version).toBeGreaterThan(removed);
});

it('uses the latest geometry when an edit clears a custom box', () => {
  const node = new THREE.Group();
  const box = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 1, 1));
  const custom = centredAabb({ x: 8, y: 0, z: 0 });
  const source = {
    placement: measuredPlacement({ current: node }, box),
    customAabb: custom as Aabb | null,
    extraCullMargin: 0,
  };
  const bounds = new InstanceBounds(source);
  bounds.measure();
  expect(bounds.world.max.x).toBe(4);
  expect(bounds.hasSurface).toBe(true);
  const version = bounds.version;
  box.max.x = 5;
  bounds.measure();
  expect(bounds.version).toBe(version);
  source.customAabb = null;
  bounds.measure();
  expect(bounds.world.equals(box)).toBe(true);
});
