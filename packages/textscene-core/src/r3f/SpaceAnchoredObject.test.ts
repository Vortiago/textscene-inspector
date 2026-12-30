import { it, expect } from 'vitest';
import * as THREE from 'three';
import { visibleInTree } from './visibleInTree';
import { NodeOverlayObject, SpaceAnchoredObject } from './SpaceAnchoredObject';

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

it('moves an overlay in the frame that moves its node, which three updates later', () => {
  const scene = new THREE.Scene();
  const worldRoot = new THREE.Object3D();
  const parent = new THREE.Object3D();
  const node = new THREE.Object3D();
  const overlay = new NodeOverlayObject(node);
  worldRoot.add(overlay);
  parent.add(node);
  scene.add(worldRoot, parent);
  scene.updateMatrixWorld();
  parent.position.x = 5;
  scene.updateMatrixWorld();
  expect(overlay.matrixWorld.elements[12]).toBe(5);
});

it('reads the space of an overlay without a frame, for a ray cast', () => {
  const node = new THREE.Object3D();
  const overlay = new NodeOverlayObject(node);
  node.position.x = 5;
  overlay.updateWorldMatrix(true, false);
  expect(overlay.matrixWorld.elements[12]).toBe(5);
});

it('keeps an overlay visible below a hidden node', () => {
  const node = new THREE.Object3D();
  node.visible = false;
  const worldRoot = new THREE.Object3D();
  const overlay = new NodeOverlayObject(node);
  worldRoot.add(overlay);
  expect(visibleInTree(overlay)).toBe(true);
});
