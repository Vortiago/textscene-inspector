import * as THREE from 'three';
import { rgbaEquals, type Rgba } from '../../godot/math/math';
import { mutableTransform2D } from '../../godot/math/transform2d';
import {
  CANVAS_BINDINGS,
  canvasDataBlock,
  writeCanvasData,
  type CanvasDataBlock,
  type TargetViewport,
} from '../../shaders/canvas/canvasBindings';
import { writeCanvasLightData, type CanvasLightsFrame } from '../../shaders/canvas/canvasLights';
import type { TemplateBlock } from '../../shaders/template/templateBlock';
import { writeBindings } from '../../shaders/uniforms/bindingTable';
import type { BlockWords } from '../../shaders/uniforms/uniformBlock';
import { WHITE } from '../../shaders/canvas/canvasInstance';
import { canvasFrameOf } from '../canvasFrame';
import { perObject } from '@textscene/utils/perObject';
import { renderTargetSize } from '../renderTargetSize';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime';
import { canvasDataTransformInto, targetViewportInto } from './canvasTransforms';

/** One draw of a shaded item: the render it belongs to, and the object and camera it draws with. */
export interface CanvasItemFrame {
  /** `frameId`, not `renderId`: three counts a render for each draw (`WebGLNodesHandler.js:598`). */
  readonly frameId: number;
  readonly object: THREE.Object3D;
  readonly camera: THREE.Camera;
  /** The frame of the canvas the object draws in, null on the root canvas; found up its ancestors when left out. */
  readonly canvas?: THREE.Object3D | null;
}

/** The canvas `drawn` lands in, found once for each draw that carries it. */
export function canvasOf(drawn: CanvasItemFrame): THREE.Object3D | null {
  return drawn.canvas !== undefined ? drawn.canvas : canvasFrameOf(drawn.object);
}

/** The colours of a canvas that the block reads, which each of its items knows. */
export interface CanvasColors {
  /** The CanvasModulate colour of the canvas, white with none. */
  readonly canvasModulate: Rgba;
  readonly usesLinearColors: boolean;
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
  /** Null for a block that unlit draws wrote, whose light members no draw reads. */
  lights: CanvasLightsFrame | null = null;
  /** Kept across renders, so its words keep their buffer. */
  private packed: TemplateBlock | null = null;
  /** Written only by `wordsIn`, once a render: every draw of the render binds them unchanged. */
  private packedFor = Number.NaN;
  private words: BlockWords | null = null;

  wordsIn(layout: TemplateBlock): BlockWords {
    this.packed ??= layout.sameLayout();
    if (this.packedFor !== this.frameId || !this.words) {
      this.packedFor = this.frameId;
      writeBindings(CANVAS_BINDINGS, this.packed.writers, this.block);
      if (this.lights) writeCanvasLightData(this.packed.writers, this.lights);
      this.words = this.packed.words();
    }
    return this.words;
  }

  /** Marks the block for a write in the render `drawn` belongs to. */
  claim(drawn: CanvasItemFrame, colors: CanvasColors, lights: CanvasLightsFrame | null): void {
    this.frameId = drawn.frameId;
    this.camera = drawn.camera;
    this.canvasModulate = colors.canvasModulate;
    this.usesLinearColors = colors.usesLinearColors;
    this.lights = lights;
    this.packedFor = Number.NaN;
  }
}

/** Written only by `canvasDataOf`: each canvas's blocks, one for each set of colours its items draw with. */
const writtenBlocksOf = perObject((): WrittenBlock[] => []);

/** Scratch of one write, overwritten by the next. */
const viewport: TargetViewport = { x: 0, y: 0, width: 0, height: 0, scale: 1 };
const frame = {
  width: 0,
  height: 0,
  viewport: undefined as TargetViewport | undefined,
  canvasTransform: mutableTransform2D(),
  canvasModulate: { r: 1, g: 1, b: 1, a: 1 } as Rgba,
  time: 0,
  snapVerticesToPixel: false,
  usesLinearColors: false,
};
const targetSize = new THREE.Vector2();

/** The data of the canvas `drawn.object` draws in with `colors` and `lights`, written once per render. */
export function canvasDataOf(
  gl: THREE.WebGLRenderer,
  drawn: CanvasItemFrame,
  colors: CanvasColors,
  lights: CanvasLightsFrame | null = null
): CanvasData {
  const canvas = canvasOf(drawn);
  const blocks = writtenBlocksOf(canvas ?? drawn.camera);
  let free: WrittenBlock | undefined;
  // A loop, not `.find`: no closure per draw per render.
  for (const written of blocks) {
    if (!isWrittenFor(written, drawn)) free ??= written;
    else if (sameColors(written, colors) && readsSameLights(written, lights)) return written;
  }
  // A block of an earlier render is free, so a canvas holds as many blocks as one render's colour sets.
  const written = free ?? newWrittenBlock(blocks);
  written.claim(drawn, colors, lights);
  const { x: width, y: height } = renderTargetSize(gl, targetSize);
  frame.width = width;
  frame.height = height;
  frame.viewport = targetViewportInto(viewport, drawn.camera, frame);
  canvasDataTransformInto(frame.canvasTransform, drawn.camera, canvas, frame);
  frame.canvasModulate = colors.canvasModulate;
  frame.time = canvasShaderTime(gl).time;
  frame.usesLinearColors = colors.usesLinearColors;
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

/** Whether a draw that reads `lights` can bind `written`: an unlit draw reads no light member. */
function readsSameLights(written: WrittenBlock, lights: CanvasLightsFrame | null): boolean {
  if (!lights) return true;
  const held = written.lights;
  return (
    held !== null &&
    held.directionalCount === lights.directionalCount &&
    held.shadowAtlas.size === lights.shadowAtlas.size
  );
}

export function sameColors(a: CanvasColors, b: CanvasColors): boolean {
  return a.usesLinearColors === b.usesLinearColors && rgbaEquals(a.canvasModulate, b.canvasModulate);
}
