import * as THREE from 'three';
import { maxBaselineShiftPx, maxEmboldenGrowthPx } from './canvasVariation';
import type { ByteColour } from './glyphCoverage';
import { canvasGlyphPenXPx, faceStrikeSize, subpixelHalfStepPx, type FontMetrics } from './fontMetrics';
import type { GlyphPlacement, TextLayoutResult } from './textLayout';
import { lineBaselinesPx, tallestAscentPx } from './lineExtent';
import { isCanvasFontMetrics, type CanvasFontMetrics } from './runtimeFontMetrics';
import {
  INK_OVERSHOOT_PX,
  hasFinitePen,
  hasOwnGlyph,
  type GlyphPainter,
  type PlacedGlyph,
  type RasterFrame,
} from './glyphPainter';
import { hasOutlines, outlineGlyphPainter } from './outlineGlyphPainter';
import { browserTextPainter } from './browserTextPainter';
import { blankGlyphPainter } from './blankGlyphPainter';
import { canvasItemFacing } from '../../../canvasItemFacing';
import type { CanvasItemPixelMaterial } from '../../../components/LitCanvasItemPixels';
import { injectProgram } from '../../../materialProgramInputs';
import { CANVAS_SRGB_DEFINES } from '../../../canvasSrgbMultiply';
import type { Rgba } from '../../../../godot/math/math';
import { GLYPH_DRAWER_RULES, drawsGlyphRect, snapsPen, type GlyphDrawer } from './glyphDrawer';
import { fposmodp } from '../../../../godot/math/math';
import { VECTOR2_ZERO, type Vector2 } from '../../../../godot/math/vector';
import type { Rect2 } from '../../../../godot/math/rect2';
import { channelToByte } from '../../../../utils/colorSpace';
import { glyphOriginsPx, type PenSum } from './glyphPen';
import { packGlyphCells } from './glyphCells';
import { SNAP_UV_NUDGE } from '../../../vertexSnap';
import type { RunColours } from './colour/colourGlyphRaster';
import { WHITE_MODULATE } from '../../../canvasItemModulate';

/** The least `MAX_TEXTURE_SIZE` of WebGL 2 (OpenGL ES 3.0, table 6.28). */
export const MAX_RASTER_WIDTH_PX = 2048;

/** 64 MB of texels. A font of a project sets the size of a cell, so nothing else bounds them. */
const MAX_CELLS_SIDE_PX = 4096;

/** Halves to whole texels to mip level 6. */
const MIP_BLOCK_PX = 64;

/** text_server_adv.cpp:873 */
export function rasterBlockPx(mipmapped: boolean): number {
  return mipmapped ? MIP_BLOCK_PX : 1;
}

/** A pen box counts up to this width: ink has a reach of its own, and a tab or font spacing holds none. */
const WIDEST_PEN_BOX_PX = MAX_RASTER_WIDTH_PX / 2;

function withinWidestPenBox(glyph: GlyphPlacement): GlyphPlacement {
  return glyph.advance > WIDEST_PEN_BOX_PX ? { ...glyph, advance: WIDEST_PEN_BOX_PX } : glyph;
}

/** label_3d.cpp:345-350 */
function wholeRasterPx(cssPx: number, blockPx: number): number {
  return Math.max(1, Math.ceil(cssPx / blockPx)) * blockPx;
}

export interface CanvasTextCanvasLayout {
  /** The drawn extent (`drawnExtentPx`), plus both pads and the origin phase, in whole blocks. */
  canvasWidthPx: number;
  /** `layout.heightPx` plus twice `offsetYPx`, in whole blocks. */
  canvasHeightPx: number;
  /** Where x=0 of `layout` sits in the raster, CSS px: negative for ink that starts past the first block. */
  offsetXPx: number;
  /** Top padding, CSS px: `INK_OVERSHOOT_PX` plus any outline-stroke reach. */
  offsetYPx: number;
  /** The block of `rasterBlockPx` that both sizes hold a whole number of. */
  blockPx: number;
}

/** Sizes the raster of `layout` at an italic `skew` (0 is upright) and a `strokeWidthPx` (0 fills). */
export function computeCanvasTextCanvasLayout(
  layout: TextLayoutResult,
  skew: number,
  strokeWidthPx: number,
  originPhasePx: Readonly<Vector2>,
  blockPx: number
): CanvasTextCanvasLayout {
  const { x: padXPx, y: offsetYPx } = rasterPadsPx(layout, skew, strokeWidthPx);
  const { startPx, endPx } = drawnExtentPx(layout, skew);
  const rasterLeftPx = Math.floor((Math.floor(startPx) - padXPx) / blockPx) * blockPx;
  return {
    // The quad sits `originPhasePx.x` left of the run origin, so the content reaches that much further right.
    canvasWidthPx: wholeRasterPx(endPx + padXPx - rasterLeftPx + originPhasePx.x, blockPx),
    canvasHeightPx: wholeRasterPx(layout.heightPx + 2 * offsetYPx, blockPx),
    offsetXPx: -rasterLeftPx,
    offsetYPx,
    blockPx,
  };
}

/** The pad on each edge of the raster of `layout`, in whole px: the shear, the stroke and the embolden. */
export function rasterPadsPx(layout: TextLayoutResult, skew: number, strokeWidthPx: number): Vector2 {
  // A centred stroke reaches half its width outside the contour on every side,
  // horizontally too, where an upright fill needs no pad.
  const strokePadPx = strokeWidthPx / 2;
  // An embolden reaches its full growth right and up.
  const emboldenPadPx = maxEmboldenGrowthPx(layout);
  // A glyph's ink reaches its own descent below its shifted baseline, past the line's box.
  const offsetYPx = INK_OVERSHOOT_PX + Math.ceil(strokePadPx + emboldenPadPx + maxBaselineShiftPx(layout));
  // The worst-case shear offset over a line's rows, `dx(y) = -skew * (y - baselinePx)`: every row
  // of the raster above the baseline. A font's
  // descent is shorter than its ascent, so the rows below shear less.
  const shearPadPx = Math.abs(skew) * (tallestAscentPx(layout) + offsetYPx);
  // Whole pixels, as Godot draws a glyph texture texel-aligned: a fractional pad puts each texel
  // between two screen pixels, and the linear filter thins every edge.
  return { x: Math.ceil(shearPadPx + strokePadPx + emboldenPadPx), y: offsetYPx };
}

/**
 * Whole pixels past a glyph's reach that its drawn ink can land. The painter floors a pen by up to
 * 1 px (`canvasGlyphPenXPx`) or rounds it a quarter pixel right, and a hinted outline grid-fits under
 * half a pixel past its measured box: 1.5 px on the left, 0.75 px on the right.
 */
const INK_SLACK_LEFT_PX = 2;
const INK_SLACK_RIGHT_PX = 1;

/**
 * The span of the ink of the glyphs at `skew` as the painter draws them, pen boxes, pen snap and
 * hinting included: Godot draws a glyph quad whole past its side bearing. A space, a line break or a
 * control draws no ink, so it spans its pen box on every painter. A fallback face's run keeps
 * its glyphs at their places on the line (`faceLayouts.ts`), so its raster spans them alone. A layout
 * with no glyph spans its width.
 */
export function drawnExtentPx(layout: TextLayoutResult, skew: number): PxSpan {
  let startPx = Infinity;
  let endPx = -Infinity;
  const spanOf = glyphSpanReader(layout, skew);
  for (const { glyphs } of layout.lines) {
    for (const glyph of glyphs) {
      const span = spanOf(glyph);
      if (!span) continue;
      startPx = Math.min(startPx, span.startPx);
      endPx = Math.max(endPx, span.endPx);
    }
  }
  if (startPx !== Infinity) return { startPx, endPx };
  return { startPx: 0, endPx: Number.isFinite(layout.widthPx) ? layout.widthPx : 0 };
}

/** The place of an extent on its line, in px from the origin of the run. */
export interface PxSpan {
  startPx: number;
  endPx: number;
}

/** Reads the span of a glyph of `layout`, ink and pen box, or null for a glyph at an infinite pen. */
export function glyphSpanReader(
  layout: TextLayoutResult,
  skew: number
): (glyph: GlyphPlacement) => PxSpan | null {
  const lineAscentPx = tallestAscentPx(layout);
  const reachOf = painterOf(canvasFaceOf(layout)).reachReader(skew, lineAscentPx);
  const penBoxOf = blankGlyphPainter.reachReader(skew, lineAscentPx);
  return (glyph) => {
    if (!hasFinitePen(glyph)) return null;
    const boxed = withinWidestPenBox(glyph);
    const { leftPx, rightPx } = hasOwnGlyph(glyph) ? reachOf(boxed) : penBoxOf(boxed);
    const originX = glyph.x + (glyph.xOffset ?? 0);
    return {
      startPx: originX - leftPx - INK_SLACK_LEFT_PX,
      endPx: originX + rightPx + INK_SLACK_RIGHT_PX,
    };
  };
}

/** The vertex, UV and index buffers of the one quad of a raster. */
export interface CanvasTextQuadArrays {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/**
 * One quad spanning the padded raster, placed so the layout origin is at x = 0, in Godot px, +Y
 * down, negated to three's Y-up. The quad
 * covers the ink of the glyphs (`drawnExtentPx`). It moves back by `originPhasePx`, so its texels
 * land on the item's whole pixels.
 */
export function buildCanvasTextQuadArrays(
  canvasLayout: CanvasTextCanvasLayout,
  originPhasePx: Readonly<Vector2> = VECTOR2_ZERO
): CanvasTextQuadArrays {
  // The whole canvas, not `layout.widthPx + offsetXPx`: the rounding slack sits
  // on this edge, and the quad must span it or the raster samples stretched.
  const wholeRaster = { x: 0, y: 0, w: canvasLayout.canvasWidthPx, h: canvasLayout.canvasHeightPx };
  return buildCanvasGlyphQuadArrays([wholeRaster], canvasLayout, originPhasePx);
}

/**
 * How far a canvas item moves the pen of a face drawn off its strike's width, which it does not
 * floor: the half step alone (`text_server_adv.cpp:4074-4079`). Label3D adds no step.
 */
function scaledPenShiftPx(
  glyphDrawer: GlyphDrawer,
  fontSizePx: number,
  metrics: Pick<FontMetrics, 'outlines'>
): number {
  const strike = faceStrikeSize(metrics, fontSizePx);
  if (!GLYPH_DRAWER_RULES[glyphDrawer].roundsPen || !strike || strike.scale === 1) return 0;
  return subpixelHalfStepPx(fontSizePx);
}

/** Where a run's quad starts and its baseline floors: past the whole pixel (`text_server_adv.cpp:4082`). */
export function originPhase(placePx: Readonly<Vector2>): Vector2 {
  return { x: fposmodp(placePx.x, 1), y: fposmodp(placePx.y, 1) };
}

/**
 * The opaque colour of a Godot sRGB colour's 0-1 channels, unconverted: canvas fill colours are
 * sRGB, and the `SRGBColorSpace` texture gets three's decode. The material's `opacity` applies
 * `tint.a` once.
 */
function opaqueByteColour(tint: Pick<Rgba, 'r' | 'g' | 'b'>): ByteColour {
  return [channelToByte(tint.r), channelToByte(tint.g), channelToByte(tint.b)];
}

export interface CanvasTextPaintOptions {
  /** A positive width paints the outline ring instead of the fill, as Godot's separate outline surface (`label_3d.cpp:610-615`). */
  strokeWidthPx?: number;
  /**
   * The Godot code that draws the glyphs, `'canvasItem'` by default: a canvas item puts the pen on its
   * subpixel step (`canvasGlyphPenXPx`) and floors the baseline. A Label3D mesh keeps both (`glyphDrawer.ts`).
   */
  glyphDrawer?: GlyphDrawer;
  /** The run's place in its canvas item, which the pen and the baseline include. Zero by default. */
  itemOriginPx?: Readonly<Vector2>;
  /** Where the holder starts its pen sum, `'alongLine'` by default as `TextServer::shaped_text_draw` does. */
  penSum?: PenSum;
  /**
   * The colour that tints a colour glyph's texels in place of the tint's colour. Godot keeps only the
   * alpha of the font colour for one (`text_server_adv.cpp:4044-4046`), so a canvas item's modulate
   * alone tints it. A channel over 1 brightens the texel up to the clamp. White by default.
   */
  colourGlyphTint?: Pick<Rgba, 'r' | 'g' | 'b'>;
}

/**
 * The painter of a run on `face`: the contours of a face with outlines, else the text of its
 * `FontFace`, else nothing.
 */
function painterOf(face: CanvasFontMetrics): GlyphPainter {
  if (hasOutlines(face)) return outlineGlyphPainter(face);
  return face.cssFontFamily === undefined ? blankGlyphPainter : browserTextPainter(face);
}

/** The face `layout` was shaped against, which a canvas text run requires to be a canvas face. */
function canvasFaceOf(layout: TextLayoutResult): CanvasFontMetrics {
  const face = layout.fontMetrics;
  if (!isCanvasFontMetrics(face)) {
    throw new Error(`expected a layout shaped against a canvas face, got a ${face.kind} face`);
  }
  return face;
}

/**
 * Draws `layout`, shaped against a `'canvas'`-kind `FontMetrics`, glyph by glyph at each
 * `GlyphPlacement.x`, by the one painter its face takes. `skew` shears each glyph's ink about its
 * own baseline. Null where the browser text painter runs and the document has no 2D context.
 */
// Happy-dom has no 2D context, so a unit test gives the canvas a recording one and reads its calls
// and the raster it returns.
export function paintSceneFontCanvas(
  layout: TextLayoutResult,
  fontSizePx: number,
  tint: Rgba,
  skew: number,
  canvasLayout: CanvasTextCanvasLayout,
  options: CanvasTextPaintOptions = {}
): ImageData | null {
  const frame = rasterFrame(layout, fontSizePx, skew, canvasLayout, options);
  const glyphs = placeGlyphs(layout, frame, options);
  return painterOf(frame.metrics).paint(glyphs, frame, runColours(tint, options));
}

/** The raster of a run, and the quads that place it. */
export interface PaintedRun {
  raster: ImageData | null;
  rasterLayout: CanvasTextCanvasLayout;
  quads: CanvasTextQuadArrays;
}

/** The run as one quad over its raster. */
export function paintWholeRun(
  layout: TextLayoutResult,
  fontSizePx: number,
  tint: Rgba,
  skew: number,
  canvasLayout: CanvasTextCanvasLayout,
  options: CanvasTextPaintOptions = {}
): PaintedRun {
  const { itemOriginPx = VECTOR2_ZERO } = options;
  return {
    raster: paintSceneFontCanvas(layout, fontSizePx, tint, skew, canvasLayout, options),
    rasterLayout: canvasLayout,
    quads: buildCanvasTextQuadArrays(canvasLayout, originPhase(itemOriginPx)),
  };
}

/** `paintSceneFontCanvas` with each glyph in a cell of its own, for a viewport that moves each quad. */
export function paintGlyphCells(
  layout: TextLayoutResult,
  fontSizePx: number,
  tint: Rgba,
  skew: number,
  canvasLayout: CanvasTextCanvasLayout,
  options: CanvasTextPaintOptions = {}
): PaintedRun {
  const { itemOriginPx = VECTOR2_ZERO } = options;
  const runFrame = rasterFrame(layout, fontSizePx, skew, canvasLayout, options);
  const painter = painterOf(runFrame.metrics);
  const rectOf = (painter.inkRectReader ?? painter.rectReader)(runFrame);
  const drawn = drawnGlyphs(layout, runFrame, options, (glyph) =>
    rectOf({ ...glyph, placement: withinWidestPenBox(glyph.placement) })
  );
  const { distinct, distinctOf } = distinctGlyphs(drawn);
  const { cells, widthPx, heightPx } = packGlyphCells(
    distinct.map(({ rect }) => rect),
    canvasLayout.canvasWidthPx
  );
  if (Math.max(widthPx, heightPx) > MAX_CELLS_SIDE_PX)
    return paintWholeRun(layout, fontSizePx, tint, skew, canvasLayout, options);
  const inCells = distinct.map(({ glyph, rect }, index) => ({
    ...glyph,
    penX: glyph.penX + cells[index]!.x - rect.x,
    baselineY: glyph.baselineY + cells[index]!.y - rect.y,
  }));
  const rasterLayout = {
    ...canvasLayout,
    canvasWidthPx: wholeRasterPx(widthPx, canvasLayout.blockPx),
    canvasHeightPx: wholeRasterPx(heightPx, canvasLayout.blockPx),
  };
  const frame = { ...runFrame, canvasLayout: rasterLayout };
  const nudge = fontTextureNudgePx(fontSizePx, rasterLayout);
  const sampled = cells.map((cell) => ({ ...cell, x: cell.x + nudge.x, y: cell.y + nudge.y }));
  const rects = drawn.map(({ rect }) => rect);
  const cellOfQuad = distinctOf.map((index) => sampled[index]!);
  return {
    raster: drawn.length > 0 ? painter.paint(inCells, frame, runColours(tint, options)) : null,
    rasterLayout,
    quads: buildCanvasGlyphQuadArrays(rects, rasterLayout, originPhase(itemOriginPx), cellOfQuad),
  };
}

interface DrawnGlyph {
  readonly glyph: PlacedGlyph;
  readonly rect: Rect2;
}

/** The glyphs of `drawn` that differ in their pixels, and the index of the one each glyph draws like. */
function distinctGlyphs(drawn: readonly DrawnGlyph[]): { distinct: DrawnGlyph[]; distinctOf: number[] } {
  const distinct: DrawnGlyph[] = [];
  const indexOf = new Map<string, number>();
  const faces = new Map<FontMetrics, number>();
  const distinctOf = drawn.map((entry) => {
    const { fontMetrics } = entry.glyph.placement;
    if (!faces.has(fontMetrics)) faces.set(fontMetrics, faces.size);
    const key = `${faces.get(fontMetrics)} ${pixelsKey(entry)}`;
    const known = indexOf.get(key);
    if (known !== undefined) return known;
    indexOf.set(key, distinct.length);
    return distinct.push(entry) - 1;
  });
  return { distinct, distinctOf };
}

/** Equal for two glyphs of one face that rasterise alike, each at its place within its pixel. */
function pixelsKey({ glyph: { placement, penX, baselineY }, rect }: DrawnGlyph): string {
  const { char, cluster, glyphIndex, fontSizePx, emboldenGrowthPx } = placement;
  const { x, y } = originPhase({ x: penX, y: baselineY });
  const place = [x, y, rect.x - penX, rect.y - baselineY, rect.w, rect.h];
  return JSON.stringify([char, cluster, glyphIndex, fontSizePx, emboldenGrowthPx, ...place]);
}

// text_server_adv.cpp:871-878
/** The side of the texture Godot packs the glyphs of a font size in. */
const fontTexturePx = (fontSizePx: number) =>
  Math.min(THREE.MathUtils.ceilPowerOfTwo(Math.max(fontSizePx * 8, 256)), 1024);

/** How far a snapped vertex moves the sample in Godot's font texture, less what it moves in the raster. */
function fontTextureNudgePx(
  fontSizePx: number,
  { canvasWidthPx, canvasHeightPx }: CanvasTextCanvasLayout
): Vector2 {
  const texturePx = fontTexturePx(fontSizePx);
  return { x: SNAP_UV_NUDGE * (texturePx - canvasWidthPx), y: SNAP_UV_NUDGE * (texturePx - canvasHeightPx) };
}

function runColours(tint: Rgba, { colourGlyphTint = WHITE_MODULATE }: CanvasTextPaintOptions): RunColours {
  return {
    text: opaqueByteColour(tint),
    colourGlyphs: [colourGlyphTint.r, colourGlyphTint.g, colourGlyphTint.b],
  };
}

/** The frame of the raster `canvasLayout` sizes for `layout`, which a canvas face shaped. */
function rasterFrame(
  layout: TextLayoutResult,
  fontSizePx: number,
  skew: number,
  canvasLayout: CanvasTextCanvasLayout,
  { glyphDrawer = 'canvasItem', strokeWidthPx = 0 }: CanvasTextPaintOptions
): RasterFrame {
  const metrics = canvasFaceOf(layout);
  return {
    metrics,
    fontSizePx,
    skew,
    canvasLayout,
    snapsGlyphs: snapsPen(glyphDrawer, fontSizePx, metrics),
    roundsPen: GLYPH_DRAWER_RULES[glyphDrawer].roundsPen,
    strokeWidthPx,
  };
}

/** Each glyph of `layout` that draws, at its pen and baseline in the raster. */
function placeGlyphs(
  layout: TextLayoutResult,
  { metrics, fontSizePx, canvasLayout, snapsGlyphs }: RasterFrame,
  { glyphDrawer = 'canvasItem', itemOriginPx = VECTOR2_ZERO, penSum = 'alongLine' }: CanvasTextPaintOptions
): PlacedGlyph[] {
  const unsnappedPenShiftPx = scaledPenShiftPx(glyphDrawer, fontSizePx, metrics);
  // The raster starts at the whole item pixel at or before the run origin, where its quad sits.
  const phase = originPhase(itemOriginPx);
  const wholeOriginXPx = itemOriginPx.x - phase.x;
  const baselinesPx = lineBaselinesPx(layout);
  return layout.lines.flatMap((line, lineIndex) => {
    const lineBaselinePx = baselinesPx[lineIndex]!;
    // Godot floors the pen after it adds the glyph's `y_off` (`text_server_adv.cpp:4083`).
    const baselineYOf = (yOffsetPx: number): number =>
      canvasLayout.offsetYPx +
      (snapsGlyphs ? Math.floor(phase.y + lineBaselinePx + yOffsetPx) : lineBaselinePx + yOffsetPx);
    const itemOriginsPx = snapsGlyphs ? glyphOriginsPx(line, itemOriginPx.x, penSum) : [];
    return line.glyphs.flatMap((placement, index) => {
      if (!hasOwnGlyph(placement) || !hasFinitePen(placement)) return [];
      // A glyph at an infinite `baseline_offset` lands nowhere on Godot's canvas.
      if (!Number.isFinite(placement.yOffset ?? 0)) return [];
      const penX =
        canvasLayout.offsetXPx +
        (snapsGlyphs
          ? canvasGlyphPenXPx(itemOriginsPx[index]!, fontSizePx, metrics) - wholeOriginXPx
          : placement.x + (placement.xOffset ?? 0) + unsnappedPenShiftPx);
      return [{ placement, penX, baselineY: baselineYOf(placement.yOffset ?? 0) }];
    });
  });
}

/**
 * The rectangle of the quad Godot draws for each glyph of `layout`, in raster px, as its painter
 * reads it. A glyph `glyphDrawer` skips has none (`glyphDrawer.ts`).
 */
export function canvasGlyphRects(
  layout: TextLayoutResult,
  fontSizePx: number,
  skew: number,
  canvasLayout: CanvasTextCanvasLayout,
  options: CanvasTextPaintOptions = {}
): Rect2[] {
  const frame = rasterFrame(layout, fontSizePx, skew, canvasLayout, options);
  const rectOf = painterOf(frame.metrics).rectReader(frame);
  return drawnGlyphs(layout, frame, options, rectOf).map(({ rect }) => rect);
}

/** Each glyph of `layout` that `glyphDrawer` draws, with its rectangle. */
function drawnGlyphs(
  layout: TextLayoutResult,
  frame: RasterFrame,
  options: CanvasTextPaintOptions,
  rectOf: (glyph: PlacedGlyph) => Rect2 | null
): DrawnGlyph[] {
  const { glyphDrawer = 'canvasItem' } = options;
  return placeGlyphs(layout, frame, options).flatMap((glyph) => {
    const rect = rectOf(glyph);
    return rect && drawsGlyphRect(glyphDrawer, rect.w, rect.h) ? [{ glyph, rect }] : [];
  });
}

/** A quad for each of `rects`, in the space of `buildCanvasTextQuadArrays`, that samples its cell. */
export function buildCanvasGlyphQuadArrays(
  rects: readonly Rect2[],
  { canvasWidthPx, canvasHeightPx, offsetXPx, offsetYPx }: CanvasTextCanvasLayout,
  originPhasePx: Readonly<Vector2> = VECTOR2_ZERO,
  cells: readonly Rect2[] = rects
): CanvasTextQuadArrays {
  const positions = new Float32Array(rects.length * 4 * 3);
  const uvs = new Float32Array(rects.length * 4 * 2);
  const indices = new Uint32Array(rects.length * 6);
  rects.forEach(({ x, y, w, h }, quad) => {
    const left = x - offsetXPx - originPhasePx.x;
    const right = left + w;
    const top = y - offsetYPx - originPhasePx.y;
    const bottom = top + h;
    const vertex = quad * 4;
    // Vertex order TL, TR, BL, BR, as the raster quad.
    positions.set([left, -top, 0, right, -top, 0, left, -bottom, 0, right, -bottom, 0], vertex * 3);
    const cell = cells[quad]!;
    const u0 = cell.x / canvasWidthPx;
    const u1 = (cell.x + w) / canvasWidthPx;
    // flipY=true: v=1 at the raster's top row.
    const vTop = 1 - cell.y / canvasHeightPx;
    const vBottom = 1 - (cell.y + h) / canvasHeightPx;
    uvs.set([u0, vTop, u1, vTop, u0, vBottom, u1, vBottom], vertex * 2);
    indices.set([vertex + 2, vertex + 3, vertex, vertex + 3, vertex + 1, vertex], quad * 6);
  });
  return { positions, uvs, indices };
}

interface CanvasTextMaterialOptions {
  map: THREE.Texture;
  /** Multiplies the raster's anti-aliasing alpha. The raster is opaque, so this is the only place `tint.a` applies. */
  opacity: number;
  /** The linear colour that multiplies the map. Omitted, white: a canvas raster has its tint baked in. A BMFont page does not. */
  color?: THREE.ColorRepresentation;
  /** Omitted, it takes `canvasItemFacing()`'s side. */
  side?: THREE.Side;
  clippingPlanes?: readonly THREE.Plane[];
  /** The lit Control's blend state and light-list sampling, or omitted for an unlit run. */
  pixelMaterial?: CanvasItemPixelMaterial;
}

// A `NoColorSpace` map takes the sRGB-multiply define from its own tag, as `canvasMapProps` does.
export function createCanvasTextMaterial(options: CanvasTextMaterialOptions): THREE.MeshBasicMaterial {
  const { map, opacity, color, side, clippingPlanes = [], pixelMaterial } = options;
  const { injection: pixelInjection, ...pixelState } = pixelMaterial ?? {};
  const material = new THREE.MeshBasicMaterial({
    map,
    opacity,
    ...(color !== undefined && { color }),
    depthTest: false,
    transparent: true,
    depthWrite: false,
    ...canvasItemFacing(side),
    clippingPlanes: [...clippingPlanes],
  });
  // After construction: `setValues` skips a key `MeshBasicMaterial` does not declare, as `defines`.
  if (map.colorSpace === THREE.NoColorSpace) {
    material.defines = { ...material.defines, ...CANVAS_SRGB_DEFINES };
  }
  // An explicit `side` outranks the facing the pixel material carries.
  material.setValues(side === undefined ? pixelState : { ...pixelState, side });
  injectProgram(material, pixelInjection);
  return material;
}
