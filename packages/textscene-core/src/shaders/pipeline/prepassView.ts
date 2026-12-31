import * as THREE from 'three';
import type { DrawScope } from './drawScope.js';
import type { PrepassDrawOf } from './depthPrepass.js';
import type { PrepassBuffers } from './prepassBuffers.js';
import { StatePerRender } from './statePerRender.js';

export type PrepassTimer = (renderer: THREE.WebGLRenderer, draw: () => void) => void;

interface NormalReader {
  readonly unset: PrepassDrawOf | undefined;
  readonly timeNormals: PrepassTimer;
}

class PrepassView {
  readonly sampleOffset = new THREE.Vector2();
  hasEffects = false;
  reader: NormalReader | null = null;
  hasDepthPass = false;
  // Godot allocates normals before the project's depth switch decides whether to draw into them.
  hasNormalStorage = false;
  buffers: PrepassBuffers | null = null;

  get needsNormals(): boolean {
    return this.hasEffects || this.reader !== null;
  }

  reset(): void {
    this.sampleOffset.set(0, 0);
    this.hasEffects = false;
    this.reader = null;
    this.hasDepthPass = false;
    this.hasNormalStorage = false;
    this.buffers = null;
  }
}

const views = new StatePerRender(() => new PrepassView());

/**
 * @canonical The readers and result of the current render's prepass
 * @perFrame
 */
export function prepassView(): PrepassView {
  return views.now();
}

export const PREPASS_SCOPE: DrawScope = {
  leaveDraw: () => views.enter(),
  returnToDraw: () => views.leave()?.reset(),
};
