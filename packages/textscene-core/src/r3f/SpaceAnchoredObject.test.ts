import { it, expect } from 'vitest';
import * as THREE from 'three';
import { visibleInTree } from './visibleInTree';
import { OverlaySeat, overlaySeatOf, SpaceAnchoredObject } from './SpaceAnchoredObject';

it('composes descendants from the current viewport root', () => {
  const space = new THREE.Object3D();
  space.position.x = 2;
  const anchor = new SpaceAnchoredObject(space);
  anchor.position.x = 3;
  const child = new THREE.Object3D();
  child.position.x = 4;
  anchor.add(child);
  anchor.updateWorldMatrix(true, true);
  expect(child.matrixWorld.elements[12]).toBe(9);
});

it('ignores a singular parent while staying in its subtree', () => {
  const parent = new THREE.Object3D();
  parent.scale.x = 0;
  const anchor = new SpaceAnchoredObject(new THREE.Object3D());
  parent.add(anchor);
  parent.updateMatrixWorld(true);
  expect(anchor.matrixWorld.elements[0]).toBe(1);
  expect(anchor.parent).toBe(parent);
});

it('keeps a detached manual matrix in world space', () => {
  const anchor = new SpaceAnchoredObject(null);
  anchor.matrixAutoUpdate = false;
  anchor.matrix.makeTranslation(3, 4, 5);
  anchor.updateMatrixWorld();
  expect(anchor.matrixWorld).toEqual(anchor.matrix);
});

it('stands an overlay where its seat stands', () => {
  const node = new THREE.Object3D();
  const seat = new OverlaySeat();
  node.add(seat);
  node.position.x = 5;
  seat.overlay.updateWorldMatrix(true, false);
  expect(seat.overlay.matrixWorld.elements[12]).toBe(5);
});

it('keeps an overlay visible below a hidden node', () => {
  const node = new THREE.Object3D();
  const seat = new OverlaySeat();
  node.add(seat);
  node.visible = false;
  expect(visibleInTree(seat.overlay)).toBe(true);
});

it('stands an overlay of a detached seat in world space', () => {
  const { overlay } = new OverlaySeat();
  overlay.position.x = 2;
  overlay.updateWorldMatrix(true, false);
  expect(overlay.matrixWorld.elements[12]).toBe(2);
});

it('finds the seat of an overlay', () => {
  const seat = new OverlaySeat();
  expect(overlaySeatOf(seat.overlay)).toBe(seat);
});

it.each([
  ['the seat itself', () => new OverlaySeat()],
  ['a node anchored to the world root', () => new SpaceAnchoredObject(new THREE.Object3D())],
])('finds no seat for %s', (_name, build) => {
  expect(overlaySeatOf(build())).toBeNull();
});
