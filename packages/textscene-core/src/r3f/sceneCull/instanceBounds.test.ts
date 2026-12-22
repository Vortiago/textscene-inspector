import * as THREE from 'three';
import { expect, it } from 'vitest';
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
