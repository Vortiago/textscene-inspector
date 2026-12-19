import * as THREE from 'three';
import { LAST_OPAQUE_STEP } from '../../godot/rendering/forwardClustered.js';
import {
  createFirstOpaqueSentinel,
  createLastOpaqueSentinel,
  type OpaqueSentinel,
} from './opaqueSentinel.js';
import { drawSurface, visibleSurfaces, type Surface } from './opaqueSurfaces.js';
import {
  DEPTH_PREPASS_DISABLED_VENDORS,
  vendorDisablesDepthPrepass,
} from '../../godot/rendering/depthPrepassVendors.js';
import { rendererOf, type Renderer, type RenderingMethod } from '../preprocessor/renderingMethod.js';
import { glRendererName } from './glRendererName.js';
import { perObject } from '@textscene/utils/perObject';
import { PrepassRepeats } from './repeats/prepassRepeats.js';

/** How the prepass draws one surface material. */
export interface PrepassDraw {
  /** The material the prepass draws the surface with: its own, or the shared default material. */
  readonly material: THREE.Material;
  /** Sets a per-pass value, such as the opaque prepass threshold, for the prepass draw only. */
  readonly around?: (draw: () => void) => void;
}

/** The prepass draw of a material, or null when the prepass skips its surfaces. */
export type PrepassDrawOf = (material: THREE.Material) => PrepassDraw | null;

/** Written only by `setPrepassDraw`. An entry goes with its material. */
// eslint-disable-next-line no-restricted-syntax -- `setPrepassDraw` writes it, so no read builds a value and perObject does not fit.
const prepassDraws = new WeakMap<THREE.Material, PrepassDraw | null>();

/** Sets how the prepass draws `material`'s surfaces: null keeps them out of the prepass. */
export function setPrepassDraw(material: THREE.Material, draw: PrepassDraw | null): void {
  prepassDraws.set(material, draw);
}

/**
 * The draw its maker set, else `unset`'s.
 * @perFrame
 */
function prepassDrawOf(material: THREE.Material, unset: PrepassDrawOf = ownProgramDraw): PrepassDraw | null {
  return prepassDraws.has(material) ? prepassDraws.get(material)! : unset(material);
}

const ownProgramDrawOf = perObject((material: THREE.Material): PrepassDraw => ({
  material,
  around: asDepthOnly(material),
}));

/**
 * Its own program with no colour. Godot draws a sky, an overlay and a refraction in no prepass.
 * @perFrame
 */
function ownProgramDraw(material: THREE.Material): PrepassDraw | null {
  if (!drawsOwnProgram(material)) return null;
  return ownProgramDrawOf(material);
}

/** @perFrame */
function drawsOwnProgram(material: THREE.Material): boolean {
  const { depthFunc, depthWrite } = colourDepthOf(material);
  const isRefracting = ((material as THREE.MeshPhysicalMaterial).transmission ?? 0) > 0;
  if (material.transparent || !material.depthTest || !depthWrite || isRefracting) return false;
  return depthFunc === THREE.LessEqualDepth || depthFunc === THREE.LessDepth;
}

/** Draws with `material`'s own depth state and no colour, then gives back the state it found. */
function asDepthOnly(material: THREE.Material): (draw: () => void) => void {
  return (draw) => {
    // A stencil op would run twice a frame, once here and once in the colour pass.
    const { colorWrite, stencilWrite } = material;
    Object.assign(material, { colorWrite: false, stencilWrite: false });
    try {
      drawWithOwnDepth(material, draw);
    } finally {
      Object.assign(material, { colorWrite, stencilWrite });
    }
  };
}

/**
 * Runs `draw` with `material`'s depth state from before the prepass, for another pass of its own.
 * @perFrame
 */
function drawWithOwnDepth(material: THREE.Material, draw: () => void): void {
  const found = colourDepthNow(material);
  Object.assign(material, colourDepthOf(material));
  try {
    draw();
  } finally {
    Object.assign(material, found);
  }
}

/** Which renderer draws the prepass, and what it draws after one. */
export interface DepthPrepassOptions {
  /** The project's `rendering/renderer/rendering_method`, `forward_plus` when left out. */
  readonly renderingMethod?: RenderingMethod;
  /** `rendering/driver/depth_prepass/enable`, true when left out. */
  readonly isEnabled?: boolean;
  /** `rendering/driver/depth_prepass/disable_for_vendors`, Godot's default when left out. */
  readonly disabledVendors?: string;
  /** The prepass draw of a material whose maker set none, `ownProgramDraw` when left out. */
  readonly unset?: PrepassDrawOf;
  /** Runs the prepass's draws, so a caller can time them. */
  readonly timed?: (renderer: THREE.WebGLRenderer, draw: () => void) => void;
}

/** The opaque colour pass's depth test after `renderer`'s prepass, or null where it draws none. */
function colourDepthFuncAfter(renderer: Renderer): THREE.DepthModes | null {
  if (renderer === 'mobile') return null;
  // GEQUAL with no depth write (`rasterizer_scene_gles3.cpp:3161-3168`), turned round for GL's depth.
  return renderer === 'forward_plus' ? THREE.EqualDepth : THREE.LessEqualDepth;
}

/**
 * The project's choice: gl_compatibility also reads the GPU's vendor (`config.cpp:194-207`).
 * @perFrame
 */
function projectDrawsPrepass(
  renderer: Renderer,
  webgl: THREE.WebGLRenderer,
  { isEnabled, disabledVendors }: Required<Pick<DepthPrepassOptions, 'isEnabled' | 'disabledVendors'>>
): boolean {
  if (!isEnabled) return false;
  return renderer !== 'gl_compatibility' || !vendorDisablesDepthPrepass(glRendererOf(webgl), disabledVendors);
}

/**
 * `used_opaque_stencil`: an opaque or prepass stencil turns it on (`render_forward_clustered.cpp:1166`).
 * @perFrame
 */
function forcesPrepass(material: THREE.Material, state: PrepassState): boolean {
  return (
    material.stencilWrite &&
    material.visible &&
    (!material.transparent || prepassDrawIn(state, material) !== null)
  );
}

/** @perFrame */
function hasPrepassDraw(material: THREE.Material, state: PrepassState): boolean {
  return prepassDrawIn(state, material) !== null;
}

/** Null, kept for no later read, for a lost context, so a restored one reads its name. */
const glRendererNameOf = perObject(
  (webgl: THREE.WebGLRenderer) => glRendererName(webgl.getContext() as WebGL2RenderingContext),
  { keeps: (name) => name !== null }
);

/** An empty name for a lost context. */
function glRendererOf(webgl: THREE.WebGLRenderer): string {
  return glRendererNameOf(webgl) ?? '';
}

/** The two sentinels of a scene's prepass: the first draws it, the last ends the colour pass's state. */
export interface DepthPrepass {
  readonly first: OpaqueSentinel;
  readonly last: OpaqueSentinel;
  /** Disposes both sentinels, and gives back any state a render that threw left changed. */
  readonly dispose: () => void;
}

/** The depth state of an opaque material's colour pass. */
interface ColourDepth {
  readonly depthFunc: THREE.DepthModes;
  readonly depthWrite: boolean;
}

/** Written only by `testAgainstPrepass`, and emptied by the prepass that wrote an entry, at its end. */
// eslint-disable-next-line no-restricted-syntax -- A prepass writes and deletes its entries, which perObject does not do.
const depthBeforePrepass = new WeakMap<THREE.Material, ColourDepth>();

const colourDepthNow = ({ depthFunc, depthWrite }: THREE.Material): ColourDepth => ({
  depthFunc,
  depthWrite,
});

/**
 * Its own depth state, also inside a render nested in one whose prepass has changed it.
 * @perFrame
 */
export const colourDepthOf = (material: THREE.Material): ColourDepth =>
  depthBeforePrepass.get(material) ?? colourDepthNow(material);

/** What one scene's prepass keeps between its two sentinels, and the pass in progress. */
interface PrepassState {
  readonly renderer: Renderer;
  readonly colourDepthFunc: THREE.DepthModes | null;
  readonly isEnabled: boolean;
  readonly disabledVendors: string;
  readonly unset: PrepassDrawOf;
  readonly timed: (renderer: THREE.WebGLRenderer, draw: () => void) => void;
  /** Written by the first sentinel and emptied by the last, inside one render. */
  readonly changed: THREE.Material[];
  /** Written only by `prepassDrawIn`, and emptied at the start of each prepass. */
  readonly draws: Map<THREE.Material, PrepassDraw | null>;
  /** The draw `timed` runs: it reads the pass in progress below. */
  readonly drawSurfaces: () => void;
  readonly repeats: PrepassRepeats;
  webgl: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  camera: THREE.Camera | null;
  surfaces: readonly Surface[];
}

/** @perFrame */
function runUntimed(_renderer: THREE.WebGLRenderer, draw: () => void): void {
  draw();
}

/**
 * A prepass to add to a scene, both sentinels together.
 * @notPerFrame a scene creates its prepass once
 */
export function createDepthPrepass({
  renderingMethod = 'forward_plus',
  isEnabled = true,
  disabledVendors = DEPTH_PREPASS_DISABLED_VENDORS,
  unset = ownProgramDraw,
  timed = runUntimed,
}: DepthPrepassOptions = {}): DepthPrepass {
  const renderer = rendererOf(renderingMethod);
  const state: PrepassState = {
    renderer,
    colourDepthFunc: colourDepthFuncAfter(renderer),
    isEnabled,
    disabledVendors,
    unset,
    timed,
    changed: [],
    draws: new Map(),
    drawSurfaces: () => drawPrepassSurfaces(state),
    repeats: new PrepassRepeats(),
    webgl: null,
    scene: null,
    camera: null,
    surfaces: [],
  };
  const first = createFirstOpaqueSentinel('DepthPrepass', (webgl, scene, camera) =>
    drawPrepassOf(state, webgl, scene, camera)
  );
  const last = createLastOpaqueSentinel('DepthPrepassEnd', LAST_OPAQUE_STEP.colourDepthRestore, () =>
    restoreColourDepth(state.changed)
  );
  const dispose = (): void => {
    restoreColourDepth(state.changed);
    first.dispose();
    last.dispose();
  };
  return { first, last, dispose };
}

/** @perFrame */
function prepassDrawIn(state: PrepassState, material: THREE.Material): PrepassDraw | null {
  const { draws } = state;
  if (!draws.has(material))
    draws.set(material, material.visible ? prepassDrawOf(material, state.unset) : null);
  return draws.get(material)!;
}

/**
 * Draws the prepass of a render, and sets the colour pass to test against it.
 * @perFrame
 */
function drawPrepassOf(
  state: PrepassState,
  webgl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  const { colourDepthFunc, changed } = state;
  if (colourDepthFunc === null) return;
  state.draws.clear();
  const isDrawn = projectDrawsPrepass(state.renderer, webgl, state);
  if (!isDrawn && visibleSurfaces(scene, camera, forcesPrepass, state).length === 0) return;
  const surfaces = visibleSurfaces(scene, camera, hasPrepassDraw, state);
  state.repeats.merge(surfaces, webgl, scene, camera);
  state.webgl = webgl;
  state.scene = scene;
  state.camera = camera;
  state.surfaces = surfaces;
  state.repeats.startDrawing();
  try {
    state.timed(webgl, state.drawSurfaces);
  } finally {
    state.repeats.endDrawing();
  }
  // A forced prepass leaves the colour pass's depth state (`scene_shader_forward_clustered.cpp:404`).
  if (!isDrawn) return;
  for (let index = 0; index < surfaces.length; index++) {
    const { material } = surfaces[index]!;
    if (!material.transparent) testAgainstPrepass(material, colourDepthFunc, changed);
  }
}

/** @perFrame */
function drawPrepassSurfaces(state: PrepassState): void {
  const { webgl, scene, camera, surfaces } = state;
  for (let index = 0; index < surfaces.length; index++) {
    const surface = surfaces[index]!;
    drawPrepass(webgl!, scene!, camera!, surface, prepassDrawIn(state, surface.material)!);
  }
}

/** The surface `drawPrepass` draws, for `drawPendingSurface`. Written only by `drawPrepass`. */
const pendingSurface = {
  renderer: null as THREE.WebGLRenderer | null,
  scene: null as THREE.Scene | null,
  camera: null as THREE.Camera | null,
  surface: null as Surface | null,
  drawnMaterial: null as THREE.Material | null,
};

/** @perFrame */
function callDraw(draw: () => void): void {
  draw();
}

/** @perFrame */
export function drawPrepass(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  surface: Surface,
  { material, around = callDraw }: PrepassDraw
): void {
  pendingSurface.renderer = renderer;
  pendingSurface.scene = scene;
  pendingSurface.camera = camera;
  pendingSurface.surface = surface;
  pendingSurface.drawnMaterial = material;
  around(drawPendingSurface);
}

/** @perFrame */
function drawPendingSurface(): void {
  const { renderer, scene, camera, surface, drawnMaterial } = pendingSurface;
  drawSurface(renderer!, scene!, camera!, surface!, drawnMaterial!);
}

/**
 * The colour pass tests the prepass's depth and writes none (`scene_shader_forward_clustered.cpp:448`).
 * @perFrame
 */
function testAgainstPrepass(
  material: THREE.Material,
  depthFunc: THREE.DepthModes,
  changed: THREE.Material[]
): void {
  if (depthBeforePrepass.has(material)) return;
  depthBeforePrepass.set(material, colourDepthNow(material));
  changed.push(material);
  Object.assign(material, { depthFunc, depthWrite: false });
}

/** @perFrame */
function restoreColourDepth(changed: THREE.Material[]): void {
  for (let material = changed.pop(); material; material = changed.pop()) {
    Object.assign(material, depthBeforePrepass.get(material));
    depthBeforePrepass.delete(material);
  }
}
