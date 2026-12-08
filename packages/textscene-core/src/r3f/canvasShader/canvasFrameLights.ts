import * as THREE from 'three';
import { mutableTransform2D } from '../../godot/math/transform2d';
import {
  CanvasLightsBlock,
  type CanvasLightRow,
  type CanvasLightsFrame,
  type ShadowAtlasRead,
} from '../../shaders/canvas/canvasLights';
import { TemplateShadows } from '../lighting2d/templateShadows';
import { perObject } from '@textscene/utils/perObject';
import { contextCanvasLights } from '../../shaders/rendererShaderOptions';
import { canvasFrameOf } from '../canvasFrame';
import { layerLightCandidates } from '../lighting2d/templateLights';
import type { CanvasLightRows } from '../lighting2d/lightRows';
import { renderTargetSize } from '../renderTargetSize';
import type { CanvasItemFrame } from './canvasFrameBlocks';
import { onScreenInto, targetViewOf, type CanvasLightView } from './targetView';
import { truncate } from '@textscene/utils/truncate';

/** One canvas layer's light rows as the last listing left them. */
interface WrittenFrame {
  readonly layer: number;
  rows: CanvasLightRows;
  /** The render the frame was listed for, and its camera and target size. */
  frameId: number;
  camera: THREE.Camera | null;
  readonly size: { width: number; height: number };
  /** `renderer.info.render.frame` when the record writers last listed the frame. */
  writtenAtRender: number;
  frame: CanvasLightsFrame;
  /** The ordinals and rows the frame lists, in order: a listing of the same keeps the frame. */
  readonly ordinals: number[];
  readonly listed: CanvasLightRow[];
  readonly lights: CanvasLightsBlock;
}

/** The rows of a frame no listing has written yet. */
const NO_ROWS: CanvasLightRows = { lights: new Map(), shadows: new TemplateShadows() };

/** Written only by this module's listings, by canvas frame: two CanvasLayers can share a layer number. */
const writtenFramesOf = perObject((_canvas: object) => new Map<number, WrittenFrame>());

const targetSize = new THREE.Vector2();
const canvasTransform = mutableTransform2D();

/** Scratch of one listing, compared with the last one before it is kept. */
const ordinals: number[] = [];
const listed: CanvasLightRow[] = [];
/** The scratch's length while `listLights` fills it, set once at the end so its storage stays. */
let listedCount = 0;

/**
 * The light rows of `layer` for the render `drawn` belongs to, listed once per render and camera.
 * @perFrame
 */
export function canvasLightsOf(
  gl: THREE.WebGLRenderer,
  drawn: CanvasItemFrame,
  rows: CanvasLightRows,
  layer: number
): CanvasLightsFrame {
  const { canvas } = drawn;
  // The root canvas has no frame, and its light pass owns its rows for its life.
  const frames = writtenFramesOf(canvas ?? rows);
  const held = frames.get(layer) ?? newWrittenFrame(gl, frames, layer);
  if (isWrittenFor(held, rows, drawn)) return held.frame;
  const { x: width, y: height } = renderTargetSize(gl, targetSize);
  held.size.width = width;
  held.size.height = height;
  held.rows = rows;
  held.frameId = drawn.frameId;
  held.camera = drawn.camera;
  return relist(held, canvas);
}

// Three uploads records before any draw hook (`WebGLRenderer.js:1912`), so records index lights from this.
/**
 * The rows of `layer` for the next render of `object`, on the last render's view, or null before one.
 * @perFrame
 */
export function nextCanvasLightsOf(
  gl: THREE.WebGLRenderer,
  object: THREE.Object3D,
  rows: CanvasLightRows,
  layer: number
): CanvasLightsFrame | null {
  const canvas = canvasFrameOf(object);
  const held = writtenFramesOf(canvas ?? rows).get(layer);
  if (!held?.camera || held.rows !== rows) return null;
  const renders = gl.info.render.frame;
  if (held.writtenAtRender === renders) return held.frame;
  held.writtenAtRender = renders;
  return relist(held, canvas);
}

/**
 * Lists the held layer's lights again on its view, and keeps the frame while the listing holds.
 * @perFrame
 */
function relist(held: WrittenFrame, canvas: THREE.Object3D | null): CanvasLightsFrame {
  const view = lightView(held.camera!, held.size, canvas);
  const directionalCount = listLights(held, view);
  if (!isSameListing(held, directionalCount)) keepListing(held, directionalCount);
  return held.frame;
}

/**
 * Lists the held layer's lights on `view` into the scratch, directional first, at most its capacity.
 * @perFrame
 */
function listLights({ rows, layer, lights }: WrittenFrame, view: CanvasLightView): number {
  listedCount = 0;
  const candidates = layerLightCandidates(rows.lights, layer);
  listEach(rows, candidates.directional, view, lights.capacity);
  const directionalCount = listedCount;
  listEach(rows, candidates.positional, view, lights.capacity);
  truncate(ordinals, listedCount);
  truncate(listed, listedCount);
  return directionalCount;
}

/** @perFrame */
function listEach(
  rows: CanvasLightRows,
  candidates: readonly number[],
  view: CanvasLightView,
  capacity: number
): void {
  for (let index = 0; index < candidates.length && listedCount < capacity; index++) {
    const ordinal = candidates[index]!;
    const row = rows.lights.get(ordinal)!.rowSource?.listedRow(view, rows.shadows.rowOf(ordinal));
    if (!row) continue;
    ordinals[listedCount] = ordinal;
    listed[listedCount++] = row;
  }
}

function newWrittenFrame(
  gl: THREE.WebGLRenderer,
  frames: Map<number, WrittenFrame>,
  layer: number
): WrittenFrame {
  const lights = new CanvasLightsBlock(contextCanvasLights(gl.getContext() as WebGL2RenderingContext));
  const held: WrittenFrame = {
    layer,
    rows: NO_ROWS,
    frameId: Number.NaN,
    camera: null,
    size: { width: 0, height: 0 },
    writtenAtRender: Number.NaN,
    frame: lights.write([], 0, NO_ROWS.shadows.atlasRead),
    ordinals: [],
    listed: [],
    lights,
  };
  frames.set(layer, held);
  return held;
}

function isWrittenFor(held: WrittenFrame, rows: CanvasLightRows, drawn: CanvasItemFrame): boolean {
  return held.rows === rows && held.frameId === drawn.frameId && held.camera === drawn.camera;
}

/** A row source answers the same row while nothing it reads moved, so equal objects are equal rows. */
function isSameListing(held: WrittenFrame, directionalCount: number): boolean {
  if (held.frame.directionalCount !== directionalCount || held.ordinals.length !== ordinals.length)
    return false;
  if (!sameAtlasRead(held.frame.shadowAtlas, held.rows.shadows.atlasRead)) return false;
  for (let index = 0; index < ordinals.length; index++)
    if (held.ordinals[index] !== ordinals[index] || held.listed[index] !== listed[index]) return false;
  return true;
}

/** Keeps the scratch listing as the layer's frame, and writes its words into the layer's texture. */
function keepListing(held: WrittenFrame, directionalCount: number): void {
  overwrite(held.ordinals, ordinals);
  overwrite(held.listed, listed);
  held.frame = held.lights.write(listed, directionalCount, held.rows.shadows.atlasRead, ordinals);
}

/** Makes `target` hold the elements of `source`, keeping its storage. */
function overwrite<T>(target: T[], source: readonly T[]): void {
  for (let index = 0; index < source.length; index++) target[index] = source[index]!;
  truncate(target, source.length);
}

function sameAtlasRead(a: ShadowAtlasRead, b: ShadowAtlasRead): boolean {
  return a.texture === b.texture && a.size === b.size;
}

/** @perFrame */
function lightView(
  camera: THREE.Camera,
  size: { readonly width: number; readonly height: number },
  canvas: THREE.Object3D | null
): CanvasLightView {
  const target = targetViewOf(camera, size);
  return {
    camera: target.camera,
    size: target.size,
    viewport: target.viewport,
    canvasTransform: onScreenInto(canvasTransform, target, canvas),
  };
}
