/**
 * AtlasTexture decode and layout, against `scene/resources/atlas_texture.cpp`:
 * `set_region` (:92-99) floors the size, `get_width`/`get_height` (:33-53) add
 * `margin.size` or fall back to the atlas, `_get_region_rect` (:126-137) does the
 * same, and `draw` (:158-164) places the rect at `margin.position`.
 */

import { describe, expect, it } from 'vitest';
import {
  atlasCellRect,
  atlasRegionInCell,
  atlasTextureLayout,
  atlasTextureOnSheet,
  atlasTextureSize,
  decodeAtlasTexture,
} from './decode';

describe('decodeAtlasTexture', () => {
  it('reads atlas, region, margin and filter_clip', () => {
    const parsed = decodeAtlasTexture({
      atlas: 'ExtResource("1_sheet")',
      region: 'Rect2(96, 0, 32, 32)',
      margin: 'Rect2(8, 6, 16, 20)',
      filter_clip: 'true',
    });

    expect(parsed).toEqual({
      atlas: 'ExtResource("1_sheet")',
      region: { x: 96, y: 0, width: 32, height: 32 },
      margin: { x: 8, y: 6, width: 16, height: 20 },
      filterClip: true,
    });
  });

  it('defaults an omitted region/margin/filter_clip to Godot’s own (Rect2(), Rect2(), false)', () => {
    expect(decodeAtlasTexture({ atlas: 'ExtResource("1")' })).toEqual({
      atlas: 'ExtResource("1")',
      region: { x: 0, y: 0, width: 0, height: 0 },
      margin: { x: 0, y: 0, width: 0, height: 0 },
      filterClip: false,
    });
  });

  it('reads a malformed region as the zero rect and a missing atlas as null', () => {
    expect(decodeAtlasTexture({ region: 'Rect2(1, 2)' })).toEqual({
      atlas: null,
      region: { x: 0, y: 0, width: 0, height: 0 },
      margin: { x: 0, y: 0, width: 0, height: 0 },
      filterClip: false,
    });
  });
});

describe('atlasTextureLayout', () => {
  const tex = (region: string, margin?: string) =>
    decodeAtlasTexture(margin ? { region, margin } : { region });

  it('reports the region as the whole texture when there is no margin', () => {
    expect(atlasTextureLayout(tex('Rect2(0, 0, 64, 64)'), { width: 128, height: 128 })).toEqual({
      width: 64,
      height: 64,
      source: { x: 0, y: 0, width: 64, height: 64 },
      dest: { x: 0, y: 0 },
    });
  });

  it('samples the region at its own offset in the atlas', () => {
    expect(atlasTextureLayout(tex('Rect2(32, 32, 64, 64)'), { width: 128, height: 128 })).toEqual({
      width: 64,
      height: 64,
      source: { x: 32, y: 32, width: 64, height: 64 },
      dest: { x: 0, y: 0 },
    });
  });

  it('floors the region SIZE and the sampled POSITION', () => {
    // Godot floors only the size (`set_region`, :97); the position stays
    // fractional there, but a pixel crop has to land on whole texels.
    expect(atlasTextureLayout(tex('Rect2(10.5, 20.75, 32.9, 16.2)'), { width: 128, height: 128 })).toEqual({
      width: 32,
      height: 16,
      source: { x: 10, y: 20, width: 32, height: 16 },
      dest: { x: 0, y: 0 },
    });
  });

  it('adds margin.size to the reported box and places the region at margin.position', () => {
    expect(
      atlasTextureLayout(tex('Rect2(96, 0, 32, 32)', 'Rect2(8, 6, 16, 20)'), {
        width: 128,
        height: 128,
      })
    ).toEqual({
      width: 48,
      height: 52,
      source: { x: 96, y: 0, width: 32, height: 32 },
      dest: { x: 8, y: 6 },
    });
  });

  it('reads the image at the rounded region size even when the margin changes both reported axes', () => {
    const cell = tex('Rect2(23.75, 47.25, 75.5, 49.9)', 'Rect2(13, 5, 21, 15)');
    const sheet = { width: 128, height: 128 };
    expect(atlasTextureSize(cell, sheet)).toEqual({ width: 96, height: 64 });
    expect(atlasTextureLayout(cell, sheet, 'image')).toEqual({
      width: 75,
      height: 49,
      source: { x: 23, y: 47, width: 75, height: 49 },
      dest: { x: 0, y: 0 },
    });
  });

  it('clips the image after truncating its origin and expanding a zero axis', () => {
    const cell = tex('Rect2(-1.75, -2.5, 0, 12)', 'Rect2(2, 3, 4, 6)');
    expect(atlasTextureLayout(cell, { width: 8, height: 4 }, 'image')).toEqual({
      width: 8,
      height: 12,
      source: { x: 0, y: 0, width: 7, height: 4 },
      dest: { x: 1, y: 2 },
    });
  });

  it('has no image layout before the sheet is known, even with both region axes set', () => {
    const cell = tex('Rect2(0, 0, 4, 4)', 'Rect2(0, 0, 0, 0)');
    expect(atlasTextureLayout(cell, null, 'image')).toBeNull();
  });

  it('truncates the sum of the floored region and fractional margin toward zero', () => {
    const cell = tex('Rect2(1.75, 2.5, 4.5, 4.5)', 'Rect2(0.25, 0.5, 0.75, -0.25)');
    expect(atlasTextureLayout(cell, null)).toEqual({
      width: 4,
      height: 3,
      source: { x: 1, y: 2, width: 4, height: 4 },
      dest: { x: 0.25, y: 0.5 },
    });
    expect(atlasTextureSize(tex('Rect2(0, 0, 4, 4)', 'Rect2(0, 0, -5.5, -4.5)'), null)).toEqual({
      width: -1,
      height: 0,
    });
  });

  it.each([
    ['3.9999999, 3.9999998', '0, 0', 4, 3, 4, 3],
    ['3.9999998, 3.9999999', '0, 0', 3, 4, 3, 4],
    ['4, 4', '-1e-7, -2e-7', 4, 3, 4, 4],
    ['4, 4', '-2e-7, -1e-7', 3, 4, 4, 4],
    ['0.99999998, 0.99999996', '-1e-8, -1e-8', 1, 8, 1, 8],
  ] as const)(
    'stores region %s and margin %s before the integer conversions',
    (region, margin, width, height, w, h) => {
      const cell = tex(`Rect2(0, 0, ${region})`, `Rect2(0, 0, ${margin})`);
      const size = { width: 16, height: 8 };
      expect(atlasTextureSize(cell, size)).toEqual({ width, height });
      for (const sampling of ['sheet', 'crop'] as const) {
        expect(atlasTextureLayout(cell, size, sampling)).toMatchObject({
          width,
          height,
          source: { width: w, height: h },
        });
      }
    }
  );

  it.each([
    ['Rect2(0, 0, -0.5, -0.5)', 0, 0],
    ['Rect2(0, 0, -0.5, 0)', 0, 1],
    ['Rect2(0, 0, 0, -0.5)', 1, 0],
  ] as const)('keeps a drawable region with margin %s only on an uncut sheet', (margin, width, height) => {
    const cell = tex('Rect2(0.25, 0.75, 1, 1)', margin);
    expect(atlasTextureSize(cell, null)).toEqual({ width, height });
    expect(atlasTextureLayout(cell, null)).toBeNull();
    expect(atlasTextureLayout(cell, null, 'sheet')).toEqual({
      width,
      height,
      source: { x: 0.25, y: 0.75, width: 1, height: 1 },
      dest: { x: 0, y: 0 },
    });
  });

  it('falls back to the atlas size on a zero-size axis, WITHOUT adding that margin', () => {
    // `get_width` returns `atlas->get_width()` on a zero region axis (:34-38),
    // without the `+ margin.size` term.
    expect(
      atlasTextureLayout(tex('Rect2(0, 0, 0, 0)', 'Rect2(2, 3, 10, 20)'), { width: 128, height: 256 })
    ).toEqual({
      width: 128,
      height: 256,
      source: { x: 0, y: 0, width: 128, height: 256 },
      dest: { x: 2, y: 3 },
    });
  });

  it('substitutes per AXIS, so a zero width still reports a margined height', () => {
    expect(
      atlasTextureLayout(tex('Rect2(0, 0, 0, 48)', 'Rect2(0, 0, 4, 6)'), { width: 128, height: 256 })
    ).toEqual({
      width: 128,
      height: 54,
      source: { x: 0, y: 0, width: 128, height: 48 },
      dest: { x: 0, y: 0 },
    });
  });

  it('cannot answer a zero-size axis without the atlas size', () => {
    expect(atlasTextureLayout(tex('Rect2(0, 0, 0, 48)'), null)).toBeNull();
    // Both axes authored, so the atlas is not consulted at all.
    expect(atlasTextureLayout(tex('Rect2(4, 8, 16, 24)'), null)).toEqual({
      width: 16,
      height: 24,
      source: { x: 4, y: 8, width: 16, height: 24 },
      dest: { x: 0, y: 0 },
    });
  });

  it('declines a region that rounds away to nothing on either axis', () => {
    expect(atlasTextureLayout(tex('Rect2(0, 0, -5, 10)'), { width: 128, height: 128 })).toBeNull();
    expect(
      atlasTextureLayout(tex('Rect2(0, 0, 16, 16)', 'Rect2(0, 0, -32, 0)'), { width: 128, height: 128 })
    ).toBeNull();
  });
});

describe('atlasTextureOnSheet', () => {
  const CELL = decodeAtlasTexture({ region: 'Rect2(64, 32, 64, 32)', margin: 'Rect2(4, 2, 8, 4)' });

  it('keeps the AtlasTexture on a sheet the size of its own', () => {
    expect(atlasTextureOnSheet(CELL, { width: 256, height: 128 }, { width: 256, height: 128 })).toBe(CELL);
  });

  it('scales the region and margin to cover the same fraction of a sheet of another size', () => {
    // canvas.glsl:653
    const half = atlasTextureOnSheet(CELL, { width: 256, height: 128 }, { width: 128, height: 128 });
    expect([half.region, half.margin]).toEqual([
      { x: 32, y: 32, width: 32, height: 32 },
      { x: 2, y: 2, width: 4, height: 4 },
    ]);
  });
});

describe('atlasCellRect', () => {
  const SHEET = { width: 128, height: 64 };

  it('is the region for an AtlasTexture with no margin', () => {
    const layout = atlasTextureLayout(decodeAtlasTexture({ region: 'Rect2(64, 0, 64, 32)' }), SHEET)!;

    expect(atlasCellRect(layout)).toEqual({ x: 64, y: 0, w: 64, h: 32 });
  });

  it('reaches past the region by the margin, so the region keeps its place inside the cell', () => {
    const layout = atlasTextureLayout(
      decodeAtlasTexture({ region: 'Rect2(64, 0, 64, 32)', margin: 'Rect2(4, 8, 10, 16)' }),
      SHEET
    )!;

    expect(atlasCellRect(layout)).toEqual({ x: 60, y: -8, w: 74, h: 48 });
  });
});

describe('atlasRegionInCell', () => {
  const SHEET = { width: 128, height: 64 };

  it('is the whole cell for an AtlasTexture with no margin', () => {
    const layout = atlasTextureLayout(decodeAtlasTexture({ region: 'Rect2(64, 0, 64, 32)' }), SHEET)!;

    expect(atlasRegionInCell(layout)).toEqual({ x: 0, y: 0, w: 64, h: 32 });
  });

  it('sits at the margin position, at the size of the region', () => {
    const layout = atlasTextureLayout(
      decodeAtlasTexture({ region: 'Rect2(64, 0, 64, 32)', margin: 'Rect2(4, 8, 10, 16)' }),
      SHEET
    )!;

    expect(atlasRegionInCell(layout)).toEqual({ x: 4, y: 8, w: 64, h: 32 });
  });
});
