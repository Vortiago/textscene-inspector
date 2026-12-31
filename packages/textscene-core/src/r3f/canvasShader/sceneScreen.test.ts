import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mutableTransform2D, TRANSFORM2D_IDENTITY } from '../../godot/math/transform2d';
import { World2DCamera } from '../world2D/world2DCamera';
import { applyOrthoFrame, orthoFrameForSize } from '../viewportRender/viewportFraming';
import { frameOnScreen, screenTransformInto } from './sceneScreen';

const CANVAS_SIZE = { x: 100, y: 50 };

/** A camera that shows a canvas of `CANVAS_SIZE` from its top left corner. */
function canvasCamera() {
  const camera = new World2DCamera();
  applyOrthoFrame(camera, orthoFrameForSize(CANVAS_SIZE));
  return camera;
}

function screenOf(scene: THREE.Object3D, canvas: THREE.Object3D | null = null) {
  return { ...screenTransformInto(mutableTransform2D(), scene, canvas) };
}

describe('frameOnScreen', () => {
  it('gives a scene the pixels of the target it is framed on', () => {
    const scene = new THREE.Scene();
    frameOnScreen(scene, canvasCamera(), { x: 200, y: 100 });
    expect(screenOf(scene)).toMatchObject({ a: 2, d: 2, tx: expect.closeTo(0), ty: expect.closeTo(0) });
  });

  it('replaces the frame of the scene before it', () => {
    const scene = new THREE.Scene();
    frameOnScreen(scene, canvasCamera(), { x: 200, y: 100 });
    frameOnScreen(scene, canvasCamera(), CANVAS_SIZE);
    expect(screenOf(scene)).toMatchObject({ a: 1, d: 1 });
  });

  it('leaves another scene alone', () => {
    const other = new THREE.Scene();
    frameOnScreen(new THREE.Scene(), canvasCamera(), { x: 200, y: 100 });
    expect(screenOf(other)).toEqual(TRANSFORM2D_IDENTITY);
  });
});

describe('screenTransformInto', () => {
  it('moves with the camera', () => {
    const scene = new THREE.Scene();
    const camera = canvasCamera();
    camera.position.x += 10;
    frameOnScreen(scene, camera, CANVAS_SIZE);
    expect(screenOf(scene).tx).toBeCloseTo(-10, 4);
  });

  it('starts at the canvas, not at the world, for an item of a layer', () => {
    const scene = new THREE.Scene();
    const layer = new THREE.Object3D();
    layer.position.set(7, -3, 0);
    scene.add(layer);
    layer.updateWorldMatrix(true, false);
    frameOnScreen(scene, canvasCamera(), CANVAS_SIZE);
    const { tx, ty } = screenOf(scene, layer);
    expect([tx, ty]).toEqual([expect.closeTo(7, 4), expect.closeTo(3, 4)]);
  });

  it('is the identity for a scene no frame drew yet', () => {
    expect(screenOf(new THREE.Scene())).toEqual(TRANSFORM2D_IDENTITY);
  });
});
