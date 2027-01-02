import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BillboardMode } from '../../godot/rendering/materials/billboardMode.js';
import { placeSkinnedMesh } from '../../resources/formats/glb/testing/placeSkinnedMesh.js';
import { collectGarbage } from '../../utils/collectGarbage.testkit.js';
import { applyBillboard } from '../hooks/nodeBillboard.js';
import { SpaceAnchoredObject } from '../SpaceAnchoredObject.js';
import { WorldTransforms } from './worldTransforms.js';

function position(object: THREE.Object3D) {
  return new THREE.Vector3().setFromMatrixPosition(object.matrixWorld).toArray();
}

describe('WorldTransforms', () => {
  it('distinguishes a new pose and a removal from a forced update of the same matrix', () => {
    const object = new THREE.Object3D();
    const transforms = new WorldTransforms(new THREE.Scene().add(object));
    transforms.update();
    const original = transforms.revision;
    object.matrixWorldNeedsUpdate = true;
    expect(transforms.update()).toBe(1);
    expect(transforms.revision).toBe(original);
    object.position.x++;
    object.updateMatrix();
    transforms.update();
    const moved = transforms.revision;
    expect(moved).toBeGreaterThan(original);
    expect(transforms.update()).toBe(0);
    expect(transforms.revision).toBe(moved);
    object.removeFromParent();
    transforms.update();
    expect(transforms.revision).toBeGreaterThan(moved);
  });

  it('lets go of a removed camera branch while its detached light stays alive', async () => {
    const scene = new THREE.Scene();
    const transforms = new WorldTransforms(scene);
    const light = new THREE.PointLight();
    function detach() {
      const group = new THREE.Group().add(light);
      const camera = new THREE.PerspectiveCamera().add(group);
      scene.add(camera);
      transforms.update();
      scene.remove(camera);
      light.removeFromParent();
      transforms.update();
      return [new WeakRef(camera), new WeakRef(group)];
    }

    const removed = detach();
    await collectGarbage(removed);
    expect(removed.every((ref) => !ref.deref())).toBe(true);

    scene.position.x = 3;
    scene.add(light);
    transforms.update();
    expect(position(light)).toEqual([3, 0, 0]);
    expect(transforms.update()).toBe(0);
  });

  it('follows a later sibling space and preserves draw order when its parent moves', () => {
    const space = new THREE.Group();
    const root = new THREE.Group().add(space);
    const leaf = new THREE.Mesh();
    const anchor = new SpaceAnchoredObject(space).add(leaf);
    const sibling = new THREE.Mesh();
    const scene = new THREE.Scene().add(anchor, sibling, root);
    const transforms = new WorldTransforms(scene);
    space.position.x = 3;
    leaf.position.z = 1;
    transforms.update();
    expect(position(leaf)).toEqual([3, 0, 1]);
    expect(transforms.drawables).toEqual([leaf, sibling]);
    root.position.y = 7;
    transforms.update();
    expect(position(leaf)).toEqual([3, 7, 1]);
    expect(transforms.update()).toBe(0);
    scene.add(anchor);
    root.position.x = 1;
    transforms.update();
    expect(position(leaf)).toEqual([4, 7, 1]);
    expect(transforms.drawables).toEqual([sibling, leaf]);
    expect(transforms.update()).toBe(0);
  });

  it('follows a chain of spaces across a camera branch and settles after a move', () => {
    const space = new THREE.Group();
    const camera = new THREE.PerspectiveCamera().add(space);
    const middle = new SpaceAnchoredObject(space);
    const leaf = new THREE.Mesh();
    const anchor = new SpaceAnchoredObject(middle).add(leaf);
    const scene = new THREE.Scene().add(anchor, middle, camera);
    const transforms = new WorldTransforms(scene);
    camera.position.z = 10;
    space.position.y = 4;
    middle.position.x = 1;
    expect(transforms.update()).toBe(6);
    expect(position(leaf)).toEqual([1, 4, 10]);
    expect(transforms.update()).toBe(0);
    camera.position.z = 5;
    expect(transforms.update()).toBe(5);
    expect(position(leaf)).toEqual([1, 4, 5]);
    expect(position(camera)).toEqual([0, 0, 5]);
    expect(transforms.update()).toBe(0);
  });

  it('propagates a later space into a camera branch without moving its other children', () => {
    const space = new THREE.Group();
    const leaf = new THREE.Mesh();
    const sibling = new THREE.Mesh();
    const anchor = new SpaceAnchoredObject(space).add(leaf);
    const camera = new THREE.PerspectiveCamera().add(anchor, sibling);
    const scene = new THREE.Scene().add(camera, space);
    const transforms = new WorldTransforms(scene);
    camera.position.x = 7;
    space.position.x = 3;
    expect(transforms.update()).toBe(6);
    expect(position(leaf)).toEqual([3, 0, 0]);
    expect(position(sibling)).toEqual([7, 0, 0]);
    space.position.x = 4;
    transforms.update();
    expect(position(leaf)).toEqual([4, 0, 0]);
    expect(position(sibling)).toEqual([7, 0, 0]);
    expect(transforms.update()).toBe(0);
  });

  it('reads a later space under the same camera when the camera moves', () => {
    const space = new THREE.Group();
    const anchor = new SpaceAnchoredObject(space);
    const camera = new THREE.PerspectiveCamera().add(anchor, space);
    const scene = new THREE.Scene().add(camera);
    const transforms = new WorldTransforms(scene);
    space.position.x = 3;
    transforms.update();
    expect(position(anchor)).toEqual([3, 0, 0]);
    camera.position.y = 5;
    transforms.update();
    expect(position(anchor)).toEqual([3, 5, 0]);
    expect(transforms.update()).toBe(0);
  });

  it('updates the moved branch and respects top_level under a moving world root', () => {
    const world = new THREE.Group();
    const parent = new THREE.Group();
    const child = new THREE.Mesh();
    const anchor = new SpaceAnchoredObject(world);
    const leaf = new THREE.Mesh();
    const scene = new THREE.Scene().add(world);
    world.add(parent, new THREE.Mesh());
    parent.add(child, anchor);
    anchor.add(leaf);
    const transforms = new WorldTransforms(scene);
    expect(transforms.update()).toBe(7);
    expect(transforms.update()).toBe(0);

    parent.position.x = 4;
    parent.scale.x = 2;
    child.position.x = 3;
    // A pick can consume three's dirty flag before the next render.
    parent.getWorldPosition(new THREE.Vector3());
    expect(transforms.update()).toBe(2);
    expect(position(child)).toEqual([10, 0, 0]);
    expect(position(leaf)).toEqual([0, 0, 0]);
    world.position.y = 5;
    expect(transforms.update()).toBe(6);
    expect(position(child)).toEqual([10, 5, 0]);
    expect(position(leaf)).toEqual([0, 5, 0]);
    expect(transforms.update()).toBe(0);
  });

  it('handles additions, a removed branch returning, and reparenting on a live scene', () => {
    const a = new THREE.Group();
    const b = new THREE.Group();
    b.position.x = 8;
    const scene = new THREE.Scene().add(a, b);
    const transforms = new WorldTransforms(scene);
    transforms.update();
    const child = new THREE.Mesh();
    const branch = new THREE.Group().add(child);
    a.add(branch);
    expect(transforms.drawables).toBeNull();
    expect(transforms.update()).toBe(2);
    expect(transforms.drawables).toEqual([child]);
    b.add(branch);
    expect(transforms.update()).toBe(2);
    expect(position(child)).toEqual([8, 0, 0]);
    b.remove(branch);
    b.position.x = 12;
    expect(transforms.update()).toBe(1);
    expect(transforms.drawables).toEqual([]);
    b.add(branch);
    expect(transforms.update()).toBe(2);
    expect(position(child)).toEqual([12, 0, 0]);
    expect(transforms.update()).toBe(0);
  });

  it('sees direct matrix writes, external world poses, pivots and quaternion edits', () => {
    const node = new THREE.Object3D();
    const child = new THREE.Object3D();
    const scene = new THREE.Scene().add(node.add(child));
    const transforms = new WorldTransforms(scene);
    transforms.update();
    node.matrixAutoUpdate = false;
    node.matrix.makeTranslation(3, 4, 5);
    transforms.update();
    expect(position(child)).toEqual([3, 4, 5]);
    node.matrix.elements[12] = 2;
    expect(transforms.update()).toBe(2);
    expect(position(child)).toEqual([2, 4, 5]);
    node.matrixWorldAutoUpdate = false;
    transforms.update();
    node.matrixWorld.makeTranslation(6, 2, 1);
    transforms.update();
    expect(position(child)).toEqual([6, 2, 1]);
    node.matrixWorldAutoUpdate = node.matrixAutoUpdate = true;
    node.pivot = new THREE.Vector3(1, 0, 0);
    node.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    transforms.update();
    expect(position(child)[0]).toBeCloseTo(2);
    node.pivot.x = 2;
    transforms.update();
    expect(position(child)[0]).toBeCloseTo(4);
    node.rotation.set(0, 0, 0);
    transforms.update();
    expect(position(child)[0]).toBeCloseTo(0);
    expect(transforms.update()).toBe(0);
  });

  it('updates a skinned mesh when its skeleton frame comes later in tree order', () => {
    const bone = new THREE.Bone();
    const frame = new THREE.Group().add(bone);
    const mesh = new THREE.SkinnedMesh();
    mesh.bind(new THREE.Skeleton([bone]), new THREE.Matrix4());
    const scene = new THREE.Scene().add(mesh, frame);
    placeSkinnedMesh(mesh);
    mesh.position.x = 2;
    const transforms = new WorldTransforms(scene);
    transforms.update();
    frame.rotation.z = Math.PI / 2;
    transforms.update();
    expect(position(mesh)[1]).toBeCloseTo(2);
    expect(transforms.update()).toBe(0);
  });

  it('updates a camera-facing gizmo and its child only when its world pose changes', () => {
    const camera = new THREE.PerspectiveCamera();
    const circle = new THREE.Group();
    const line = new THREE.LineSegments();
    line.position.x = 1;
    circle.add(line);
    const transforms = new WorldTransforms(new THREE.Scene().add(circle));
    const frame = (mode: number = BillboardMode.BILLBOARD_ENABLED) => {
      applyBillboard(circle, camera, mode);
      return transforms.update();
    };
    frame();
    expect(frame()).toBe(0);
    camera.rotation.y = Math.PI / 2;
    expect(frame()).toBe(2);
    expect(position(line)[2]).toBeCloseTo(-1);
    expect(frame()).toBe(0);
    circle.matrixWorldNeedsUpdate = true;
    expect(frame()).toBe(2);
    expect(frame()).toBe(0);
    expect(frame(BillboardMode.BILLBOARD_DISABLED)).toBe(2);
    expect(position(line)).toEqual([1, 0, 0]);
  });

  it('preserves camera inverse and child updates on a camera branch', () => {
    const camera = new THREE.PerspectiveCamera();
    const child = new THREE.Group();
    const transforms = new WorldTransforms(new THREE.Scene().add(camera.add(child)));
    transforms.update();
    camera.position.y = 3;
    transforms.update();
    expect(camera.matrixWorldInverse.elements[13]).toBe(-3);
    child.position.y = 4;
    transforms.update();
    expect(position(child)).toEqual([0, 7, 0]);
    expect(transforms.update()).toBe(0);
  });
});
