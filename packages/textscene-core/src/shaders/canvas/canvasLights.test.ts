import { describe, expect, it } from 'vitest';
import { BlockWords } from '../uniforms/uniformBlock.js';
import { transform2DXform, TRANSFORM2D_IDENTITY } from '../../godot/math/transform2d';
import { Light2DBlendMode, Light2DShadowFilter } from '../../godot/scene/light2d';
import {
  type CanvasLightRow,
  CanvasLightsBlock,
  directionalLightRow,
  itemLightBitsIn,
  clearLightBits,
  itemLightBitsInto,
  mutableItemLightBits,
  lightTextureRectInto,
  lightShadowRow,
  NO_ITEM_LIGHTS,
  pointLightRow,
  placedPointLightRow,
  type PointLightPlacement,
  type ShadowAtlasRead,
  writeDrawLights,
  writeMat2x4,
} from './canvasLights';

describe('writeMat2x4', () => {
  it('overwrites padding, rounds to float and leaves neighbouring matrices intact', () => {
    const floats = new Float32Array(10).fill(99);
    writeMat2x4(floats, 1, { a: 1, b: -0, c: 0.7, d: 4, tx: 0.3, ty: -1 });
    expect([...floats]).toEqual([99, 1, Math.fround(0.7), 0, Math.fround(0.3), -0, 4, 0, -1, 99]);
  });

  it('rejects a truncated write before touching any lane', () => {
    const floats = new Float32Array(8).fill(99);
    for (const offset of [-1, 1]) {
      expect(() => writeMat2x4(floats, offset, TRANSFORM2D_IDENTITY)).toThrow(RangeError);
      expect(floats.every((lane) => lane === 99)).toBe(true);
    }
  });
});

const WHITE = { r: 1, g: 1, b: 1, a: 1 };

const NO_ATLAS: ShadowAtlasRead = { texture: null, size: 2048 };

const translated = (tx: number, ty: number) => ({ ...TRANSFORM2D_IDENTITY, tx, ty });

const LIGHT: PointLightPlacement = {
  color: { r: 1, g: 0.5, b: 0.25, a: 0.5 },
  energy: 3,
  blendMode: Light2DBlendMode.MIX,
  shadowFilter: Light2DShadowFilter.PCF5,
  height: 10,
  global: translated(100, 50),
  onScreen: translated(100, 50),
  canvasTransform: TRANSFORM2D_IDENTITY,
  textureSize: { width: 64, height: 32 },
  textureScale: 2,
  textureOffset: { x: 10, y: 0 },
  atlasRect: { x: 0.25, y: 0.5, w: 0.125, h: 0.0625 },
  shadow: null,
};

describe('lightTextureRectInto', () => {
  it('writes a centred and scaled rectangle with the offset in texture pixels', () => {
    const out = { a: 0, b: 9, c: 1, d: 0, tx: 10, ty: 32 };
    expect(lightTextureRectInto(out, LIGHT.textureSize, LIGHT.textureScale, LIGHT.textureOffset)).toBe(out);
    expect(out).toEqual({ a: 128, b: 0, c: 0, d: 64, tx: -54, ty: -32 });
  });

  it('uses the next texture size and offset even when an axis collapses (edge case)', () => {
    const out = translated(3, 4);
    lightTextureRectInto(out, LIGHT.textureSize, 2, LIGHT.textureOffset);
    lightTextureRectInto(out, { width: 0, height: 6 }, 0.5, { x: 1, y: -1 });
    expect(out).toEqual({ a: 0, b: 0, c: 0, d: 3, tx: 1, ty: -2.5 });
  });
});

describe('placedPointLightRow', () => {
  it('reads the rotated texture placement separately from the light origin', () => {
    const rotated = { a: 0, b: 2, c: -4, d: 0, tx: 8, ty: -1 };
    const row = placedPointLightRow(LIGHT, rotated);
    expect(row.position).toEqual({ x: 100, y: 50 });
    expect(transform2DXform(row.textureMatrix, { x: 4, y: 1 })).toEqual({ x: 1, y: 1 });
  });

  it('keeps a singular placement intact when the next frame rewrites the scratch transform', () => {
    const shape = { a: 0, b: 0, c: 0, d: 4, tx: 1, ty: 2 };
    const before = { ...shape };
    const row = placedPointLightRow(LIGHT, shape);
    lightTextureRectInto(shape, LIGHT.textureSize, 2, LIGHT.textureOffset);
    expect(row.textureMatrix).toEqual(before);
    expect(placedPointLightRow(LIGHT, shape).textureMatrix).not.toEqual(before);
  });
});

describe('pointLightRow', () => {
  it("maps the light texture's scaled, offset rect to 0 to 1", () => {
    const { textureMatrix } = pointLightRow(LIGHT);
    // 128 by 64 texels centred on (110, 50): the rect runs from (46, 18) to (174, 82).
    expect(transform2DXform(textureMatrix, { x: 46, y: 18 })).toEqual({ x: 0, y: 0 });
    expect(transform2DXform(textureMatrix, { x: 174, y: 82 })).toEqual({ x: 1, y: 1 });
    expect(transform2DXform(textureMatrix, { x: 110, y: 50 })).toEqual({ x: 0.5, y: 0.5 });
  });

  it('places the light at its origin through the canvas transform of the canvas it lights', () => {
    const scaled = { a: 2, b: 0, c: 0, d: 2, tx: 5, ty: 7 };
    expect(pointLightRow({ ...LIGHT, canvasTransform: scaled }).position).toEqual({ x: 205, y: 107 });
  });

  it("scales the height by the mean of the canvas transform's axis lengths", () => {
    const stretched = { a: 2, b: 0, c: 0, d: 4, tx: 0, ty: 0 };
    expect(pointLightRow({ ...LIGHT, canvasTransform: stretched }).height).toBe(30);
  });

  it('carries the energy in the colour alpha and the base colour apart', () => {
    expect(pointLightRow(LIGHT).color).toEqual({ r: 1, g: 0.5, b: 0.25, a: 1.5 });
  });

  it('packs the blend mode at bit 16 and the shadow filter at bit 22, with no shadow bit', () => {
    expect(pointLightRow(LIGHT).flags).toBe((2 << 16) | (1 << 22));
  });
});

describe('directionalLightRow', () => {
  const light = { color: WHITE, energy: 1, blendMode: 0, shadowFilter: 0, height: 0.5, shadow: null };

  it('points toward the light: minus the normalised y axis on screen', () => {
    const turned = { a: 0, b: 2, c: -2, d: 0, tx: 30, ty: 40 };
    expect(directionalLightRow({ ...light, onScreen: turned }).position).toEqual({ x: 1, y: -0 });
  });

  it('keeps its height in 0 to 1, unscaled', () => {
    const scaled = { a: 3, b: 0, c: 0, d: 3, tx: 0, ty: 0 };
    expect(directionalLightRow({ ...light, onScreen: scaled }).height).toBe(0.5);
  });
});

/** The `light_array` words a frame of `rows` writes. */
function lightArrayWords(rows: readonly CanvasLightRow[]): Uint32Array {
  return new CanvasLightsBlock(256).write(rows, 0, NO_ATLAS).words;
}

describe('the light_array words', () => {
  it("writes each row at Godot's std430 offsets, 32 words apart", () => {
    const words = lightArrayWords([pointLightRow(LIGHT), pointLightRow(LIGHT)]);
    const floats = new Float32Array(words.buffer);
    const second = 32;
    expect(words.length).toBe(64);
    expect([...floats.subarray(second + 16, second + 20)]).toEqual([1, 0.5, 0.25, 1.5]);
    expect(words[second + 21]).toBe((2 << 16) | (1 << 22));
    expect([floats[second + 22], floats[second + 23]]).toEqual([1, 10]);
    expect([...floats.subarray(second + 24, second + 28)]).toEqual([100, 50, 1, 0]);
    expect([...floats.subarray(second + 28, second + 32)]).toEqual([0.25, 0.5, 0.125, 0.0625]);
  });

  it('writes the texture matrix as two rows, each with its origin last', () => {
    const floats = new Float32Array(lightArrayWords([pointLightRow(LIGHT)]).buffer);
    expect([...floats.subarray(0, 8)]).toEqual([1 / 128, -0, 0, -46 / 128, -0, 1 / 64, 0, -18 / 64]);
  });

  it('refuses more lights than a render holds', () => {
    expect(() => lightArrayWords(Array(257).fill(pointLightRow(LIGHT)))).toThrow(/at most 256/);
  });
});

describe('the shadow words of a light_array row', () => {
  const shadow = lightShadowRow(
    { matrix: translated(-100, -50), zFar: 4, yOffset: 0.25 },
    { color: { r: 1, g: 0.5, b: 0, a: 2 }, smooth: 3 },
    2048
  );
  const words = lightArrayWords([pointLightRow({ ...LIGHT, shadow })]);
  const floats = new Float32Array(words.buffer);

  it('sets the shadow flag at bit 20', () => {
    expect(words[21]! & (1 << 20)).not.toBe(0);
  });

  it('writes the shadow matrix as two rows, each with its origin last', () => {
    expect([...floats.subarray(8, 16)]).toEqual([1, 0, 0, -100, 0, 1, 0, -50]);
  });

  it('packs the clamped shadow colour into one word, red in the lowest byte', () => {
    expect(words[20]).toBe((255 | (127 << 8) | (0 << 16) | (255 << 24)) >>> 0);
  });

  it('widens the pixel size by the smooth value, and inverts the far plane', () => {
    expect([floats[22], floats[26], floats[27]]).toEqual([(1 / 2048) * 4, 0.25, 0.25]);
  });
});

describe('itemLightBitsIn', () => {
  /** A frame that lists ordinal 9 as its directional row, then the ordinals 4, 2 and 7. */
  const frame = {
    words: new Uint32Array(0),
    directionalCount: 1,
    indexOf: new Map([
      [9, 0],
      [4, 1],
      [2, 2],
      [7, 3],
    ]),
    block: new BlockWords(0),
    shadowAtlas: NO_ATLAS,
  };

  /** A frame of no directional row that lists each ordinal under 256 at its own index. */
  const identity = {
    ...frame,
    directionalCount: 0,
    indexOf: new Map(Array.from({ length: 256 }, (_, n) => [n, n])),
  };

  it("indexes the item's lights into the frame's light_array, in the item's order", () => {
    expect(itemLightBitsIn(frame, [7, 4], new Set())).toEqual({ flags: 2, lights: [3 | (1 << 8), 0, 0, 0] });
  });

  it('packs four 8-bit indices a word, the first in the low byte', () => {
    expect(itemLightBitsIn(identity, [3, 7, 1, 2, 9], new Set())).toEqual({
      flags: 5,
      lights: [3 | (7 << 8) | (1 << 16) | (2 << 24), 9, 0, 0],
    });
  });

  it('packs index 255 in the top byte unsigned', () => {
    expect(itemLightBitsIn(identity, [0, 0, 0, 255], new Set()).lights[0]).toBe(0xff000000);
  });

  it('leaves out a light the render did not list, as Godot lists only lights on screen', () => {
    expect(itemLightBitsIn(frame, [5, 2], new Set())).toEqual({ flags: 1, lights: [2, 0, 0, 0] });
  });

  it('never indexes a directional row as a positional light', () => {
    expect(itemLightBitsIn(frame, [9, 2], new Set())).toEqual({ flags: 1, lights: [2, 0, 0, 0] });
  });

  it("sets a shadow-masked light's bit from bit 13, at its place on the item's list", () => {
    expect(itemLightBitsIn(frame, [5, 4, 7], new Set([7])).flags).toBe(2 | (0b10 << 13));
  });

  it('fills a reused record again, with zeros past the new list', () => {
    const bits = mutableItemLightBits();
    itemLightBitsInto(bits, identity, [3, 7, 1, 2, 9], new Set([9]));
    itemLightBitsInto(bits, frame, [4], new Set());

    expect(bits).toEqual({ flags: 1, lights: [1, 0, 0, 0] });
  });

  it('takes no light bits for an item the render lists no light of', () => {
    expect(itemLightBitsIn(frame, [5], new Set())).toBe(NO_ITEM_LIGHTS);
  });

  it('keeps the first 15 listed lights of the item', () => {
    const many = {
      ...frame,
      directionalCount: 0,
      indexOf: new Map(Array.from({ length: 20 }, (_, n) => [n, n])),
    };
    expect(
      itemLightBitsIn(
        many,
        Array.from({ length: 20 }, (_, n) => 19 - n),
        new Set()
      ).flags
    ).toBe(15);
  });
});

describe('CanvasLightsBlock', () => {
  const rows = [directionalLightRow({ ...LIGHT, onScreen: TRANSFORM2D_IDENTITY }), pointLightRow(LIGHT)];

  it('indexes each row by its ordinal, directional rows first', () => {
    const frame = new CanvasLightsBlock(2).write(rows, 1, NO_ATLAS, [9, 4]);

    expect([frame.directionalCount, [...frame.indexOf]]).toEqual([
      1,
      [
        [9, 0],
        [4, 1],
      ],
    ]);
  });

  it('indexes each row by its place when it is given no ordinals', () => {
    expect([...new CanvasLightsBlock(2).write(rows, 1, NO_ATLAS).indexOf.keys()]).toEqual([0, 1]);
  });

  it('refuses ordinals that do not match the rows one to one', () => {
    expect(() => new CanvasLightsBlock(2).write(rows, 1, NO_ATLAS, [9])).toThrow(
      'expected an ordinal for each of 2 rows, got 1'
    );
  });

  it('writes the rows into the block every lit draw binds, a new version at each write', () => {
    const lights = new CanvasLightsBlock(2);
    const first = lights.write(rows, 1, NO_ATLAS);
    const second = lights.write(rows, 1, NO_ATLAS);

    expect([
      second.block === first.block,
      second.block.version > 0,
      [...second.block.words.subarray(0, second.words.length)],
    ]).toEqual([true, true, [...second.words]]);
  });

  it('holds 32 words a light, the size of a light in the uniform block', () => {
    expect(new CanvasLightsBlock(3).write([], 0, NO_ATLAS).block.words.length).toBe(96);
  });
});

describe('clearLightBits', () => {
  it('zeroes a filled record', () => {
    const bits = mutableItemLightBits();
    bits.flags = 3;
    bits.lights[2] = 7;

    clearLightBits(bits);

    expect(bits).toEqual({ flags: 0, lights: [0, 0, 0, 0] });
  });
});

describe('writeDrawLights', () => {
  const bits = { flags: 2 | (1 << 13), lights: [3 | (1 << 8), 0, 0, 0] as [number, number, number, number] };

  it("writes the light count, shadow mask and list into the draw's Params", () => {
    const flags = { value: 0 };
    const lights = { value: [0, 0, 0, 0] };

    const uniforms = new Map<string, { value: unknown }>([
      ['params.flags', flags],
      ['params.lights', lights],
    ]);

    writeDrawLights({ uniforms } as unknown as Parameters<typeof writeDrawLights>[0], bits);

    expect([flags.value, lights.value]).toEqual([bits.flags, bits.lights]);
  });

  it('writes nothing into a draw whose Params holds no light list', () => {
    const draw = { uniforms: new Map() } as unknown as Parameters<typeof writeDrawLights>[0];

    expect(() => writeDrawLights(draw, bits)).not.toThrow();
  });
});
