import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { occluderMesh } from '../../godot/scene/occluder';
import { registerOccluder, SceneOccluders, sceneOccluders } from './sceneOccluders';

/** A 4x4 quad occluder on a group placed at `z`, facing the camera at the origin. */
function quadAt(scene: THREE.Scene, z: number): THREE.Group {
  const group = new THREE.Group();
  group.position.z = z;
  scene.add(group);
  scene.updateMatrixWorld();
  return group;
}

const QUAD = occluderMesh({ kind: 'quad', size: { x: 4, y: 4 } });
const ORIGIN = [0, 0, 0];
const FORWARD = [0, 0, -1];

describe('the occluders of a scene', () => {
  it('has none until an occluder registers', () => {
    expect(sceneOccluders(new THREE.Scene())).toBeNull();
  });

  it('has its occluders once one registers', () => {
    const scene = new THREE.Scene();
    registerOccluder(scene, {
      mesh: occluderMesh({ kind: 'quad', size: { x: 2, y: 2 } }),
      object: new THREE.Group(),
    });
    expect(sceneOccluders(scene)).toBeInstanceOf(SceneOccluders);
  });

  it('stops a ray at a registered occluder, placed by its node', () => {
    const scene = new THREE.Scene();
    registerOccluder(scene, { mesh: QUAD, object: quadAt(scene, -5) });
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBeCloseTo(5, 5);
  });

  it('follows the node when it moves', () => {
    const scene = new THREE.Scene();
    const group = quadAt(scene, -5);
    registerOccluder(scene, { mesh: QUAD, object: group });
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    group.position.z = -8;
    scene.updateMatrixWorld();
    occluders.update();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBeCloseTo(8, 5);
  });

  it('lets a ray pass an occluder hidden in the tree (renderer_scene_cull.cpp:1078)', () => {
    const scene = new THREE.Scene();
    const group = quadAt(scene, -5);
    registerOccluder(scene, { mesh: QUAD, object: group });
    group.visible = false;
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBe(100);
  });

  it('gives the nearest of several occluders', () => {
    const scene = new THREE.Scene();
    registerOccluder(scene, { mesh: QUAD, object: quadAt(scene, -9) });
    registerOccluder(scene, { mesh: QUAD, object: quadAt(scene, -3) });
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBeCloseTo(3, 5);
  });

  it('forgets an occluder that leaves', () => {
    const scene = new THREE.Scene();
    const leave = registerOccluder(scene, { mesh: QUAD, object: quadAt(scene, -5) });
    leave();
    expect(sceneOccluders(scene)).toBeNull();
  });
});
