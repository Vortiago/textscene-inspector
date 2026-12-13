import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  OVER_EVERY_LAYER,
  canvasKeyOf,
  drawCanvasKeys,
  drawKeyedObjects,
  type KeyedObjects,
} from './canvasKeyWindow';

function keyedOf(scene: THREE.Object3D): KeyedObjects {
  const objects: THREE.Object3D[] = [];
  const keys: number[] = [];
  const ends: number[] = [];
  const minKeys: number[] = [];
  const maxKeys: number[] = [];
  const visit = (object: THREE.Object3D, inherited: number) => {
    const key = canvasKeyOf(object, inherited);
    const index = objects.length;
    objects.push(object);
    keys.push(key);
    ends.push(index + 1);
    minKeys.push(key);
    maxKeys.push(key);
    for (const child of object.children) visit(child, key);
    ends[index] = objects.length;
    for (let i = index + 1; i < ends[index]!; i = ends[i]!) {
      minKeys[index] = Math.min(minKeys[index]!, minKeys[i]!);
      maxKeys[index] = Math.max(maxKeys[index]!, maxKeys[i]!);
    }
  };
  visit(scene, 0);
  return { objects, keys, ends, minKeys, maxKeys };
}

describe('canvasKeyOf', () => {
  it("keys a group with no sequence of its own, a CanvasLayer's, as its parent", () => {
    const layer = new THREE.Group();
    layer.renderOrder = Number.NaN;

    expect(canvasKeyOf(layer, 7)).toBe(7);
  });
});

describe('drawKeyedObjects', () => {
  it('restores nested spans separately, including when the inner draw throws', () => {
    const root = new THREE.Scene();
    const first = new THREE.Group();
    first.renderOrder = 1;
    const later = new THREE.Group();
    later.renderOrder = 2;
    const last = new THREE.Group();
    last.renderOrder = 3;
    const layer = new THREE.Group();
    layer.renderOrder = 1;
    layer.layers.set(3);
    const hidden = new THREE.Group();
    hidden.renderOrder = 4;
    hidden.visible = false;
    root.add(first, later, last, layer, hidden);
    const keyed = keyedOf(root);
    const outer = { from: 1, to: 3, admits: (key: number) => key === 1 };
    const inner = { from: 2, to: 4, admits: () => true };
    const state = () => [first.visible, later.layers.mask, last.visible, layer.layers.mask, hidden.visible];
    const during = () => {
      expect(state()).toEqual([false, 0, false, 8, false]);
      throw new Error('failed draw');
    };
    drawKeyedObjects(keyed, outer, () => {
      expect(() => drawKeyedObjects(keyed, inner, during)).toThrow('failed draw');
      expect(state()).toEqual([true, 0, false, 8, false]);
      drawCanvasKeys(
        root,
        () => false,
        () => expect(first.layers.mask).toBe(0)
      );
      expect(first.layers.mask).toBe(1);
      expect(state()).toEqual([true, 0, false, 8, false]);
    });
    expect(state()).toEqual([true, 1, true, 8, false]);
  });

  it.each(['keyed', 'recursive'])('restores the %s scene when a key test fails before the draw', (mode) => {
    const root = new THREE.Scene();
    const before = new THREE.Group();
    before.renderOrder = 1;
    const after = new THREE.Group();
    after.renderOrder = 2;
    root.add(before, after);
    const admits = (key: number) => {
      if (key === 2) throw new Error('failed key test');
      return false;
    };
    function draw() {
      throw new Error('unexpected draw');
    }
    expect(() =>
      mode === 'keyed'
        ? drawKeyedObjects(keyedOf(root), { from: 0, to: 3, admits }, draw)
        : drawCanvasKeys(root, admits, draw)
    ).toThrow('failed key test');
    expect([root.layers.mask, before.layers.mask, after.layers.mask]).toEqual([1, 1, 1]);
  });

  it('draws a subtree over every layer in a span that ends at infinity', () => {
    const scene = new THREE.Group();
    const overWorld = new THREE.Group();
    overWorld.userData[OVER_EVERY_LAYER] = true;
    scene.add(overWorld);
    let isVisibleWhileDrawing = false;

    drawKeyedObjects(keyedOf(scene), { from: 5, to: Number.POSITIVE_INFINITY, admits: () => true }, () => {
      isVisibleWhileDrawing = overWorld.visible;
    });

    expect(isVisibleWhileDrawing).toBe(true);
  });
});
