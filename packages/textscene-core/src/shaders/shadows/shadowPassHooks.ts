import * as THREE from 'three';
import { LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { GODOT_EDITOR_LAYERS_MASK } from '../../godot/scene/visualLayers.js';
import type { AtlasDepthKind } from './positional/atlasDepthKinds.js';

/** The frame steps a profile times the pass's parts as. */
export type ShadowPassStep = 'Shadows' | 'Fog';

export interface ShadowPassHooks {
  /** All viewport renders of one canvas tick have the same frame. */
  frame?(renderer: THREE.WebGLRenderer): number;
  /** Slot counts across all the views of a frame. A cube with six faces updates one slot pair. */
  countMaps?(renderer: THREE.WebGLRenderer, redraws: number, reused: number, tight: number): void;
  countRecords?(renderer: THREE.WebGLRenderer, extra: number, bytes: number): void;
  countAtlas?(renderer: THREE.WebGLRenderer, colour: boolean): void;
  layers?(object: THREE.Object3D): number;
  cullMask?(light: THREE.Light): number;
  /** The layers a render through `camera` draws. A host without it draws the lights of every layer. */
  cameraMask?(camera: THREE.Camera): number;
  /** What a shader reads as `CAMERA_VISIBLE_LAYERS` in a render through `camera`. */
  cameraVisibleLayers?(camera: THREE.Camera): number;
  /** Transforms and custom data a MultiMesh reads from its row texture. */
  instanceRows?(object: THREE.Object3D): THREE.DataTexture | null;
  /** Undefined for targets whose writes the host cannot observe. */
  targetDraws?(texture: THREE.Texture): number | undefined;
  /** Runs `draw(arg)`, timed as `step` of the frame unless `step` is null. */
  runStep<A>(
    renderer: THREE.WebGLRenderer,
    step: ShadowPassStep | null,
    draw: (arg: A) => void,
    arg: A
  ): void;
  /** Runs `draw`, which draws the casters of three's own pass. */
  countDraws(renderer: THREE.WebGLRenderer, draw: () => void): void;
  /** The depth a caster with no depth variant draws with in a pass of `kind`. */
  depthMaterial(kind: AtlasDepthKind): THREE.Material;
  /** The same projection and depth packing with a model-view matrix for each instance. */
  repeatedDepth?(depth: THREE.Material): THREE.Material;
}

/** Godot draws no caster without a depth variant, and three's depth would write an inverted atlas depth. */
const NO_DEPTH = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** The hooks of an app with no profile and no programs but the package's own. */
const PLAIN_HOOKS: ShadowPassHooks = {
  runStep: (_renderer, _step, draw, arg) => draw(arg),
  countDraws: (_renderer, draw) => draw(),
  depthMaterial: () => NO_DEPTH,
};

/** Written only by `setShadowPassHooks`. */
let hooks: ShadowPassHooks = PLAIN_HOOKS;

/** Sets the hooks every wrapped shadow pass calls from its next pass on. */
export function setShadowPassHooks(next: ShadowPassHooks): void {
  hooks = next;
}

/**
 * The hooks every wrapped shadow pass calls.
 * @perFrame
 */
export function shadowPassHooks(): ShadowPassHooks {
  return hooks;
}

/**
 * renderer_scene_cull.cpp:2415, :2498, :2566, :3143
 * @canonical The layers of the casters a light draws for a camera
 * @perFrame
 */
export function drawnCasterMask(
  camera: THREE.Camera,
  casterMask: number = LIGHT_3D_DEFAULTS.shadowCasterMask
): number {
  return casterMask & (hooks.cameraMask?.(camera) ?? LIGHT_3D_DEFAULTS.shadowCasterMask);
}

/**
 * @canonical The `CAMERA_VISIBLE_LAYERS` of a camera, those of a new Camera3D in a host that has none
 * @perFrame
 */
export function cameraVisibleLayersOf(camera: THREE.Camera): number {
  return hooks.cameraVisibleLayers?.(camera) ?? GODOT_EDITOR_LAYERS_MASK;
}
