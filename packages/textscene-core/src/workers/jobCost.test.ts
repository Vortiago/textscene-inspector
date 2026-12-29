import { describe, expect, it } from 'vitest';
import { NOISE_PIXEL_CASES } from '../resources/textures/noisetexture2d/pixelCases.testkit';
import { decodeNoiseTexture3D } from '../resources/textures/noisetexture3d/decode';
import { jobCost } from './jobCost';

describe('in-flight pixel storage', () => {
  it('includes the normalized field, skirt, ramp, normal map and all odd-sized mip levels', () => {
    const ramp = NOISE_PIXEL_CASES.find((input) => input.tex.asNormalMap && input.colorRamp)!;
    const tex = { ...ramp.tex, width: 5, height: 3, seamless: true, seamlessBlendSkirt: 0.5 };
    const source = 7 * 4;
    const levels = (5 * 3 + 2 + 1) * 4;
    expect(jobCost['noise-texture-2d']({ ...ramp, tex })).toEqual({
      texels: source,
      bytes: source * 5 + 15 + 2 + 1024 + 15 * 4 + levels,
    });
    expect(
      jobCost['noise-texture-2d']({
        ...ramp,
        tex: { ...tex, seamless: false, normalize: false },
        colorRamp: null,
      })
    ).toEqual({ texels: 15, bytes: 15 + levels });
  });

  it.each([1, 3])('reserves seamless volume slices and gathers for depth %i', (depth) => {
    const ramp = NOISE_PIXEL_CASES.find((input) => input.colorRamp)!;
    const tex = decodeNoiseTexture3D({
      width: '5',
      height: '3',
      depth: String(depth),
      seamless: 'true',
      seamless_blend_skirt: '0',
    });
    const source = 6 * 4 * (depth + 1);
    const output = 15 * Math.max(2, depth);
    const cost = jobCost['noise-texture-3d']({ ...ramp, tex });
    expect(cost.texels).toBe(source);
    expect(cost.bytes).toBeGreaterThanOrEqual(source * 5 + (15 + 1) * (depth + 1) + 2 * output + 1024);
    expect(cost.bytes).toBeLessThanOrEqual(source * 5 + (15 + 1) * (depth + 1) + 2 * output + 1024 + 15);
  });

  it.each([Uint8Array, Uint16Array])(
    'counts atlas backing, clone and padded output in the source format',
    (ArrayType) => {
      const full = new ArrayType(100);
      const pixels = { width: 4, height: 3, data: full.subarray(10, 58) };
      const layout = {
        margins: { x: 1, y: 0 },
        separation: { x: 0, y: 0 },
        textureRegionSize: { x: 3, y: 3 },
        textureSize: { width: 4, height: 3 },
        tiles: new Map(),
      };
      expect(jobCost['padded-atlas']({ pixels, layout })).toEqual({
        texels: 25,
        bytes: 2 * full.byteLength + 25 * 4 * full.BYTES_PER_ELEMENT,
      });
    }
  );
});
