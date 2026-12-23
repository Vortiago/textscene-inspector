/**
 * The BMFont painter's geometry: every glyph with ink as a quad over its page image, as
 * `font_draw_glyph` draws a bitmap glyph (`modules/text_server_adv/text_server_adv.cpp:4072-4108`).
 * The page fills of a font stack into one sheet, so a run is one mesh and one draw. Geometry is in
 * Godot pixels with Y negated once per vertex into three's Y-up space, as the quad of a canvas run
 * is (`canvasTextPainter.ts`).
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import type { FillSheet } from '../../../../resources/fonts/font/types';
import type { BitmapFontMetrics } from './bitmapFontMetrics';
import { originPhase, type CanvasTextPaintOptions } from './canvasTextPainter';
import { glyphOriginsPx } from './glyphPen';
import { drawsGlyphRect, snapsPen, type GlyphDrawer } from './glyphDrawer';
import { hasFinitePen } from './glyphPainter';
import type { GlyphPlacement, TextLayoutResult } from './textLayout';
import { lineBaselinesPx } from './lineExtent';
import { VECTOR2_ZERO } from '../../../../godot/math/vector';

/** A new texture of the sheet. `TextRunMesh.tsx` shares one for each sampling among the runs of a sheet. */
export function createSheetTexture(sheet: FillSheet): THREE.DataTexture {
  const texture = new THREE.DataTexture(sheet.data, sheet.width, sheet.height, THREE.RGBAFormat);
  // The rows are top first, so v counts down the image and no flip applies.
  texture.flipY = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export interface BitmapQuads {
  /** `Float32Array`, 3 components/vertex, 4 vertices/glyph, order TL/TR/BL/BR. */
  positions: Float32Array;
  /** `Float32Array`, 2 components/vertex, same vertex order as `positions`. */
  uvs: Float32Array;
  /** `Uint32Array`, 6 indices/glyph. */
  indices: Uint32Array;
}

export type BitmapPaintOptions = Pick<CanvasTextPaintOptions, 'glyphDrawer' | 'itemOriginPx' | 'penSum'>;

/** The glyph a placement draws, undefined where it has no ink, no finite pen or no fill in `sheet`. */
function inkedGlyph(
  placement: GlyphPlacement,
  metrics: BitmapFontMetrics,
  sheet: FillSheet,
  drawer: GlyphDrawer
) {
  if (placement.controlCodepoint !== undefined || !hasFinitePen(placement)) return undefined;
  const glyph = metrics.glyphOf(placement.char);
  const hasInk =
    glyph &&
    drawsGlyphRect(drawer, glyph.width, glyph.height) &&
    sheet.rowOffsets[glyph.fillIndex] !== undefined;
  return hasInk ? glyph : undefined;
}

/** The quads of `layout` over `sheet`. A BMFont pen floors with no subpixel shift (`font.cpp:1433`). */
export function buildBitmapQuads(
  layout: TextLayoutResult,
  metrics: BitmapFontMetrics,
  fontSizePx: number,
  sheet: FillSheet,
  { glyphDrawer = 'canvasItem', itemOriginPx = VECTOR2_ZERO, penSum = 'alongLine' }: BitmapPaintOptions = {}
): BitmapQuads {
  const baselinesPx = lineBaselinesPx(layout);
  const floorsPen = snapsPen(glyphDrawer, fontSizePx, metrics);
  const inked = layout.lines.flatMap((line, lineIndex) => {
    const itemOriginsPx = floorsPen ? glyphOriginsPx(line, itemOriginPx.x, penSum) : [];
    return line.glyphs.flatMap((placement, index) => {
      const glyph = inkedGlyph(placement, metrics, sheet, glyphDrawer);
      return glyph ? [{ glyph, placement, lineIndex, itemOriginXPx: itemOriginsPx[index] ?? 0 }] : [];
    });
  });
  const positions = new Float32Array(inked.length * 4 * 3);
  const uvs = new Float32Array(inked.length * 4 * 2);
  const indices = new Uint32Array(inked.length * 6);
  const scale = metrics.pxPerUnit(fontSizePx);
  const sheetWidthInverse = 1 / sheet.width;
  const sheetHeightInverse = 1 / sheet.height;

  let quad = 0;
  const phase = originPhase(itemOriginPx);
  for (const { glyph, placement, lineIndex, itemOriginXPx } of inked) {
    const rowOffset = sheet.rowOffsets[glyph.fillIndex]!;
    const baselinePx = baselinesPx[lineIndex]!;
    const penX = placement.x + (placement.xOffset ?? 0);
    const penY = baselinePx + (placement.yOffset ?? 0);
    const originX = floorsPen ? Math.floor(itemOriginXPx) - itemOriginPx.x : penX;
    const originY = floorsPen ? Math.floor(phase.y + penY) - phase.y : penY;
    const left = originX + glyph.offsetX * scale;
    const top = originY + glyph.offsetY * scale;
    const right = left + glyph.width * scale;
    const bottom = top + glyph.height * scale;
    const vertex = quad * 4;
    positions.set([left, -top, 0, right, -top, 0, left, -bottom, 0, right, -bottom, 0], vertex * 3);

    const u0 = glyph.x * sheetWidthInverse;
    const u1 = (glyph.x + glyph.width) * sheetWidthInverse;
    const vTop = (rowOffset + glyph.y) * sheetHeightInverse;
    const vBottom = (rowOffset + glyph.y + glyph.height) * sheetHeightInverse;
    uvs.set([u0, vTop, u1, vTop, u0, vBottom, u1, vBottom], vertex * 2);
    indices.set([vertex + 2, vertex + 3, vertex, vertex + 3, vertex + 1, vertex], quad * 6);
    quad++;
  }
  return { positions, uvs, indices };
}
