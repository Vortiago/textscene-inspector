import * as THREE from 'three';
import type { AtlasDepthKind } from './positional/atlasDepthKinds.js';

/** The frame steps a profile times the pass's parts as. */
export type ShadowPassStep = 'Shadows' | 'Fog';

export interface ShadowPassHooks {
  /** All viewport renders of one canvas tick have the same frame. */
  frame?(renderer: THREE.WebGLRenderer): number;
  /** Slot counts across all the views of a frame. A cube with six faces updates one slot pair. */
  countMaps?(renderer: THREE.WebGLRenderer, redraws: number, reused: number, tight: number): void;
  countAtlas?(renderer: THREE.WebGLRenderer, colour: boolean): void;
  layers?(object: THREE.Object3D): number;
  cullMask?(light: THREE.Light): number;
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
