import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  frameRectPx,
  frameSizePx,
  frameUvWindow,
  pixelSnappedPlacement,
  spriteDestRect,
  spriteWrapMode,
  type SpriteFrameProps,
} from './spriteFrame';

function makeTexture(width = 100, height = 80): THREE.Texture {
  const texture = new THREE.Texture();
  texture.image = { width, height };
  return texture;
}

function baseProps(overrides: Partial<SpriteFrameProps> = {}): SpriteFrameProps {
  return {
    region_enabled: false,
    hframes: 1,
    vframes: 1,
    frame: 0,
    ...overrides,
  };
}

describe('frameUvWindow', () => {
  it('is the full image for a plain full-image sprite', () => {
    const window = frameUvWindow(makeTexture(), baseProps());
    expect(window.repeat).toEqual({ x: 1, y: 1 });
    expect(window.offset).toEqual({ x: 0, y: 0 });
  });

  it("runs past an image that is smaller than the size Godot reports, as Godot's source rect does", () => {
    const window = frameUvWindow(makeTexture(4, 4), baseProps(), { width: 200, height: 120 });
    expect(window.repeat).toEqual({ x: 50, y: 30 });
    expect(window.offset).toEqual({ x: 0, y: -29 });
  });

  it('is the full image before the texture loads', () => {
    const region = { x: 10, y: 20, width: 50, height: 40 };
    const window = frameUvWindow(undefined, baseProps({ region_enabled: true, region_rect: region }));
    expect(window.repeat).toEqual({ x: 1, y: 1 });
  });

  it('never mutates the texture it reads', () => {
    const source = makeTexture();
    frameUvWindow(source, baseProps({ hframes: 4, frame: 2 }));
    expect(source.repeat.x).toBe(1);
    expect(source.offset.x).toBe(0);
  });

  it('windows UVs to a region_rect (image-Y top-left → UV-Y bottom-left)', () => {
    const window = frameUvWindow(
      makeTexture(100, 80),
      baseProps({ region_enabled: true, region_rect: { x: 10, y: 20, width: 50, height: 40 } })
    );
    expect(window.repeat.x).toBeCloseTo(0.5);
    expect(window.repeat.y).toBeCloseTo(0.5);
    expect(window.offset.x).toBeCloseTo(0.1);
    // 1 - (y + h)/imgH = 1 - 60/80
    expect(window.offset.y).toBeCloseTo(0.25);
  });

  it('skips the region when the image has no dimensions', () => {
    const window = frameUvWindow(
      new THREE.Texture(),
      baseProps({ region_enabled: true, region_rect: { x: 10, y: 20, width: 50, height: 40 } })
    );
    expect(window.repeat.x).toBe(1);
    expect(window.offset.x).toBe(0);
  });

  it('selects a sprite-sheet frame from the linear frame index (row 0 at the top)', () => {
    // 4×2 grid, frame 5 → col 1, row 1 (bottom row in UV space).
    const window = frameUvWindow(makeTexture(), baseProps({ hframes: 4, vframes: 2, frame: 5 }));
    expect(window.repeat.x).toBeCloseTo(0.25);
    expect(window.repeat.y).toBeCloseTo(0.5);
    expect(window.offset.x).toBeCloseTo(0.25);
    expect(window.offset.y).toBeCloseTo(0);
  });

  it('lets frame_coords override the linear frame index', () => {
    const window = frameUvWindow(
      makeTexture(),
      baseProps({ hframes: 4, vframes: 2, frame: 5, frame_coords: { x: 3, y: 0 } })
    );
    expect(window.offset.x).toBeCloseTo(0.75);
    expect(window.offset.y).toBeCloseTo(0.5); // row 0 = top half
  });

  it('composes region_rect THEN frame grid (Godot base_rect-then-subdivide)', () => {
    // 100×80 image, region (0,0,100,40) = top half; 5×1 grid, frame 2.
    const window = frameUvWindow(
      makeTexture(100, 80),
      baseProps({
        region_enabled: true,
        region_rect: { x: 0, y: 0, width: 100, height: 40 },
        hframes: 5,
        vframes: 1,
        frame: 2,
      })
    );
    // repeat = region repeat / grid: (1.0/5, 0.5/1)
    expect(window.repeat.x).toBeCloseTo(0.2);
    expect(window.repeat.y).toBeCloseTo(0.5);
    // offset.x = region offset + col × frame width = 0 + 2×0.2
    expect(window.offset.x).toBeCloseTo(0.4);
    // region offset.y (0.5) + region repeat (0.5) − (row+1) × 0.5 = 0.5
    expect(window.offset.y).toBeCloseTo(0.5);
  });
});

describe('frameUvWindow — region_rect larger than its texture', () => {
  /**
   * Godot does not clip an oversized region: `Sprite2D::_get_rects` takes
   * `base_rect = region_rect` and `frame_size = base_rect.size / Size2(hframes, vframes)`,
   * and `Texture2D::get_rect_region` passes it through (scene/resources/texture.cpp).
   * The UV window exceeds 1.0, and only the sampler decides what fills the overrun.
   */
  const oversized = () =>
    baseProps({ region_enabled: true, region_rect: { x: 0, y: 0, width: 200, height: 40 } });

  it('keeps the UV window at the full region — no clipping to the image', () => {
    // 100×80 image, 200-wide region → repeat.x = 2.0, deliberately > 1.
    const window = frameUvWindow(makeTexture(100, 80), oversized());
    expect(window.repeat.x).toBeCloseTo(2);
    expect(window.repeat.y).toBeCloseTo(0.5);
    expect(window.offset.x).toBeCloseTo(0);
    expect(window.offset.y).toBeCloseTo(0.5);
  });

  it('keeps the quad at the full region size (Godot sizes dst_rect from base_rect)', () => {
    // `get_rect()` uses `s = region_rect.size`: the sprite does not shrink to
    // the part of the region the texture covers.
    expect(frameSizePx({ width: 100, height: 80 }, oversized())).toEqual({ width: 200, height: 40 });
  });
});

describe("spriteWrapMode — Godot's own texture_repeat derivation", () => {
  /**
   * `sprite_3d.cpp:163` decides repeat from the frame's UV corners alone, on strict
   * `< 0.0` / `> 1.0` tests, so a window touching the edge clamps. Flips swap the
   * uv pairs (`:154-161`) without moving the bounding box, and our mirrored
   * v-window is symmetric under the test, so this reads the unflipped window.
   */
  it('clamps a plain full-image sprite — the common case', () => {
    expect(spriteWrapMode(frameUvWindow(makeTexture(), baseProps()))).toBe('clamp');
  });

  it('clamps a region that stays inside the texture', () => {
    const props = baseProps({
      region_enabled: true,
      region_rect: { x: 10, y: 20, width: 50, height: 40 },
    });
    expect(spriteWrapMode(frameUvWindow(makeTexture(100, 80), props))).toBe('clamp');
  });

  it('clamps a region covering the texture EXACTLY — the tests are strict', () => {
    const props = baseProps({
      region_enabled: true,
      region_rect: { x: 0, y: 0, width: 100, height: 80 },
    });
    expect(spriteWrapMode(frameUvWindow(makeTexture(100, 80), props))).toBe('clamp');
  });

  it('repeats a region overrunning the far edge', () => {
    const props = baseProps({
      region_enabled: true,
      region_rect: { x: 0, y: 0, width: 200, height: 40 },
    });
    expect(spriteWrapMode(frameUvWindow(makeTexture(100, 80), props))).toBe('repeat');
  });

  it('repeats a region starting before the texture origin', () => {
    const props = baseProps({
      region_enabled: true,
      region_rect: { x: -10, y: 0, width: 50, height: 40 },
    });
    expect(spriteWrapMode(frameUvWindow(makeTexture(100, 80), props))).toBe('repeat');
  });

  it('clamps a sprite-sheet frame, which only ever subdivides the base rect', () => {
    const props = baseProps({ hframes: 3, vframes: 2, frame: 4 });
    expect(spriteWrapMode(frameUvWindow(makeTexture(90, 80), props))).toBe('clamp');
  });

  it('clamps before the image has loaded, where no window can be computed', () => {
    const props = baseProps({
      region_enabled: true,
      region_rect: { x: 0, y: 0, width: 200, height: 40 },
    });
    expect(spriteWrapMode(frameUvWindow(undefined, props))).toBe('clamp');
    expect(spriteWrapMode(frameUvWindow(new THREE.Texture(), props))).toBe('clamp');
  });
});

describe('frameSizePx', () => {
  it('falls back to 1×1 without a texture', () => {
    expect(frameSizePx(undefined, baseProps())).toEqual({ width: 1, height: 1 });
  });

  it('returns the full image size for a plain sprite', () => {
    expect(frameSizePx({ width: 100, height: 80 }, baseProps())).toEqual({ width: 100, height: 80 });
  });

  it('returns the region size when region_enabled', () => {
    const size = frameSizePx(
      { width: 100, height: 80 },
      baseProps({ region_enabled: true, region_rect: { x: 10, y: 20, width: 50, height: 40 } })
    );
    expect(size).toEqual({ width: 50, height: 40 });
  });

  it('subdivides the base rect by the frame grid (region + frames compose)', () => {
    const size = frameSizePx(
      { width: 100, height: 80 },
      baseProps({
        region_enabled: true,
        region_rect: { x: 0, y: 0, width: 100, height: 40 },
        hframes: 5,
        vframes: 2,
      })
    );
    expect(size).toEqual({ width: 20, height: 20 });
  });
});

describe('frameRectPx', () => {
  it('is the full image for a plain sprite', () => {
    expect(frameRectPx({ width: 100, height: 80 }, baseProps())).toEqual({ x: 0, y: 0, w: 100, h: 80 });
  });

  it('is the region when region_enabled', () => {
    const rect = frameRectPx(
      { width: 100, height: 80 },
      baseProps({ region_enabled: true, region_rect: { x: 10, y: 20, width: 50, height: 40 } })
    );
    expect(rect).toEqual({ x: 10, y: 20, w: 50, h: 40 });
  });

  it('is the cell of the frame grid over the region, rows counted from the top', () => {
    const rect = frameRectPx(
      { width: 100, height: 80 },
      baseProps({
        region_enabled: true,
        region_rect: { x: 10, y: 20, width: 50, height: 40 },
        hframes: 5,
        vframes: 2,
        frame: 7,
      })
    );
    expect(rect).toEqual({ x: 30, y: 40, w: 10, h: 20 });
  });
});

describe('pixelSnappedPlacement', () => {
  const rectOf = (placement: Parameters<typeof pixelSnappedPlacement>[0]) =>
    spriteDestRect(47, 48, pixelSnappedPlacement(placement, 47, 48));

  it('draws an odd centred frame from a whole pixel, halves up (sprite_2d.cpp:113-120)', () => {
    const placement = { centered: true, offset: { x: 0, y: 0.3 }, flip_h: false, flip_v: false };
    expect(rectOf(placement)).toEqual({ x: -23, y: -24, w: 47, h: 48 });
  });

  it('keeps the flips, which mirror the snapped rect in place', () => {
    const placement = { centered: false, offset: { x: 0.5, y: -0.5 }, flip_h: true, flip_v: true };
    expect(rectOf(placement)).toEqual({ x: 1, y: 0, w: -47, h: -48 });
  });

  it('keeps a frame that already starts on a whole pixel', () => {
    const placement = { centered: true, offset: { x: 0.5, y: 0 }, flip_h: false, flip_v: false };
    expect(rectOf(placement)).toEqual({ x: -23, y: -24, w: 47, h: 48 });
  });
});
