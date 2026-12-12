import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Aabb } from '../../godot/math/aabb';
import { isIndexedLightmap, worldBoundsOf } from './lightmapCull';
import { LightmapInstance } from './sceneLightmaps';

const UNIT_BOX: Aabb = { position: { x: -1, y: -1, z: -1 }, size: { x: 2, y: 2, z: 2 } };

function instanceWith(bounds: Aabb, object = new THREE.Object3D()): LightmapInstance {
  const instance = new LightmapInstance(object);
  instance.bounds = bounds;
  return instance;
}

describe('isIndexedLightmap', () => {
  it('indexes a visible LightmapGI whose bounds have a surface', () => {
    expect(isIndexedLightmap(instanceWith(UNIT_BOX))).toBe(true);
  });

  it('indexes bounds that have a surface on one axis only', () => {
    const slab: Aabb = { position: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 0, z: 3 } };
    expect(isIndexedLightmap(instanceWith(slab))).toBe(true);
  });

  it('skips bounds with no surface', () => {
    const point: Aabb = { position: { x: 1, y: 1, z: 1 }, size: { x: 0, y: 0, z: 0 } };
    expect(isIndexedLightmap(instanceWith(point))).toBe(false);
  });

  it('skips a LightmapGI that is hidden', () => {
    const object = new THREE.Object3D();
    object.visible = false;
    expect(isIndexedLightmap(instanceWith(UNIT_BOX, object))).toBe(false);
  });

  it('skips a LightmapGI under a hidden ancestor', () => {
    const parent = new THREE.Object3D();
    const object = new THREE.Object3D();
    parent.add(object);
    parent.visible = false;
    expect(isIndexedLightmap(instanceWith(UNIT_BOX, object))).toBe(false);
  });
});

describe('worldBoundsOf', () => {
  it('writes the bounds unchanged for a node at the origin', () => {
    const box = worldBoundsOf(instanceWith(UNIT_BOX), new THREE.Box3());
    expect(box.min.toArray()).toEqual([-1, -1, -1]);
    expect(box.max.toArray()).toEqual([1, 1, 1]);
  });

  it('moves the bounds with the node', () => {
    const object = new THREE.Object3D();
    object.position.set(10, 0, -4);
    object.updateMatrixWorld();
    const box = worldBoundsOf(instanceWith(UNIT_BOX, object), new THREE.Box3());
    expect(box.min.toArray()).toEqual([9, -1, -5]);
    expect(box.max.toArray()).toEqual([11, 1, -3]);
  });

  it('scales the bounds with the node', () => {
    const object = new THREE.Object3D();
    object.scale.set(2, 3, 4);
    object.updateMatrixWorld();
    const box = worldBoundsOf(instanceWith(UNIT_BOX, object), new THREE.Box3());
    expect(box.min.toArray()).toEqual([-2, -3, -4]);
    expect(box.max.toArray()).toEqual([2, 3, 4]);
  });

  it('returns the target it wrote', () => {
    const target = new THREE.Box3();
    expect(worldBoundsOf(instanceWith(UNIT_BOX), target)).toBe(target);
  });
});
