import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mutableTransform2D } from '../../godot/math/transform2d';
import { transformInViewportInto } from '../../shaders/canvas/canvasBindings';
import { onScreenInto, targetViewOf } from './targetView';

const camera = new THREE.OrthographicCamera(-32, 32, 16, -16);

describe('onScreenInto', () => {
  const size = { width: 64, height: 32 };
  const object = new THREE.Object3D();
  object.position.set(4, -2, 0);
  object.updateMatrixWorld();

  it("ends an object's frame in Godot's viewport inside the target", () => {
    const viewport = { x: 8, y: 4, width: 32, height: 16, scale: 2 };
    const inTarget = onScreenInto(mutableTransform2D(), { camera, size, viewport: undefined }, object);
    const expected = transformInViewportInto(mutableTransform2D(), inTarget, viewport);
    expect(onScreenInto(mutableTransform2D(), { camera, size, viewport }, object)).toEqual(expected);
  });

  it("places an object at the camera's centre at the target's centre, with no viewport", () => {
    const centred = new THREE.Object3D();
    const onScreen = onScreenInto(mutableTransform2D(), { camera, size, viewport: undefined }, centred);
    expect([onScreen.tx, onScreen.ty]).toEqual([32, 16]);
  });
});

describe('targetViewOf', () => {
  it("gives a plain camera's view the whole target, with no viewport", () => {
    const size = { width: 64, height: 32 };
    expect(targetViewOf(camera, size)).toEqual({ camera, size, viewport: undefined });
  });
});
