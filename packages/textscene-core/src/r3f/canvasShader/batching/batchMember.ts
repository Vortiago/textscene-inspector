import type * as THREE from 'three';
import { CANVAS_DATA } from '../../../shaders/canvas/canvasBindings';
import type { CanvasDraw } from '../../../shaders/canvas/transpileCanvas';
import type { CanvasLightRows } from '../../lighting2d/lightRows';
import { canvasFrameOf } from '../../canvasFrame';
import { sameColors, type CanvasColors } from '../canvasFrameBlocks';

/** The lights a lit member reads: one `light_array` for each layer of one pass's rows. */
export interface MemberLighting {
  readonly rows: CanvasLightRows;
  readonly layer: number;
}

/** A translated item's rect batch, which joins the batch before it when Godot would add to it. */
export interface BatchMember {
  readonly object: THREE.Mesh;
  readonly draw: CanvasDraw;
  /** The Godot material the item draws, one object for every item that shares it. */
  readonly material: unknown;
  readonly canvas: CanvasColors;
  readonly lighting: () => MemberLighting | null;
}

/** The program a material drew with last, or undefined before its first. */
export type ProgramOf = (material: THREE.Material) => unknown;

/** The texture the light hook binds for the canvas, which the lighting compares. */
const SHADOW_ATLAS = 'shadow_atlas_texture';

/**
 * Whether `member` draws in the batch of `before`: one material, program and canvas, and every texture
 * and block the draw binds equal (`renderer_canvas_render_rd.cpp:2220, 2392, 2401-2449`).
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
    sameColors(before.canvas, member.canvas) &&
    sameLighting(before.lighting(), member.lighting()) &&
    sameTextures(before.draw, member.draw) &&
    sameBlocks(before.draw, member.draw)
  );
}

function sameLighting(a: MemberLighting | null, b: MemberLighting | null): boolean {
  return a === b || (a !== null && b !== null && a.rows === b.rows && a.layer === b.layer);
}

function sameTextures(a: CanvasDraw, b: CanvasDraw): boolean {
  for (const [name, node] of a.textures)
    if (name !== SHADOW_ATLAS && node.value !== b.textures.get(name)?.value) return false;
  return true;
}

/** The canvas's own block is one for every item of the canvas, written at the draw. */
function sameBlocks(a: CanvasDraw, b: CanvasDraw): boolean {
  for (const [name, block] of a.blocks) {
    if (name === CANVAS_DATA) continue;
    const other = b.blocks.get(name);
    if (!other || !sameWords(block.words().words, other.words().words)) return false;
  }
  return true;
}

function sameWords(a: Uint32Array, b: Uint32Array): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}
