import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { occluderMesh } from '../../godot/scene/occluder';
import type { JobRunner } from '../../resources/textures/proceduralBuilds';
import { registerOccluder, SceneOccluders, sceneOccluders } from './sceneOccluders';
import { createWorkCount } from '../../resources/workCount';
import { registerSettlingOccluder, settleBuilds, settlingJobs } from './sceneOccluders.testkit';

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
    registerSettlingOccluder(scene, QUAD, new THREE.Group());
    expect(sceneOccluders(scene)).toBeInstanceOf(SceneOccluders);
  });

  it('stops a ray at a registered occluder, placed by its node', async () => {
    const scene = new THREE.Scene();
    registerSettlingOccluder(scene, QUAD, quadAt(scene, -5));
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    await settleBuilds();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBeCloseTo(5, 5);
  });

  it('follows the node when it moves', async () => {
    const scene = new THREE.Scene();
    const group = quadAt(scene, -5);
    registerSettlingOccluder(scene, QUAD, group);
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    await settleBuilds();
    group.position.z = -8;
    scene.updateMatrixWorld();
    occluders.update();
    await settleBuilds();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBeCloseTo(8, 5);
  });

  it('lets a ray pass an occluder hidden in the tree (renderer_scene_cull.cpp:1078)', async () => {
    const scene = new THREE.Scene();
    const group = quadAt(scene, -5);
    registerSettlingOccluder(scene, QUAD, group);
    group.visible = false;
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    await settleBuilds();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBe(100);
  });

  it('gives the nearest of several occluders', async () => {
    const scene = new THREE.Scene();
    registerSettlingOccluder(scene, QUAD, quadAt(scene, -9));
    registerSettlingOccluder(scene, QUAD, quadAt(scene, -3));
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    await settleBuilds();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBeCloseTo(3, 5);
  });

  it('forgets an occluder that leaves', () => {
    const scene = new THREE.Scene();
    const leave = registerSettlingOccluder(scene, QUAD, quadAt(scene, -5));
    leave();
    expect(sceneOccluders(scene)).toBeNull();
  });

  it('lets every ray pass until the BVH arrives, as Godot casts against its last committed scene', () => {
    const scene = new THREE.Scene();
    registerSettlingOccluder(scene, QUAD, quadAt(scene, -5));
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBe(100);
  });

  it('starts the build as it registers, before the first frame', async () => {
    const scene = new THREE.Scene();
    registerSettlingOccluder(scene, QUAD, quadAt(scene, -5));
    await settleBuilds();
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBeCloseTo(5, 5);
  });

  it("counts its build as the view's work until the BVH lands", async () => {
    const scene = new THREE.Scene();
    const work = createWorkCount();
    registerOccluder(scene, {
      mesh: QUAD,
      object: quadAt(scene, -5),
      jobs: settlingJobs,
      onBuilt: () => {},
      work,
      isCulledByRoot: true,
    });
    expect(work.pending()).toBe(1);
    await settleBuilds();
    expect(work.pending()).toBe(0);
  });

  it('waits for a view that culls before it builds, when the root viewport does not cull', () => {
    const scene = new THREE.Scene();
    const work = createWorkCount();
    const object = quadAt(scene, -5);
    registerOccluder(scene, {
      mesh: QUAD,
      object,
      jobs: settlingJobs,
      onBuilt: () => {},
      work,
      isCulledByRoot: false,
    });
    expect(work.pending()).toBe(0);
    sceneOccluders(scene)!.update();
    expect(work.pending()).toBe(1);
  });

  it("ends the view's work when it leaves before the BVH lands", () => {
    const scene = new THREE.Scene();
    const work = createWorkCount();
    const leave = registerOccluder(scene, {
      mesh: QUAD,
      object: quadAt(scene, -5),
      jobs: settlingJobs,
      onBuilt: () => {},
      work,
      isCulledByRoot: true,
    });
    leave();
    expect(work.pending()).toBe(0);
  });

  it('asks for a frame when the BVH arrives', async () => {
    const scene = new THREE.Scene();
    let frames = 0;
    registerSettlingOccluder(scene, QUAD, quadAt(scene, -5), () => (frames += 1));
    sceneOccluders(scene)!.update();
    await settleBuilds();
    expect(frames).toBe(1);
  });

  it('casts against the old pose while the build for a new one runs', async () => {
    const scene = new THREE.Scene();
    const group = quadAt(scene, -5);
    registerSettlingOccluder(scene, QUAD, group);
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    await settleBuilds();
    group.position.z = -8;
    scene.updateMatrixWorld();
    occluders.update();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBeCloseTo(5, 5);
  });

  it('lands its first BVH while its node moves every frame (raycast_occlusion_cull.cpp:410-416)', async () => {
    const scene = new THREE.Scene();
    const group = quadAt(scene, -5);
    registerSettlingOccluder(scene, QUAD, group);
    const occluders = sceneOccluders(scene)!;
    group.position.z = -6;
    scene.updateMatrixWorld();
    occluders.update();
    await settleBuilds();
    expect(occluders.closestHit(ORIGIN, FORWARD, 0, 100)).toBeCloseTo(5, 5);
  });

  it('builds once for a pose that does not change', async () => {
    const scene = new THREE.Scene();
    let frames = 0;
    registerSettlingOccluder(scene, QUAD, quadAt(scene, -5), () => (frames += 1));
    const occluders = sceneOccluders(scene)!;
    occluders.update();
    occluders.update();
    await settleBuilds();
    occluders.update();
    await settleBuilds();
    expect(frames).toBe(1);
  });

  it('drops the build of an occluder that leaves before it lands', async () => {
    const scene = new THREE.Scene();
    let frames = 0;
    const leave = registerSettlingOccluder(scene, QUAD, quadAt(scene, -5), () => (frames += 1));
    sceneOccluders(scene)!.update();
    leave();
    await settleBuilds();
    expect(frames).toBe(0);
  });

  it('aborts the running build and forgets the scene when its last occluder leaves', () => {
    const scene = new THREE.Scene();
    const signals: AbortSignal[] = [];
    const jobs = {
      run: (_name: string, _input: unknown, signal: AbortSignal) => {
        signals.push(signal);
        return new Promise(() => {});
      },
    } as unknown as JobRunner;
    const leave = registerOccluder(scene, {
      mesh: QUAD,
      object: quadAt(scene, -5),
      jobs,
      onBuilt: () => {},
      work: null,
      isCulledByRoot: true,
    });
    sceneOccluders(scene)!.update();
    leave();
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
    expect(sceneOccluders(scene)).toBeNull();
  });
});

describe('SceneOccluders', () => {
  it('lets a ray reach as far as it asked while it holds no occluder', () => {
    expect(new SceneOccluders().closestHit(ORIGIN, FORWARD, 0, 100)).toBe(100);
  });

  it('updates without an occluder to build', () => {
    const occluders = new SceneOccluders();

    occluders.update();

    expect(occluders.placed).toHaveLength(0);
  });

  it('holds one placed occluder for each one registered, and none once they leave', () => {
    const scene = new THREE.Scene();
    const leaveFirst = registerSettlingOccluder(scene, QUAD, quadAt(scene, -3));
    registerSettlingOccluder(scene, QUAD, quadAt(scene, -9));
    const occluders: SceneOccluders = sceneOccluders(scene)!;
    const heldBefore = occluders.placed.length;

    leaveFirst();

    expect([heldBefore, occluders.placed.length]).toEqual([2, 1]);
  });
});
