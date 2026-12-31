import type { Vector2 } from '../../godot/math/vector.js';
import { clearsBlack, type ViewportDescription } from './viewportDescription.js';
import type { ViewportShadowAtlas } from '../../shaders/shadows/positional/viewportShadowAtlas.js';
import type { CanvasSnap } from './canvasSnap.js';
import type { ProbeCapture } from '../reflectionProbe/captureCameras.js';
import { drawWithDebugSurfaces } from '../../shaders/pipeline/debugSurfaces.js';
import { drawAtMipmapBias } from '../../shaders/uniforms/viewportMipmapBias.js';
import { drawAtAnisotropicLevel } from '../viewportAnisotropy.js';

export interface WorldRender {
  viewport: ViewportDescription;
  /** Null for the root's atlas, which each scene's shadow fit builds. A Control raster pass lights no 3D. */
  shadowAtlas: ViewportShadowAtlas | null;
  /** The canvas units a SubViewport's 2D pass shows through its canvas transform, else null. */
  canvasView: Vector2 | null;
  /** Written each frame by the pass of a viewport that snaps its 2D transforms to pixels. */
  canvasSnap?: CanvasSnap;
  /** Set for a reflection probe capture. */
  probeCapture?: ProbeCapture;
}

/** Pushed only by `drawWorld` around one draw, and popped when that draw returns. */
const rendersUnderWay: WorldRender[] = [];

/** Written only by `drawWorld`. `drawWithRenderSurfaces` reads them before a nested draw writes them. */
let worldDraw: (arg: unknown) => void = () => undefined;
let worldArg: unknown;

/**
 * Runs `draw` on `arg` with `render` as the render under way. Renders nest, and the outer one returns after.
 * @perFrame
 */
export function drawWorld<A>(render: WorldRender, draw: (arg: A) => void, arg?: A): void {
  rendersUnderWay.push(render);
  const outerDraw = worldDraw;
  const outerArg = worldArg;
  worldDraw = draw as (arg: unknown) => void;
  worldArg = arg;
  try {
    // A canvas samples through the default samplers (`renderer_canvas_render_rd.cpp:460`).
    const anisotropicLevel = render.canvasView ? null : render.viewport.anisotropicLevel;
    drawAtAnisotropicLevel(anisotropicLevel, drawAtRenderBias, render);
  } finally {
    rendersUnderWay.pop();
    worldDraw = outerDraw;
    worldArg = outerArg;
  }
}

function drawAtRenderBias(render: WorldRender): void {
  drawAtMipmapBias(render.canvasView ? 0 : render.viewport.mipmapBias, drawWithRenderSurfaces, render);
}

function drawWithRenderSurfaces(render: WorldRender): void {
  drawWithDebugSurfaces(render.viewport.debugDraw.surfaces, worldDraw, worldArg);
}

/**
 * Whether the render under way clears to black, so a BG_CLEAR_COLOR part draws black. False outside any.
 * @perFrame
 */
export function renderClearsBlack(): boolean {
  const render = renderUnderWay();
  return render !== null && clearsBlack(render.viewport);
}

/**
 * False in an interior capture, which keeps the clear colour its stage drew.
 * @perFrame
 */
export function renderDrawsBackground(): boolean {
  const render = renderUnderWay();
  return !render || (render.viewport.debugDraw.drawsBackground && !render.probeCapture?.isInterior);
}

/**
 * The render under way, or null outside any `drawWorld`.
 * @perFrame
 */
export function renderUnderWay(): WorldRender | null {
  return rendersUnderWay.at(-1) ?? null;
}
