import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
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

/** Written only by `setShadowCaster`. An entry goes with its material. */
// eslint-disable-next-line no-restricted-syntax -- `setShadowCaster` writes it, so no read builds a value and perObject does not fit.
const shadowCasters = new WeakMap<THREE.Material, ShadowCasterOf>();

/** Written only by `castOf`: the cast each caster material draws. */
// eslint-disable-next-line no-restricted-syntax -- `castOf` writes it when it builds a caster.
const casts = new WeakMap<THREE.Material, ShadowCast>();

/** Written only by `setPassCast`: the cast of the atlas pass under way, null outside one. */
let passCast: ShadowCast | null = null;

/** Sets the cast every transpiled caster draws in the atlas pass under way, null as it ends. */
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

/**
 * The viewport three last set on a renderer, kept by its wrapped `state.viewport`: three gives no getter.
 * @perFrame
 */
const viewportOf = perObject((renderer: THREE.WebGLRenderer): THREE.Vector4 => {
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
 * The size in texels of the shadow rectangle the caster draw in progress fills, null outside one.
 * @perFrame
 */
export function casterViewportNow(): THREE.Vector2 | null {
  return casterCamera && casterViewport;
}

/** Sets the caster of each cast of `material`'s surfaces, or none for the pass's shared default. */
export function setShadowCaster(material: THREE.Material, casterOf: ShadowCasterOf | null): void {
  if (casterOf) shadowCasters.set(material, casterOf);
  else shadowCasters.delete(material);
}

/**
 * The caster for `cast`, or null where the pass's shared depth material draws it.
 * @perFrame
 */
export function shadowCasterOf(material: THREE.Material, cast: ShadowCast): THREE.Material | null {
  return shadowCasters.get(material)?.(cast) ?? null;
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
