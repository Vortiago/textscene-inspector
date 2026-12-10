import * as THREE from 'three';
import type { AtlasDepthKind } from './positional/atlasDepthKinds.js';

/** The frame steps a profile times the pass's parts as. */
export type ShadowPassStep = 'Shadows' | 'Fog';

export interface ShadowPassHooks {
  /** Runs `draw(arg)`, timed as `step` of the frame unless `step` is null. */
  runStep<A>(
    renderer: THREE.WebGLRenderer,
    step: ShadowPassStep | null,
    draw: (arg: A) => void,
    arg: A
  ): void;
  /** Runs `draw`, which draws the casters of three's own pass. */
  countDraws(renderer: THREE.WebGLRenderer, draw: () => void): void;
  /** Writes what lit programs outside the shader package read of a pass over `lights` for `camera`. */
  afterPass(renderer: THREE.WebGLRenderer, lights: readonly THREE.Light[], camera: THREE.Camera): void;
  /** The depth a caster with no depth variant draws with in a pass of `kind`. */
  depthMaterial(kind: AtlasDepthKind): THREE.Material;
}

/** Godot draws no caster without a depth variant, and three's depth would write an inverted atlas depth. */
const NO_DEPTH = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** The hooks of an app with no profile and no programs but the package's own. */
const PLAIN_HOOKS: ShadowPassHooks = {
  runStep: (_renderer, _step, draw, arg) => draw(arg),
  countDraws: (_renderer, draw) => draw(),
  afterPass: () => {},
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
