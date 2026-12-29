import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { rootViewportDescription } from '../../../r3f/viewportRender/viewportDescription';
import { applyOrthoFrame, orthoFrameForSize } from '../../../r3f/viewportRender/viewportFraming';
import { snappedView, type CanvasSnap } from '../../../r3f/viewportRender/canvasSnap';
import { drawWorld } from '../../../r3f/viewportRender/worldRender';
import { currentCameraFraming } from './currentCameraFraming';

const CAMERA_2D_PATH = 'Root/Camera2D';

function sceneWithCamera2D(): THREE.Scene {
  const scene = new THREE.Scene();
  const camera2D = new THREE.Object3D();
  camera2D.userData.tscnPath = CAMERA_2D_PATH;
  camera2D.userData.camera2d = { enabled: true, zoom: { x: 1, y: 1 }, anchor_mode: 1 };
  scene.add(camera2D);
  return scene;
}

function framingDuringCanvasDraw(
  camera: THREE.Camera,
  canvasSnap?: CanvasSnap
): ReturnType<typeof currentCameraFraming> {
  const render = {
    canvasSnap,
    viewport: rootViewportDescription(null),
    shadowAtlas: null,
    canvasView: { x: 1152, y: 648 },
  };
  let framing: ReturnType<typeof currentCameraFraming> = null;
  drawWorld(render, () => {
    framing = currentCameraFraming(sceneWithCamera2D(), camera, CAMERA_2D_PATH);
  });
  return framing;
}

describe('currentCameraFraming', () => {
  it('frames the orthographic camera that draws a viewport canvas', () => {
    expect(framingDuringCanvasDraw(new THREE.OrthographicCamera(-50, 50, 40, -40))).not.toBeNull();
  });

  it('frames nothing for a perspective camera (edge case)', () => {
    expect(framingDuringCanvasDraw(new THREE.PerspectiveCamera())).toBeNull();
  });

  it('frames the view before the viewport snaps its canvas (camera_2d.cpp:61-66)', () => {
    const size = { x: 1152, y: 648 };
    const frame = orthoFrameForSize(size);
    const view = { ...frame, position: [576.3, -324.7, frame.position[2]] as typeof frame.position };
    const snap = { view, canvasSize: size, viewportSize: size };
    const camera = new THREE.OrthographicCamera();
    applyOrthoFrame(camera, snappedView(snap));

    const { x, y } = framingDuringCanvasDraw(camera, snap)!.topLeft;
    expect([x, y]).toEqual([expect.closeTo(0.3), expect.closeTo(0.7)]);
  });
});
