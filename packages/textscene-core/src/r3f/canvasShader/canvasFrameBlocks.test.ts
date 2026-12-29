import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TemplateBlock } from '../../shaders/template/templateBlock';
import { BlockWords } from '../../shaders/uniforms/uniformBlock';
import { World2DCamera, world2DCameraPose } from '../world2D/world2DCamera';
import { canvasDataOf, sameSettings } from './canvasFrameBlocks';

const gl = {
  getRenderTarget: () => null,
  getDrawingBufferSize: (size: THREE.Vector2) => size.set(64, 32),
} as unknown as THREE.WebGLRenderer;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const SETTINGS = {
  canvasModulate: { r: 0, g: 1, b: 0, a: 1 },
  usesLinearColors: false,
  snapsVerticesToPixel: false,
};
const BLUE = { r: 0, g: 0, b: 1, a: 1 };

function cameraOf(): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-32, 32, 16, -16);
  camera.updateMatrixWorld();
  return camera;
}

const blockOf = (colors: { canvasModulate: typeof RED }, frameId: number, camera: THREE.Camera) =>
  canvasDataOf(
    gl,
    { frameId, object: new THREE.Object3D(), camera, canvas: null },
    { ...SETTINGS, ...colors }
  ).block;

const modulationOf = (colors: { canvasModulate: typeof RED }, frameId: number, camera: THREE.Camera) =>
  blockOf(colors, frameId, camera).canvasModulation.toArray();

describe('canvasDataOf', () => {
  it('gives the items of a canvas with the same colours one block in a render', () => {
    const camera = cameraOf();
    const first = blockOf({ canvasModulate: RED }, 1, camera);

    expect(blockOf({ canvasModulate: { ...RED } }, 1, camera)).toBe(first);
  });

  it('gives an item of a canvas with other colours a block of its own in a render', () => {
    const camera = cameraOf();
    modulationOf({ canvasModulate: RED }, 1, camera);

    expect(modulationOf({ canvasModulate: BLUE }, 1, camera)).toEqual([0, 0, 1, 1]);
  });

  it('gives a viewport that snaps its vertices a block of its own (renderer_canvas_render_rd.cpp:705)', () => {
    const camera = cameraOf();
    const blockThatSnaps = (snapsVerticesToPixel: boolean) =>
      canvasDataOf(
        gl,
        { frameId: 1, object: new THREE.Object3D(), camera, canvas: null },
        { ...SETTINGS, snapsVerticesToPixel }
      ).block;
    const [free, snapping] = [blockThatSnaps(false), blockThatSnaps(true)];

    expect([free.usesPixelSnap, snapping.usesPixelSnap]).toEqual([false, true]);
  });

  it('packs its words once a render, however many draws bind them', () => {
    const camera = cameraOf();
    const words = vi.fn(() => new BlockWords(1));
    const packed = { writers: new Map(), words } as unknown as TemplateBlock;
    const layout = { sameLayout: () => packed } as unknown as TemplateBlock;
    const data = canvasDataOf(
      gl,
      { frameId: 1, object: new THREE.Object3D(), camera, canvas: null },
      SETTINGS
    );
    data.wordsIn(layout);
    data.wordsIn(layout);

    expect(words).toHaveBeenCalledTimes(1);
  });

  it('packs its words again when a later render claims the block', () => {
    const camera = cameraOf();
    const words = vi.fn(() => new BlockWords(1));
    const packed = { writers: new Map(), words } as unknown as TemplateBlock;
    const layout = { sameLayout: () => packed } as unknown as TemplateBlock;
    const drawnAt = (frameId: number) => ({ frameId, object: new THREE.Object3D(), camera, canvas: null });
    canvasDataOf(gl, drawnAt(1), SETTINGS).wordsIn(layout);
    canvasDataOf(gl, drawnAt(2), SETTINGS).wordsIn(layout);

    expect(words).toHaveBeenCalledTimes(2);
  });

  it('keys the block on the canvas the draw carries, without a walk up its ancestors', () => {
    const camera = cameraOf();
    const canvas = new THREE.Object3D();
    const drawnIn = (frame: THREE.Object3D) => ({
      frameId: 1,
      object: new THREE.Object3D(),
      camera,
      canvas: frame,
    });
    const first = canvasDataOf(gl, drawnIn(canvas), SETTINGS);

    expect(canvasDataOf(gl, drawnIn(new THREE.Object3D()), SETTINGS)).not.toBe(first);
  });

  it('reuses the blocks of the last render in the next one', () => {
    const camera = cameraOf();
    const red = blockOf({ canvasModulate: RED }, 1, camera);
    blockOf({ canvasModulate: BLUE }, 1, camera);

    expect(blockOf({ canvasModulate: BLUE }, 2, camera)).toBe(red);
  });

  it('writes the block again for the next render', () => {
    const camera = cameraOf();
    modulationOf({ canvasModulate: RED }, 1, camera);

    expect(modulationOf({ canvasModulate: BLUE }, 2, camera)).toEqual([0, 0, 1, 1]);
  });

  it('keeps a block for each canvas', () => {
    modulationOf({ canvasModulate: RED }, 1, cameraOf());

    expect(modulationOf({ canvasModulate: BLUE }, 1, cameraOf())).toEqual([0, 0, 1, 1]);
  });

  it("measures the screen over the whole target when the camera shows no viewport of Godot's", () => {
    const block = blockOf({ canvasModulate: RED }, 1, cameraOf());

    expect(block.screenPixelSize.toArray()).toEqual([1 / 64, 1 / 32]);
    expect(block.viewportInTarget.toArray()).toEqual([0, 0, 1, 1]);
  });

  it("measures a pass's whole target, as a window's or a SubViewport's own render counts it", () => {
    const passCamera = new World2DCamera();
    Object.assign(passCamera, { left: -32, right: 32, top: 16, bottom: -16 });
    passCamera.updateProjectionMatrix();
    passCamera.updateMatrixWorld();
    const block = blockOf({ canvasModulate: RED }, 1, passCamera);

    expect(block.screenPixelSize.toArray()).toEqual([1 / 64, 1 / 32]);
    expect(block.viewportInTarget.toArray()).toEqual([0, 0, 1, 1]);
  });

  it("measures the screen over the whole target, as the editor's viewport is its panel", () => {
    const block = blockOf({ canvasModulate: RED }, 1, stageCamera({ x: 10, y: 20 }, 2));

    expect(block.screenPixelSize.toArray()).toEqual([1 / 64, 1 / 32]);
    expect(block.viewportInTarget.toArray()).toEqual([0, 0, 1, 1]);
  });
});

/** The 2D stage's camera over a 64x32 target, with the canvas origin at `pan`. */
function stageCamera(pan: { x: number; y: number }, zoom: number): World2DCamera {
  const camera = new World2DCamera();
  Object.assign(camera, { left: -32, right: 32, top: 16, bottom: -16 });
  const pose = world2DCameraPose(pan, zoom, 64, 32);
  camera.position.set(pose.x, pose.y, 1000);
  camera.zoom = pose.zoom;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

describe('sameSettings', () => {
  it('compares the colour by value', () => {
    expect(sameSettings(SETTINGS, { ...SETTINGS, canvasModulate: { ...SETTINGS.canvasModulate } })).toBe(
      true
    );
  });

  it.each([{ canvasModulate: RED }, { usesLinearColors: true }, { snapsVerticesToPixel: true }])(
    'tells %j apart',
    (changed) => {
      expect(sameSettings(SETTINGS, { ...SETTINGS, ...changed })).toBe(false);
    }
  );

  it('tells a colour of another alpha apart', () => {
    const clear = { ...SETTINGS.canvasModulate, a: 0 };
    expect(sameSettings(SETTINGS, { ...SETTINGS, canvasModulate: clear })).toBe(false);
  });
});
