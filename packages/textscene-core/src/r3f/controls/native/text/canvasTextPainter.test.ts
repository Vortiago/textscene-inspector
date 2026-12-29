import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  canvasGlyphRects,
  computeCanvasTextCanvasLayout,
  drawnExtentPx,
  buildCanvasGlyphQuadArrays,
  createCanvasTextMaterial,
  glyphSpanReader,
  MAX_RASTER_SIDE_PX,
  originPhase,
  paintGlyphCells,
  paintWholeRun,
  rasterBlockPx,
  rasterPadsPx,
  type CanvasTextCanvasLayout,
} from './canvasTextPainter';
import { plainCanvasLayout } from './canvasTextPainter.testkit';
import { getFontAscentPx, withVariation, type OpentypeCoordinates } from './fontMetrics';
import type { RunShaping } from './glyphRun';
import { shapeText } from './textLayout';
import { NO_SPACING, withSpacing } from './fontSpacing';
import { createRuntimeFontMetrics } from './runtimeFontMetrics';
import { patchedFragment } from '../../../testing/patchedFragment';
import { mipmappedTexture } from '../../../testing/mipmapBiasUniform';
import { litPixelMaterial } from '../../../lighting2d/testing/litPixelMaterial';
import { AutowrapMode } from '../../../../godot/text/textServerEnums';
import { TRIANGLE_CONTOURS, TRIANGLE_OUTLINES } from '../testing/triangleOutlines';
import { placedGlyphBitmap } from './glyphCoverage';
import type { SfntOutlines } from './sfntOutlines';
import type { GlyphDrawer } from './glyphDrawer';
import type { PenSum } from './glyphPen';
import { VECTOR2_ZERO, type Vector2 } from '../../../../godot/math/vector';

const CANVAS_METRICS = createRuntimeFontMetrics({
  hasGlyph: () => true,
  scalars: { unitsPerEm: 1000, ascent: 800, descent: 200 },
  measureWidthUnits: (text) => text.length * 500,
  cssFontFamily: 'scene-font-test',
});

function layoutFor(text: string, lineSpacingPx = 3, fontMetrics = CANVAS_METRICS) {
  return shapeText(text, {
    fontSizePx: 16,
    boxWidthPx: 0,
    autowrapMode: AutowrapMode.AUTOWRAP_OFF,
    fontMetrics,
    lineSpacingPx,
  });
}

/** The quad of a run over the raster of `canvasLayout`. */
function quadOver(canvasLayout: CanvasTextCanvasLayout, itemOriginPx: Vector2 = VECTOR2_ZERO) {
  return paintWholeRun(layoutFor('AB'), 16, { r: 0, g: 0, b: 0, a: 1 }, 0, canvasLayout, { itemOriginPx })
    .quads;
}

/**
 * Where the raster pixel for content-box x=0 (or y=0) lands in the quad's space:
 * the painter draws at `offsetXPx`/`offsetYPx` on a `canvasWidthPx` x
 * `canvasHeightPx` canvas, and the quad samples that whole canvas.
 */
function contentOriginOnQuad(canvasLayout: ReturnType<typeof computeCanvasTextCanvasLayout>): {
  x: number;
  y: number;
} {
  const { positions } = quadOver(canvasLayout);
  const [left, top] = [positions[0]!, positions[1]!];
  const [right, bottom] = [positions[3]!, positions[7]!];
  const { canvasWidthPx, canvasHeightPx, offsetXPx, offsetYPx } = canvasLayout;
  return {
    x: left + (offsetXPx / canvasWidthPx) * (right - left),
    // The quad has y up, so the top of the content box is its largest y.
    y: -(top + (offsetYPx / canvasHeightPx) * (bottom - top)),
  };
}

describe('rasterPadsPx', () => {
  it('pads an upright fill by the vertical overshoot alone', () => {
    expect(rasterPadsPx(layoutFor('A'), 0, 0)).toEqual({ x: 0, y: 4 });
  });

  it('pads every edge by half the width of a stroke, in whole pixels', () => {
    expect(rasterPadsPx(layoutFor('A'), 0, 5)).toEqual({ x: 3, y: 7 });
  });

  it.each([0.5, -0.5])('pads both sides by the reach of the top row at a skew of %f', (skew) => {
    // Half of the 13 px ascent and the 4 px overshoot: 8.5 px.
    expect(rasterPadsPx(layoutFor('A'), skew, 0)).toEqual({ x: 9, y: 4 });
  });
});

/** A face whose ink fills each 8 px pen box. */
const INKED = createRuntimeFontMetrics({
  hasGlyph: () => true,
  scalars: { unitsPerEm: 1000, ascent: 800, descent: 200 },
  measureWidthUnits: (text) => text.length * 500,
  measureInkUnits: () => ({ left: 0, right: 500, above: 700, below: 0 }),
  cssFontFamily: 'scene-font-span-test',
});
const INKED_LAYOUT = shapeText('AB', {
  fontSizePx: 16,
  boxWidthPx: 0,
  autowrapMode: AutowrapMode.AUTOWRAP_OFF,
  fontMetrics: INKED,
  lineSpacingPx: 0,
});

describe('glyphSpanReader', () => {
  const GLYPH = INKED_LAYOUT.lines[0]!.glyphs[1]!;

  it('spans the ink and the pen box, with the slack of the pen snap', () => {
    expect(glyphSpanReader(INKED_LAYOUT, 0)(GLYPH)).toEqual({ startPx: 8 - 2, endPx: 8 + 8 + 1 });
  });

  it('spans half a raster of a pen box that is wider, which no ink fills', () => {
    const span = glyphSpanReader(INKED_LAYOUT, 0)({ ...GLYPH, advance: 1e9 });
    expect(span).toEqual({ startPx: 6, endPx: 8 + MAX_RASTER_SIDE_PX / 2 + 1 });
  });

  it.each([Infinity, NaN])('is null for a glyph at the pen %d', (x) => {
    expect(glyphSpanReader(INKED_LAYOUT, 0)({ ...GLYPH, x })).toBeNull();
  });
});

describe('drawnExtentPx', () => {
  it('spans the ink of every glyph, from the first to the last', () => {
    // Each glyph is 8 px wide, with a slack of 2 px on its left and 1 px on its right.
    expect(drawnExtentPx(INKED_LAYOUT, 0)).toEqual({ startPx: -2, endPx: 2 * 8 + 1 });
  });

  it('spans the width of a layout with no glyph', () => {
    expect(drawnExtentPx({ ...layoutFor('AB'), lines: [] }, 0)).toEqual({ startPx: 0, endPx: 16 });
  });

  it('spans nothing for a layout with no glyph and no finite width', () => {
    expect(drawnExtentPx({ ...layoutFor('AB'), lines: [], widthPx: NaN }, 0)).toEqual({
      startPx: 0,
      endPx: 0,
    });
  });
});

describe('computeCanvasTextCanvasLayout', () => {
  // A glyph's ink can pass its pen box by a side bearing, as a `j` does left of the line start.
  it('reaches one ascent and the pen snap past each end of the glyphs of a face that measures no ink, and keeps the content box at the quad origin', () => {
    const layout = layoutFor('AB');
    const canvasLayout = plainCanvasLayout(layout, 0);
    const reachPx = layout.baselineOffsetPx;
    const inkLeftPx = Math.floor(-reachPx - 2);
    expect(canvasLayout.offsetXPx).toBe(-inkLeftPx);
    expect(canvasLayout.canvasWidthPx).toBe(Math.ceil(layout.widthPx + reachPx + 1 - inkLeftPx));
    expect(contentOriginOnQuad(canvasLayout).x).toBeCloseTo(0, 6);
  });

  describe('with a mip chain', () => {
    const canvasLayout = computeCanvasTextCanvasLayout(
      layoutFor('AB'),
      0,
      0,
      VECTOR2_ZERO,
      rasterBlockPx(true)
    );

    it('starts at a block at or before the ink, and keeps the content box at the quad origin', () => {
      const tight = plainCanvasLayout(layoutFor('AB'), 0);
      expect(canvasLayout.offsetXPx % 64).toBe(0);
      expect(canvasLayout.offsetXPx).toBeGreaterThanOrEqual(tight.offsetXPx);
      expect(contentOriginOnQuad(canvasLayout).x).toBeCloseTo(0, 6);
    });

    it('is whole blocks wide and high', () => {
      expect([canvasLayout.canvasWidthPx % 64, canvasLayout.canvasHeightPx % 64]).toEqual([0, 0]);
    });
  });

  it("reaches a face's own ascent where it passes the line's baseline offset", () => {
    const layout = layoutFor('AB');
    const lowBaseline = { ...layout, baselineOffsetPx: 1 };
    const glyph = layout.lines[0]!.glyphs[0]!;
    const inkLeftPx = Math.floor(-getFontAscentPx(glyph.fontMetrics, glyph.fontSizePx) - 2);
    expect(plainCanvasLayout(lowBaseline, 0).offsetXPx).toBe(-inkLeftPx);
  });

  // A fallback face's run draws at the line's baseline, which the taller first face sets.
  it("reaches the line's ascent past a glyph of a shorter fallback face", () => {
    const shortFace = createRuntimeFontMetrics({
      hasGlyph: (ch) => ch === '一',
      scalars: { unitsPerEm: 1000, ascent: 100, descent: 100 },
      measureWidthUnits: (text) => text.length * 1000,
      cssFontFamily: 'short-fallback-test',
    });
    const firstFace = createRuntimeFontMetrics({
      hasGlyph: (ch) => ch !== '一',
      scalars: { unitsPerEm: 1000, ascent: 800, descent: 200 },
      measureWidthUnits: (text) => text.length * 500,
      cssFontFamily: 'tall-first-face-test',
    });
    const layout = shapeText('A一', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontMetrics: { ...firstFace, fallbacks: [shortFace] },
      lineSpacingPx: 0,
    });
    const line = layout.lines[0]!;
    const fallbackGlyph = line.glyphs.find((glyph) => glyph.fontMetrics === shortFace)!;
    const fallbackRun = { ...layout, lines: [{ ...line, glyphs: [fallbackGlyph] }] };
    const inkLeftPx = Math.floor(fallbackGlyph.x - layout.baselineOffsetPx - 2);
    const canvasLayout = plainCanvasLayout(fallbackRun, 0);
    expect(canvasLayout.canvasWidthPx).toBe(
      Math.ceil(fallbackGlyph.x + fallbackGlyph.advance + layout.baselineOffsetPx + 1 - inkLeftPx)
    );
  });

  // A trimmed AUTO right-to-left fill draws past the trimmed width it reports (text_server.cpp:1744).
  it('ends the raster past the glyphs, not the layout width', () => {
    const layout = layoutFor('AB');
    const line = layout.lines[0]!;
    const narrowed = { ...layout, widthPx: 8, lines: [{ ...line, widthPx: 8 }] };
    expect(plainCanvasLayout(narrowed, 0).canvasWidthPx).toBe(plainCanvasLayout(layout, 0).canvasWidthPx);
  });

  // A fallback face's own run starts where its first glyph is on the line (`faceLayouts.ts`).
  it('starts the raster one ascent left of the first glyph of a run that starts mid-line', () => {
    const layout = layoutFor('ABCDEFGH');
    const line = layout.lines[0]!;
    const firstIndex = line.glyphs.findIndex((glyph) => glyph.x > 2 * layout.baselineOffsetPx);
    expect(firstIndex).toBeGreaterThan(0);
    const shifted = { ...layout, lines: [{ ...line, glyphs: line.glyphs.slice(firstIndex) }] };
    const reachPx = layout.baselineOffsetPx;
    const inkLeftPx = Math.floor(line.glyphs[firstIndex]!.x - reachPx - 2);
    const canvasLayout = plainCanvasLayout(shifted, 0);
    expect(canvasLayout.canvasWidthPx).toBe(Math.ceil(layout.widthPx + reachPx + 1 - inkLeftPx));
    expect(contentOriginOnQuad(canvasLayout).x).toBeCloseTo(0, 6);
  });

  it('reaches no further at a large line spacing, which moves no ink', () => {
    const tight = plainCanvasLayout(layoutFor('AB', 0), 0.3);
    const loose = plainCanvasLayout(layoutFor('AB', 2000), 0.3);
    expect(loose.offsetXPx).toBe(tight.offsetXPx);
    expect(loose.canvasWidthPx).toBe(tight.canvasWidthPx);
  });

  it("bounds the raster by a face's measured ink, with the pen box inside it", () => {
    // A `j`-like glyph whose ink reaches 100 units left of its pen and 300 right, at 16 px over 1000 units.
    const measured = createRuntimeFontMetrics({
      hasGlyph: () => true,
      scalars: { unitsPerEm: 1000, ascent: 800, descent: 200 },
      measureWidthUnits: (text) => text.length * 500,
      measureInkUnits: () => ({ left: 100, right: 300, above: 700, below: 0 }),
      cssFontFamily: 'scene-font-ink-test',
    });
    const layout = shapeText('jj', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontMetrics: measured,
      lineSpacingPx: 0,
    });
    const canvasLayout = plainCanvasLayout(layout, 0);
    // 100 units at 16 px is 1.6 px left of the first pen, and the second glyph's pen box ends the ink.
    // The pen snap and the hinting take 2 px on the left and 1 px on the right: floor(-3.6) is -4,
    // and 16 + 1 + 4 is 21.
    expect(canvasLayout.offsetXPx).toBe(4);
    expect(canvasLayout.canvasWidthPx).toBe(21);
  });

  // The triangle of `TRIANGLE_CONTOURS` spans x from 1 px to 5 px, inside each 8 px pen box.
  it('bounds the raster by the contours a glyph draws, for any face that carries outlines', () => {
    const layout = carrying(layoutFor('AB'), 0, outlinesStub().outlines);
    const canvasLayout = plainCanvasLayout(layout, 0);
    // The pen boxes span 0 px to 16 px, and the slack adds 2 px on the left and 1 px on the right.
    expect(canvasLayout.offsetXPx).toBe(2);
    expect(canvasLayout.canvasWidthPx).toBe(19);
  });

  it('reaches the contour of a glyph that passes its pen box on each side', () => {
    const wideContours = {
      ...TRIANGLE_CONTOURS,
      points: TRIANGLE_CONTOURS.points.map((point, i) => ({ ...point, x: [-3.5, 20, 3][i]! })),
    };
    const outlines: SfntOutlines = { glyphIndex: () => 7, glyphContours: () => wideContours };
    const canvasLayout = plainCanvasLayout(carrying(layoutFor('A'), 0, outlines), 0);
    // floor(-3.5 - 2) is -6, and 20 + 1 + 6 is 27.
    expect(canvasLayout.offsetXPx).toBe(6);
    expect(canvasLayout.canvasWidthPx).toBe(27);
  });

  // `measureText` measures the default instance, which the outlines of another instance can pass.
  it('bounds a face drawn at an instance by the contours of that instance, not its measured ink', () => {
    const measured = createRuntimeFontMetrics({
      hasGlyph: () => true,
      scalars: { unitsPerEm: 1000, ascent: 800, descent: 200 },
      measureWidthUnits: (text) => text.length * 500,
      measureInkUnits: () => ({ left: 900, right: 900, above: 700, below: 0 }),
      cssFontFamily: 'scene-font-instance-ink-test',
    });
    const { outlines, glyphContours } = instanceOutlinesStub();
    const layout = shapeText('jj', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontMetrics: withVariation(measured, { opentype: MONO_INSTANCE, outlines }),
      lineSpacingPx: 0,
    });
    expect(plainCanvasLayout(layout, 0).offsetXPx).toBe(2);
    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 0, skew: 0, opentype: MONO_INSTANCE });
  });

  it.each([
    ['draws no text', { ...CANVAS_METRICS, cssFontFamily: undefined }],
    ['the browser can draw', CANVAS_METRICS],
  ])('spans the pen box alone for a glyph with no contour on a face with outlines that %s', (_, face) => {
    const outlines: SfntOutlines = { glyphIndex: () => 7, glyphContours: () => null };
    const layout = shapeText('AB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontMetrics: withVariation(face, { outlines }),
      lineSpacingPx: 0,
    });
    const canvasLayout = plainCanvasLayout(layout, 0);
    expect(canvasLayout.offsetXPx).toBe(2);
    expect(canvasLayout.canvasWidthPx).toBe(19);
  });

  // The bundled face while its outlines load: it draws nothing, so nothing reaches past a pen box.
  it('spans the pen boxes alone on a face with no outlines and no CSS family', () => {
    const layout = { ...layoutFor('AB', 0), fontMetrics: { ...CANVAS_METRICS, cssFontFamily: undefined } };
    const canvasLayout = plainCanvasLayout(layout, 0);
    expect(canvasLayout.offsetXPx).toBe(2);
    expect(canvasLayout.canvasWidthPx).toBe(19);
  });

  // A space, a line break or a hex-code box draws no glyph of its own on any painter, so the
  // browser painter's ascent reach is not its reach.
  it.each([
    ['a space', ' ', CANVAS_METRICS],
    ['a hex-code box', 'A', { ...CANVAS_METRICS, hasGlyph: () => false }],
  ])('spans the pen box alone for %s on a face the browser draws', (_, text, fontMetrics) => {
    const layout = shapeText(text, {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontMetrics,
      lineSpacingPx: 0,
    });
    const [glyph] = layout.lines[0]!.glyphs;
    const canvasLayout = plainCanvasLayout(layout, 0);
    expect(canvasLayout.offsetXPx).toBe(2);
    expect(canvasLayout.canvasWidthPx).toBe(Math.ceil(glyph!.advance) + 3);
  });

  // A stroke widens the vertical pad past `INK_OVERSHOOT_PX`, so the top row shears further.
  it('pads a sheared raster by the shear of its top row', () => {
    const layout = layoutFor('AB');
    const strokeWidthPx = 8;
    const straight = plainCanvasLayout(layout, 0, strokeWidthPx);
    const skewed = plainCanvasLayout(layout, 0.3, strokeWidthPx);
    expect(skewed.offsetXPx - straight.offsetXPx).toBe(
      Math.ceil(0.3 * (layout.baselineOffsetPx + straight.offsetYPx))
    );
  });

  it('pads a sheared raster at a line spacing that takes the pitch below zero', () => {
    const layout = layoutFor('AB', -100);
    const straight = plainCanvasLayout(layout, 0);
    expect(plainCanvasLayout(layout, 0.3).offsetXPx).toBeGreaterThan(straight.offsetXPx);
  });

  it('widens by the origin phase, which carries the content that far right of the quad', () => {
    const layout = layoutFor('AB');
    const canvasLayout = plainCanvasLayout(layout, 0, 0, { x: 0.25, y: 0 });
    const reachPx = layout.baselineOffsetPx;
    const inkLeftPx = Math.floor(-reachPx - 2);
    expect(canvasLayout.canvasWidthPx).toBe(Math.ceil(layout.widthPx + reachPx + 1 - inkLeftPx + 0.25));
  });

  it('a nonzero skew widens the canvas symmetrically to fit the sheared ink, and offsets content by the same pad', () => {
    const layout = layoutFor('AB');
    const straight = plainCanvasLayout(layout, 0);
    const skewed = plainCanvasLayout(layout, 0.3);
    const padPx = skewed.offsetXPx - straight.offsetXPx;
    expect(padPx).toBeGreaterThan(0);
    // Symmetric: padding added equally left/right.
    expect(skewed.canvasWidthPx - straight.canvasWidthPx).toBe(2 * padPx);
  });

  // A fractional pad puts each texel between two screen pixels, and the linear filter then thins
  // every edge: an emboldened 32 px run drew 3% less ink than Godot.
  it('pads by whole pixels, so each texel of the raster lands on a screen pixel', () => {
    const emboldened = shapeText('AB', {
      fontSizePx: 32,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontMetrics: withVariation(CANVAS_METRICS, { embolden: 1.8 }),
      lineSpacingPx: 3,
    });
    const canvasLayout = plainCanvasLayout(emboldened, 0.3, 1.5);
    expect(Number.isInteger(canvasLayout.offsetXPx)).toBe(true);
    expect(Number.isInteger(canvasLayout.offsetYPx)).toBe(true);
  });

  it('pads each edge by the whole pixels a baseline offset moves the glyphs off their line', () => {
    const shapedAt = (baselineOffset: number) =>
      shapeText('AB', {
        fontSizePx: 32,
        boxWidthPx: 0,
        autowrapMode: AutowrapMode.AUTOWRAP_OFF,
        fontMetrics: withSpacing(CANVAS_METRICS, { spacing: NO_SPACING, baselineOffset }),
        lineSpacingPx: 0,
      });
    const shiftPx = Math.abs(shapedAt(-0.35).lines[0]!.glyphs[0]!.yOffset!);
    const plain = plainCanvasLayout(shapedAt(0), 0);
    expect(plainCanvasLayout(shapedAt(-0.35), 0).offsetYPx - plain.offsetYPx).toBe(Math.ceil(shiftPx));
  });

  it('sizes the raster as an unshifted one and places no glyph at an infinite baseline offset', () => {
    const shapedAt = (baselineOffset: number) =>
      shapeText('AB', {
        fontSizePx: 32,
        boxWidthPx: 0,
        autowrapMode: AutowrapMode.AUTOWRAP_OFF,
        fontMetrics: withSpacing(CANVAS_METRICS, { spacing: NO_SPACING, baselineOffset }),
        lineSpacingPx: 0,
      });
    const infinite = shapedAt(Infinity);
    const canvasLayout = plainCanvasLayout(infinite, 0);
    expect(canvasLayout).toEqual(plainCanvasLayout(shapedAt(0), 0));
    expect(canvasGlyphRects(infinite, 32, 0, canvasLayout)).toEqual([]);
  });

  it.each([Infinity, NaN])('spans and places the glyphs before a tab to a stop at %d alone', (stop) => {
    const shapedAs = (text: string) =>
      shapeText(text, {
        fontSizePx: 16,
        boxWidthPx: 0,
        autowrapMode: AutowrapMode.AUTOWRAP_OFF,
        fontMetrics: CANVAS_METRICS,
        lineSpacingPx: 3,
        tabStopsPx: [stop],
      });
    const [tabbed, plain] = [shapedAs('A\tB'), shapedAs('A')];
    const canvasLayout = plainCanvasLayout(tabbed, 0);
    expect(canvasLayout).toEqual(plainCanvasLayout(plain, 0));
    expect(canvasGlyphRects(tabbed, 16, 0, canvasLayout)).toEqual(
      canvasGlyphRects(plain, 16, 0, canvasLayout)
    );
  });

  it('sizes a raster and places no glyph where an infinite tab stop comes first', () => {
    const layout = shapeText('\tB', {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontMetrics: CANVAS_METRICS,
      lineSpacingPx: 3,
      tabStopsPx: [Infinity],
    });
    const canvasLayout = plainCanvasLayout(layout, 0);
    expect(canvasLayout.canvasWidthPx).toBeGreaterThan(0);
    expect(canvasLayout.canvasWidthPx).toBeLessThan(Infinity);
    expect(canvasGlyphRects(layout, 16, 0, canvasLayout)).toEqual([]);
  });

  it('canvas height always exceeds the layout height by the same fixed vertical pad, independent of skew', () => {
    const layout = layoutFor('AB');
    const straight = plainCanvasLayout(layout, 0);
    const skewed = plainCanvasLayout(layout, 0.5);
    expect(straight.canvasHeightPx).toBeGreaterThan(layout.heightPx);
    expect(straight.canvasHeightPx).toBe(skewed.canvasHeightPx);
  });
});

/** `layout` shaped against a face that carries `outlines`, as the font loader hands it to a run. */
function carrying(layout: ReturnType<typeof layoutFor>, skew: number, outlines: SfntOutlines | null) {
  if (!outlines) return layout;
  const { embolden } = layout.fontMetrics;
  return { ...layout, fontMetrics: withVariation(layout.fontMetrics, { embolden, skew, outlines }) };
}

interface Call {
  op: string;
  args: unknown[];
  lineWidth: number;
  /** The horizontal shear (`c`) of the transform in force. */
  shear: number;
}

/** The alpha at raster pixel `(x, y)` of the image the paint put, 0 where it put none. */
function alphaAt(raster: ImageData | null, x: number, y: number): number {
  return raster ? raster.data[(y * raster.width + x) * 4 + 3]! : 0;
}

/** Outlines that answer the triangle as the grown outline of every glyph, and record each read. */
function outlinesStub(glyphIndex = 7) {
  const glyphContours = vi.fn(() => TRIANGLE_CONTOURS);
  return {
    outlines: { glyphIndex: () => glyphIndex, glyphContours } satisfies SfntOutlines,
    glyphContours,
  };
}

/** Records every draw call of one paint: happy-dom has no 2D context. A `strokeWidthPx` of 0 paints the fill. */
function paintRecording(
  layout: ReturnType<typeof layoutFor>,
  strokeWidthPx: number,
  {
    skew = 0,
    outlines = null,
    glyphDrawer,
    itemOriginPx,
    penSum,
    fontSizePx = 16,
  }: {
    fontSizePx?: number;
    skew?: number;
    outlines?: SfntOutlines | null;
    glyphDrawer?: GlyphDrawer;
    itemOriginPx?: Vector2;
    penSum?: PenSum;
  } = {}
) {
  const canvasLayout = plainCanvasLayout(layout, skew, strokeWidthPx);
  const calls: Call[] = [];
  let matrix = new DOMMatrix();
  const saved: DOMMatrix[] = [];
  const record =
    (op: string) =>
    (...args: unknown[]) =>
      calls.push({ op, args, lineWidth: ctx.lineWidth, shear: matrix.c });
  const ctx = {
    lineWidth: 1,
    save: () => saved.push(matrix),
    restore: () => {
      matrix = saved.pop()!;
    },
    transform: (a: number, b: number, c: number, d: number, e: number, f: number) => {
      matrix = matrix.multiply(new DOMMatrix([a, b, c, d, e, f]));
    },
    fillText: record('fillText'),
    strokeText: record('strokeText'),
    beginPath: record('beginPath'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    closePath: record('closePath'),
    fill: record('fill'),
    stroke: record('stroke'),
    canvas: { width: canvasLayout.canvasWidthPx, height: canvasLayout.canvasHeightPx },
    getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
      width,
      height,
    })),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  const { raster } = paintWholeRun(
    carrying(layout, skew, outlines),
    fontSizePx,
    { r: 1, g: 1, b: 1, a: 1 },
    skew,
    canvasLayout,
    {
      strokeWidthPx,
      glyphDrawer,
      itemOriginPx,
      penSum,
    }
  );
  return { calls, canvasLayout, raster, getImageData: ctx.getImageData };
}

function boldLayoutFor(text: string, embolden: number) {
  return shapeText(text, {
    fontSizePx: 16,
    boxWidthPx: 0,
    autowrapMode: AutowrapMode.AUTOWRAP_OFF,
    fontMetrics: withVariation(CANVAS_METRICS, { embolden }),
    lineSpacingPx: 0,
  });
}

// `FT_Outline_Embolden` grows the outline by `embolden * size / 16` px and anchors it at the left
// and bottom (`text_server_adv.cpp:1314-1315`): half the growth on each side, then a shift of half.
describe('embolden padding', () => {
  // The growth is 1.2 * 16 / 16 = 1.2 px, which the pad rounds up to 2 whole pixels.
  it('pads the raster by the outline growth on every side, so the grown ink stays inside it', () => {
    const plain = plainCanvasLayout(layoutFor('AB', 0), 0);
    const bold = plainCanvasLayout(boldLayoutFor('AB', 1.2), 0);
    expect(bold.offsetXPx).toBe(plain.offsetXPx + 2);
    expect(bold.offsetYPx).toBe(plain.offsetYPx + 2);
  });

  it('pads by the largest growth when two glyphs differ', () => {
    const plain = plainCanvasLayout(layoutFor('AB', 0), 0);
    const layout = layoutFor('AB', 0);
    layout.lines[0]!.glyphs[1]!.emboldenGrowthPx = 2;
    expect(plainCanvasLayout(layout, 0).offsetXPx).toBe(plain.offsetXPx + 2);
  });
});

describe('paintWholeRun — pen', () => {
  /** A two-glyph line whose second pen sits between quarter pixels, as a justified line can put it. */
  function fractionalPenLayout() {
    const layout = layoutFor('AB', 0);
    const [a, b] = layout.lines[0]!.glyphs;
    a!.advance = 10.6;
    b!.x = a!.x + 10.6;
    return layout;
  }

  it('draws a glyph at the quarter pixel a 16 px canvas item rounds its pen to', () => {
    const { calls, canvasLayout } = paintRecording(fractionalPenLayout(), 0);
    expect(calls.filter((c) => c.op === 'fillText')[1]!.args[1]).toBe(canvasLayout.offsetXPx + 10.5);
  });

  it('rounds the pen where it sits in the canvas item, past the whole pixel the quad starts on', () => {
    const { calls, canvasLayout } = paintRecording(fractionalPenLayout(), 0, {
      itemOriginPx: { x: 0.3, y: 0 },
    });
    // 0.3 + 10.6 = 10.9 rounds to the quarter step 11, and the quad starts at the floored origin 0.
    expect(calls.filter((c) => c.op === 'fillText')[1]!.args[1]).toBe(canvasLayout.offsetXPx + 11);
  });

  it('moves a pen summed from the item x to another quarter step on a whole-pixel move (label.h:199)', () => {
    const lastPenAt = (itemX: number) => {
      const layout = layoutFor('A', 0);
      const a = layout.lines[0]!.glyphs[0]!;
      const grownSpacePx = 4.15625 + 1 / 3;
      const spaces = Array.from({ length: 12 }, (_, i) => ({
        ...a,
        x: i * grownSpacePx,
        advance: grownSpacePx,
      }));
      layout.lines[0]!.glyphs = [...spaces, { ...a, x: 12 * grownSpacePx }];
      const { calls, canvasLayout } = paintRecording(layout, 0, {
        itemOriginPx: { x: itemX, y: 0 },
        penSum: 'fromItemPosition',
      });
      return (calls.filter((c) => c.op === 'fillText').at(-1)!.args[1] as number) - canvasLayout.offsetXPx;
    };

    // From 0.25 the pen sums to 54.124996, below the step. From 1000.25 it sums to 1054.125, on it.
    expect([lastPenAt(0.25), lastPenAt(1000.25)]).toEqual([54, 54.25]);
  });

  it('shears a raised glyph about its own origin, so the line shear does not move its pen', () => {
    const penOfSecondGlyph = (yOffset: number) => {
      const layout = layoutFor('AB', 0);
      layout.lines[0]!.glyphs[1]!.yOffset = yOffset;
      const { calls, canvasLayout } = paintRecording(layout, 0, { skew: 0.3 });
      return (calls.filter((c) => c.op === 'fillText')[1]!.args[1] as number) - canvasLayout.offsetXPx;
    };
    // Each glyph shears about its own baseline, so a raised glyph keeps its pen.
    expect(penOfSecondGlyph(-8)).toBeCloseTo(penOfSecondGlyph(0), 9);
  });

  // `text_server_adv.cpp:4082-4084`: a glyph at scale 1 draws at the floored `cpos.y`.
  it('puts the baseline on the whole pixel a canvas item floors it to, its run origin included', () => {
    const layout = layoutFor('A\nB', 0.5);
    const { calls, canvasLayout } = paintRecording(layout, 0, { itemOriginPx: { x: 0, y: 0.6 } });
    // The second baseline sits 17.5 + 13 px down, which the origin carries to 31.1 and the floor to 31.
    expect(layout.linePitchPx + layout.baselineOffsetPx).toBeCloseTo(30.5, 9);
    expect(calls.filter((c) => c.op === 'fillText')[1]!.args[2]).toBe(canvasLayout.offsetYPx + 31);
  });

  // Godot's `int64_t` size has no fraction, so a fractional one draws at `scale != 1.0` (`canvasGlyphPenXPx`).
  it('keeps the baseline of a fractional font size, which draws off the scale-1 branch', () => {
    const layout = layoutFor('A\nB', 0.5);
    const { calls, canvasLayout } = paintRecording(layout, 0, {
      fontSizePx: 15.5,
      itemOriginPx: { x: 0, y: 0.6 },
    });
    expect(calls.filter((c) => c.op === 'fillText')[1]!.args[2]).toBeCloseTo(
      canvasLayout.offsetYPx + 30.5,
      9
    );
  });

  it('keeps the pen of a Label3D, whose mesh places each glyph where it is', () => {
    const { calls, canvasLayout } = paintRecording(fractionalPenLayout(), 0, {
      glyphDrawer: 'label3D',
      itemOriginPx: { x: 0.3, y: 0.6 },
    });
    expect(calls.filter((c) => c.op === 'fillText')[1]!.args[1]).toBe(canvasLayout.offsetXPx + 10.6);
  });

  it('keeps the baseline of a Label3D', () => {
    const layout = fractionalPenLayout();
    const { calls, canvasLayout } = paintRecording(layout, 0, {
      glyphDrawer: 'label3D',
      itemOriginPx: { x: 0.3, y: 0.6 },
    });
    expect(calls.filter((c) => c.op === 'fillText')[0]!.args[2]).toBe(
      canvasLayout.offsetYPx + layout.baselineOffsetPx
    );
  });
});

describe('paintWholeRun — embolden', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rasterises on the CPU, whose exact-area coverage FreeType shares, not the GPU path rasteriser', () => {
    paintRecording(layoutFor('A', 0), 0);
    expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true });
  });

  it('draws a plain glyph with one fill and no stroke', () => {
    const { calls } = paintRecording(layoutFor('A', 0), 0);
    expect(calls.map((c) => c.op)).toEqual(['fillText']);
  });

  it('leaves a character the font lacks to its hex-code box, so no host font draws it', () => {
    const layout = layoutFor('AB', 0);
    layout.lines[0]!.glyphs[1]!.controlCodepoint = 0x1f600;
    const { calls } = paintRecording(layout, 0);
    expect(calls.filter((c) => c.op === 'fillText').map((c) => c.args[0])).toEqual(['A']);
  });

  it('draws a bold glyph filled and stroked by the growth, shifted right and up by half of it', () => {
    const layout = boldLayoutFor('A', 1.2);
    const { calls, canvasLayout } = paintRecording(layout, 0);
    const growthPx = 1.2;
    const baselineY = canvasLayout.offsetYPx + layout.baselineOffsetPx;
    const expectedArgs = ['A', canvasLayout.offsetXPx + growthPx / 2, baselineY - growthPx / 2];
    expect(calls.map((c) => c.op)).toEqual(['fillText', 'strokeText']);
    expect(calls[0]!.args).toEqual(expectedArgs);
    expect(calls[1]!.args).toEqual(expectedArgs);
    expect(calls[1]!.lineWidth).toBeCloseTo(growthPx, 10);
  });
});

describe('paintWholeRun — embolden fill from the grown contour', () => {
  afterEach(() => vi.restoreAllMocks());

  // Chromium snaps the baseline of `fillText` to a whole pixel, so a fill at half the growth above
  // the baseline lands a pixel off its own shift. FreeType fills the contour, which has no snap.
  it('fills the grown outline of a bold glyph from its pen, in place of the text', () => {
    const layout = boldLayoutFor('A', 1.2);
    const { outlines, glyphContours } = outlinesStub();
    const { raster, calls, canvasLayout } = paintRecording(layout, 0, { skew: 0, outlines });
    const penX = canvasLayout.offsetXPx;
    const baselineY = canvasLayout.offsetYPx + layout.baselineOffsetPx;

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 1.2, skew: 0 });
    expect(calls).toEqual([]);
    expect(alphaAt(raster, penX + 3, baselineY - 3)).toBe(255);
    expect(alphaAt(raster, penX, baselineY - 1)).toBe(0);
  });

  // A negative embolden shrinks the outline (`FT_Outline_Embolden`); a stroke of a negative width cannot.
  it('fills the shrunk outline of a glyph with a negative embolden', () => {
    const { outlines, glyphContours } = outlinesStub();
    const { calls } = paintRecording(boldLayoutFor('A', -0.5), 0, { skew: 0, outlines });

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: -0.5, skew: 0 });
    expect(calls).toEqual([]);
  });

  it('fills a bold and sheared glyph by one outline that carries both, under the identity transform', () => {
    const { outlines, glyphContours } = outlinesStub();
    const { calls } = paintRecording(boldLayoutFor('A', 1.2), 0, { skew: 0.3, outlines });

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 1.2, skew: 0.3 });
    expect(calls).toEqual([]);
    expect(calls.every((call) => call.shear === 0)).toBe(true);
  });

  // FreeType gives a glyph with no contour an empty bitmap, and Godot draws a glyph only where it
  // has a texture (`text_server_adv.cpp:4042`), so no browser text stands in for it.
  it.each([
    ['no CSS family', { ...CANVAS_METRICS, cssFontFamily: undefined }],
    ['a CSS family', CANVAS_METRICS],
  ])('draws nothing for a glyph with no contour of a face with outlines and %s', (_, face) => {
    const empty: SfntOutlines = { glyphIndex: () => 7, glyphContours: () => null };
    const layout = { ...layoutFor('A', 0), fontMetrics: face };
    const { calls, raster } = paintRecording(layout, 0, { outlines: empty });

    expect(calls).toEqual([]);
    expect(raster!.data.some((byte, i) => i % 4 === 3 && byte !== 0)).toBe(false);
  });

  it('draws the other glyphs of a face with outlines from their contours and makes no 2D context', () => {
    const layout = layoutFor('AB', 0);
    const outlines: SfntOutlines = {
      glyphIndex: (codepoint) => (codepoint === 0x41 ? 7 : 8),
      glyphContours: (glyphIndex) => (glyphIndex === 7 ? TRIANGLE_CONTOURS : null),
    };
    const { raster, canvasLayout } = paintRecording(layout, 0, { outlines });
    const penX = canvasLayout.offsetXPx;
    const baselineY = canvasLayout.offsetYPx + layout.baselineOffsetPx;

    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
    expect(alphaAt(raster, penX + 3, baselineY - 3)).toBe(255);
    expect(alphaAt(raster, penX + 8 + 3, baselineY - 3)).toBe(0);
  });

  it('draws nothing and makes no 2D context on a face with no outlines and no CSS family', () => {
    const layout = { ...layoutFor('AB', 0), fontMetrics: { ...CANVAS_METRICS, cssFontFamily: undefined } };
    const { calls, raster } = paintRecording(layout, 0);

    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(raster!.data.some((byte, i) => i % 4 === 3 && byte !== 0)).toBe(false);
  });

  it('makes no 2D context for a run of spaces on a face with no outlines it can read', () => {
    const { calls } = paintRecording(layoutFor('  ', 0), 0);

    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  // A texel at alpha 0 keeps the tint on every painter, so a filtered edge never pulls in black.
  it('keeps the tint under alpha 0 on a face with no outlines and no CSS family', () => {
    const layout = { ...layoutFor('AB', 0), fontMetrics: { ...CANVAS_METRICS, cssFontFamily: undefined } };
    const { raster } = paintRecording(layout, 0);

    expect(Array.from(raster!.data.subarray(0, 4))).toEqual([255, 255, 255, 0]);
  });

  it('fills the text of every glyph of a face with no outlines it can read', () => {
    const { calls } = paintRecording(layoutFor('AB', 0), 0, { outlines: null });

    expect(calls.map((call) => [call.op, call.args[0]])).toEqual([
      ['fillText', 'A'],
      ['fillText', 'B'],
    ]);
  });

  it('shears the text of a bold and sheared glyph of a face with no outlines', () => {
    const { calls } = paintRecording(boldLayoutFor('A', 1.2), 0, { skew: 0.3 });

    expect(calls.map((call) => call.op)).toEqual(['fillText', 'strokeText']);
    expect(calls.every((call) => Math.abs(call.shear + 0.3) < 1e-9)).toBe(true);
  });

  // Godot fills the hinted outline of every glyph through FreeType (`text_server_adv.cpp:1360-1373`).
  it('fills the outline of a plain glyph from its pen, in place of the text', () => {
    const layout = layoutFor('A', 0);
    const { outlines, glyphContours } = outlinesStub();
    const { raster, calls, canvasLayout } = paintRecording(layout, 0, { skew: 0, outlines });
    const penX = canvasLayout.offsetXPx;
    const baselineY = canvasLayout.offsetYPx + layout.baselineOffsetPx;

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 0, skew: 0 });
    expect(calls).toEqual([]);
    expect(alphaAt(raster, penX + 3, baselineY - 3)).toBe(255);
    expect(alphaAt(raster, penX + 3, baselineY + 1)).toBe(0);
  });

  it('reads no pixel back from the canvas where every glyph draws from its bitmap', () => {
    const { outlines } = outlinesStub();
    const { getImageData } = paintRecording(layoutFor('A', 0), 0, { skew: 0, outlines });
    expect(getImageData).not.toHaveBeenCalled();
  });

  it('reads the canvas back where a glyph draws as text', () => {
    const { getImageData } = paintRecording(layoutFor('A', 0), 0);
    expect(getImageData).toHaveBeenCalledOnce();
  });

  it('fills the sheared outline of a sheared glyph under the identity transform', () => {
    const { outlines, glyphContours } = outlinesStub();
    const { calls } = paintRecording(layoutFor('A', 0), 0, { skew: 0.3, outlines });

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 0, skew: 0.3 });
    expect(calls).toEqual([]);
    expect(calls.every((call) => call.shear === 0)).toBe(true);
  });
});

describe('paintWholeRun — embolden under an outline stroke', () => {
  afterEach(() => vi.restoreAllMocks());

  // Godot strokes the hinted outline of every glyph (`text_server_adv.cpp:1376-1393`), a ring the
  // radius each side of the contour: 2 px for a 4 px stroke.
  it('strokes the outline of a plain glyph into a ring round its contour at its pen', () => {
    const layout = layoutFor('A', 0);
    const { outlines } = outlinesStub();
    const { raster, calls, canvasLayout } = paintRecording(layout, 4, { outlines });
    const penX = canvasLayout.offsetXPx;
    const baselineY = canvasLayout.offsetYPx + layout.baselineOffsetPx;

    expect(calls).toEqual([]);
    expect(alphaAt(raster, penX + 3, baselineY + 1)).toBe(255);
    expect(alphaAt(raster, penX + 3, baselineY + 2)).toBe(0);
  });

  // FreeType strokes the emboldened contour (`text_server_adv.cpp:1314-1315`, then `:1383-1390`).
  it('strokes the grown outline of a bold glyph, in place of the text', () => {
    const { outlines, glyphContours } = outlinesStub(7);
    const { calls } = paintRecording(boldLayoutFor('A', 1.2), 4, { outlines });

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 1.2, skew: 0 });
    expect(calls).toEqual([]);
  });

  it('grows the outline of a repeated character once for the whole paint', () => {
    const { outlines, glyphContours } = outlinesStub();

    paintRecording(boldLayoutFor('AAA', 1.2), 4, { outlines });

    expect(glyphContours).toHaveBeenCalledTimes(1);
  });

  // Godot strokes the sheared outline (`text_server_adv.cpp:1318-1320`, then `:1383-1390`), so the
  // shear is in the path points and the line keeps its width in every direction.
  it('strokes the sheared outline of a sheared glyph under the identity transform', () => {
    const { outlines, glyphContours } = outlinesStub(7);
    const { calls } = paintRecording(layoutFor('A', 0), 4, { skew: 0.3, outlines });

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 0, skew: 0.3 });
    expect(calls).toEqual([]);
    expect(calls.every((call) => call.shear === 0)).toBe(true);
  });

  it('strokes a bold and sheared glyph by one outline that carries both', () => {
    const { outlines, glyphContours } = outlinesStub(7);

    paintRecording(boldLayoutFor('A', 1.2), 4, { skew: 0.3, outlines });

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 1.2, skew: 0.3 });
  });

  it('strokes the text of a sheared glyph in the sheared space where the label has no outlines', () => {
    const { calls } = paintRecording(layoutFor('A', 0), 4, { skew: 0.3 });

    expect(calls.map((call) => call.op)).toEqual(['strokeText']);
    expect(calls[0]!.shear).toBeCloseTo(-0.3, 10);
  });

  it('strokes the text of a bold glyph where the label has no outlines', () => {
    const { calls } = paintRecording(boldLayoutFor('A', 1.2), 4);

    expect(calls.map((call) => call.op)).toEqual(['strokeText']);
  });

  it('strokes no ring for a bold and sheared glyph that the font has no glyph for', () => {
    const { outlines } = outlinesStub(0);
    const { calls, raster } = paintRecording(boldLayoutFor('A', 1.2), 4, { skew: 0.3, outlines });

    expect(calls).toEqual([]);
    expect(raster!.data.some((byte, i) => i % 4 === 3 && byte !== 0)).toBe(false);
  });
});

/** `MONO` at 1: Recursive's monospace instance. */
const MONO_INSTANCE: OpentypeCoordinates = new Map([[1297043023, 1]]);

/** Outlines whose axis values draw an instance other than the default where `drawsInstance` answers so. */
function variableOutlinesStub(drawsInstance: () => boolean) {
  const { outlines, glyphContours } = outlinesStub();
  return { outlines: { ...outlines, drawsInstance } satisfies SfntOutlines, glyphContours };
}

const instanceOutlinesStub = () => variableOutlinesStub(() => true);
const defaultInstanceOutlinesStub = () => variableOutlinesStub(() => false);

/** `text` shaped against the canvas face at `MONO_INSTANCE`, which carries `outlines` as the font loader hands it to a run. */
function instanceLayoutFor(text: string, outlines: SfntOutlines) {
  return shapeText(text, {
    fontSizePx: 16,
    boxWidthPx: 0,
    autowrapMode: AutowrapMode.AUTOWRAP_OFF,
    fontMetrics: withVariation(CANVAS_METRICS, { opentype: MONO_INSTANCE, outlines }),
    lineSpacingPx: 0,
  });
}

// FreeType draws a glyph at the coordinates set on the face (`text_server_adv.cpp:1915-1950`), which
// `fillText` cannot: canvas text has no font variation settings.
describe('paintWholeRun — a variable font at an instance', () => {
  afterEach(() => vi.restoreAllMocks());

  // Godot loads the glyph at the axis values of the face's `variation_opentype` (`text_server_adv.cpp:1260-1268`).
  it('fills the outline of a glyph at a non-default instance, in place of the text', () => {
    const { outlines, glyphContours } = instanceOutlinesStub();
    const { calls } = paintRecording(instanceLayoutFor('A', outlines), 0);

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 0, skew: 0, opentype: MONO_INSTANCE });
    expect(calls).toEqual([]);
  });

  it('strokes the ring of the outline at a non-default instance', () => {
    const { outlines, glyphContours } = instanceOutlinesStub();
    const { calls } = paintRecording(instanceLayoutFor('A', outlines), 4);

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 0, skew: 0, opentype: MONO_INSTANCE });
    expect(calls).toEqual([]);
  });

  it('reads the default glyph where the axis values draw the default instance', () => {
    const { outlines, glyphContours } = defaultInstanceOutlinesStub();
    paintRecording(instanceLayoutFor('A', outlines), 0);

    expect(glyphContours).toHaveBeenCalledWith(7, 16, { embolden: 0, skew: 0, opentype: undefined });
  });

  it('draws nothing for a glyph the font has no outline for at an instance', () => {
    const { outlines } = instanceOutlinesStub();
    const empty: SfntOutlines = { ...outlines, glyphContours: () => null };
    const { calls } = paintRecording(instanceLayoutFor('A', empty), 0);

    expect(calls).toEqual([]);
  });
});

describe('the outline surface overlays the fill surface exactly', () => {
  // Label3D draws a stroked outline (`label_3d.cpp:610-615`) and the fill from one
  // layout, and they line up despite the stroke padding. Fractional line spacing
  // keeps both surfaces off whole pixels.
  const layout = layoutFor('AB', 0.5);
  const stroked = plainCanvasLayout(layout, 0, 1.5);
  const filled = plainCanvasLayout(layout, 0, 0);

  it('puts the content-box origin at the same place on a stroked and an unstroked quad', () => {
    const a = contentOriginOnQuad(stroked);
    const b = contentOriginOnQuad(filled);
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.y).toBeCloseTo(b.y, 6);
  });

  it('puts it exactly at the quad origin, so neighbouring runs laid out against layout.widthPx line up', () => {
    for (const canvasLayout of [stroked, filled]) {
      const origin = contentOriginOnQuad(canvasLayout);
      expect(origin.x).toBeCloseTo(0, 6);
      expect(origin.y).toBeCloseTo(0, 6);
    }
  });
});

describe('originPhase', () => {
  it('measures a negative place from the whole pixel below it, where Godot floors it', () => {
    expect(originPhase({ x: -0.25, y: 2.75 })).toEqual({ x: 0.75, y: 0.75 });
  });
});

describe('paintWholeRun — quad', () => {
  it('emits exactly one quad (4 verts, 6 indices) regardless of glyph count', () => {
    const layout = layoutFor('Hello World');
    const canvasLayout = plainCanvasLayout(layout, 0);
    const arrays = paintWholeRun(layout, 16, { r: 0, g: 0, b: 0, a: 1 }, 0, canvasLayout).quads;
    expect(arrays.positions.length).toBe(4 * 3);
    expect(arrays.uvs.length).toBe(4 * 2);
    expect(arrays.indices.length).toBe(6);
  });

  it('the quad spans exactly the PADDED canvas box, in Godot px (+Y down) negated to three-local Y-up, offset so the UNPADDED content still starts at local x=0', () => {
    const layout = layoutFor('AB');
    const canvasLayout = plainCanvasLayout(layout, 0.3);
    const arrays = quadOver(canvasLayout);
    // Vertex order TL, TR, BL, BR.
    const tlX = arrays.positions[0]!;
    const tlY = arrays.positions[1]!;
    const trX = arrays.positions[3]!;
    const blY = arrays.positions[2 * 3 + 1]!;
    expect(tlX).toBeCloseTo(-canvasLayout.offsetXPx, 6);
    expect(trX).toBeCloseTo(canvasLayout.canvasWidthPx - canvasLayout.offsetXPx, 6);
    // Y is negated (three-local Y-up); top edge y = -(-offsetYPx) = offsetYPx (above the content box).
    expect(tlY).toBeCloseTo(canvasLayout.offsetYPx, 6);
    expect(blY).toBeCloseTo(-(canvasLayout.canvasHeightPx - canvasLayout.offsetYPx), 6);
  });

  it('moves back to the whole pixel at or before a fractional item origin, so each texel lands on a pixel', () => {
    const canvasLayout = plainCanvasLayout(layoutFor('AB'), 0);
    const arrays = quadOver(canvasLayout, { x: 0.25, y: 0.75 });
    expect(arrays.positions[0]).toBeCloseTo(-canvasLayout.offsetXPx - 0.25, 6);
    expect(arrays.positions[1]).toBeCloseTo(canvasLayout.offsetYPx + 0.75, 6);
  });

  it('UVs cover the full [0,1] texture with flipY convention (top edge v=1)', () => {
    const layout = layoutFor('AB');
    const canvasLayout = plainCanvasLayout(layout, 0);
    const arrays = quadOver(canvasLayout);
    // TL uv
    expect(arrays.uvs[0]).toBe(0);
    expect(arrays.uvs[1]).toBe(1);
    // BR uv
    expect(arrays.uvs[3 * 2]).toBe(1);
    expect(arrays.uvs[3 * 2 + 1]).toBe(0);
  });
});

describe('canvasGlyphRects', () => {
  /** `A B` in the triangle face: two glyphs with ink, 16 px apart, and a space between them. */
  function rectsOf(strokeWidthPx: number) {
    const layout = carrying(layoutFor('A B', 0), 0, TRIANGLE_OUTLINES);
    const canvasLayout = plainCanvasLayout(layout, 0, strokeWidthPx);
    const rects = canvasGlyphRects(layout, 16, 0, canvasLayout, { strokeWidthPx, glyphDrawer: 'label3D' });
    return { rects, canvasLayout, baselineY: canvasLayout.offsetYPx + layout.baselineOffsetPx };
  }

  it('gives each glyph with ink its bitmap grid widened by 1 px, and a space none', () => {
    const { rects, canvasLayout, baselineY } = rectsOf(0);
    // The triangle covers x 1 to 5 and y -6 to 0 from its origin (`rect_range = 1`, `text_server_adv.h:187`).
    expect(rects).toEqual([
      { x: canvasLayout.offsetXPx, y: baselineY - 7, w: 6, h: 8 },
      { x: canvasLayout.offsetXPx + 16, y: baselineY - 7, w: 6, h: 8 },
    ]);
  });

  it('moves the grid of a Label3D glyph with a pen between pixels, as Godot places the bitmap of the whole pen', () => {
    const layout = carrying(layoutFor('A', 0), 0, TRIANGLE_OUTLINES);
    const betweenPixels = {
      ...layout,
      lines: layout.lines.map((line) => ({
        ...line,
        glyphs: line.glyphs.map((glyph) => ({ ...glyph, x: glyph.x + 0.5 })),
      })),
    };
    const canvasLayout = plainCanvasLayout(betweenPixels, 0);

    const [rect] = canvasGlyphRects(betweenPixels, 16, 0, canvasLayout, { glyphDrawer: 'label3D' });

    expect(rect).toMatchObject({ x: canvasLayout.offsetXPx + 0.5, w: 6 });
  });

  // `font_draw_glyph` picks the raster of a 32-bit float pen (label.h:199, text_server_adv.cpp:4024).
  it('picks the quarter-pixel raster of a pen summed in 32-bit float', () => {
    const base = carrying(layoutFor('A', 0), 0, TRIANGLE_OUTLINES);
    const a = base.lines[0]!.glyphs[0]!;
    const withGlyphs = (glyphs: (typeof a)[]) => ({
      ...base,
      lines: base.lines.map((line) => ({ ...line, glyphs })),
    });
    const firstRectX = (layout: typeof base) => {
      const canvasLayout = plainCanvasLayout(layout, 0);
      return canvasGlyphRects(layout, 16, 0, canvasLayout)[0]!.x - canvasLayout.offsetXPx;
    };
    const grownSpacePx = 4.15625 + 1 / 3;
    let x = 0;
    const spaces = Array.from({ length: 12 }, () => {
      const space = { ...a, char: ' ', x, advance: grownSpacePx };
      x += grownSpacePx;
      return space;
    });
    // The double sum passes the quarter step, so only the 32-bit sum lands before it.
    expect(x).toBeGreaterThan(53.875);

    expect(firstRectX(withGlyphs([...spaces, { ...a, x }]))).toBe(
      firstRectX(withGlyphs([{ ...a, x: 53.75 }]))
    );
  });

  it("floors a canvas item glyph's pen after its own y offset is added", () => {
    const base = carrying(layoutFor('A', 0), 0, TRIANGLE_OUTLINES);
    const lowered = (yOffset: number) => ({
      ...base,
      lines: base.lines.map((line) => ({
        ...line,
        glyphs: line.glyphs.map((glyph) => ({ ...glyph, yOffset })),
      })),
    });
    const rectsAt = (yOffset: number) => {
      const layout = lowered(yOffset);
      return canvasGlyphRects(layout, 16, 0, plainCanvasLayout(layout, 0));
    };
    expect(rectsAt(2.6)).toEqual(rectsAt(2));
  });

  it('gives a canvas item glyph the grid of the bitmap at its pen', () => {
    const layout = carrying(layoutFor('A', 0), 0, TRIANGLE_OUTLINES);
    const canvasLayout = plainCanvasLayout(layout, 0);
    const baselineY = canvasLayout.offsetYPx + layout.baselineOffsetPx;
    const { grid } = placedGlyphBitmap(TRIANGLE_CONTOURS, canvasLayout.offsetXPx, baselineY, 0)!;

    expect(canvasGlyphRects(layout, 16, 0, canvasLayout)).toEqual([
      { x: grid.left - 1, y: grid.top - 1, w: grid.width + 2, h: grid.height + 2 },
    ]);
  });

  it('gives the outline pass the grid of the stroked ring', () => {
    const { rects, canvasLayout, baselineY } = rectsOf(4);
    const { grid } = placedGlyphBitmap(TRIANGLE_CONTOURS, canvasLayout.offsetXPx, baselineY, 2)!;

    expect(rects[0]).toEqual({ x: grid.left - 1, y: grid.top - 1, w: grid.width + 2, h: grid.height + 2 });
    expect(rects[0]!.w).toBeGreaterThan(6);
  });

  it('gives a glyph with no contour of a face with outlines no rectangle', () => {
    const empty: SfntOutlines = { glyphIndex: () => 7, glyphContours: () => null };
    const layout = carrying(layoutFor('A', 0), 0, empty);
    const canvasLayout = plainCanvasLayout(layout, 0);

    expect(canvasGlyphRects(layout, 16, 0, canvasLayout, { glyphDrawer: 'label3D' })).toEqual([]);
  });

  it('gives a glyph the browser draws as text the box from its pen to its advance, over the line', () => {
    const layout = layoutFor('A', 0);
    const canvasLayout = plainCanvasLayout(layout, 0);

    // The ascent 12.8 and the descent 3.2 each round up to a whole pixel: 13 and 4.
    expect(canvasGlyphRects(layout, 16, 0, canvasLayout, { glyphDrawer: 'label3D' })).toEqual([
      { x: canvasLayout.offsetXPx, y: canvasLayout.offsetYPx, w: 8, h: 17 },
    ]);
  });

  it('grows the box of a glyph the browser strokes by the radius of its ring', () => {
    const layout = layoutFor('A', 0);
    const canvasLayout = plainCanvasLayout(layout, 0, 4);

    expect(
      canvasGlyphRects(layout, 16, 0, canvasLayout, { strokeWidthPx: 4, glyphDrawer: 'label3D' })
    ).toEqual([{ x: canvasLayout.offsetXPx - 2, y: canvasLayout.offsetYPx - 2, w: 12, h: 21 }]);
  });
});

describe('paintGlyphCells', () => {
  /** The alpha of `raster` under quad `quad`, whose UVs start at the top left and end at the bottom right. */
  function inkUnder({ raster, quads }: ReturnType<typeof paintGlyphCells>, quad: number): number[] {
    const { data, width, height } = raster!;
    const [left, top] = quads.uvs.slice(quad * 8, quad * 8 + 2);
    const [right, bottom] = quads.uvs.slice(quad * 8 + 6, quad * 8 + 8);
    const ink: number[] = [];
    for (let y = Math.round((1 - top!) * height); y < Math.round((1 - bottom!) * height); y++)
      for (let x = Math.round(left! * width); x < Math.round(right! * width); x++)
        ink.push(data[(y * width + x) * 4 + 3]!);
    return ink;
  }

  const BLACK = { r: 0, g: 0, b: 0, a: 1 };

  it('draws each glyph alone in its cell, where the rects of the run overlap', () => {
    const base = carrying(layoutFor('AA', 0), 0, TRIANGLE_OUTLINES);
    const overlapping = {
      ...base,
      lines: base.lines.map((line) => ({
        ...line,
        glyphs: line.glyphs.map((glyph, index) => ({ ...glyph, x: index * 3 })),
      })),
    };
    const run = paintGlyphCells(overlapping, 16, BLACK, 0, plainCanvasLayout(overlapping, 0));
    const alone = carrying(layoutFor('A', 0), 0, TRIANGLE_OUTLINES);
    const ink = inkUnder(paintGlyphCells(alone, 16, BLACK, 0, plainCanvasLayout(alone, 0)), 0);

    expect(ink.some((alpha) => alpha > 0)).toBe(true);
    expect(inkUnder(run, 0)).toEqual(ink);
    expect(inkUnder(run, 1)).toEqual(ink);
    expect(run.quads.positions[12]! - run.quads.positions[0]!).toBe(3);
  });

  it('parts two glyphs that differ in their place within the pixel, where their rects overlap', () => {
    const run = cellsOf(2, 3.25);
    const [first, second] = [0, 8].map((at) => run.quads.uvs.slice(at, at + 8));
    const isPacked = second![0]! > first![6]! || second![1]! < first![7]!;
    expect(isPacked).toBe(true);
    expect(inkUnder(run, 0)).toEqual(inkUnder(cellsOf(1, 0), 0));
    expect(inkUnder(run, 1)).not.toEqual(inkUnder(run, 0));
  });

  // canvas.glsl:293, text_server_adv.cpp:871
  it('samples as far off as Godot does in a font texture of 256 px', () => {
    const { quads, rasterLayout } = cellsOf(1, 0);
    const shiftPx = (uv: number, sizePx: number) => uv * sizePx - Math.round(uv * sizePx);
    const { canvasWidthPx: width, canvasHeightPx: height } = rasterLayout;
    expect(shiftPx(quads.uvs[0]!, width)).toBeCloseTo(1e-5 * (256 - width), 5);
    expect(shiftPx(1 - quads.uvs[1]!, height)).toBeCloseTo(1e-5 * (256 - height), 5);
  });

  /** A line of `count` equal glyphs, `advancePx` apart. */
  function lineOf(count: number, advancePx: number) {
    const base = carrying(layoutFor('A'.repeat(count), 0), 0, TRIANGLE_OUTLINES);
    const lines = base.lines.map((line) => ({
      ...line,
      glyphs: line.glyphs.map((glyph, index) => ({ ...glyph, x: index * advancePx })),
    }));
    return { ...base, lines };
  }
  const cellsOf = (count: number, advancePx: number) => {
    const line = lineOf(count, advancePx);
    return paintGlyphCells(line, 16, BLACK, 0, plainCanvasLayout(lineOf(1, 0), 0));
  };

  it('draws a glyph that repeats from one cell, as a font texture holds it once', () => {
    const { rasterLayout, quads } = cellsOf(1000, 3);
    expect(rasterLayout).toEqual(cellsOf(1, 0).rasterLayout);
    expect(quads.uvs.slice(8, 16)).toEqual(quads.uvs.slice(0, 8));
    expect(quads.positions).toHaveLength(1000 * 12);
  });

  it('keeps a cell for each place of a glyph within its pixel', () => {
    const { quads } = cellsOf(2, 3.25);
    expect(quads.uvs.slice(8, 16)).not.toEqual(quads.uvs.slice(0, 8));
  });

  /** The UVs of two equal glyphs, where the second takes `change`. */
  function uvsOfChanged(change: object) {
    const base = lineOf(2, 3);
    const lines = base.lines.map((line) => ({
      ...line,
      glyphs: line.glyphs.map((glyph, index) => (index === 0 ? glyph : { ...glyph, ...change })),
    }));
    const { uvs } = paintGlyphCells({ ...base, lines }, 16, BLACK, 0, plainCanvasLayout(base, 0)).quads;
    return { first: uvs.slice(0, 8), second: uvs.slice(8, 16) };
  }

  it('keeps a cell for each face of a glyph', () => {
    const fontMetrics = withVariation(CANVAS_METRICS, { outlines: outlinesStub().outlines });
    const { first, second } = uvsOfChanged({ fontMetrics });
    expect(second).not.toEqual(first);
  });

  it('shares a cell between two clusters that draw one glyph', () => {
    const { first, second } = uvsOfChanged({ cluster: 'A\u0301' });
    expect(second).toEqual(first);
  });

  it('gives a layout of no glyph no quad and no raster', () => {
    const empty = carrying(layoutFor('', 0), 0, TRIANGLE_OUTLINES);
    const { raster, quads } = paintGlyphCells(empty, 16, BLACK, 0, plainCanvasLayout(empty, 0));
    expect(quads.positions).toHaveLength(0);
    expect(raster).toBeNull();
  });

  it('keeps the raster whole blocks of its layout', () => {
    const run = carrying(layoutFor('AAAA', 0), 0, TRIANGLE_OUTLINES);
    const sizeIn = (canvasLayout: ReturnType<typeof plainCanvasLayout>) => {
      const { canvasWidthPx, canvasHeightPx } = paintGlyphCells(run, 16, BLACK, 0, canvasLayout).rasterLayout;
      return [canvasWidthPx, canvasHeightPx];
    };
    const mipmapped = computeCanvasTextCanvasLayout(run, 0, 0, VECTOR2_ZERO, rasterBlockPx(true));
    expect(sizeIn(mipmapped).map((px) => px % 64)).toEqual([0, 0]);
    expect(Math.max(...sizeIn(plainCanvasLayout(run, 0)))).toBeLessThan(64);
  });

  it('holds the raster of a glyph with a wide advance under the widest raster', () => {
    const base = layoutFor('A', 0);
    const wide = {
      ...base,
      lines: base.lines.map((line) => ({
        ...line,
        glyphs: line.glyphs.map((glyph) => ({ ...glyph, advance: 1e6 })),
      })),
    };
    const canvasLayout = plainCanvasLayout(wide, 0);
    const { rasterLayout } = paintGlyphCells(wide, 16, BLACK, 0, canvasLayout);
    expect(rasterLayout).not.toBe(canvasLayout);
    expect(rasterLayout.canvasWidthPx).toBeLessThanOrEqual(MAX_RASTER_SIDE_PX);
  });

  /** A line of `count` glyphs, each at its own place within the pixel, whose ink reaches `inkUnits`. */
  function distinctLine(count: number, inkUnits: number) {
    const face = createRuntimeFontMetrics({
      hasGlyph: () => true,
      scalars: { unitsPerEm: 1000, ascent: 800, descent: 200 },
      measureWidthUnits: (text) => text.length * 500,
      measureInkUnits: () => ({ left: 0, right: inkUnits, above: inkUnits, below: 0 }),
      cssFontFamily: 'scene-font-huge-ink-test',
    });
    const base = layoutFor('A'.repeat(count), 0, face);
    const lines = base.lines.map((line) => ({
      ...line,
      glyphs: line.glyphs.map((glyph, index) => ({ ...glyph, x: index * 1.25 })),
    }));
    return { ...base, lines };
  }

  it('draws a run whose cells pass 2048 px as one quad, in the raster of its layout', () => {
    const line = distinctLine(4, 100_000);
    const canvasLayout = plainCanvasLayout(line, 0);
    const { rasterLayout, quads } = paintGlyphCells(line, 16, BLACK, 0, canvasLayout);
    expect(rasterLayout).toEqual(canvasLayout);
    expect(quads).toEqual(paintWholeRun(line, 16, BLACK, 0, canvasLayout).quads);
  });

  it('keeps a cell for each glyph up to 2048 px', () => {
    const line = distinctLine(4, 60_000);
    const { quads } = paintGlyphCells(line, 16, BLACK, 0, plainCanvasLayout(line, 0));
    expect(quads.positions).toHaveLength(4 * 12);
  });

  it('holds the ink a face measures past its ascent and its descent', () => {
    const tallInk = createRuntimeFontMetrics({
      hasGlyph: () => true,
      scalars: { unitsPerEm: 1000, ascent: 800, descent: 200 },
      measureWidthUnits: (text) => text.length * 500,
      measureInkUnits: () => ({ left: 0, right: 500, above: 2000, below: 1000 }),
      cssFontFamily: 'scene-font-tall-ink-test',
    });
    const layout = layoutFor('A', 0, tallInk);
    const { positions } = paintGlyphCells(layout, 16, BLACK, 0, plainCanvasLayout(layout, 0)).quads;
    // The baseline is at 13: 32 px of ink above it, 16 px below it and the overshoot of 4 px on each side.
    expect([-positions[1]!, -positions[7]!]).toEqual([13 - 32 - 4, 13 + 16 + 4]);
  });

  it('holds the overshoot of a glyph the browser draws, past the ascent and the descent of its face', () => {
    const layout = layoutFor('A', 0);
    const { positions } = paintGlyphCells(layout, 16, BLACK, 0, plainCanvasLayout(layout, 0)).quads;
    // The line box is 0 to 17.
    expect([-positions[1]!, -positions[7]!]).toEqual([-4, 21]);
  });

  it('holds the lean and the outline of a glyph the browser draws, past its pen box', () => {
    const layout = layoutFor('A', 0);
    const quadOf = (skew: number, strokeWidthPx: number) => {
      const canvasLayout = plainCanvasLayout(layout, skew, strokeWidthPx);
      const { quads } = paintGlyphCells(layout, 16, BLACK, skew, canvasLayout, { strokeWidthPx });
      return { left: quads.positions[0]!, right: quads.positions[3]!, bottom: quads.positions[7]! };
    };
    const [upright, leaning, stroked] = [quadOf(0, 0), quadOf(0.5, 0), quadOf(0, 8)];
    // Half of the ascent of 13 to the right, and half of the descent of 4 to the left.
    expect(leaning.right).toBeGreaterThanOrEqual(upright.right + 6);
    expect(leaning.left).toBeLessThanOrEqual(upright.left - 2);
    expect([stroked.left, stroked.right]).toEqual([upright.left - 4, upright.right + 4]);
    expect(Object.values(leaning).every(Number.isInteger)).toBe(true);
  });
});

describe('buildCanvasGlyphQuadArrays', () => {
  const canvasLayout = { canvasWidthPx: 40, canvasHeightPx: 20, offsetXPx: 4, offsetYPx: 5, blockPx: 1 };
  const rects = [
    { x: 4, y: 5, w: 6, h: 8 },
    { x: 20, y: 5, w: 6, h: 8 },
  ];

  it('builds no quad for no rectangle', () => {
    const arrays = buildCanvasGlyphQuadArrays([], canvasLayout);

    expect([arrays.positions.length, arrays.uvs.length, arrays.indices.length]).toEqual([0, 0, 0]);
  });

  it('builds one quad for each rectangle', () => {
    const arrays = buildCanvasGlyphQuadArrays(rects, canvasLayout);

    expect(arrays.positions.length).toBe(2 * 4 * 3);
    expect(arrays.uvs.length).toBe(2 * 4 * 2);
    expect(Array.from(arrays.indices)).toEqual([2, 3, 0, 3, 1, 0, 6, 7, 4, 7, 5, 4]);
  });

  it('places a rectangle in run space, where the raster content box starts at the origin', () => {
    const { positions } = buildCanvasGlyphQuadArrays(rects, canvasLayout);

    // Top-left, top-right, bottom-left, bottom-right, with Y negated to three's Y-up.
    expect(Array.from(positions.slice(0, 12))).toEqual([0, -0, 0, 6, -0, 0, 0, -8, 0, 6, -8, 0]);
  });

  it('moves back by the origin phase, as the raster quad does', () => {
    const { positions } = buildCanvasGlyphQuadArrays(rects, canvasLayout, { x: 0.25, y: 0.75 });

    expect([positions[0], positions[1]]).toEqual([-0.25, 0.75]);
  });

  it('holds the place of each rectangle in the raster as its UVs, the top row at v = 1', () => {
    const { uvs } = buildCanvasGlyphQuadArrays(rects, canvasLayout);

    expect(Array.from(uvs.slice(0, 8))).toEqual(
      [0.1, 0.75, 0.25, 0.75, 0.1, 0.35, 0.25, 0.35].map(Math.fround)
    );
  });
});

describe('createCanvasTextMaterial inside a lit Control', () => {
  const lit = () =>
    createCanvasTextMaterial({ map: mipmappedTexture(), opacity: 1, pixelMaterial: litPixelMaterial() });

  it('samples the light list before the colour encode', () => {
    expect(patchedFragment(lit())).toContain('uLightList');
  });

  it('keeps an explicit side over the facing of the Control material', () => {
    const material = createCanvasTextMaterial({
      map: mipmappedTexture(),
      opacity: 1,
      side: THREE.FrontSide,
      pixelMaterial: litPixelMaterial(),
    });

    expect(material.side).toBe(THREE.FrontSide);
  });

  it('takes the blend state of the Control material', () => {
    const material = lit();

    expect(material.blending).toBe(THREE.CustomBlending);
    expect(material.blendDst).toBe(THREE.OneFactor);
  });
});

describe('createCanvasTextMaterial', () => {
  it('is transparent, depth-write disabled, samples the given texture, and applies opacity directly (the raster holds the tint)', () => {
    const texture = new THREE.CanvasTexture(document.createElement('canvas'));
    const mat = createCanvasTextMaterial({ map: texture, opacity: 0.5 });
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.map).toBe(texture);
    expect(mat.opacity).toBe(0.5);
  });

  it('forwards side and clippingPlanes, and never tests depth', () => {
    const texture = new THREE.CanvasTexture(document.createElement('canvas'));
    const planes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)];
    const mat = createCanvasTextMaterial({
      map: texture,
      opacity: 1,
      side: THREE.FrontSide,
      clippingPlanes: planes,
    });
    expect(mat.depthTest).toBe(false);
    expect(mat.side).toBe(THREE.FrontSide);
    expect(mat.clippingPlanes).toEqual(planes);
  });

  it(
    "sets the sRGB-multiply define when `map` is tagged NoColorSpace: Godot's 2D canvas filters " +
      'and multiplies the encoded bytes of every texture it samples (`rendering/viewport/hdr_2d` ' +
      'default false, `rendering_server.cpp:3771`, `texture_storage.cpp:754`), and the define ' +
      'decodes the product after the filter and the multiply.',
    () => {
      const texture = new THREE.CanvasTexture(document.createElement('canvas'));
      texture.colorSpace = THREE.NoColorSpace;
      const mat = createCanvasTextMaterial({ map: texture, opacity: 1 });
      expect(mat.defines?.CANVAS_SRGB_MULTIPLY).toBe('');
    }
  );

  it(
    'leaves `defines` unset for a `map` NOT tagged NoColorSpace, so a caller that ever passes an ' +
      'already-linear map (a SubViewport render target, say) is not double-decoded -- the same ' +
      'auto-detection `canvasMapProps`/`ControlQuad` already apply to every other ' +
      '2D-canvas-drawn `map`.',
    () => {
      const texture = new THREE.CanvasTexture(document.createElement('canvas'));
      texture.colorSpace = THREE.SRGBColorSpace;
      const mat = createCanvasTextMaterial({ map: texture, opacity: 1 });
      expect(mat.defines).toBeUndefined();
    }
  );
});

describe('paintWholeRun — the glyphs a run shapes into', () => {
  afterEach(() => vi.restoreAllMocks());

  const FI_LIGATURE = 9;
  const SWAPPED_L = 11;
  /** A face that shapes `fi` as one ligature glyph and `l` as a glyph of its own, and every other character by `cmap`. */
  const shaping: RunShaping = (chars) =>
    chars.join('') === 'fi'
      ? [
          {
            start: 0,
            end: 2,
            glyphs: [{ glyph: FI_LIGATURE, char: 'fi', isMark: false, advanceUnits: 600 }],
          },
        ]
      : chars.map((char, i) => ({
          start: i,
          end: i + 1,
          glyphs: [
            {
              glyph: char === 'l' ? SWAPPED_L : 1,
              char,
              isMark: false,
              advanceUnits: 500,
            },
          ],
        }));
  const shapedMetrics = () =>
    createRuntimeFontMetrics({
      hasGlyph: () => true,
      scalars: { unitsPerEm: 1000, ascent: 800, descent: 200 },
      measureWidthUnits: (text) => text.length * 500,
      cssFontFamily: 'scene-font-test',
      glyphs: { shaping },
    });
  const shapedLayout = (text: string) =>
    shapeText(text, {
      fontSizePx: 16,
      boxWidthPx: 0,
      autowrapMode: AutowrapMode.AUTOWRAP_OFF,
      fontMetrics: shapedMetrics(),
      lineSpacingPx: 0,
    });

  it('draws the bitmap of the ligature glyph, in place of the text of its characters', () => {
    const { outlines, glyphContours } = outlinesStub();
    const { calls } = paintRecording(shapedLayout('fi'), 0, { outlines });

    expect(glyphContours).toHaveBeenCalledWith(FI_LIGATURE, 16, { embolden: 0, skew: 0 });
    expect(calls).toEqual([]);
  });

  it('fills the text of the ligature where the face has no outlines, which the canvas shapes alike', () => {
    const { calls } = paintRecording(shapedLayout('fi'), 0);

    expect(calls.map((call) => [call.op, call.args[0]])).toEqual([['fillText', 'fi']]);
  });

  it('draws the bitmap of a swapped glyph, not of the glyph its character maps to', () => {
    const { outlines, glyphContours } = outlinesStub();
    paintRecording(shapedLayout('l'), 0, { outlines });

    expect(glyphContours).toHaveBeenCalledWith(SWAPPED_L, 16, { embolden: 0, skew: 0 });
    expect(glyphContours).not.toHaveBeenCalledWith(7, 16, expect.anything());
  });

  it('draws a glyph its x offset past its pen', () => {
    const layout = layoutFor('A', 0);
    layout.lines[0]!.glyphs[0]!.xOffset = -1;
    const { calls, canvasLayout } = paintRecording(layout, 0);

    expect(calls[0]!.args[1]).toBe(canvasLayout.offsetXPx - 1);
  });
});

describe('paintWholeRun', () => {
  const BLACK = { r: 0, g: 0, b: 0, a: 1 };
  const run = carrying(layoutFor('AA', 0), 0, TRIANGLE_OUTLINES);
  const canvasLayout = plainCanvasLayout(run, 0);

  it('draws the run on one quad over the raster of its layout', () => {
    const { rasterLayout, quads } = paintWholeRun(run, 16, BLACK, 0, canvasLayout);
    expect(rasterLayout).toBe(canvasLayout);
    expect(quads.positions).toHaveLength(12);
  });

  it('paints the glyphs at the phase of the item', () => {
    const rasterAt = (itemOriginPx: { x: number; y: number }) =>
      paintWholeRun(run, 16, BLACK, 0, canvasLayout, { itemOriginPx }).raster;
    expect(rasterAt({ x: 0.5, y: 0 })).not.toEqual(rasterAt({ x: 0, y: 0 }));
  });

  it('keeps the phase of its item in the quad', () => {
    const leftOf = (itemOriginPx: { x: number; y: number }) =>
      paintWholeRun(run, 16, BLACK, 0, canvasLayout, { itemOriginPx }).quads.positions[0]!;
    expect(leftOf({ x: 7.25, y: 0 })).toBe(leftOf({ x: 0, y: 0 }) - 0.25);
  });
});
