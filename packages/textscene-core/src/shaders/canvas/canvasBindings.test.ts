import * as THREE from 'three';
import type { UniformNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { TRANSFORM2D_IDENTITY } from '../../godot/math/transform2d.js';
import { type CanvasFrame, canvasDataBlock, writeCanvasBindings, writeCanvasData } from './canvasBindings.js';
import { transpileCanvasItem } from './transpileCanvas.js';
import { DEFAULT_CANVAS_SHADER } from '../../godot/rendering/defaultCanvasShader.js';

const FRAME: CanvasFrame = {
  width: 128,
  height: 64,
  canvasTransform: { a: 2, b: 0, c: 0, d: 2, tx: 10, ty: -4 },
  canvasModulate: { r: 1, g: 0.5, b: 0.25, a: 1 },
  time: 1.5,
  snapVerticesToPixel: true,
};

function written(frame: CanvasFrame = FRAME) {
  const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
  writeCanvasBindings(draw, frame);
  return (name: string) => (draw.uniforms.get(`canvas_data.${name}`) as UniformNode<unknown>).value;
}

/** A pixel through `matrix`, as the template turns `vec4(vertex, 0.0, 1.0)`. */
const through = (matrix: unknown, x: number, y: number) =>
  new THREE.Vector4(x, y, 0, 1)
    .applyMatrix4(matrix as THREE.Matrix4)
    .toArray()
    .slice(0, 2);

describe('writeCanvasBindings', () => {
  it('maps the corners of the target to Vulkan clip space, y down', () => {
    const value = written();

    expect([through(value('screen_transform'), 0, 0), through(value('screen_transform'), 128, 64)]).toEqual([
      [-1, -1],
      [1, 1],
    ]);
  });

  it('writes the canvas transform with its origin', () => {
    expect(through(written()('canvas_transform'), 3, 5)).toEqual([16, 6]);
  });

  it('writes the canvas transform with unit axes and no origin as the normal transform', () => {
    expect(through(written()('canvas_normal_transform'), 3, 5)).toEqual([3, 5]);
  });

  it('keeps a zero axis of the canvas transform zero in the normal transform', () => {
    const value = written({ ...FRAME, canvasTransform: { ...TRANSFORM2D_IDENTITY, a: 0 } });

    expect(through(value('canvas_normal_transform'), 3, 5)).toEqual([0, 5]);
  });

  it.each([
    ['screen_pixel_size', new THREE.Vector2(1 / 128, 1 / 64)],
    ['time', 1.5],
    ['use_pixel_snap', true],
    ['canvas_modulation', new THREE.Vector4(1, 0.5, 0.25, 1)],
  ])('writes %s from the frame', (member, expected) => {
    expect(written()(member)).toEqual(expected);
  });

  it("measures the screen pixel over Godot's viewport inside the target", () => {
    const viewport = { x: 8, y: 4, width: 50, height: 25, scale: 2 };

    expect(written({ ...FRAME, viewport })('screen_pixel_size')).toEqual(new THREE.Vector2(1 / 50, 1 / 25));
  });

  it("gives the draw Godot's viewport as its top-left and viewport pixels per target pixel", () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    writeCanvasBindings(draw, { ...FRAME, viewport: { x: 8, y: 4, width: 50, height: 25, scale: 2 } });

    expect(draw.viewportInTarget.value.toArray()).toEqual([8, 4, 0.5, 0.5]);
  });

  it("places Godot's viewport in the target's texture, where a screen texture read lands", () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    writeCanvasBindings(draw, { ...FRAME, viewport: { x: 8, y: 4, width: 50, height: 25, scale: 2 } });

    expect(draw.screenInTarget.value.toArray()).toEqual([8 / 128, 4 / 64, 100 / 128, 50 / 64]);
  });

  it("reads the whole target's texture as the screen with no viewport inside it", () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    writeCanvasBindings(draw, FRAME);

    expect(draw.screenInTarget.value.toArray()).toEqual([0, 0, 1, 1]);
  });

  it("ends the canvas transform in Godot's viewport pixels, where SCREEN_PIXEL_SIZE counts", () => {
    const viewport = { x: 8, y: 4, width: 50, height: 25, scale: 2 };

    expect(through(written({ ...FRAME, viewport })('canvas_transform'), 3, 5)).toEqual([4, 1]);
  });

  it('draws a point inside a viewport where the target transform alone draws it', () => {
    const viewport = { x: 8, y: 4, width: 50, height: 25, scale: 2 };
    const value = written({ ...FRAME, viewport });
    const inViewport = through(value('canvas_transform'), 3, 5);
    const clip = through(value('screen_transform'), inViewport[0]!, inViewport[1]!);

    const whole = written();
    expect(clip).toEqual(
      through(whole('screen_transform'), ...(through(whole('canvas_transform'), 3, 5) as [number, number]))
    );
  });

  it('writes no light and keeps the vertex colours as they are', () => {
    const value = written();

    expect([value('directional_light_count'), value('flags')]).toEqual([0, 0]);
  });

  it('turns the vertex colours linear for a render target with linear colours', () => {
    expect(written({ ...FRAME, usesLinearColors: true })('flags')).toBe(1);
  });

  it('writes the CanvasModulate colour linear for a render target with linear colours', () => {
    const modulation = written({ ...FRAME, usesLinearColors: true })('canvas_modulation') as THREE.Vector4;

    expect(modulation.toArray().map((channel) => channel.toFixed(4))).toEqual([
      '1.0000',
      '0.2140',
      '0.0509',
      '1.0000',
    ]);
  });
});

describe('writeCanvasData', () => {
  it('writes a new frame into the values of the last one', () => {
    const block = canvasDataBlock();
    writeCanvasData(block, FRAME);
    const { canvasTransform, screenTransform, canvasModulation } = block;

    writeCanvasData(block, { ...FRAME, width: 64, canvasTransform: TRANSFORM2D_IDENTITY });

    expect([block.canvasTransform, block.screenTransform, block.canvasModulation]).toEqual([
      canvasTransform,
      screenTransform,
      canvasModulation,
    ]);
    expect(through(block.canvasTransform, 3, 5)).toEqual([3, 5]);
  });
});

describe('the SDF members', () => {
  function sdfWritten(frame: CanvasFrame) {
    const block = canvasDataBlock();
    writeCanvasData(block, frame);
    return block;
  }

  it('maps SDF space, the pixels over the canvas scale, to the screen and back', () => {
    const block = sdfWritten(FRAME);
    expect([block.sdfToScreen.toArray(), block.screenToSdf.toArray()]).toEqual([
      [64, 32],
      [1 / 64, 1 / 32],
    ]);
  });

  it("maps SDF space into the SDF texture, the viewport grown by 120%'s margins", () => {
    const block = sdfWritten(FRAME);
    // Margins of 25 and 12 pixels: the texture spans 178 by 88 pixels, 89 by 44 in SDF space.
    expect(block.sdfToTex.toArray()).toEqual([1 / 89, 1 / 44, 12.5 / 89, 6 / 44]);
    expect(block.texToSdf).toBe(0.5);
  });

  it('spans the viewport alone at an oversize of 100%', () => {
    const block = sdfWritten({ ...FRAME, sdfOversize: 0 });
    expect(block.sdfToTex.toArray()).toEqual([1 / 64, 1 / 32, 0, 0]);
  });
});

describe('the canvas transform matrix', () => {
  it('maps a point as Transform2D.xform does', () => {
    const value = written({ ...FRAME, canvasTransform: { a: 0, b: 1, c: -1, d: 0, tx: 4, ty: 2 } });

    expect(through(value('canvas_transform'), 3, 5)).toEqual([-1, 5]);
  });
});
