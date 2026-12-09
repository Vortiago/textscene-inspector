/**
 * The pre-pass: for each item light list, show only the meshes of the lights on it and let the
 * mounted tree draw itself into that list's accumulators. A list takes one pass over its summed
 * buffers and one per light kept apart: `CanvasLightPass.tsx` says why.
 */

import type * as THREE from 'three';
import { LIGHT_PASS_LAYER } from './lightPassLayers.js';
import {
  drawsInPass,
  type ApartLightPlan,
  type LightListEntry,
  type ListAttachments,
  type PassMeshRole,
} from './itemLightList.js';
import { listWindow, windowScissor } from './lightListWindow.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import type { LightPassInputs } from './lightPassInputs.js';
import type { Rect2 } from '../../godot/math/rect2.js';

/** One light mesh the pass shows or hides per list. */
export interface PassMesh {
  readonly mesh: THREE.Object3D;
  readonly ordinal: number;
  readonly role: PassMeshRole;
}

/**
 * The lights of a list a normal-mapped item reads, each accumulated alone into a layer of its own
 * from a black seed, so the item can shade each one (`lightPassContext.ts`). Attachment 0 holds the
 * light, and attachment 1 the `shadow_color` while any light adds one, at the light's own layer.
 */
interface ApartAccumulation extends ApartLightPlan {
  readonly target: THREE.WebGLArrayRenderTarget;
}

/** The lights of a list summed in order, in one target whose attachments `attachments` places. */
export interface SummedAccumulation {
  readonly target: THREE.WebGLRenderTarget;
  readonly attachments: ListAttachments;
}

/** One item light list and its accumulators. */
export interface AccumulationList {
  /** The lights on the list, by ordinal. */
  readonly entries: ReadonlyMap<number, LightListEntry>;
  /** The placements whose items read the list (`placementId`). */
  readonly placementIds: readonly string[];
  /** The summed buffers, or null when no ordinary or Light Only item reads the list. */
  readonly summed: SummedAccumulation | null;
  /** The lights kept apart, or null while no normal-mapped item reads the list. */
  readonly apart: ApartAccumulation | null;
}

export interface LightAccumulationPass {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** Its world matrix current: the host refreshes it before the pass reads it. */
  camera: THREE.Camera;
  lists: readonly AccumulationList[];
  /** Every registered light mesh. Read each frame, so a mesh mounted since the last render counts. */
  passMeshes: ReadonlySet<PassMesh>;
  /** The seed quad's material; its `uSeed` uniform is rewritten per pass. */
  seedMaterial: THREE.ShaderMaterial;
  /** The canvas tint `S` starts from for an ordinary item. */
  canvasModulate: { r: number; g: number; b: number };
  /** The published resolution vector, mutated in place each frame. */
  resolution: THREE.Vector2;
  /** Writes the size of the buffers into its argument, in device pixels. */
  readBufferSize: (out: THREE.Vector2) => void;
  /** The world rect each capped placement's items cover (`ItemLightCap.windows`). */
  windows: ReadonlyMap<string, Rect2>;
  /** The inputs of the last drawn frame: a frame that matches them keeps the buffers. */
  inputs: LightPassInputs;
}

/**
 * Sizes `list`'s buffers to the drawing buffer and clips them to its window, or lets them draw
 * whole where it has none. Clipped after the resize, which resets a target's scissor. An array
 * target keeps its layer count.
 * @perFrame
 */
function fitListTargets(
  list: AccumulationList,
  windows: ReadonlyMap<string, Rect2>,
  camera: THREE.Camera,
  size: THREE.Vector2
): void {
  const window = listWindow(list.placementIds, windows);
  const scissor = window ? windowScissor(window, camera, size) : null;
  if (list.summed) fitTarget(list.summed.target, scissor, size);
  if (list.apart) fitTarget(list.apart.target, scissor, size);
}

/** @perFrame */
function fitTarget(
  target: THREE.WebGLRenderTarget,
  scissor: THREE.Vector4 | null,
  size: THREE.Vector2
): void {
  if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y, target.depth);
  target.scissorTest = scissor !== null;
  if (scissor) target.scissor.copy(scissor);
}

/** @perFrame */
function showListMesh(this: AccumulationList, { mesh, ordinal, role }: PassMesh): void {
  mesh.visible = drawsInPass(this.entries.get(ordinal), role);
}

/** @perFrame */
function showLightMesh(this: LightListEntry, { mesh, ordinal, role }: PassMesh): void {
  mesh.visible = drawsInPass(ordinal === this.ordinal ? this : undefined, role);
}

/** The tint a pass seeds its target with, in linear light. */
interface SeedColour {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const BLACK: SeedColour = { r: 0, g: 0, b: 0 };
const WHITE: SeedColour = { r: 1, g: 1, b: 1 };

/** @perFrame */
function render(
  pass: LightAccumulationPass,
  target: THREE.WebGLRenderTarget,
  seed: SeedColour,
  layer = 0
): void {
  const { gl, scene, camera, seedMaterial } = pass;
  (seedMaterial.uniforms.uSeed!.value as THREE.Vector3).set(seed.r, seed.g, seed.b);
  gl.setRenderTarget(target, layer);
  gl.render(scene, camera);
  // Only visibility changes between the passes, so the first render's world matrices hold.
  scene.matrixWorldAutoUpdate = false;
}

/**
 * Each light alone, from black: its layer then holds only its own `light_color`, alpha and tint.
 * @perFrame
 */
function renderLightsApart(pass: LightAccumulationPass, apart: ApartAccumulation): void {
  for (let layer = 0; layer < apart.entries.length; layer++) {
    pass.passMeshes.forEach(showLightMesh, apart.entries[layer]);
    render(pass, apart.target, BLACK, layer);
  }
}

/**
 * Draws every list's buffers, or nothing on a frame whose inputs match the last drawn frame's.
 * @perFrame
 */
export function renderLightLists(pass: LightAccumulationPass): void {
  const { gl, lists, resolution, readBufferSize } = pass;
  if (lists.length === 0) return;
  // The targets and the lookup are all in device pixels, because that is what `gl_FragCoord` is
  // measured in. Sizing from the CSS size instead reads the buffer at the wrong scale on any
  // display where dpr is not 1.
  readBufferSize(resolution);
  withFrameStep(gl, '2D lights', drawIfChanged, pass);
}

/** @perFrame */
function drawIfChanged(pass: LightAccumulationPass): void {
  pass.inputs.drawIfChanged(pass, drawLists, pass);
}

/** @perFrame */
function drawLists(pass: LightAccumulationPass): void {
  const { gl, scene, camera, lists, windows, resolution } = pass;
  const previousTarget = gl.getRenderTarget();
  const previousMask = camera.layers.mask;
  const previousAutoUpdate = scene.matrixWorldAutoUpdate;
  // `finally`, as in the SubViewport pass: a throw out of `gl.render` (a link failure, a lost
  // context) would leave the renderer on an accumulation buffer with most layers masked, and
  // r3f's main render would draw the scene into it: a black canvas, not one broken light.
  try {
    camera.layers.set(LIGHT_PASS_LAYER);
    for (let i = 0; i < lists.length; i++) {
      const list = lists[i]!;
      fitListTargets(list, windows, camera, resolution);
      if (list.summed) {
        pass.passMeshes.forEach(showListMesh, list);
        // A list only Light Only items read keeps their buffer in attachment 0, seeded white.
        render(pass, list.summed.target, list.summed.attachments.plain >= 0 ? pass.canvasModulate : WHITE);
      }
      if (list.apart) renderLightsApart(pass, list.apart);
    }
  } finally {
    gl.setRenderTarget(previousTarget);
    camera.layers.mask = previousMask;
    scene.matrixWorldAutoUpdate = previousAutoUpdate;
  }
}
