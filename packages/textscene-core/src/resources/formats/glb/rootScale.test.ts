import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { markFrameGroup } from './godotNodes';
import { applyRootScale, bakedChildren, scaleValues } from './rootScale';

/** A GLB-shaped root: a scene root with one transformed child holding a mesh. */
function loadedGlb(): THREE.Object3D {
  const root = new THREE.Object3D();
  root.name = 'Sketchfab_Scene';
  const child = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
  child.name = 'tree';
  child.position.set(0, 10, 0);
  child.scale.set(100, 100, 100);
  root.add(child);
  return root;
}

/** World-space size of everything under `root`, which is what the viewer sees. */
function worldHeight(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).y;
}

describe('applyRootScale', () => {
  it('shrinks the loaded asset by the sidecar scale', () => {
    const root = loadedGlb();
    const before = worldHeight(root);
    applyRootScale(root, { scale: 0.01, bake: true });
    expect(worldHeight(root)).toBeCloseTo(before * 0.01, 6);
  });

  it('leaves the ROOT at scale 1 when baking, so later children are untouched', () => {
    // Godot's apply_root_scale = true scales the meshes and leaves the root node alone.
    // A .tscn can parent a CollisionShape3D to the instanced root, authored against the
    // final size, and scaling the root would shrink it too.
    const root = loadedGlb();
    applyRootScale(root, { scale: 0.01, bake: true });
    expect(root.scale.toArray()).toEqual([1, 1, 1]);

    const laterChild = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    laterChild.name = 'CollisionShape3D';
    root.add(laterChild);
    root.updateMatrixWorld(true);
    expect(laterChild.getWorldScale(new THREE.Vector3()).toArray()).toEqual([1, 1, 1]);
  });

  it('scales the root node instead when apply_root_scale is false', () => {
    const root = loadedGlb();
    applyRootScale(root, { scale: 0.5, bake: false });
    expect(root.scale.toArray()).toEqual([0.5, 0.5, 0.5]);
    // The asset's own children keep their authored transforms in that mode.
    expect(root.children[0]!.scale.toArray()).toEqual([100, 100, 100]);
  });

  it('scales child OFFSETS as well as sizes when baking', () => {
    // A child 10 units up must end up 0.1 units up, not 10, or the parts of a
    // multi-node asset shrink in place and fly apart.
    const root = loadedGlb();
    applyRootScale(root, { scale: 0.01, bake: true });
    expect(root.children[0]!.position.y).toBeCloseTo(0.1, 9);
  });

  it('preserves child rotation', () => {
    const root = loadedGlb();
    root.children[0]!.rotation.set(0, Math.PI / 4, 0);
    applyRootScale(root, { scale: 0.01, bake: true });
    expect(root.children[0]!.rotation.y).toBeCloseTo(Math.PI / 4, 9);
  });

  it('bakes across every direct child, not just the first', () => {
    const root = new THREE.Object3D();
    for (let i = 0; i < 3; i++) {
      const child = new THREE.Object3D();
      child.position.set(i, i, i);
      root.add(child);
    }
    applyRootScale(root, { scale: 0.5, bake: true });
    expect(root.children.map((c) => c.position.x)).toEqual([0, 0.5, 1]);
  });

  it('is a no-op for a null sidecar result', () => {
    const root = loadedGlb();
    applyRootScale(root, null);
    expect(root.scale.toArray()).toEqual([1, 1, 1]);
    expect(root.children[0]!.scale.toArray()).toEqual([100, 100, 100]);
  });

  it('does not throw on a childless root', () => {
    const root = new THREE.Object3D();
    expect(() => applyRootScale(root, { scale: 0.01, bake: true })).not.toThrow();
  });

  it('bakes into what a frame group holds, so a transform written to the group keeps the bake', () => {
    const root = new THREE.Object3D();
    const group = new THREE.Group();
    const bone = new THREE.Bone();
    bone.position.set(0, 10, 0);
    group.add(bone);
    root.add(group);
    markFrameGroup(group, 'Armature/Skeleton3D');

    applyRootScale(root, { scale: 0.01, bake: true });

    expect([group.scale.toArray(), bone.position.y]).toEqual([[1, 1, 1], 0.1]);
  });

  it('bakes the keys of a clip on a direct child, and leaves those below it in its space', () => {
    const root = loadedGlb();
    const leaf = new THREE.Object3D();
    leaf.name = 'leaf';
    root.children[0]!.add(leaf);
    const turn = new THREE.QuaternionKeyframeTrack('tree.quaternion', [0], [0, 0, 0, 1]);
    root.animations = [
      new THREE.AnimationClip('move', 1, [
        new THREE.VectorKeyframeTrack('tree.position', [0], [1, 2, 3]),
        new THREE.VectorKeyframeTrack('tree.scale', [0], [1, 1, 1]),
        new THREE.VectorKeyframeTrack('leaf.position', [0], [4, 5, 6]),
        turn,
      ]),
    ];
    applyRootScale(root, { scale: 2, bake: true });
    expect(root.animations[0]!.tracks.map((track) => Array.from(track.values))).toEqual([
      [2, 4, 6],
      [2, 2, 2],
      [4, 5, 6],
      [0, 0, 0, 1],
    ]);
  });

  it('bakes the position of a root that is a glTF node, and its position keys', () => {
    const root = loadedGlb();
    root.position.set(1, 0, 0);
    root.animations = [
      new THREE.AnimationClip('move', 1, [
        new THREE.VectorKeyframeTrack('Sketchfab_Scene.position', [0], [3, 0, 0]),
        new THREE.VectorKeyframeTrack('Sketchfab_Scene.scale', [0], [1, 1, 1]),
      ]),
    ];
    applyRootScale(root, { scale: 2, bake: true });
    expect(root.position.toArray()).toEqual([2, 0, 0]);
    expect(root.animations[0]!.tracks.map((track) => Array.from(track.values))).toEqual([
      [6, 0, 0],
      [1, 1, 1],
    ]);
  });

  it('bakes the keys once where two clips read one accessor', () => {
    const root = loadedGlb();
    const accessor = new Float32Array([1, 2, 3]);
    root.animations = ['a', 'b'].map(
      (name) =>
        new THREE.AnimationClip(name, 1, [new THREE.VectorKeyframeTrack('tree.position', [0], accessor)])
    );
    applyRootScale(root, { scale: 2, bake: true });
    for (const { tracks } of root.animations) expect(Array.from(tracks[0]!.values)).toEqual([2, 4, 6]);
  });

  it('leaves the clips alone when the root carries the scale', () => {
    const root = loadedGlb();
    root.animations = [
      new THREE.AnimationClip('move', 1, [new THREE.VectorKeyframeTrack('tree.position', [0], [1, 2, 3])]),
    ];
    applyRootScale(root, { scale: 2, bake: false });
    expect(Array.from(root.animations[0]!.tracks[0]!.values)).toEqual([1, 2, 3]);
  });
});

describe('bakedChildren', () => {
  it('lists the direct children of a root', () => {
    const root = loadedGlb();
    expect(bakedChildren(root)).toEqual(root.children);
  });

  it('lists what a frame group holds in place of the group', () => {
    const root = new THREE.Object3D();
    const group = new THREE.Group();
    const joint = new THREE.Bone();
    markFrameGroup(group, 'Skeleton3D');
    group.add(joint);
    root.add(group);
    expect(bakedChildren(root)[0]).toBe(joint);
    expect(bakedChildren(root)).toHaveLength(1);
  });

  it('is empty for a childless root', () => {
    expect(bakedChildren(new THREE.Object3D())).toEqual([]);
  });
});

describe('scaleValues', () => {
  const trackOver = (values: Float32Array) => new THREE.VectorKeyframeTrack('A.position', [0], values);

  it('scales each value of a track', () => {
    const track = trackOver(new Float32Array([1, 2, 3]));
    scaleValues(track, 2);
    expect([...track.values]).toEqual([2, 4, 6]);
  });

  it('leaves a second track over the same values alone', () => {
    const [scaled, other] = [trackOver(new Float32Array([1, 2, 3])), trackOver(new Float32Array(3))];
    other.values = scaled.values;
    scaleValues(scaled, 2);
    expect([...other.values]).toEqual([1, 2, 3]);
  });

  it('keeps the values under a factor of 1', () => {
    const track = trackOver(new Float32Array([1, 2, 3]));
    scaleValues(track, 1);
    expect([...track.values]).toEqual([1, 2, 3]);
  });
});
