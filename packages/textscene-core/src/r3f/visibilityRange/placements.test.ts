import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { livePlacement, measuredPlacement, partsPlacement } from './placements';

const geometryAt = (x: number) =>
  new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, 0, 0), new THREE.Vector3(x + 1, 1, 1)]);

const nodeRef = { current: new THREE.Group() };

describe('partsPlacement', () => {
  it('measures every part as one box', () => {
    const box = new THREE.Box3();

    const measured = partsPlacement(nodeRef, [geometryAt(0), geometryAt(5)]).ownAabb(box);

    expect(measured).toBe(true);
    expect(box.min.x).toBe(0);
    expect(box.max.x).toBe(6);
  });

  it('gives a flat part a thickness, as a mesh surface has (edge case)', () => {
    const box = new THREE.Box3();

    partsPlacement(nodeRef, [new THREE.PlaneGeometry(2, 2)]).ownAabb(box);

    expect(box).toEqual(new THREE.Box3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(1, 1, 0.00001)));
  });

  it.each([
    ['before a part has vertices', new THREE.BufferGeometry()],
    ['of a part with zero vertices', new THREE.BufferGeometry().setFromPoints([])],
  ])('measures no box %s (edge case)', (_, geometry) => {
    expect(partsPlacement(nodeRef, [geometry]).ownAabb(new THREE.Box3())).toBe(false);
  });
});

describe('livePlacement', () => {
  it('gives a flat mesh a thickness, as a mesh surface has (edge case)', () => {
    const box = new THREE.Box3();

    const mesh = { geometry: new THREE.PlaneGeometry(2, 2) };
    expect(livePlacement(nodeRef, { current: mesh }).ownAabb(box)).toBe(true);

    expect(box.max.z).toBe(0.00001);
  });

  it('measures no box before its mesh mounts (edge case)', () => {
    expect(livePlacement(nodeRef, { current: null }).ownAabb(new THREE.Box3())).toBe(false);
  });
});

describe('measuredPlacement', () => {
  it('gives the box its drawer measured', () => {
    const measured = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(2, 1, 3));
    const box = new THREE.Box3();

    expect(measuredPlacement(nodeRef, measured).ownAabb(box)).toBe(true);
    expect(box.equals(measured)).toBe(true);
  });

  it('measures no box while the drawer has measured none (edge case)', () => {
    expect(measuredPlacement(nodeRef, new THREE.Box3()).ownAabb(new THREE.Box3())).toBe(false);
  });

  it("takes the node's live pose", () => {
    const node = new THREE.Group();
    node.position.set(4, 0, 0);
    node.updateMatrixWorld();
    const pose = new THREE.Matrix4();

    measuredPlacement({ current: node }, new THREE.Box3()).nodeMatrixWorld(pose);

    expect(pose.elements[12]).toBe(4);
  });
});
