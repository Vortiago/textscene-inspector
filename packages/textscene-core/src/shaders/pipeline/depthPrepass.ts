import * as THREE from 'three';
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

/** The draw its maker set, else `unset`'s. */
function prepassDrawOf(material: THREE.Material, unset: PrepassDrawOf = ownProgramDraw): PrepassDraw | null {
  return prepassDraws.has(material) ? prepassDraws.get(material)! : unset(material);
}

const ownProgramDrawOf = perObject((material: THREE.Material): PrepassDraw => ({
  material,
  around: asDepthOnly(material),
}));

/** Its own program with no colour. Godot draws a sky, an overlay and a refraction in no prepass. */
export function ownProgramDraw(material: THREE.Material): PrepassDraw | null {
  if (!drawsOwnProgram(material)) return null;
  return ownProgramDrawOf(material);
}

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

/** Runs `draw` with `material`'s depth state from before the prepass, for another pass of its own. */
export function drawWithOwnDepth(material: THREE.Material, draw: () => void): void {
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

/** The project's choice: gl_compatibility also reads the GPU's vendor (`config.cpp:194-207`). */
function projectDrawsPrepass(
  renderer: Renderer,
  webgl: THREE.WebGLRenderer,
  { isEnabled, disabledVendors }: Required<Pick<DepthPrepassOptions, 'isEnabled' | 'disabledVendors'>>
): boolean {
  if (!isEnabled) return false;
  return renderer !== 'gl_compatibility' || !vendorDisablesDepthPrepass(glRendererOf(webgl), disabledVendors);
}

/** `used_opaque_stencil`: an opaque or prepass stencil turns it on (`render_forward_clustered.cpp:1166`). */
const forcesPrepass = (material: THREE.Material, drawOf: PrepassDrawOf): boolean =>
  material.stencilWrite && material.visible && (!material.transparent || drawOf(material) !== null);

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

/** Its own depth state, also inside a render nested in one whose prepass has changed it. */
export const colourDepthOf = (material: THREE.Material): ColourDepth =>
  depthBeforePrepass.get(material) ?? colourDepthNow(material);

/** A prepass to add to a scene, both sentinels together. */
export function createDepthPrepass({
  renderingMethod = 'forward_plus',
  isEnabled = true,
  disabledVendors = DEPTH_PREPASS_DISABLED_VENDORS,
  unset = ownProgramDraw,
  timed = (_renderer, draw) => draw(),
}: DepthPrepassOptions = {}): DepthPrepass {
  const renderer = rendererOf(renderingMethod);
  const colourDepthFunc = colourDepthFuncAfter(renderer);
  // Written by the first sentinel and emptied by the last, inside one render.
  const changed: THREE.Material[] = [];
  // Written only by `drawOf`, and emptied at the start of each prepass.
  const draws = new Map<THREE.Material, PrepassDraw | null>();
  const drawOf = (material: THREE.Material): PrepassDraw | null => {
    if (!draws.has(material)) draws.set(material, material.visible ? prepassDrawOf(material, unset) : null);
    return draws.get(material)!;
  };
  const first = createFirstOpaqueSentinel('DepthPrepass', (webgl, scene, camera) => {
    if (colourDepthFunc === null) return;
    draws.clear();
    const isDrawn = projectDrawsPrepass(renderer, webgl, { isEnabled, disabledVendors });
    if (!isDrawn && !visibleSurfaces(scene, camera, (m) => forcesPrepass(m, drawOf)).length) return;
    const surfaces = visibleSurfaces(scene, camera, (material) => drawOf(material) !== null);
    timed(webgl, () => {
      for (const surface of surfaces) drawPrepass(webgl, scene, camera, surface, drawOf(surface.material)!);
    });
    // A forced prepass leaves the colour pass's depth state (`scene_shader_forward_clustered.cpp:404`).
    if (!isDrawn) return;
    for (const { material } of surfaces)
      if (!material.transparent) testAgainstPrepass(material, colourDepthFunc, changed);
  });
  const last = createLastOpaqueSentinel('DepthPrepassEnd', () => restoreColourDepth(changed));
  const dispose = (): void => {
    restoreColourDepth(changed);
    first.dispose();
    last.dispose();
  };
  return { first, last, dispose };
}

export function drawPrepass(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  surface: Surface,
  { material, around = (draw: () => void) => draw() }: PrepassDraw
): void {
  around(() => drawSurface(renderer, scene, camera, surface, material));
}

/** The colour pass tests the prepass's depth and writes none (`scene_shader_forward_clustered.cpp:448`). */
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

function restoreColourDepth(changed: THREE.Material[]): void {
  for (const material of changed) {
    Object.assign(material, depthBeforePrepass.get(material));
    depthBeforePrepass.delete(material);
  }
  changed.length = 0;
}
