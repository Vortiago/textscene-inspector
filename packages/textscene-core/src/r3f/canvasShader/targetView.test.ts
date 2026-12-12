import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mutableTransform2D } from '../../godot/math/transform2d';
import { clipRectInto, onScreenInto } from './targetView';

const camera = new THREE.OrthographicCamera(-32, 32, 16, -16);

describe('onScreenInto', () => {
  it("places an object at the camera's centre at the target's centre", () => {
    const onScreen = onScreenInto(
      mutableTransform2D(),
      { camera, size: { width: 64, height: 32 } },
      new THREE.Object3D()
    );
    expect([onScreen.tx, onScreen.ty]).toEqual([32, 16]);
  });

  it('places the canvas without an object at the same point (edge case)', () => {
    const onScreen = onScreenInto(mutableTransform2D(), { camera, size: { width: 64, height: 32 } }, null);
    expect([onScreen.tx, onScreen.ty]).toEqual([32, 16]);
  });
});

describe('clipRectInto', () => {
  it("is the whole target, as the editor's viewport is the panel it fills", () => {
    const size = { width: 800, height: 600 };
    expect(clipRectInto({ x: 1, y: 1, w: 1, h: 1 }, { camera, size })).toEqual({
      x: 0,
      y: 0,
      w: 800,
      h: 600,
    });
  });
});
