import * as THREE from 'three';
import { srgbToLinearColor } from '../../godot/math/color.js';
import type { Rgba } from '../../godot/math/math.js';
import {
  mutableTransform2D,
  type MutableTransform2D,
  type Transform2DColumns,
} from '../../godot/math/transform2d.js';
import { normalizedVector2 } from '../../godot/math/vector.js';
import { canvasSdfMargin, DEFAULT_SDF_OVERSIZE } from '../../godot/rendering/canvasSdf.js';
import { type Binding, writeBindings } from '../uniforms/bindingTable.js';
import type { CanvasDraw } from './transpileCanvas.js';
import { perObject } from '@textscene/utils/perObject';
import {
  CANVAS_FLAGS_CONVERT_ATTRIBUTES_TO_LINEAR,
  CANVAS_DATA_INSTANCE_NAME,
} from '../../godot/rendering/canvasRenderer.js';

/** Where Godot's viewport lies in a target: its top-left in target pixels, and its size in its own pixels. */
export interface TargetViewport {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Target pixels per viewport pixel. */
  scale: number;
}

/** What a canvas draw reads from its viewport, with no light. */
export interface CanvasFrame {
  /** The size of the render target in pixels. */
  readonly width: number;
  readonly height: number;
  /** Godot's viewport inside the target, or the whole target when left out. */
  readonly viewport?: TargetViewport;
  /** The canvas layer's transform, a Camera2D's view of it included. */
  readonly canvasTransform: Transform2DColumns;
  /** The CanvasModulate colour, or white with none. */
  readonly canvasModulate: Rgba;
  /** The shader time in seconds, `TIME`. */
  readonly time: number;
  /** `Viewport.snap_2d_vertices_to_pixel`. */
  readonly snapVerticesToPixel: boolean;
  /** Whether the render target keeps colours linear, `Viewport.use_hdr_2d`. */
  readonly usesLinearColors?: boolean;
  /** `Viewport.sdf_oversize`, 120% when left out. */
  readonly sdfOversize?: number;
}

/** The `CanvasData` values of one frame, changed in place: one write reaches every draw bound to it. */
export interface CanvasDataBlock {
  readonly canvasTransform: THREE.Matrix4;
  readonly screenTransform: THREE.Matrix4;
  readonly canvasNormalTransform: THREE.Matrix4;
  readonly canvasModulation: THREE.Vector4;
  readonly screenPixelSize: THREE.Vector2;
  /** Godot's viewport in the target: its top-left, and viewport pixels per target pixel. */
  readonly viewportInTarget: THREE.Vector4;
  /** Godot's viewport in the target's texture coordinates: its top-left and its size. */
  readonly screenInTarget: THREE.Vector4;
  /** The SDF rect in the SDF texture's coordinates: scale, then offset (`:717-723`). */
  readonly sdfToTex: THREE.Vector4;
  readonly screenToSdf: THREE.Vector2;
  readonly sdfToScreen: THREE.Vector2;
  time: number;
  texToSdf: number;
  usesPixelSnap: boolean;
  flags: number;
}

export function canvasDataBlock(): CanvasDataBlock {
  return {
    canvasTransform: new THREE.Matrix4(),
    screenTransform: new THREE.Matrix4(),
    canvasNormalTransform: new THREE.Matrix4(),
    canvasModulation: new THREE.Vector4(),
    screenPixelSize: new THREE.Vector2(),
    viewportInTarget: new THREE.Vector4(0, 0, 1, 1),
    screenInTarget: new THREE.Vector4(0, 0, 1, 1),
    sdfToTex: new THREE.Vector4(),
    screenToSdf: new THREE.Vector2(),
    sdfToScreen: new THREE.Vector2(),
    time: 0,
    texToSdf: 0,
    usesPixelSnap: false,
    flags: 0,
  };
}

/**
 * Writes `frame` into `block` (`renderer_canvas_render_rd.cpp:673-729`), with no new object.
 * @perFrame
 */
export function writeCanvasData(block: CanvasDataBlock, frame: CanvasFrame): void {
  const { canvasModulate, usesLinearColors } = frame;
  // Godot's canvas transform ends in its viewport's pixels, which `SCREEN_PIXEL_SIZE` counts too.
  const canvasTransform = canvasTransformInViewport(frame);
  transform2DMatrixInto(block.canvasTransform, canvasTransform);
  writeScreenTransform(block.screenTransform, frame);
  transform2DMatrixInto(block.canvasNormalTransform, normalTransform(canvasTransform));
  const { r, g, b, a } = usesLinearColors ? srgbToLinearColor(canvasModulate) : canvasModulate;
  block.canvasModulation.set(r, g, b, a);
  writeViewport(block, frame);
  writeSdf(block, canvasTransform, frame);
  block.time = frame.time;
  block.usesPixelSnap = frame.snapVerticesToPixel;
  block.flags = usesLinearColors ? CANVAS_FLAGS_CONVERT_ATTRIBUTES_TO_LINEAR : 0;
}

/** Scratch of `canvasTransformInViewport`, overwritten by the next write. */
const inViewport = mutableTransform2D();

/**
 * The frame's canvas transform, from target pixels into the pixels of Godot's viewport.
 * @perFrame
 */
function canvasTransformInViewport({ canvasTransform, viewport }: CanvasFrame): Transform2DColumns {
  return viewport ? transformInViewportInto(inViewport, canvasTransform, viewport) : canvasTransform;
}

/**
 * Writes `inTarget`, a transform that ends in target pixels, as one that ends in `viewport`'s pixels.
 * @perFrame
 */
function transformInViewportInto(
  out: MutableTransform2D,
  inTarget: Transform2DColumns,
  { x, y, scale }: TargetViewport
): MutableTransform2D {
  out.a = inTarget.a / scale;
  out.b = inTarget.b / scale;
  out.c = inTarget.c / scale;
  out.d = inTarget.d / scale;
  out.tx = (inTarget.tx - x) / scale;
  out.ty = (inTarget.ty - y) / scale;
  return out;
}

/** The whole target as its own viewport. */
const WHOLE_TARGET = { x: 0, y: 0, scale: 1 };

/**
 * Viewport pixels to Vulkan's clip space, y down, through the viewport's place in the target.
 * @perFrame
 */
function writeScreenTransform(out: THREE.Matrix4, { width, height, viewport }: CanvasFrame): void {
  const { x, y, scale } = viewport ?? WHOLE_TARGET;
  out.set(
    (2 * scale) / width,
    0,
    0,
    (2 * x) / width - 1,
    0,
    (2 * scale) / height,
    0,
    (2 * y) / height - 1,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1
  );
}

/** Godot's render target is its viewport (`renderer_canvas_render_rd.cpp:701-702`), or the whole target. */
function writeViewport(block: CanvasDataBlock, { width, height, viewport }: CanvasFrame): void {
  if (!viewport) {
    block.screenPixelSize.set(1 / width, 1 / height);
    block.viewportInTarget.set(0, 0, 1, 1);
    block.screenInTarget.set(0, 0, 1, 1);
    return;
  }
  const { x, y, scale } = viewport;
  block.screenPixelSize.set(1 / viewport.width, 1 / viewport.height);
  block.viewportInTarget.set(x, y, 1 / scale, 1 / scale);
  block.screenInTarget.set(
    x / width,
    y / height,
    (viewport.width * scale) / width,
    (viewport.height * scale) / height
  );
}

/**
 * The SDF's members (`renderer_canvas_render_rd.cpp:707-726`): SDF space is the viewport's pixels over the
 * canvas scale, so the canvas transform's offset moves nothing in it.
 * @perFrame
 */
function writeSdf(block: CanvasDataBlock, { a, b, c, d }: Transform2DColumns, frame: CanvasFrame): void {
  const width = frame.viewport?.width ?? frame.width;
  const height = frame.viewport?.height ?? frame.height;
  // `Transform2D::get_scale` (`transform_2d.cpp:115-118`).
  const scaleX = Math.sqrt(a * a + b * b);
  const scaleY = Math.sign(a * d - b * c) * Math.sqrt(c * c + d * d);
  block.sdfToScreen.set(width / scaleX, height / scaleY);
  block.screenToSdf.set(1 / block.sdfToScreen.x, 1 / block.sdfToScreen.y);
  const oversize = frame.sdfOversize ?? DEFAULT_SDF_OVERSIZE;
  const marginX = canvasSdfMargin(width, oversize);
  const marginY = canvasSdfMargin(height, oversize);
  const texWidth = (width + marginX * 2) / scaleX;
  const texHeight = (height + marginY * 2) / scaleY;
  block.sdfToTex.set(1 / texWidth, 1 / texHeight, marginX / scaleX / texWidth, marginY / scaleY / texHeight);
  block.texToSdf = 1 / ((scaleX + scaleY) * 0.5);
}

/** Each member of `CanvasData` past the lights, by where Godot writes it. */
export const CANVAS_BINDINGS: readonly Binding<CanvasDataBlock>[] = [
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.canvas_transform`,
    godot: 'renderer_canvas_render_rd.cpp:683',
    value: (block) => block.canvasTransform,
  },
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.screen_transform`,
    godot: 'renderer_canvas_render_rd.cpp:679-682',
    value: (block) => block.screenTransform,
  },
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.canvas_normal_transform`,
    godot: 'renderer_canvas_render_rd.cpp:685-689',
    value: (block) => block.canvasNormalTransform,
  },
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.canvas_modulation`,
    godot: 'renderer_canvas_render_rd.cpp:691-698',
    value: (block) => block.canvasModulation,
  },
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.screen_pixel_size`,
    godot: 'renderer_canvas_render_rd.cpp:700-702',
    value: (block) => block.screenPixelSize,
  },
  // Godot's C++ struct holds `sdf_to_screen` where the GLSL block reads `screen_to_sdf` (.h:594-595).
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.screen_to_sdf`,
    godot: 'renderer_canvas_render_rd.cpp:711-712',
    value: (block) => block.sdfToScreen,
  },
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.sdf_to_screen`,
    godot: 'renderer_canvas_render_rd.cpp:714-715',
    value: (block) => block.screenToSdf,
  },
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.sdf_to_tex`,
    godot: 'renderer_canvas_render_rd.cpp:717-723',
    value: (block) => block.sdfToTex,
  },
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.tex_to_sdf`,
    godot: 'renderer_canvas_render_rd.cpp:726',
    value: (block) => block.texToSdf,
  },
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.time`,
    godot: 'renderer_canvas_render_rd.cpp:704',
    value: (block) => block.time,
  },
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.use_pixel_snap`,
    godot: 'renderer_canvas_render_rd.cpp:705',
    value: (block) => block.usesPixelSnap,
  },
  {
    uniform: `${CANVAS_DATA_INSTANCE_NAME}.flags`,
    godot: 'renderer_canvas_render_rd.cpp:729',
    value: (block) => block.flags,
  },
];

/** Points the `CanvasData` uniforms of `draw` at `block`. Numbers are copied: bind before each draw. */
function bindCanvasData(draw: CanvasDraw, block: CanvasDataBlock): void {
  writeBindings(CANVAS_BINDINGS, draw.uniforms, block);
  bindCanvasViewport(draw, block);
}

/**
 * Points the uniforms of `draw` outside `CanvasData` that place Godot's viewport at `block`'s.
 * @perFrame
 */
export function bindCanvasViewport(draw: CanvasDraw, block: CanvasDataBlock): void {
  draw.viewportInTarget.value.copy(block.viewportInTarget);
  draw.screenInTarget.value.copy(block.screenInTarget);
}

/** The block of each draw, built on its first write. */
const blockOf = perObject((_draw: CanvasDraw) => canvasDataBlock());

/** Writes each uniform of `draw` the binding table names, from `frame`. */
export function writeCanvasBindings(draw: CanvasDraw, frame: CanvasFrame): void {
  const block = blockOf(draw);
  writeCanvasData(block, frame);
  bindCanvasData(draw, block);
}

/**
 * `_update_transform_2d_to_mat4` (`renderer_canvas_render_rd.cpp:45`): the axes and origin in x and y.
 * @perFrame
 */
function transform2DMatrixInto(
  out: THREE.Matrix4,
  { a, b, c, d, tx, ty }: Transform2DColumns
): THREE.Matrix4 {
  return out.set(a, c, 0, tx, b, d, 0, ty, 0, 0, 1, 0, 0, 0, 0, 1);
}

/**
 * The canvas transform's axes made unit length, with no origin.
 * @perFrame
 */
function normalTransform({ a, b, c, d }: Transform2DColumns): Transform2DColumns {
  const x = normalizedVector2({ x: a, y: b });
  const y = normalizedVector2({ x: c, y: d });
  return { a: x.x, b: x.y, c: y.x, d: y.y, tx: 0, ty: 0 };
}
