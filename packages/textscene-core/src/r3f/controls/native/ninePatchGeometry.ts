/**
 * Pure geometry for a nine-patch draw, in the shape `RS::canvas_item_add_nine_patch`
 * takes from `NinePatchRect` (`scene/gui/nine_patch_rect.cpp:37-49`) and from
 * `StyleBoxTexture::draw` (`scene/resources/style_box_texture.cpp:165-184`).
 */

import { AxisStretchMode } from '../../../godot/scene/gui';
import type { EnumValue } from '../../../godot/classdb/enumNames.js';

interface NinePatchMargins {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// Both callers pass the same nine parameters (`style_box_texture.cpp:183`), so
// the input is those parameters, not a NinePatchRect.
export interface NinePatchInput {
  /** The destination rect's size in Godot pixels: `draw_size` per axis. */
  rectSize: { x: number; y: number };
  /** The full source texture's natural size, Godot pixels. */
  textureSize: { x: number; y: number };
  /**
   * The source window's top-left within the texture. `{0,0}` when no region
   * is authored: the base `Texture2D::get_rect_region` is a pass-through
   * (`scene/resources/texture.cpp:85-89`), so an unset region draws the whole texture.
   */
  regionOffset: { x: number; y: number };
  /** The source window's size. */
  regionSize: { x: number; y: number };
  margin: NinePatchMargins;
  axisH: EnumValue<typeof AxisStretchMode>;
  axisV: EnumValue<typeof AxisStretchMode>;
  drawCenter: boolean;
  // canvas.glsl:289
  /** `snap_2d_vertices_to_pixel` of the viewport the draw is in, and no parameter of the call. */
  snapsVertices: boolean;
}

export interface NinePatchGeometryBuffers {
  /** xyz triples, Godot pixels, dest-rect-local, +Y down, z=0. A caller flips and offsets. */
  positions: number[];
  indices: number[];
  /** uv pairs, three's convention (v=1 at the texture's top row). */
  uvs: number[];
  tiled?: NinePatchInput;
}

interface AxisCell {
  destStart: number;
  destEnd: number;
  /** Absolute texture-pixel coordinates (region offset already folded in). */
  srcStart: number;
  srcEnd: number;
  /** True for a cell from the "not a corner" branch. */
  isMiddle: boolean;
}

// Keep affine interpolation for ordinary tiles. Bound both axes before expanding either (64² quads).
const MAX_AXIS_CELLS = 64;

function middleCount(
  drawSize: number,
  regionSize: number,
  begin: number,
  end: number,
  mode: EnumValue<typeof AxisStretchMode>
): number | null {
  if (begin < 0 || end < 0) return null;
  if (mode === AxisStretchMode.STRETCH) return 1;
  const period = regionSize - begin - end;
  if (period < 1) return null;
  const ratio = (drawSize - end - begin) / period;
  const count = Math.max(1, mode === AxisStretchMode.TILE ? Math.ceil(ratio) : Math.floor(ratio + 0.5));
  return count + Number(begin > 0) + Number(end > 0) <= MAX_AXIS_CELLS ? count : null;
}

// canvas.glsl:435-467. Each branch maps an affine span of the source.
function solveAxisCells(
  drawSize: number,
  marginBegin: number,
  marginEnd: number,
  regionOrigin: number,
  regionSize: number,
  mode: EnumValue<typeof AxisStretchMode>,
  count: number
): AxisCell[] {
  const cells: AxisCell[] = [];
  // Keep a collapsed axis at the source coordinate, avoiding 0 × infinity in canvas.glsl:435-450.
  if (regionSize === 0) {
    return [
      { destStart: 0, destEnd: drawSize, srcStart: regionOrigin, srcEnd: regionOrigin, isMiddle: true },
    ];
  }

  // `pixel < margin_begin` (`:437-438`): an identity map, so one unscaled quad.
  // Clamped to `drawSize` when `marginBegin` alone exceeds it, matching the
  // shader's unconditional first check.
  const beginW = Math.min(Math.max(marginBegin, 0), drawSize);
  if (beginW > 0) {
    cells.push({
      destStart: 0,
      destEnd: beginW,
      srcStart: regionOrigin,
      srcEnd: regionOrigin + beginW,
      isMiddle: false,
    });
  }

  // `pixel >= draw_size - margin_end` (`:439-440`): an identity map anchored to
  // the far edge. `Math.max(beginW, …)` is the shader's first-branch-first order:
  // when the margins overlap, the rest lands here, cropped from the end
  // corner's own tail rather than scaled.
  const endDestStart = Math.max(beginW, drawSize - marginEnd);
  const endW = drawSize - endDestStart;

  const midDestLen = endDestStart - beginW;
  if (midDestLen > 0) {
    // Margins past the source end the span before its start, so the source runs backwards.
    const midSrcStart = regionOrigin + marginBegin;
    const midSrcEnd = regionOrigin + regionSize - marginEnd;
    // TILE crops the last repeat. TILE_FIT stretches each full strip to its share of the span.
    const width = mode === AxisStretchMode.TILE ? regionSize - marginBegin - marginEnd : midDestLen / count;
    for (let i = 0; i < count; i++) {
      const destStart = beginW + i * width;
      const destEnd = i + 1 === count ? endDestStart : beginW + (i + 1) * width;
      const isCropped = mode === AxisStretchMode.TILE && i + 1 === count;
      cells.push({
        destStart,
        destEnd,
        srcStart: midSrcStart,
        srcEnd: isCropped ? midSrcStart + (destEnd - destStart) : midSrcEnd,
        isMiddle: true,
      });
    }
  }

  if (endW > 0) {
    cells.push({
      destStart: endDestStart,
      destEnd: drawSize,
      srcStart: regionOrigin + regionSize - endW,
      srcEnd: regionOrigin + regionSize,
      isMiddle: false,
    });
  }

  return cells;
}

/** One quad's four corners, dest-local Godot pixels, in TL/TR/BR/BL order. */
function pushQuad(
  buf: NinePatchGeometryBuffers,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number
): void {
  const i = buf.positions.length / 3;
  buf.positions.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0);
  buf.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
  buf.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
}

/** `renderer_canvas_render_rd.cpp:2564-2574` */
function withWholeTextureForNoSource(input: NinePatchInput): NinePatchInput {
  const { regionOffset, regionSize, textureSize } = input;
  const hasSource = regionOffset.x !== 0 || regionOffset.y !== 0 || regionSize.x !== 0 || regionSize.y !== 0;
  return hasSource ? input : { ...input, regionSize: textureSize };
}

/** Empty buffers for a destination without an area. The caller guards "no texture". */
export function ninePatchGeometry(patch: NinePatchInput): NinePatchGeometryBuffers {
  const buffers: NinePatchGeometryBuffers = { positions: [], indices: [], uvs: [] };
  const input = withWholeTextureForNoSource(patch);
  const { rectSize, textureSize, regionOffset, regionSize, margin, axisH, axisV, drawCenter } = input;
  if (textureSize.x <= 0 || textureSize.y <= 0) return buffers;

  if (rectSize.x <= 0 || rectSize.y <= 0) return buffers;
  if (!drawCenter && !(margin.left || margin.right || margin.top || margin.bottom)) return buffers;
  const columns = middleCount(rectSize.x, regionSize.x, margin.left, margin.right, axisH);
  const rows = middleCount(rectSize.y, regionSize.y, margin.top, margin.bottom, axisV);
  // Only the four corners of Godot's quad snap to pixels, so a cell edge must not be a vertex.
  if (input.snapsVertices || columns === null || rows === null) {
    pushQuad(buffers, 0, rectSize.x, 0, rectSize.y, 0, 1, 1, 0);
    buffers.tiled = input;
    return mirrored(buffers, input);
  }

  const xCells = solveAxisCells(
    rectSize.x,
    margin.left,
    margin.right,
    regionOffset.x,
    regionSize.x,
    axisH,
    columns
  );
  const yCells = solveAxisCells(
    rectSize.y,
    margin.top,
    margin.bottom,
    regionOffset.y,
    regionSize.y,
    axisV,
    rows
  );

  for (const y of yCells) {
    // Godot's source Y is top-down, three's V is bottom-up: the flip
    // `spriteFrame.ts`'s region crop applies. `v0`, the cell's top edge, takes
    // the smaller source Y and yields the larger v.
    const v0 = 1 - y.srcStart / textureSize.y;
    const v1 = 1 - y.srcEnd / textureSize.y;
    for (const x of xCells) {
      // `draw_center` (`canvas.glsl:443`) drops only a cell middle on both axes.
      if (x.isMiddle && y.isMiddle && !drawCenter) continue;
      const u0 = x.srcStart / textureSize.x;
      const u1 = x.srcEnd / textureSize.x;
      pushQuad(buffers, x.destStart, x.destEnd, y.destStart, y.destEnd, u0, u1, v0, v1);
    }
  }

  return mirrored(buffers, input);
}

/** `canvas.glsl:199` */
function mirrored(
  buffers: NinePatchGeometryBuffers,
  { rectSize, regionSize }: NinePatchInput
): NinePatchGeometryBuffers {
  const { positions } = buffers;
  for (let i = 0; i < positions.length; i += 3) {
    if (regionSize.x < 0) positions[i] = rectSize.x - positions[i]!;
    if (regionSize.y < 0) positions[i + 1] = rectSize.y - positions[i + 1]!;
  }
  return buffers;
}
