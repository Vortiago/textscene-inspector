/**
 * The `FontMetrics` for a runtime-loaded scene font, as pure arithmetic. The DOM calls arrive as
 * the injected `measureWidthUnits`, so the module runs under happy-dom with a fake measurer.
 */

import type { FaceGlyphs, FontMetrics } from './fontMetrics';

/** A width in design units for a string of one or more characters. `sceneFontLoader.ts` binds it to canvas. */
export type DesignUnitWidthFn = (text: string) => number;

/** Mixed-case Latin plus digits, standing in for the OS/2 `xAvgCharWidth` that `sfntTables.ts` does not read. */
const AVERAGE_ADVANCE_SAMPLE = 'ABCXYZabcxyz0123456789';

export interface RuntimeFontMetricsInput {
  readonly scalars: Pick<
    FontMetrics,
    'unitsPerEm' | 'ascent' | 'descent' | 'underlinePosition' | 'underlineThickness'
  >;
  /** Measured at `fontSizePx === unitsPerEm`, so canvas px and design units coincide. */
  readonly measureWidthUnits: DesignUnitWidthFn;
  /** The unique CSS font family the font was registered under, which a canvas-2D painter sets `ctx.font` to. */
  readonly cssFontFamily: string;
  /** From the font's `cmap`: canvas has no "no glyph" signal. */
  readonly hasGlyph: (ch: string) => boolean;
  /** From the font's tables: the glyphs each cluster of a run draws, and where its marks sit. Absent for a font this previewer cannot read. */
  readonly glyphs?: FaceGlyphs;
  /** The ink box of one character, measured like `measureWidthUnits`. */
  readonly measureInkUnits?: (ch: string) => GlyphInk;
}

/** How far a glyph's ink reaches from its pen on each side, in design units (`TextMetrics`). */
export interface GlyphInk {
  readonly left: number;
  readonly right: number;
  readonly above: number;
  readonly below: number;
}

/** `FontMetrics` of a face the canvas painter draws into rasters. `TextRunMesh.tsx` dispatches on `kind`. */
export type CanvasFontMetrics = RegisteredCanvasFontMetrics | OutlineCanvasFontMetrics;

interface CanvasFaceMetrics extends FontMetrics {
  readonly kind: 'canvas';
}

/** A face of a registered `FontFace`: the browser draws its glyphs as text where the previewer cannot read its outlines. */
export interface RegisteredCanvasFontMetrics extends CanvasFaceMetrics {
  /** The CSS family of the `FontFace`, which the painter sets `ctx.font` to. */
  readonly cssFontFamily: string;
  /**
   * The ink box of `ch` as the browser draws it. Absent, or undefined for one character, where the
   * face measures none: its raster then takes a wider bound.
   */
  readonly getGlyphInkUnits?: (ch: string) => GlyphInk | undefined;
}

/**
 * A face with no `FontFace`: it draws from its `outlines` alone, and draws nothing while it has
 * none. A glyph with no contour draws nothing, as FreeType gives it an empty bitmap, so the face
 * has no ink box to measure.
 */
export interface OutlineCanvasFontMetrics extends CanvasFaceMetrics {
  readonly cssFontFamily?: undefined;
  readonly getGlyphInkUnits?: undefined;
}

/** Narrows a `FontMetrics` to `CanvasFontMetrics`. */
export function isCanvasFontMetrics(metrics: FontMetrics | undefined): metrics is CanvasFontMetrics {
  return metrics?.kind === 'canvas';
}

/**
 * Builds a `RegisteredCanvasFontMetrics` from raw scalars and an injected width measurer. It memoises each
 * advance and pair, because the measurer is a DOM call and the shaper asks once per character and
 * pair on every shape.
 */
export function createRuntimeFontMetrics(input: RuntimeFontMetricsInput): RegisteredCanvasFontMetrics {
  const { scalars, measureWidthUnits, cssFontFamily, hasGlyph, measureInkUnits, glyphs } = input;

  const advanceCache = new Map<string, number>();
  const kerningCache = new Map<string, number>();
  const inkCache = new Map<string, GlyphInk>();
  let averageAdvanceUnitsCache: number | undefined;

  function measureChar(ch: string): number {
    let width = advanceCache.get(ch);
    if (width === undefined) {
      width = measureWidthUnits(ch);
      advanceCache.set(ch, width);
    }
    return width;
  }

  return {
    kind: 'canvas',
    cssFontFamily,
    unitsPerEm: scalars.unitsPerEm,
    ascent: scalars.ascent,
    descent: scalars.descent,
    underlinePosition: scalars.underlinePosition,
    underlineThickness: scalars.underlineThickness,
    hasGlyph,
    ...glyphs,

    // Never `null`: canvas has no "no glyph" signal, and the measured width is what `fillText`
    // paints. It carries the real `hmtx` advance, not a hand-parsed one, though a measured float
    // can differ by one 1/64 step from the integer `hmtx` value after quantisation.
    getGlyphAdvanceUnits(ch: string): number {
      return measureChar(ch);
    },

    getGlyphInkUnits: measureInkUnits
      ? (ch: string): GlyphInk => {
          let ink = inkCache.get(ch);
          if (!ink) inkCache.set(ch, (ink = measureInkUnits(ch)));
          return ink;
        }
      : undefined,

    // From canvas, not a hand-parsed `kern` table: a measured pair carries the OpenType `GPOS`
    // kerning, which a `kern` reader misses.
    getKerningAdjustmentUnits(a: string, b: string): number {
      const key = `${a}\0${b}`;
      let adjustment = kerningCache.get(key);
      if (adjustment === undefined) {
        adjustment = measureWidthUnits(a + b) - measureChar(a) - measureChar(b);
        kerningCache.set(key, adjustment);
      }
      return adjustment;
    },

    get averageAdvanceUnits(): number {
      if (averageAdvanceUnitsCache === undefined) {
        averageAdvanceUnitsCache = measureWidthUnits(AVERAGE_ADVANCE_SAMPLE) / AVERAGE_ADVANCE_SAMPLE.length;
      }
      return averageAdvanceUnitsCache;
    },
  };
}
