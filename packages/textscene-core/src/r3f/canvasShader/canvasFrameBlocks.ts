import * as THREE from 'three';
import { rgbaEquals, type Rgba } from '../../godot/math/math';
import { mutableTransform2D } from '../../godot/math/transform2d';
import {
  CANVAS_BINDINGS,
  canvasDataBlock,
  writeCanvasData,
  type CanvasDataBlock,
} from '../../shaders/canvas/canvasBindings';
import { writeCanvasLightData, type CanvasLightsFrame } from '../../shaders/canvas/canvasLights';
import type { TemplateBlock } from '../../shaders/template/templateBlock';
import { writeBindings } from '../../shaders/uniforms/bindingTable';
import type { BlockWords } from '../../shaders/uniforms/uniformBlock';
import { WHITE } from '../../shaders/canvas/canvasInstance';
import { perObject } from '@textscene/utils/perObject';
import { renderTargetSize } from '../renderTargetSize';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime';
import { canvasDataTransformInto } from './canvasTransforms';
import { DEFAULT_SDF_OVERSIZE } from '../../godot/rendering/canvasSdf';

/** One draw of a shaded item: the render it belongs to, and the object and camera it draws with. */
export interface CanvasItemFrame {
  /** `frameId`, not `renderId`: three counts a render for each draw (`WebGLNodesHandler.js:598`). */
  readonly frameId: number;
  readonly object: THREE.Object3D;
  readonly camera: THREE.Camera;
  /** The canvas frame the object draws in, null on the root canvas. */
  readonly canvas: THREE.Object3D | null;
}

/** The settings of a canvas that the block reads, which each of its items knows. */
export interface CanvasSettings {
  /** The CanvasModulate colour of the canvas, white with none. */
  readonly canvasModulate: Rgba;
  readonly usesLinearColors: boolean;
  /** `snap_2d_vertices_to_pixel` of the canvas's viewport. */
  readonly snapsVerticesToPixel: boolean;
}

/** One render's canvas data: its values, and the words every draw of the canvas binds. */
export interface CanvasData {
  readonly block: CanvasDataBlock;
  /** The block and its lights packed in `layout`, once a render, as Godot's one state buffer. */
  wordsIn(layout: TemplateBlock): BlockWords;
}

class WrittenBlock implements CanvasData {
  readonly block = canvasDataBlock();
  frameId = -1;
  camera: THREE.Camera | null = null;
  canvasModulate: Rgba = WHITE;
  usesLinearColors = false;
  snapsVerticesToPixel = false;
  /** Null for a block that unlit draws wrote, whose light members no draw reads. */
  lights: CanvasLightsFrame | null = null;
  /** Kept across renders, so its words keep their buffer. */
  private packed: TemplateBlock | null = null;
  /** Written by `wordsIn` once a render, cleared by `claim`: each draw of the render binds the same words. */
  private packedWords: BlockWords | null = null;

  wordsIn(layout: TemplateBlock): BlockWords {
    if (this.packedWords) return this.packedWords;
    this.packed ??= layout.sameLayout();
    writeBindings(CANVAS_BINDINGS, this.packed.writers, this.block);
    if (this.lights) writeCanvasLightData(this.packed.writers, this.lights);
    this.packedWords = this.packed.words();
    return this.packedWords;
  }

  /** Marks the block for a write in the render `drawn` belongs to. */
  claim(drawn: CanvasItemFrame, settings: CanvasSettings, lights: CanvasLightsFrame | null): void {
    this.frameId = drawn.frameId;
    this.camera = drawn.camera;
    this.canvasModulate = settings.canvasModulate;
    this.usesLinearColors = settings.usesLinearColors;
    this.snapsVerticesToPixel = settings.snapsVerticesToPixel;
    this.lights = lights;
    this.packedWords = null;
  }
}

/** Written only by `canvasDataOf`: each canvas's blocks, one for each set of settings its items draw with. */
const writtenBlocksOf = perObject((): WrittenBlock[] => []);

/** Scratch of one write, overwritten by the next. */
const frame = {
  width: 0,
  height: 0,
  canvasTransform: mutableTransform2D(),
  canvasModulate: { r: 1, g: 1, b: 1, a: 1 } as Rgba,
  time: 0,
  snapVerticesToPixel: false,
  usesLinearColors: false,
  sdfOversize: DEFAULT_SDF_OVERSIZE,
};
const targetSize = new THREE.Vector2();

/**
 * The data of the canvas `drawn.canvas` names, with `settings` and `lights`, written once per render.
 * @perFrame
 */
export function canvasDataOf(
  gl: THREE.WebGLRenderer,
  drawn: CanvasItemFrame,
  settings: CanvasSettings,
  lights: CanvasLightsFrame | null = null,
  sdfOversize = DEFAULT_SDF_OVERSIZE
): CanvasData {
  const { canvas } = drawn;
  const blocks = writtenBlocksOf(canvas ?? drawn.camera);
  let free: WrittenBlock | undefined;
  // Indexed, not `.find` or `for...of`: no closure or iterator per draw per render.
  for (let index = 0; index < blocks.length; index++) {
    const written = blocks[index]!;
    if (!isWrittenFor(written, drawn)) free ??= written;
    else if (sameSettings(written, settings) && readsSameLights(written, lights)) return written;
  }
  // A block of an earlier render is free, so a canvas holds as many blocks as one render's sets of settings.
  const written = free ?? newWrittenBlock(blocks);
  written.claim(drawn, settings, lights);
  const { x: width, y: height } = renderTargetSize(gl, targetSize);
  frame.width = width;
  frame.height = height;
  canvasDataTransformInto(frame.canvasTransform, drawn.camera, canvas, frame);
  frame.canvasModulate = settings.canvasModulate;
  frame.time = canvasShaderTime(gl).time;
  frame.snapVerticesToPixel = settings.snapsVerticesToPixel;
  frame.usesLinearColors = settings.usesLinearColors;
  frame.sdfOversize = sdfOversize;
  writeCanvasData(written.block, frame);
  return written;
}

/** Whether `written` holds the block of the render and camera `drawn` belongs to. */
function isWrittenFor(written: WrittenBlock, drawn: CanvasItemFrame): boolean {
  return written.frameId === drawn.frameId && written.camera === drawn.camera;
}

function newWrittenBlock(blocks: WrittenBlock[]): WrittenBlock {
  const written = new WrittenBlock();
  blocks.push(written);
  return written;
}

/**
 * Whether a draw that reads `lights` can bind `written`: an unlit draw reads no light member.
 * @perFrame
 */
function readsSameLights(written: WrittenBlock, lights: CanvasLightsFrame | null): boolean {
  if (!lights) return true;
  const held = written.lights;
  return (
    held !== null &&
    held.directionalCount === lights.directionalCount &&
    held.shadowAtlas.size === lights.shadowAtlas.size
  );
}

/** @perFrame */
export function sameSettings(a: CanvasSettings, b: CanvasSettings): boolean {
  return (
    a.usesLinearColors === b.usesLinearColors &&
    a.snapsVerticesToPixel === b.snapsVerticesToPixel &&
    rgbaEquals(a.canvasModulate, b.canvasModulate)
  );
}
