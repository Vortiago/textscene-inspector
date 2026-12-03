import * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  instanceBatchGeometry,
  instanceRecord,
  writeLightsOf,
  type CanvasItemDraw,
} from './canvasInstance.js';
import { DrawLights } from './drawLights.js';

const LIGHTS = { flags: 2, lights: [2 | (1 << 8), 0, 0, 0] as const };
const ITEM: CanvasItemDraw = {
  transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
  finalModulate: { r: 1, g: 1, b: 1, a: 1 },
  lights: LIGHTS,
};

/** The frame of a draw of one batch of two records of `ITEM`, `floatAttributes` of them read as floats. */
function frameOf(floatAttributes: number): NodeFrame {
  const record = instanceRecord(ITEM);
  writeLightsOf(record, ITEM);
  const geometry = instanceBatchGeometry([record.bytes, record.bytes], floatAttributes, [0, 1, 2]);
  return { object: new THREE.Mesh(geometry) } as unknown as NodeFrame;
}

describe('DrawLights', () => {
  it("reads the drawn batch's light indices, whichever attributes its records read as floats", () => {
    for (const floatAttributes of [3, 6])
      expect([...new DrawLights().node.wordsOf(frameOf(floatAttributes))!.words]).toEqual(LIGHTS.lights);
  });

  it('moves its version only when a word changes, so an unchanged list uploads nothing', () => {
    const lights = new DrawLights();
    const { version } = lights.node.wordsOf(frameOf(3))!;

    expect(lights.node.wordsOf(frameOf(3))!.version).toBe(version);
  });

  it('binds nothing for an object with no batch', () => {
    const frame = { object: new THREE.Mesh(new THREE.BufferGeometry()) } as unknown as NodeFrame;
    expect(new DrawLights().node.wordsOf(frame)).toBeNull();
  });
});
