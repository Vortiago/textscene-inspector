import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { drawsGodotRows } from './godotRows.js';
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
}

/** Written only by `setShadowCaster`. An entry goes with its material. */
// eslint-disable-next-line no-restricted-syntax -- `setShadowCaster` writes it, so no read builds a value and perObject does not fit.
const shadowCasters = new WeakMap<THREE.Material, SurfaceCasters>();

/** Written only by `setSharedShadowMaterial`: the material whose caster a surface's shared shadow draws. */
// eslint-disable-next-line no-restricted-syntax -- `setSharedShadowMaterial` writes it, so perObject does not fit.
const sharedShadowMaterials = new WeakMap<THREE.Material, THREE.Material>();

/** Written only by `castOf`: the cast each caster material draws. */
// eslint-disable-next-line no-restricted-syntax -- `castOf` writes it when it builds a caster.
const casts = new WeakMap<THREE.Material, ShadowCast>();

/** Written only by `setPassCast`: the cast of the atlas pass under way, null outside one. */
let passCast: ShadowCast | null = null;

/**
 * Sets the cast every transpiled caster draws in the atlas pass under way, null as it ends.
 * @perFrame
 */
export function setPassCast(cast: ShadowCast | null): void {
  passCast = cast;
}

/**
 * The cast of the atlas pass under way, null in three's own pass.
 * @perFrame
 */
export function passCastNow(): ShadowCast | null {
  return passCast;
}

/** Written only by `drawShadowCaster`, for the one draw it makes, and null outside it. */
let casterCamera: THREE.Camera | null = null;

/** Written only by `drawShadowCaster`, and read while `casterCamera` is set. */
const casterViewport = new THREE.Vector2();
const casterScreen = new THREE.Vector2();

/**
 * The viewport three last set on a renderer, kept by its wrapped `state.viewport`: three gives no getter.
 * @perFrame
 */
export const viewportOf = perObject((renderer: THREE.WebGLRenderer): THREE.Vector4 => {
  const gl = renderer.getContext();
  const viewport = new THREE.Vector4().fromArray(gl.getParameter(gl.VIEWPORT) as Int32Array);
  const setViewport = renderer.state.viewport;
  renderer.state.viewport = (next) => {
    viewport.copy(next);
    setViewport(next);
  };
  return viewport;
});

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
  const { z: width, w: height } = viewportOf(renderer);
  casterViewport.set(width, height);
  const target = renderer.getRenderTarget();
  if (target) casterScreen.set(target.width, target.height);
  casterCamera = camera;
  try {
    setNodeObject(renderer, object, caster);
    caster.onBeforeRender(renderer, scene, camera, geometry, object, group as unknown as THREE.Group);
    renderer.renderBufferDirect(camera, scene, geometry, caster, object, group);
  } finally {
    casterCamera = null;
  }
}

/**
 * The camera of the caster draw in progress, null outside one.
 * @perFrame
 */
export function casterCameraNow(): THREE.Camera | null {
  return casterCamera;
}

/**
 * Whether the draw puts Godot's top row on GL row 0: a caster's rows are its light's, not the frame camera's.
 * @perFrame
 */
export function drawsInGodotRows(frameCamera: THREE.Camera): boolean {
  return drawsGodotRows(casterCamera ?? frameCamera);
}

/**
 * The size in texels of the shadow rectangle the caster draw in progress fills, null outside one.
 * @perFrame
 */
export function casterViewportNow(): THREE.Vector2 | null {
  return casterCamera && casterViewport;
}

/**
 * The caster draw's render target in texels, Godot's screen (`render_forward_clustered.cpp:2782`), else null.
 * @perFrame
 */
export function casterScreenNow(): THREE.Vector2 | null {
  return casterCamera && casterScreen;
}

/**
 * A caster's cull: its material's, turned over in the pass that mirrors z (`:2806-2808`).
 * @perFrame
 */
export function castCullOf(material: THREE.Material): THREE.Side {
  const side = material.shadowSide ?? material.side;
  return passCast?.paraboloidSide === -1 ? oppositeSide(side) : side;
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
 * The caster for `cast`, or null where the pass's shared depth material draws it.
 * @perFrame
 */
export function shadowCasterOf(material: THREE.Material, cast: ShadowCast): THREE.Material | null {
  const casters = shadowCasters.get(material);
  return casters?.drawsOwnDepth ? casters.casterOf(cast) : null;
}

/**
 * The caster for `cast`, own even where Godot shares one: same depth, for a pass with no shared one.
 * @perFrame
 */
export function surfaceCasterOf(material: THREE.Material, cast: ShadowCast): THREE.Material | null {
  return shadowCasters.get(material)?.casterOf(cast) ?? null;
}

/** The default material, whose shader draws the shared shadow of `material` (:4112). */
export function setSharedShadowMaterial(material: THREE.Material, shared: THREE.Material): void {
  sharedShadowMaterials.set(material, shared);
}

/**
 * The caster of a run, which reads each instance: the default material's where Godot shares it (`:358-361`).
 * @perFrame
 */
export function runCasterOf(material: THREE.Material, cast: ShadowCast): THREE.Material | null {
  const casters = shadowCasters.get(material);
  if (!casters) return null;
  if (casters.drawsOwnDepth) return casters.casterOf(cast);
  return surfaceCasterOf(sharedShadowMaterials.get(material) ?? material, cast);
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
