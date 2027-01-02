import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { readCasterScreen } from './casterScreen.js';
import type { DrawScope } from './drawScope.js';
import { drawsGodotRows } from './godotRows.js';
import { StatePerRender } from './statePerRender.js';
import type { UniformBufferBlock } from '../template/uniformBufferBlock.js';
import type { TranspiledUniform } from '../uniforms/transpiledUniform.js';
import { nextScenePass } from './scenePass.js';
import { setNodeObject } from './nodeObject.js';

/** What one shadow pass draws a caster for: the atlas colour it keeps, its paraboloid and its pancake. */
export interface ShadowCast {
  /** The stored depth in the atlas colour: two bytes, or a float rounded to the depth's bits. */
  readonly atlasColour: 'bytes' | 'float';
  /** Godot's `dual_paraboloid_side`: 1 or -1 for a paraboloid, 0 for a pass that projects. */
  readonly paraboloidSide: -1 | 0 | 1;
  /** Godot's `SCENE_DATA_FLAGS_USE_PANCAKE_SHADOWS`: a sun with a pancake size flattens near casters. */
  readonly usesPancake: boolean;
}

/** The caster material of one cast. */
export type ShadowCasterOf = (cast: ShadowCast) => THREE.Material;

/** A surface's casters, and whether Godot draws the surface with them or with its shared depth material. */
interface SurfaceCasters {
  readonly casterOf: ShadowCasterOf;
  readonly drawsOwnDepth: boolean;
  readonly instances?: UniformBufferBlock;
  readonly animated?: boolean;
  readonly parameters?: readonly TranspiledUniform[];
}

/** Written only by `setShadowCaster`. An entry goes with its material. */
// eslint-disable-next-line no-restricted-syntax -- `setShadowCaster` writes it, so no read builds a value and perObject does not fit.
const shadowCasters = new WeakMap<THREE.Material, SurfaceCasters>();

/** Written only by `castOf`: the cast each caster material draws. */
// eslint-disable-next-line no-restricted-syntax -- `castOf` writes it when it builds a caster.
const casts = new WeakMap<THREE.Material, ShadowCast>();

/** What the caster draws of one render read. */
interface CasterPass {
  /** Written only by `setPassCast`: the cast of the atlas pass under way, null outside one. */
  cast: ShadowCast | null;
  /** Written only by `drawShadowCaster`, for the one draw it makes, and null outside it. */
  camera: THREE.Camera | null;
  /** Written only by `drawShadowCaster`, and read while `camera` is set. */
  readonly viewport: THREE.Vector2;
  readonly screen: THREE.Vector2;
}

/** Its depth is written only by `CASTER_SCOPE`, and back at zero between frames. */
const casterPasses = new StatePerRender(emptyCasterPass);

/** @notPerFrame a depth builds its pass once */
function emptyCasterPass(): CasterPass {
  return { cast: null, camera: null, viewport: new THREE.Vector2(), screen: new THREE.Vector2() };
}

/** A render inside a caster draw draws through its own camera, and casts into its own maps. */
export const CASTER_SCOPE: DrawScope = {
  leaveDraw: () => casterPasses.enter(),
  returnToDraw: () => casterPasses.leave(),
};

/**
 * Sets the cast every transpiled caster draws in the atlas pass under way, null as it ends.
 * @perFrame
 */
export function setPassCast(cast: ShadowCast | null): void {
  casterPasses.now().cast = cast;
}

/**
 * The cast of the atlas pass under way, null in three's own pass.
 * @perFrame
 */
export function passCastNow(): ShadowCast | null {
  return casterPasses.now().cast;
}

/**
 * The viewport three last set on a renderer, kept by its wrapped `state.viewport`: three gives no getter.
 * @perFrame
 */
const viewportOf = perObject((renderer: THREE.WebGLRenderer) =>
  // A context restore gives the renderer a new state.
  perObject((state: THREE.WebGLRenderer['state']) => {
    const gl = renderer.getContext();
    const viewport = new THREE.Vector4().fromArray(gl.getParameter(gl.VIEWPORT) as Int32Array);
    const held = { viewport, hasChanged: true };
    const setViewport = state.viewport;
    state.viewport = (next) => {
      viewport.copy(next);
      // three r187 WebGLShadowMap.js:300-347 sets the viewport even on a face with the same rectangle.
      held.hasChanged = true;
      setViewport(next);
    };
    return held;
  })
);

/**
 * Draws `caster` through `camera`; three's node frame keeps the outer render's camera.
 * @perFrame
 */
export function drawShadowCaster(
  renderer: THREE.WebGLRenderer,
  camera: THREE.Camera,
  geometry: THREE.BufferGeometry,
  caster: THREE.Material,
  object: THREE.Object3D,
  group: THREE.GeometryGroup
): void {
  // The scene three's own shadow draw passes: none (r187 `WebGLShadowMap.js:550`), typed as one.
  const scene = null as unknown as THREE.Scene;
  const view = viewportOf(renderer)(renderer.state);
  if (view.hasChanged) {
    nextScenePass(renderer);
    view.hasChanged = false;
  }
  const { z: width, w: height } = view.viewport;
  const pass = casterPasses.now();
  pass.viewport.set(width, height);
  const target = renderer.getRenderTarget();
  if (target) readCasterScreen(target, pass.screen);
  pass.camera = camera;
  try {
    setNodeObject(renderer, object, caster);
    caster.onBeforeRender(renderer, scene, camera, geometry, object, group as unknown as THREE.Group);
    renderer.renderBufferDirect(camera, scene, geometry, caster, object, group);
  } finally {
    pass.camera = null;
  }
}

/**
 * The camera of the caster draw in progress, null outside one.
 * @perFrame
 */
export function casterCameraNow(): THREE.Camera | null {
  return casterPasses.now().camera;
}

/**
 * Whether the draw puts Godot's top row on GL row 0: a caster's rows are its light's, not the frame camera's.
 * @perFrame
 */
export function drawsInGodotRows(frameCamera: THREE.Camera): boolean {
  return drawsGodotRows(casterPasses.now().camera ?? frameCamera);
}

/**
 * The size in texels of the shadow rectangle the caster draw in progress fills, null outside one.
 * @perFrame
 */
export function casterViewportNow(): THREE.Vector2 | null {
  const { camera, viewport } = casterPasses.now();
  return camera && viewport;
}

/**
 * The caster draw's render target in texels, Godot's screen (`render_forward_clustered.cpp:2782`), else null.
 * @perFrame
 */
export function casterScreenNow(): THREE.Vector2 | null {
  const { camera, screen } = casterPasses.now();
  return camera && screen;
}

/**
 * A caster's cull: its material's, turned over in the pass that mirrors z (`:2806-2808`).
 * @perFrame
 */
export function castCullOf(material: THREE.Material): THREE.Side {
  const side = material.shadowSide ?? material.side;
  return casterPasses.now().cast?.paraboloidSide === -1 ? oppositeSide(side) : side;
}

/** @perFrame */
export function oppositeSide(side: THREE.Side): THREE.Side {
  if (side === THREE.FrontSide) return THREE.BackSide;
  return side === THREE.BackSide ? THREE.FrontSide : side;
}

/** Sets the caster of each cast of `material`'s surfaces, or none for a surface that casts none. */
export function setShadowCaster(material: THREE.Material, casters: SurfaceCasters | null): void {
  if (casters) shadowCasters.set(material, casters);
  else shadowCasters.delete(material);
}

/**
 * The depth draw of a transpiled surface. Only a custom depth draw reads its parameters.
 * @perFrame
 */
export function shadowInputsOf(material: THREE.Material): SurfaceCasters | undefined {
  return shadowCasters.get(material);
}

/**
 * The caster for `cast`, or null where the pass's shared depth material draws it.
 * @perFrame
 */
export function shadowCasterOf(material: THREE.Material, cast: ShadowCast): THREE.Material | null {
  const inputs = shadowInputsOf(material);
  return inputs?.drawsOwnDepth ? inputs.casterOf(cast) : null;
}

/**
 * The caster for `cast`, own even where Godot shares one: same depth, for a pass with no shared one.
 * @perFrame
 */
export function surfaceCasterOf(material: THREE.Material, cast: ShadowCast): THREE.Material | null {
  return shadowCasters.get(material)?.casterOf(cast) ?? null;
}

/**
 * The cast `caster` draws, undefined for a material that is no caster.
 * @perFrame
 */
export function shadowCastOf(caster: THREE.Material): ShadowCast | undefined {
  return casts.get(caster);
}

/** Records that `caster` draws `cast`. */
export function castOf<M extends THREE.Material>(caster: M, cast: ShadowCast): M {
  casts.set(caster, cast);
  return caster;
}
