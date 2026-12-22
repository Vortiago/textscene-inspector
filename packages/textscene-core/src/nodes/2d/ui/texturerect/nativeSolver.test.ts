/**
 * `textureRectMinimumSize` / `textureRectDraw` against Godot 4.6.3 (`scene/gui/texture_rect.cpp`).
 * One non-square texture (320×160) runs through every `expand_mode` and `stretch_mode`, so no
 * driver-axis or offset regression hides behind a square texture's symmetry.
 */

import { describe, expect, it } from 'vitest';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import type { SolveContext } from '../../../../r3f/controls/native/solverRegistry';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { createSolveContext, solveControlTree } from '../../../../r3f/controls/native/controlRectSolver';
// Side-effect import: registers every Control slice's solver, including this type's
// `registerSizeDependentMinimum` (`index.r3f.ts`), so the `solveControlTree` describe
// below runs the real second pass.
import '../../../../r3f/controls/index';
import type { TextureRectProperties } from './types';
import { textureRectMinimumSize, textureRectDraw, textureRectUvWindow } from './nativeSolver';
import { controlNode, solveNode } from '../../../../r3f/controls/native/testing/solveNode';

const TEXTURE = { x: 320, y: 160 };

function node(
  props: Partial<TextureRectProperties>,
  textureSize: { x: number; y: number } | null
): SolveNode {
  return {
    ...solveNode(),
    path: 'Portrait',
    node: controlNode('Portrait', 'TextureRect', { name: 'Portrait', ...props }),
    textureSize,
  };
}

function ctx(): SolveContext {
  return {
    theme: nativeTheme(1),
    measureText: null,
    combinedMinimumSize: () => ({ x: 0, y: 0 }),
  };
}

describe('textureRectMinimumSize (texture_rect.cpp:107-133)', () => {
  it('is the texture size for EXPAND_KEEP_SIZE (0), the Godot default (:110-112)', () => {
    expect(textureRectMinimumSize(node({}, TEXTURE), ctx())).toEqual({ x: 320, y: 160 });
    expect(textureRectMinimumSize(node({ expandMode: 0 }, TEXTURE), ctx())).toEqual({ x: 320, y: 160 });
  });

  // FIT_*_PROPORTIONAL divides by the size, and the NaN would spread into every sibling's rect.
  it('is a finite size for a texture that reports size 0', () => {
    for (const expandMode of [0, 1, 2, 3, 4, 5]) {
      expect(textureRectMinimumSize(node({ expandMode }, { x: 0, y: 0 }), ctx())).toEqual({ x: 0, y: 0 });
    }
  });

  it('is (0, 0) for EXPAND_IGNORE_SIZE (1) (:113-115)', () => {
    expect(textureRectMinimumSize(node({ expandMode: 1 }, TEXTURE), ctx())).toEqual({ x: 0, y: 0 });
  });

  it('FIT_WIDTH (2) names WIDTH as the driven axis — height stays 0 (:116-118)', () => {
    expect(textureRectMinimumSize(node({ expandMode: 2 }, TEXTURE), ctx())).toEqual({ x: 160, y: 0 });
  });

  it('FIT_HEIGHT (4) names HEIGHT as the driven axis — width stays 0 (:123-125)', () => {
    expect(textureRectMinimumSize(node({ expandMode: 4 }, TEXTURE), ctx())).toEqual({ x: 0, y: 320 });
  });

  it(
    'FIT_WIDTH and FIT_HEIGHT disagree on which axis is 0 (the driver-axis divergence ' +
      "comparison.md documents against DOM's symmetric `aspect-ratio: 1/1` for both)",
    () => {
      const fitWidth = textureRectMinimumSize(node({ expandMode: 2 }, TEXTURE), ctx());
      const fitHeight = textureRectMinimumSize(node({ expandMode: 4 }, TEXTURE), ctx());
      expect(fitWidth).not.toEqual(fitHeight);
      expect(fitWidth.y).toBe(0);
      expect(fitHeight.x).toBe(0);
    }
  );

  it("FIT_WIDTH_PROPORTIONAL (3) collapses to the texture's own width on the driven axis (:119-122)", () => {
    // Size2(get_size().y * (tex.w/tex.h), 0); substituting textureSize.y for
    // the unavailable get_size().y: 160 * (320/160) = 320 = textureSize.x.
    expect(textureRectMinimumSize(node({ expandMode: 3 }, TEXTURE), ctx())).toEqual({ x: 320, y: 0 });
  });

  it("FIT_HEIGHT_PROPORTIONAL (5) collapses to the texture's own height on the driven axis (:126-129)", () => {
    // Size2(0, get_size().x * (tex.h/tex.w)); substituting textureSize.x:
    // 320 * (160/320) = 160 = textureSize.y.
    expect(textureRectMinimumSize(node({ expandMode: 5 }, TEXTURE), ctx())).toEqual({ x: 0, y: 160 });
  });

  it('contributes nothing before the texture has resolved (SolveNode.textureSize === null)', () => {
    expect(textureRectMinimumSize(node({ expandMode: 0 }, null), ctx())).toEqual({ x: 0, y: 0 });
    expect(textureRectMinimumSize(node({ expandMode: 3 }, null), ctx())).toEqual({ x: 0, y: 0 });
  });
});

describe('textureRectMinimumSize — SolveContext.tentativeRect closes the self-reference (texture_rect.cpp:116-129)', () => {
  function ctxWithTentative(rect: { x: number; y: number; w: number; h: number }): SolveContext {
    return { ...ctx(), tentativeRect: () => rect };
  }

  it("FIT_WIDTH (2) reads get_size().y from the tentative rect's OWN height, not the texture's (:116-118)", () => {
    // Godot: Size2(get_size().y, 0). The tentative rect's height (500) is not
    // the texture's height (160), which proves the real value wins.
    const result = textureRectMinimumSize(
      node({ expandMode: 2 }, TEXTURE),
      ctxWithTentative({ x: 0, y: 0, w: 10, h: 500 })
    );
    expect(result).toEqual({ x: 500, y: 0 });
  });

  it("FIT_HEIGHT (4) reads get_size().x from the tentative rect's OWN width, not the texture's (:123-125)", () => {
    const result = textureRectMinimumSize(
      node({ expandMode: 4 }, TEXTURE),
      ctxWithTentative({ x: 0, y: 0, w: 500, h: 10 })
    );
    expect(result).toEqual({ x: 0, y: 500 });
  });

  it("FIT_WIDTH_PROPORTIONAL (3) scales the tentative height by the texture's own aspect ratio (:119-122)", () => {
    // ratio = tex.w/tex.h = 320/160 = 2; Size2(get_size().y * ratio, 0).
    const result = textureRectMinimumSize(
      node({ expandMode: 3 }, TEXTURE),
      ctxWithTentative({ x: 0, y: 0, w: 10, h: 50 })
    );
    expect(result).toEqual({ x: 100, y: 0 });
  });

  it("FIT_HEIGHT_PROPORTIONAL (5) scales the tentative width by the texture's own aspect ratio (:126-129)", () => {
    // ratio = tex.h/tex.w = 160/320 = 0.5; Size2(0, get_size().x * ratio).
    const result = textureRectMinimumSize(
      node({ expandMode: 5 }, TEXTURE),
      ctxWithTentative({ x: 0, y: 0, w: 50, h: 10 })
    );
    expect(result).toEqual({ x: 0, y: 25 });
  });

  // `TextureRect.get_minimum_size()` in Godot 4.6.3, for a PlaceholderTexture2D in a control 90 px high.
  it.each([
    [{ x: -48, y: 32 }, [-48, 90, -135]],
    [{ x: 48, y: -32 }, [48, 90, -135]],
    [{ x: -48, y: -32 }, [-48, 90, 135]],
    [{ x: 0, y: 0 }, [0, 90, 0]],
    [{ x: 0, y: 32 }, [0, 90, 0]],
  ])('is as wide as Godot says for a texture of size %o', (size, widths) => {
    const tall = ctxWithTentative({ x: 0, y: 0, w: 0, h: 90 });
    const width = (expandMode: number) => textureRectMinimumSize(node({ expandMode }, size), tall).x;
    expect([width(0), width(2), width(3)]).toEqual(widths);
  });

  it('EXPAND_KEEP_SIZE (0) and EXPAND_IGNORE_SIZE (1) never consult the tentative rect at all', () => {
    const withTentative = ctxWithTentative({ x: 0, y: 0, w: 999, h: 999 });
    expect(textureRectMinimumSize(node({ expandMode: 0 }, TEXTURE), withTentative)).toEqual({
      x: 320,
      y: 160,
    });
    expect(textureRectMinimumSize(node({ expandMode: 1 }, TEXTURE), withTentative)).toEqual({ x: 0, y: 0 });
  });

  it("an absent tentativeRect() reading (undefined) falls back to the texture's own size, exactly like a ctx with no tentativeRect at all", () => {
    const ctxUndefinedTentative: SolveContext = { ...ctx(), tentativeRect: () => undefined };
    const withField = textureRectMinimumSize(node({ expandMode: 2 }, TEXTURE), ctxUndefinedTentative);
    const withoutField = textureRectMinimumSize(node({ expandMode: 2 }, TEXTURE), ctx());
    expect(withField).toEqual(withoutField);
    expect(withField).toEqual({ x: 160, y: 0 });
  });
});

describe('solveControlTree — the real two-pass solve closes the self-reference end-to-end', () => {
  const VIEWPORT: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };

  it('registers TextureRect as size-dependent, so a lone TextureRect tree still needs no second pass to see the SAME number', () => {
    // Zero-width anchors (raw w=0) and a fixed height (500, from anchorBottom): the first
    // pass floors width from the texture's height (160), the second from the real height (500).
    const root = node({ expandMode: 2, anchorBottom: 1, offsetBottom: -148 }, TEXTURE);
    const solved = solveControlTree([root], VIEWPORT, createSolveContext(nativeTheme(1)));

    // FIT_WIDTH: minSize.x = get_size().y. The anchored height (500), not the texture's
    // (160), proves the second pass's `tentativeRect` fed the real value in.
    expect(solved.get('Portrait')?.rect).toEqual({ x: 0, y: 0, w: 500, h: 500 });
  });

  it('a tree with no TextureRect at all is unaffected (single pass, unchanged rects)', () => {
    const plain: SolveNode = {
      ...solveNode(),
      path: 'Plain',
      node: controlNode('Plain', 'Control', { name: 'Plain', anchorRight: 1, anchorBottom: 1 }),
    };
    const solved = solveControlTree([plain], VIEWPORT, createSolveContext(nativeTheme(1)));
    expect(solved.get('Plain')?.rect).toEqual(VIEWPORT);
  });
});

/** The size an unset ViewportTexture reports (`viewport.cpp:156-160`), which still samples its placeholder. */
describe('textureRectDraw — a texture that reports size 0', () => {
  const RECT = { x: 200, y: 200 };
  const ZERO = { x: 0, y: 0 };

  it('draws nothing under STRETCH_KEEP and STRETCH_KEEP_CENTERED, which draw at the texture size (:53-58)', () => {
    expect(textureRectDraw(RECT, ZERO, 2).size).toEqual(ZERO);
    expect(textureRectDraw(RECT, ZERO, 3).size).toEqual(ZERO);
  });

  it('fills the rect under STRETCH_SCALE and STRETCH_TILE, which ignore the texture size (:46-52)', () => {
    expect(textureRectDraw(RECT, ZERO, 0).size).toEqual(RECT);
    expect(textureRectDraw(RECT, ZERO, 1)).toMatchObject({ size: RECT, tile: true });
  });
});

describe('textureRectDraw (texture_rect.cpp:33-100, NOTIFICATION_DRAW)', () => {
  const RECT = { x: 300, y: 100 }; // 3:1, not the texture's 2:1 aspect.

  it('STRETCH_SCALE (0): the full control rect, no crop, no tile (:46-48)', () => {
    expect(textureRectDraw(RECT, TEXTURE, 0)).toEqual({
      offset: { x: 0, y: 0 },
      size: { x: 300, y: 100 },
      region: undefined,
      tile: false,
    });
  });

  it('undefined stretch_mode defaults to SCALE (Godot default `stretch_mode = STRETCH_SCALE`, texture_rect.h:63)', () => {
    expect(textureRectDraw(RECT, TEXTURE, undefined)).toEqual(textureRectDraw(RECT, TEXTURE, 0));
  });

  it('STRETCH_TILE (1): the full control rect, tile=true (:49-52)', () => {
    expect(textureRectDraw(RECT, TEXTURE, 1)).toEqual({
      offset: { x: 0, y: 0 },
      size: { x: 300, y: 100 },
      region: undefined,
      tile: true,
    });
  });

  it("STRETCH_KEEP (2): the texture's intrinsic size, top-left (:53-55)", () => {
    expect(textureRectDraw(RECT, TEXTURE, 2)).toEqual({
      offset: { x: 0, y: 0 },
      size: { x: 320, y: 160 },
      region: undefined,
      tile: false,
    });
  });

  it("STRETCH_KEEP_CENTERED (3): the texture's intrinsic size, centered — offset can go negative (:56-59)", () => {
    // offset = (get_size() - texture->get_size()) / 2 = ((300,100)-(320,160))/2 = (-10,-30).
    expect(textureRectDraw(RECT, TEXTURE, 3)).toEqual({
      offset: { x: -10, y: -30 },
      size: { x: 320, y: 160 },
      region: undefined,
      tile: false,
    });
  });

  it('STRETCH_KEEP_ASPECT (4): fits height, no centering — top-left offset (:60-78, mode != CENTERED)', () => {
    // tex_width = 320 * 100/160 = 200 (<= 300, no re-clamp); tex_height = 100.
    expect(textureRectDraw(RECT, TEXTURE, 4)).toEqual({
      offset: { x: 0, y: 0 },
      size: { x: 200, y: 100 },
      region: undefined,
      tile: false,
    });
  });

  it('STRETCH_KEEP_ASPECT_CENTERED (5): the same fit, centered on the unused axis (:60-78, CENTERED branch)', () => {
    // offset.x += (300-200)/2 = 50; offset.y += (100-100)/2 = 0.
    expect(textureRectDraw(RECT, TEXTURE, 5)).toEqual({
      offset: { x: 50, y: 0 },
      size: { x: 200, y: 100 },
      region: undefined,
      tile: false,
    });
  });

  it('STRETCH_KEEP_ASPECT TRUNCATES the fitted extent — `int tex_width`/`int tex_height` (:63-64)', () => {
    // A 100x30 texture in a 200x20 rect: tex_width = 100*20/30 = 66.67, which
    // `int tex_width` narrows to 66. The CENTERED offset stays fractional:
    // `offset` is a `Point2` and its halving is float division (:72-73).
    expect(textureRectDraw({ x: 200, y: 20 }, { x: 100, y: 30 }, 5)).toEqual({
      offset: { x: 67, y: 0 },
      size: { x: 66, y: 20 },
      region: undefined,
      tile: false,
    });
  });

  it('STRETCH_KEEP_ASPECT re-clamps to width when the height-driven fit overshoots it (:66-69)', () => {
    // A rect taller relative to the texture than KEEP_ASPECT above: 100x150,
    // same 320x160 texture. tex_width = 320*150/160 = 300 > 100 (rect width)
    // → re-clamp: tex_width = 100; tex_height = 160*100/320 = 50.
    expect(textureRectDraw({ x: 100, y: 150 }, TEXTURE, 4)).toEqual({
      offset: { x: 0, y: 0 },
      size: { x: 100, y: 50 },
      region: undefined,
      tile: false,
    });
  });

  it('STRETCH_KEEP_ASPECT_COVERED (6): draws the full rect, cropping a texture-space region (:79-89)', () => {
    // scale_size = (300/320, 100/160) = (0.9375, 0.625); scale = 0.9375 (width-driven).
    // scaled_tex_size = (300, 150); region.position = abs((300-300,150-100)/0.9375)/2 = (0, 80/3);
    // region.size = (300,100)/0.9375 = (320, 320/3).
    const draw = textureRectDraw(RECT, TEXTURE, 6);
    expect(draw.offset).toEqual({ x: 0, y: 0 });
    expect(draw.size).toEqual({ x: 300, y: 100 });
    expect(draw.tile).toBe(false);
    expect(draw.region?.x).toBeCloseTo(0);
    expect(draw.region?.y).toBeCloseTo(80 / 3);
    expect(draw.region?.w).toBeCloseTo(320);
    expect(draw.region?.h).toBeCloseTo(320 / 3);
  });

  it('degrades to STRETCH_SCALE-shaped output for a zero-dimension texture (defensive, no NaN/Infinity)', () => {
    const draw = textureRectDraw(RECT, { x: 0, y: 160 }, 4);
    expect(Number.isFinite(draw.size.x)).toBe(true);
    expect(Number.isFinite(draw.size.y)).toBe(true);
  });
});

describe('textureRectDraw — a PlaceholderTexture2D of negative size', () => {
  const RECT = { x: 300, y: 100 };

  it('keeps the signed size, which mirrors, under STRETCH_KEEP and STRETCH_KEEP_CENTERED (:53-58)', () => {
    expect(textureRectDraw(RECT, { x: -48, y: 32 }, 2)).toMatchObject({
      offset: { x: 0, y: 0 },
      size: { x: -48, y: 32 },
    });
    expect(textureRectDraw(RECT, { x: -48, y: 32 }, 3)).toMatchObject({
      offset: { x: 174, y: 34 },
      size: { x: -48, y: 32 },
    });
  });

  it('fits the signed aspect under STRETCH_KEEP_ASPECT (:59-77)', () => {
    expect(textureRectDraw(RECT, { x: -48, y: 32 }, 4).size).toEqual({ x: -150, y: 100 });
  });

  it('draws the whole texture where the covered region has no area (:95-99)', () => {
    // scale = max(300/-48, 100/-32) = -3.125, so the region is (-96, -32) big.
    expect(textureRectDraw(RECT, { x: -48, y: -32 }, 6)).toEqual({
      offset: { x: 0, y: 0 },
      size: RECT,
      region: undefined,
      tile: false,
    });
  });

  it('crops the texture where one negative side leaves the covered region an area (:79-89)', () => {
    // scale = max(300/-48, 100/32) = 3.125. region = (abs(-150-300), 0) / 3.125 / 2, (300, 100) / 3.125.
    expect(textureRectDraw(RECT, { x: -48, y: 32 }, 6).region).toEqual({ x: 72, y: 0, w: 96, h: 32 });
  });
});

describe('textureRectUvWindow (texture_rect.cpp:92-93, `size.width *= hflip ? -1 : 1`, expressed as a UV mirror)', () => {
  const whole = { offset: { x: 0, y: 0 }, size: TEXTURE, tile: false, textureSize: TEXTURE };
  const covered = { ...whole, region: { x: 80, y: 0, w: 160, h: 160 } };

  it('is the identity window for the whole texture with neither flag set', () => {
    expect(textureRectUvWindow(whole, false, false)).toEqual({
      repeat: { x: 1, y: 1 },
      offset: { x: 0, y: 0 },
    });
  });

  it('mirrors U in place for flip_h: a full [0,1] texture maps u=0 to the right edge', () => {
    expect(textureRectUvWindow(whole, true, false)).toEqual({
      repeat: { x: -1, y: 1 },
      offset: { x: 1, y: 0 },
    });
  });

  it('mirrors V in place for flip_v', () => {
    expect(textureRectUvWindow(whole, false, true)).toEqual({
      repeat: { x: 1, y: -1 },
      offset: { x: 0, y: 1 },
    });
  });

  it('flips both axes independently with both flags', () => {
    expect(textureRectUvWindow(whole, true, true)).toEqual({
      repeat: { x: -1, y: -1 },
      offset: { x: 1, y: 1 },
    });
  });

  it('samples the KEEP_ASPECT_COVERED crop region', () => {
    expect(textureRectUvWindow(covered, false, false)).toEqual({
      repeat: { x: 0.5, y: 1 },
      offset: { x: 0.25, y: 0 },
    });
  });

  it('traverses the same crop window in reverse for flip_h, not the whole texture', () => {
    expect(textureRectUvWindow(covered, true, false)).toEqual({
      repeat: { x: -0.5, y: 1 },
      offset: { x: 0.75, y: 0 },
    });
  });

  it("repeats the texture over the drawn size for STRETCH_TILE, from the rect's top-left", () => {
    const draw = { ...textureRectDraw({ x: 300, y: 100 }, TEXTURE, 1), textureSize: TEXTURE };
    const { repeat, offset } = textureRectUvWindow(draw, false, false);
    expect(repeat).toEqual({ x: 0.9375, y: 0.625 });
    expect(offset).toEqual({ x: 0, y: 0.375 });
  });

  it(
    'composed with STRETCH_TILE, mirrors the WHOLE tiled pattern, not a single tile, as Godot flips ' +
      'the destination quad: RepeatWrapping samples a negative coordinate as GLSL `fract()` does',
    () => {
      const draw = { ...textureRectDraw({ x: 300, y: 100 }, TEXTURE, 1), textureSize: TEXTURE };
      const { repeat, offset } = textureRectUvWindow(draw, true, false);
      expect(repeat.x).toBeCloseTo(-0.9375);
      expect(offset.x).toBeCloseTo(0.9375);
      // At the right edge (u=1), unflipped samples column 300 mod 320 = 300, and flipped samples
      // column (300 - 300) mod 320 = 0, that is offset + repeat * 1 = 0.
      expect(offset.x + repeat.x * 1).toBeCloseTo(0);
    }
  );
});
