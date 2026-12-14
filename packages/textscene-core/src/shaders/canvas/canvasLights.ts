import {
  canvasLightsPerRender,
  LIGHT_UNIFORM_BYTES,
  MAX_LIGHTS_PER_RENDER,
  MAX_POSITIONAL_LIGHTS_PER_ITEM,
} from '../../godot/rendering/rendering.js';
import type { Rgba } from '../../godot/math/math.js';
import {
  multiplyTransform2D,
  mutableTransform2D,
  transform2DAffineInverse,
  transform2DXform,
  type MutableTransform2D,
  type Transform2DColumns,
} from '../../godot/math/transform2d.js';
import { normalizedVector2, type Vector2 } from '../../godot/math/vector.js';
import { ZERO_RECT, type Rect2 } from '../../godot/math/rect2.js';
import type * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { BlockWords, SLOT_WORDS } from '../uniforms/uniformBlock.js';
import { type Binding, writeBindings } from '../uniforms/bindingTable.js';
import type { LightShadow } from './canvasShadowAtlas.js';
import { unorm8 } from './canvasTexture.js';
import type { CanvasDraw } from './transpileCanvas.js';
import {
  CANVAS_LIGHT_FLAGS_BLEND_SHIFT,
  CANVAS_LIGHT_FLAGS_HAS_SHADOW,
  CANVAS_LIGHT_FLAGS_FILTER_SHIFT,
} from '../../godot/rendering/canvasRenderer.js';

/** One `Light` of `light_array` (`canvas_uniforms_inc.glsl:146-160`), as Godot fills it. */
export interface CanvasLightRow {
  /** Canvas pixels to the light texture's 0 to 1, or zero for a directional light. */
  readonly textureMatrix: Transform2DColumns;
  /** `color` with `alpha * energy` in alpha (`renderer_canvas_render_rd.cpp:626`). */
  readonly color: Rgba;
  /** `LIGHT_FLAGS_*`: the blend mode and the shadow filter. */
  readonly flags: number;
  readonly height: number;
  /** A positional light's place in canvas pixels, or the direction toward a directional light. */
  readonly position: Vector2;
  /** The light texture's rect in the light atlas, in 0 to 1. */
  readonly atlasRect: Rect2;
  /** The light's shadow in the atlas, or null for a light with no shadow. */
  readonly shadow: LightShadowRow | null;
}

/** What a shadowed light's row reads of its shadow (`renderer_canvas_render_rd.cpp:629-640`). */
export interface LightShadowRow extends LightShadow {
  readonly color: Rgba;
  /** `shadow_pixel_size`: one texel of the atlas times `1 + shadow_filter_smooth`. */
  readonly pixelSize: number;
}

/** The row fields of `shadow`, drawn into an atlas `atlasSize` texels wide. */
export function lightShadowRow(
  shadow: LightShadow,
  { color, smooth }: { readonly color: Rgba; readonly smooth: number },
  atlasSize: number
): LightShadowRow {
  return { ...shadow, color, pixelSize: (1 / atlasSize) * (1 + smooth) };
}

/** `Light2D`'s values that every row reads. */
export interface Light2DValues {
  readonly color: Rgba;
  readonly energy: number;
  /** `Light2D::BlendMode`. */
  readonly blendMode: number;
  /** `Light2D::ShadowFilter`. */
  readonly shadowFilter: number;
  readonly height: number;
  readonly shadow: LightShadowRow | null;
}

/** A PointLight2D as `canvas_render_items` reads it (`renderer_canvas_render_rd.cpp:586-660`). */
export interface PointLightPlacement extends Light2DValues {
  /** The light's global transform on its own canvas, `xform_curr`. */
  readonly global: Transform2DColumns;
  /** `xform_cache`: the light's own canvas transform times `global`, in viewport pixels. */
  readonly onScreen: Transform2DColumns;
  /** The canvas transform of the canvas the row draws, `p_canvas_transform`. */
  readonly canvasTransform: Transform2DColumns;
  /** The light texture's size in texels. */
  readonly textureSize: { readonly width: number; readonly height: number };
  readonly textureScale: number;
  readonly textureOffset: Vector2;
  readonly atlasRect: Rect2;
}

/** A DirectionalLight2D as `canvas_render_items` reads it (`renderer_canvas_render_rd.cpp:525-578`). */
export interface DirectionalLightPlacement extends Light2DValues {
  /** `xform_cache`: the light's own canvas transform times its global transform. */
  readonly onScreen: Transform2DColumns;
}

const ZERO_TRANSFORM: Transform2DColumns = Object.freeze({ a: 0, b: 0, c: 0, d: 0, tx: 0, ty: 0 });

function lightFlags({ blendMode, shadowFilter, shadow }: Light2DValues): number {
  const flags =
    (blendMode << CANVAS_LIGHT_FLAGS_BLEND_SHIFT) | (shadowFilter << CANVAS_LIGHT_FLAGS_FILTER_SHIFT);
  return shadow ? flags | CANVAS_LIGHT_FLAGS_HAS_SHADOW : flags;
}

function energyColor({ color, energy }: Light2DValues): Rgba {
  return { r: color.r, g: color.g, b: color.b, a: color.a * energy };
}

/** The mean length of the canvas transform's axes, which scales a positional light's height (`:620`). */
function axisScale({ a, b, c, d }: Transform2DColumns): number {
  return (Math.hypot(a, b) + Math.hypot(c, d)) * 0.5;
}

/**
 * Maps the unit square to the light's texture rect (`renderer_viewport.cpp:452-476`).
 * @perFrame
 */
export function lightTextureRectInto(
  out: MutableTransform2D,
  textureSize: PointLightPlacement['textureSize'],
  textureScale: number,
  textureOffset: Vector2
): MutableTransform2D {
  const width = textureSize.width * textureScale;
  const height = textureSize.height * textureScale;
  out.a = width;
  out.b = 0;
  out.c = 0;
  out.d = height;
  out.tx = -width / 2 + textureOffset.x;
  out.ty = -height / 2 + textureOffset.y;
  return out;
}

/** A PointLight2D's row (`renderer_canvas_render_rd.cpp:612-656`). */
export function pointLightRow(light: PointLightPlacement): CanvasLightRow {
  const rect = lightTextureRectInto(
    mutableTransform2D(),
    light.textureSize,
    light.textureScale,
    light.textureOffset
  );
  return placedPointLightRow(light, multiplyTransform2D(light.onScreen, rect));
}

/** A light whose texture transform the viewport already computed to cull it (`renderer_viewport.cpp:470`). */
export function placedPointLightRow(
  light: Light2DValues & Pick<PointLightPlacement, 'global' | 'canvasTransform' | 'atlasRect'>,
  shaderTransform: Transform2DColumns
): CanvasLightRow {
  const { global, canvasTransform } = light;
  // A singular inverse returns its input. Keep this row independent of the viewport's next placement.
  const inverse = transform2DAffineInverse(shaderTransform);
  return {
    textureMatrix: inverse === shaderTransform ? { ...inverse } : inverse,
    color: energyColor(light),
    flags: lightFlags(light),
    height: light.height * axisScale(canvasTransform),
    position: transform2DXform(canvasTransform, { x: global.tx, y: global.ty }),
    atlasRect: light.atlasRect,
    shadow: light.shadow,
  };
}

/** A DirectionalLight2D's row: the direction toward it is minus its normalised y axis (`:542-549`). */
export function directionalLightRow(light: DirectionalLightPlacement): CanvasLightRow {
  const axis = normalizedVector2({ x: light.onScreen.c, y: light.onScreen.d });
  return {
    textureMatrix: ZERO_TRANSFORM,
    color: energyColor(light),
    flags: lightFlags(light),
    height: light.height,
    position: { x: -axis.x, y: -axis.y },
    atlasRect: ZERO_RECT,
    shadow: light.shadow,
  };
}

/** One light of `light_array` in 32-bit words. */
const LIGHT_ROW_WORDS = LIGHT_UNIFORM_BYTES / Uint32Array.BYTES_PER_ELEMENT;

/** Word offsets of the members of `Light` at std430. */
const TEXTURE_MATRIX = 0;
const SHADOW_MATRIX = 8;
const COLOR = 16;
const SHADOW_COLOR = 20;
const FLAGS = 21;
const SHADOW_PIXEL_SIZE = 22;
const HEIGHT = 23;
const POSITION = 24;
const SHADOW_ZFAR_INV = 26;
const SHADOW_Y_OFS = 27;
const ATLAS_RECT = 28;

/** Each row ends with its origin (`renderer_canvas_render_rd.cpp:64`). @perFrame */
export function writeMat2x4(
  floats: Float32Array,
  offset: number,
  { a, b, c, d, tx, ty }: Transform2DColumns
): void {
  // Preserve TypedArray.set's offset conversion and reject partial writes.
  const start = Math.trunc(offset) || 0;
  if (start < 0 || start + 8 > floats.length) throw new RangeError('The light matrix needs eight lanes');
  floats[start] = a;
  floats[start + 1] = c;
  floats[start + 2] = 0;
  floats[start + 3] = tx;
  floats[start + 4] = b;
  floats[start + 5] = d;
  floats[start + 6] = 0;
  floats[start + 7] = ty;
}

/** `rows` as `light_array` holds them, at most `MAX_LIGHTS_PER_RENDER`. */
function lightArrayWords(rows: readonly CanvasLightRow[]): Uint32Array {
  if (rows.length > MAX_LIGHTS_PER_RENDER)
    throw new Error(`expected at most ${MAX_LIGHTS_PER_RENDER} lights in a render, got ${rows.length}`);
  const floats = new Float32Array(rows.length * LIGHT_ROW_WORDS);
  const words = new Uint32Array(floats.buffer);
  rows.forEach((row, index) => {
    const base = index * LIGHT_ROW_WORDS;
    writeMat2x4(floats, base + TEXTURE_MATRIX, row.textureMatrix);
    const { r, g, b, a } = row.color;
    floats.set([r, g, b, a], base + COLOR);
    words[base + FLAGS] = row.flags;
    writeShadow(floats, words, base, row.shadow);
    floats[base + HEIGHT] = row.height;
    floats.set([row.position.x, row.position.y], base + POSITION);
    const { x, y, w, h } = row.atlasRect;
    floats.set([x, y, w, h], base + ATLAS_RECT);
  });
  return words;
}

/** A row's shadow fields, or Godot's values with no shadow atlas: 1, 1 and 0 (`:633-635`). */
function writeShadow(
  floats: Float32Array,
  words: Uint32Array,
  base: number,
  shadow: LightShadowRow | null
): void {
  if (!shadow) {
    floats[base + SHADOW_PIXEL_SIZE] = 1;
    floats[base + SHADOW_ZFAR_INV] = 1;
    return;
  }
  writeMat2x4(floats, base + SHADOW_MATRIX, shadow.matrix);
  words[base + SHADOW_COLOR] = packedColor(shadow.color);
  floats[base + SHADOW_PIXEL_SIZE] = shadow.pixelSize;
  floats[base + SHADOW_ZFAR_INV] = 1 / shadow.zFar;
  floats[base + SHADOW_Y_OFS] = shadow.yOffset;
}

/** Four bytes of `CLAMP(int32_t(c * 255.0), 0, 255)`, red in the lowest (`:622`). */
function packedColor({ r, g, b, a }: Rgba): number {
  return (unorm8(r) | (unorm8(g) << 8) | (unorm8(b) << 16) | (unorm8(a) << 24)) >>> 0;
}

const INSTANCE_FLAGS_SHADOW_MASKED_SHIFT = 13;

/** An item's `lights` and the light count of its `flags` (`renderer_canvas_render_rd.cpp:2366-2386`). */
export interface ItemLightBits {
  /** The count in bits 0 to 3, and the shadow-masked lights from bit 13 (`canvas_uniforms_inc.glsl:16`). */
  readonly flags: number;
  /** Four words of four 8-bit light indices each. */
  readonly lights: readonly [number, number, number, number];
}

export const NO_ITEM_LIGHTS: ItemLightBits = Object.freeze({
  flags: 0,
  lights: Object.freeze([0, 0, 0, 0]) as unknown as readonly [number, number, number, number],
});

/** The shadow atlas a render's lit draws read: its texture, or null with no shadowed light, and its width. */
export interface ShadowAtlasRead {
  readonly texture: THREE.Texture | null;
  readonly size: number;
}

/** What a lit draw reads of its canvas layer's lights in one render. */
export interface CanvasLightsFrame {
  /** `light_array`: the directional rows, then the positional ones. */
  readonly words: Uint32Array;
  readonly directionalCount: number;
  /** Each listed light's index of `light_array`, by ordinal. */
  readonly indexOf: ReadonlyMap<number, number>;
  /** The words in the uniform block every lit draw of the layer reads, uploaded once. */
  readonly block: BlockWords;
  readonly shadowAtlas: ShadowAtlasRead;
}

/** WebGL 2's smallest `MAX_UNIFORM_BLOCK_SIZE`, for a caller that gives no context's limit. */
const SMALLEST_BLOCK_BYTES = 16_384;

/** The lights a canvas draw takes when its caller names no context. */
export const DEFAULT_CANVAS_LIGHTS = canvasLightsPerRender(SMALLEST_BLOCK_BYTES);

/** One canvas layer's `light_array` block of `lights` lights, which every lit draw of the layer reads. */
export class CanvasLightsBlock {
  private readonly block: BlockWords;

  constructor(readonly capacity = DEFAULT_CANVAS_LIGHTS) {
    this.block = new BlockWords((capacity * LIGHT_ROW_WORDS) / SLOT_WORDS);
  }

  /** The frame of `rows`, directional rows first, each indexed by its ordinal or by its place. */
  write(
    rows: readonly CanvasLightRow[],
    directionalCount: number,
    shadowAtlas: ShadowAtlasRead,
    ordinals: readonly number[] = rows.map((_, index) => index)
  ): CanvasLightsFrame {
    if (ordinals.length !== rows.length)
      throw new Error(`expected an ordinal for each of ${rows.length} rows, got ${ordinals.length}`);
    const words = lightArrayWords(rows);
    this.block.write(words);
    return {
      words,
      directionalCount,
      indexOf: new Map(ordinals.map((ordinal, index) => [ordinal, index])),
      block: this.block,
      shadowAtlas,
    };
  }
}

const LIGHT_BINDINGS: readonly Binding<CanvasLightsFrame>[] = [
  {
    uniform: 'canvas_data.directional_light_count',
    godot: 'renderer_canvas_render_rd.cpp:707',
    value: ({ directionalCount }) => directionalCount,
  },
  {
    uniform: 'canvas_data.shadow_pixel_size',
    godot: 'renderer_canvas_render_rd.cpp:727',
    value: ({ shadowAtlas }) => 1 / shadowAtlas.size,
  },
];

/**
 * Writes the `CanvasData` members `lights` gives into `writers`, the members of a `canvas_data` block.
 * @perFrame
 */
export function writeCanvasLightData(
  writers: Parameters<typeof writeBindings>[1],
  lights: CanvasLightsFrame
): void {
  writeBindings(LIGHT_BINDINGS, writers, lights);
}

/** The light frame of a draw, or null for one that reads no light. */
export type LightsFrameOf = (frame: NodeFrame) => CanvasLightsFrame | null;

/**
 * Binds `draw`'s `light_array` to its layer's block before each draw: one upload for every lit draw.
 * @notPerFrame it hooks a draw once, when the draw is first bound
 */
export function bindCanvasLightsEachDraw(draw: CanvasDraw, framesOf: LightsFrameOf): void {
  const block = draw.uniformBlocks.get('light_array');
  if (!block) return;
  const atlas = draw.textures.get('shadow_atlas_texture');
  // The program's own default while no light casts, so a disposed atlas is never left bound.
  const noAtlas = atlas?.value;
  let lights: CanvasLightsFrame | null = null;
  let written: CanvasLightsFrame | null = null;
  // A hook, not `wordsOf`: the frame writes `canvas_data`, which must hold before any block binds.
  draw.drawHooks.add((nodeFrame) => {
    lights = framesOf(nodeFrame);
    // Once a listing, which keeps its frame only while the count and atlas size hold: a write boxes them.
    if (lights && lights !== written) writeCanvasLightData(draw.uniforms, lights);
    written = lights;
  });
  // At the bind, not in the hook: a texture node that updated before the hook keeps the old atlas.
  block.readEachDraw(() => {
    if (lights && atlas && noAtlas) atlas.value = lights.shadowAtlas.texture ?? noAtlas;
    return lights?.block ?? null;
  });
}

/** Godot writes these per instance (`:2385`). A draw holds one list, so two lists never batch (ADR-0111). */
const DRAW_LIGHT_BINDINGS: readonly Binding<ItemLightBits>[] = [
  { uniform: 'params.flags', godot: 'renderer_canvas_render_rd.cpp:573', value: ({ flags }) => flags },
  { uniform: 'params.lights', godot: 'renderer_canvas_render_rd.cpp:572', value: ({ lights }) => lights },
];

/**
 * Writes `bits` as the light list every record of `draw`'s next draws reads.
 * @perFrame
 */
export function writeDrawLights(draw: Pick<CanvasDraw, 'uniforms'>, bits: ItemLightBits): void {
  writeBindings(DRAW_LIGHT_BINDINGS, draw.uniforms, bits);
}

/** The bits of an item that takes the positional lights `ordinals`, in Godot's loop order, in `frame`. */
export function itemLightBitsIn(
  frame: CanvasLightsFrame,
  ordinals: readonly number[],
  shadowMasked: ReadonlySet<number>
): ItemLightBits {
  const bits = mutableItemLightBits();
  itemLightBitsInto(bits, frame, ordinals, shadowMasked);
  return bits.flags === 0 ? NO_ITEM_LIGHTS : bits;
}

/** Light bits that an item fills again each frame: no record a frame. */
export interface MutableItemLightBits extends ItemLightBits {
  flags: number;
  readonly lights: [number, number, number, number];
}

export const mutableItemLightBits = (): MutableItemLightBits => ({ flags: 0, lights: [0, 0, 0, 0] });

/**
 * Fills `bits` as `itemLightBitsIn` builds them, with zeros for an item that takes no light.
 * @perFrame
 */
export function itemLightBitsInto(
  bits: MutableItemLightBits,
  frame: CanvasLightsFrame,
  ordinals: readonly number[],
  shadowMasked: ReadonlySet<number>
): void {
  const { lights } = bits;
  lights.fill(0);
  let shadowMask = 0;
  let count = 0;
  for (let at = 0; at < ordinals.length; at++) {
    const ordinal = ordinals[at]!;
    const index = frame.indexOf.get(ordinal);
    if (index === undefined || index < frame.directionalCount) continue;
    lights[count >> 2] = (lights[count >> 2]! | (index << ((count & 3) * 8))) >>> 0;
    if (shadowMasked.has(ordinal)) shadowMask |= 1 << count;
    count += 1;
    if (count === MAX_POSITIONAL_LIGHTS_PER_ITEM) break;
  }
  bits.flags = count === 0 ? 0 : count | (shadowMask << INSTANCE_FLAGS_SHADOW_MASKED_SHIFT);
}

/** @perFrame */
export function clearLightBits(bits: MutableItemLightBits): void {
  bits.flags = 0;
  bits.lights.fill(0);
}

/** @perFrame */
export function sameLightBits(a: ItemLightBits, b: ItemLightBits): boolean {
  if (a.flags !== b.flags) return false;
  for (let index = 0; index < a.lights.length; index++) if (a.lights[index] !== b.lights[index]) return false;
  return true;
}
