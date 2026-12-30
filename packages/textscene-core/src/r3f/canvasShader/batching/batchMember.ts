import type * as THREE from 'three';
import type { CanvasDraw } from '../../../shaders/canvas/transpileCanvas';
import type { CanvasLightRows } from '../../lighting2d/lightRows';
import { perObject } from '@textscene/utils/perObject';
import { sameElements } from '../../../utils/sameElements';
import { canvasFrameOf } from '../../canvasFrame';
import { sameSettings, type CanvasSettings } from '../canvasFrameBlocks';
import { CANVAS_DATA_INSTANCE_NAME } from '../../../godot/rendering/canvasRenderer';

/** The lights a lit member reads: one `light_array` for each layer of one pass's rows. */
export interface MemberLighting {
  readonly rows: CanvasLightRows;
  readonly layer: number;
}

/** A translated item's rect batch, which joins the batch before it when Godot would add to it. */
export interface BatchMember {
  readonly object: THREE.Mesh;
  readonly draw: CanvasDraw;
  /** The item's shader text, one for each ShaderMaterial and one for each CanvasItemMaterial text. */
  readonly material: unknown;
  readonly canvas: CanvasSettings;
  readonly lighting: () => MemberLighting | null;
}

/** What a rect batch knows of itself; its item adds the material, the canvas and the lighting. */
export type BatchMemberDraw = Pick<BatchMember, 'object' | 'draw'>;

/** The program a material drew with last, or undefined before its first. */
export type ProgramOf = (material: THREE.Material) => unknown;

/** The texture the light hook binds for the canvas, which the lighting compares. */
const SHADOW_ATLAS = 'shadow_atlas_texture';

/**
 * Godot's batch breaks: material, program, canvas, textures, blocks (renderer_canvas_render_rd.cpp:2220).
 * @perFrame
 */
export function joinsBatch(
  before: BatchMember,
  member: BatchMember,
  programOf: ProgramOf,
  frameOf: (object: THREE.Object3D) => THREE.Object3D | null = canvasFrameOf
): boolean {
  const program = programOf(member.draw.material);
  return (
    before.material === member.material &&
    program !== undefined &&
    program === programOf(before.draw.material) &&
    frameOf(before.object) === frameOf(member.object) &&
    sameSettings(before.canvas, member.canvas) &&
    sameLighting(before.lighting(), member.lighting()) &&
    sameTextures(before.draw, member.draw) &&
    sameBlocks(before.draw, member.draw)
  );
}

function sameLighting(a: MemberLighting | null, b: MemberLighting | null): boolean {
  return a === b || (a !== null && b !== null && a.rows === b.rows && a.layer === b.layer);
}

/** The textures that break a batch, as an array: a Map's iterator would allocate at each compare. */
const batchTexturesOf = perObject(
  (draw: CanvasDraw) => [...draw.textures].filter(([name]) => name !== SHADOW_ATLAS),
  // A lit specialisation emits the stages again, which add the textures only they read.
  { stamp: (draw) => draw.textures.size }
);

/** @perFrame */
function sameTextures(a: CanvasDraw, b: CanvasDraw): boolean {
  // Sibling groups can share a shader while reading different buffers (renderer_canvas_render_rd.cpp:853).
  if (a.screenTexture?.value !== b.screenTexture?.value) return false;
  const textures = batchTexturesOf(a);
  for (let index = 0; index < textures.length; index++) {
    // Indexed, not destructured: array destructuring runs the iterator, each compare each frame.
    const entry = textures[index]!;
    if (entry[1].value !== b.textures.get(entry[0])?.value) return false;
  }
  return true;
}

/** The canvas's own block is one for every item of the canvas, written at the draw. */
const batchBlocksOf = perObject(
  (draw: CanvasDraw) => [...draw.blocks].filter(([name]) => name !== CANVAS_DATA_INSTANCE_NAME),
  { stamp: (draw) => draw.blocks.size }
);

/** @perFrame */
function sameBlocks(a: CanvasDraw, b: CanvasDraw): boolean {
  const blocks = batchBlocksOf(a);
  for (let index = 0; index < blocks.length; index++) {
    const entry = blocks[index]!;
    const other = b.blocks.get(entry[0]);
    // Packed now, not the last draw's: a member that draws in a batch never packs its own words.
    if (!other || !sameElements(entry[1].words().words, other.words().words)) return false;
  }
  return true;
}
