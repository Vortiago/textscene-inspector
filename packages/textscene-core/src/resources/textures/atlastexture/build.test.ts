/**
 * `rasterizeAtlasTexture` over a raw-pixel sheet, a `DataTexture`. `applyAlphaBorderFix`
 * (`resources/formats/image/textureProcessing.ts`) makes a top-down one with `flipY` from a
 * decoded image, and every procedural texture is a bottom-up one without it.
 * `build.decoded.test.ts` covers a sheet that stays a decoded image.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { rasterizeAtlasTexture } from './build';
import { recordGodotFormat } from '../sourceColorSpace';
import { sourceColorSpace } from '../sourceColorSpace.testkit';
import type { AtlasTextureLayout } from './types';
import { mipChain, type MipLevel } from '../../processing/mipChain';

/**
 * A `w`x`h` top-down RGBA sheet with `flipY`, as `applyAlphaBorderFix` makes, whose red channel
 * is the texel index in its own row order, fully opaque.
 */
function sheet(w: number, h: number, flipY = true): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    data[i * 4] = i;
    data[i * 4 + 1] = 0;
    data[i * 4 + 2] = 0;
    data[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  texture.flipY = flipY;
  return texture;
}

/** The same sheet bottom-up without `flipY`, as a procedural texture is. */
const bottomUpSheet = (w: number, h: number) => sheet(w, h, false);

function layout(over: Partial<AtlasTextureLayout> = {}): AtlasTextureLayout {
  return { width: 2, height: 2, source: { x: 0, y: 0, width: 2, height: 2 }, dest: { x: 0, y: 0 }, ...over };
}

/** The crop's RGBA bytes. */
function bytes(texture: THREE.Texture | null): number[] {
  const image = texture?.image as { data?: Uint8Array } | undefined;
  return [...(image?.data ?? [])];
}

describe('rasterizeAtlasTexture — raw-pixel sheets', () => {
  it('cuts the region out of a DataTexture-shaped image', () => {
    // A 4x4 sheet; texel index = row*4 + col, so the bottom-right 2x2 is
    // 10, 11 / 14, 15.
    const texture = rasterizeAtlasTexture(
      sheet(4, 4),
      layout({ source: { x: 2, y: 2, width: 2, height: 2 } })
    );
    expect(texture).not.toBeNull();
    expect(bytes(texture).filter((_, i) => i % 4 === 0)).toEqual([10, 11, 14, 15]);
  });

  it('leaves the margin transparent rather than sampling past the region', () => {
    // A 1x1 region placed at (1, 1) of a 3x3 box: eight transparent texels
    // around one opaque one.
    const texture = rasterizeAtlasTexture(
      sheet(2, 2),
      layout({
        width: 3,
        height: 3,
        source: { x: 1, y: 1, width: 1, height: 1 },
        dest: { x: 1, y: 1 },
      })
    );
    const alpha = bytes(texture).filter((_, i) => i % 4 === 3);
    expect(alpha).toEqual([0, 0, 0, 0, 255, 0, 0, 0, 0]);
  });

  it("reads the sheet's edge texel where a region overhangs the sheet", () => {
    // Godot clips the drawn rect to the region, not to the atlas (`atlas_texture.cpp:208`), and
    // the clamped sampler reads the edge texel past the atlas. Texel 3 is the bottom-right one.
    const texture = rasterizeAtlasTexture(
      sheet(2, 2),
      layout({ source: { x: 1, y: 1, width: 2, height: 2 } })
    );
    expect(bytes(texture).filter((_, i) => i % 4 === 0)).toEqual([3, 3, 3, 3]);
    expect(bytes(texture).filter((_, i) => i % 4 === 3)).toEqual([255, 255, 255, 255]);
  });

  it('reads the nearest edge texels for a region entirely off the sheet (edge case)', () => {
    // Columns 0 and 1 of the bottom row, texels 2 and 3, stretched down the region.
    const texture = rasterizeAtlasTexture(
      sheet(2, 2),
      layout({ source: { x: 0, y: 8, width: 2, height: 2 } })
    );
    expect(bytes(texture).filter((_, i) => i % 4 === 0)).toEqual([2, 3, 2, 3]);
  });

  it("keeps a top-down sheet's orientation and its flipY", () => {
    expect(rasterizeAtlasTexture(sheet(4, 4), layout())?.flipY).toBe(true);
  });

  it('cuts the region in Godot rows out of a bottom-up sheet, keeping it bottom-up', () => {
    // Raw row 0 is the bottom row, so Godot rows 2 and 3 are raw rows 1 and 0: 6, 7 and 2, 3.
    // The crop stores its bottom row, Godot row 3, first.
    const texture = rasterizeAtlasTexture(
      bottomUpSheet(4, 4),
      layout({ source: { x: 2, y: 2, width: 2, height: 2 } })
    );
    expect(bytes(texture).filter((_, i) => i % 4 === 0)).toEqual([2, 3, 6, 7]);
    expect(texture?.flipY).toBe(false);
  });

  it('places a bottom-up crop at its Godot destination row', () => {
    // A 1x1 region at Godot (1, 0) of a 2x2 box: the top-right texel, stored last bottom-up.
    const texture = rasterizeAtlasTexture(
      bottomUpSheet(2, 2),
      layout({ source: { x: 0, y: 0, width: 1, height: 1 }, dest: { x: 1, y: 0 } })
    );
    const alpha = bytes(texture).filter((_, i) => i % 4 === 3);
    expect(alpha).toEqual([0, 0, 0, 255]);
    // Godot row 0 of a 2-row bottom-up sheet is raw row 1, whose first texel is index 2.
    expect(bytes(texture)[12]).toBe(2);
  });

  it("samples as its sheet does, not with a DataTexture's nearest, mip-free default", () => {
    const linear = sheet(4, 4);
    linear.magFilter = THREE.LinearFilter;
    linear.minFilter = THREE.LinearMipmapLinearFilter;
    linear.generateMipmaps = true;

    const crop = rasterizeAtlasTexture(linear, layout())!;

    expect(crop.magFilter).toBe(THREE.LinearFilter);
    expect(crop.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(crop.generateMipmaps).toBe(true);
  });

  it('carries the sheet as undecoded sRGB, the tag a loaded image gets', () => {
    expect(rasterizeAtlasTexture(sheet(2, 2), layout())?.colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it("reads as its sheet's format does in a colour slot, as Godot binds the atlas's own texture (atlas_texture.cpp:55-58)", () => {
    const lum8Sheet = recordGodotFormat(bottomUpSheet(2, 2), 'Lum8');
    expect(sourceColorSpace(rasterizeAtlasTexture(lum8Sheet, layout())!)).toBe(THREE.NoColorSpace);
  });

  it('keeps a half-float sheet in half floats, so a channel past 1 survives (edge case)', () => {
    const two = THREE.DataUtils.toHalfFloat(2);
    const halfSheet = new THREE.DataTexture(
      new Uint16Array([two, 0, 0, two, 0, 0, 0, 0]),
      2,
      1,
      THREE.RGBAFormat
    );
    halfSheet.type = THREE.HalfFloatType;
    const crop = rasterizeAtlasTexture(
      halfSheet,
      layout({ width: 1, height: 1, source: { x: 0, y: 0, width: 1, height: 1 } })
    );
    expect(crop?.type).toBe(THREE.HalfFloatType);
    expect(crop?.colorSpace).toBe(THREE.LinearSRGBColorSpace);
    expect(Array.from((crop?.image as { data: Uint16Array }).data)).toEqual([two, 0, 0, two]);
  });
});

describe('rasterizeAtlasTexture — a half-float sheet with a stored mip chain', () => {
  it('crops its top level and carries no chain, which half-float bits cannot average (edge case)', () => {
    const one = THREE.DataUtils.toHalfFloat(1);
    const top = new Uint16Array([one, 0, 0, one, 0, one, 0, one]);
    const halfSheet = new THREE.DataTexture(top, 2, 1, THREE.RGBAFormat);
    halfSheet.type = THREE.HalfFloatType;
    halfSheet.mipmaps = [
      { data: top, width: 2, height: 1 },
      { data: new Uint16Array([one, one, one, one]), width: 1, height: 1 },
    ] as unknown as THREE.Texture['mipmaps'];
    halfSheet.generateMipmaps = false;
    const crop = rasterizeAtlasTexture(
      halfSheet,
      layout({ width: 2, height: 1, source: { x: 0, y: 0, width: 2, height: 1 } })
    )!;
    expect(crop.mipmaps).toHaveLength(0);
    expect(Array.from((crop.image as { data: Uint16Array }).data)).toEqual(Array.from(top));
  });
});

describe('rasterizeAtlasTexture — a sheet with an imported mip chain', () => {
  /** `texture` carrying the chain `levels` builds from its bytes, as its import stores it. */
  function sheetWithChain(
    texture: THREE.DataTexture,
    levels: (base: MipLevel) => MipLevel[] = (base) => mipChain(base, false)
  ): THREE.DataTexture {
    texture.mipmaps = levels(texture.image as MipLevel) as unknown as THREE.Texture['mipmaps'];
    texture.generateMipmaps = false;
    return texture;
  }

  /** A 2 × 2 normal map whose 1 × 1 level Godot renormalises to 129, 178, 245. */
  function normalSheet(): THREE.DataTexture {
    const normals = [218, 128, 128, 255, 128, 218, 128, 255, 128, 128, 255, 255, 38, 128, 218, 255];
    const texture = new THREE.DataTexture(new Uint8Array(normals), 2, 2, THREE.RGBAFormat);
    texture.flipY = true;
    return texture;
  }

  const levelOf = (texture: THREE.Texture, i: number) => Array.from((texture.mipmaps[i] as MipLevel).data);

  it("cuts each level from the same window of the sheet's chain", () => {
    const texture = rasterizeAtlasTexture(
      sheetWithChain(sheet(4, 4)),
      layout({ source: { x: 2, y: 2, width: 2, height: 2 } })
    )!;

    expect(levelOf(texture, 1)).toEqual([13, 0, 0, 255]);
  });

  it("keeps a level the sheet's import renormalised", () => {
    const renormalized = sheetWithChain(normalSheet(), (base) => mipChain(base, true));
    expect(levelOf(rasterizeAtlasTexture(renormalized, layout())!, 1)).toEqual([129, 178, 245, 255]);
  });

  it('keeps the blue a compression pass dropped from every level, renormalising nothing again', () => {
    const redGreenOnly = (base: MipLevel) =>
      mipChain(base, true).map((level) => ({
        ...level,
        data: level.data.map((v, i) => (i % 4 === 2 ? 0 : v)),
      }));
    const texture = rasterizeAtlasTexture(sheetWithChain(normalSheet(), redGreenOnly), layout())!;
    expect(levelOf(texture, 1)).toEqual([129, 178, 0, 255]);
  });

  it("averages its own last levels where the crop outlasts the sheet's chain (edge case)", () => {
    const short = sheetWithChain(sheet(4, 4), (base) => mipChain(base, false).slice(0, 2));
    const texture = rasterizeAtlasTexture(
      short,
      layout({ width: 4, height: 4, source: { x: 0, y: 0, width: 4, height: 4 } })
    )!;
    expect(texture.mipmaps.map((level) => [(level as MipLevel).width, (level as MipLevel).height])).toEqual([
      [4, 4],
      [2, 2],
      [1, 1],
    ]);
  });

  it('asks the GPU for no chain over the crop', () => {
    const texture = rasterizeAtlasTexture(sheetWithChain(sheet(4, 4)), layout())!;

    expect(texture.generateMipmaps).toBe(false);
  });
});

it.each([true, false])(
  'copies all channels and transparent RGB exactly across a padded row (flipY=%s)',
  (flipY) => {
    for (const ArrayType of [Uint8Array, Uint16Array] as const) {
      const data = new ArrayType(4 * 3 * 4).map((_, index) =>
        index % 4 === 3 ? 0 : index * (ArrayType === Uint16Array ? 551 : 3)
      );
      const sheet = new THREE.DataTexture(data, 4, 3);
      sheet.flipY = flipY;
      const crop = rasterizeAtlasTexture(
        sheet,
        layout({
          width: 4,
          height: 4,
          source: { x: 1, y: 0, width: 2, height: 2 },
          dest: { x: 1, y: 0 },
        })
      )!;
      const expected = new ArrayType(4 * 4 * 4);
      for (let y = 0; y < 2; y++) {
        const start = ((flipY ? y : 2 - y) * 4 + 1) * 4;
        expected.set(data.subarray(start, start + 8), ((flipY ? y : 3 - y) * 4 + 1) * 4);
      }
      expect(bytes(crop)).toEqual(Array.from(expected));
    }
  }
);

it('clips the final row when a fractional margin ends inside the source region', () => {
  const crop = rasterizeAtlasTexture(sheet(2, 2), layout({ height: 1.5 }));
  expect(bytes(crop).filter((_, i) => i % 4 === 0)).toEqual([0, 1, 2]);
});
