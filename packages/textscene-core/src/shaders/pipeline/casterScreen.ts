import type * as THREE from 'three';

const SIDE = Symbol('casterScreenSide');
type CasterTarget = THREE.WebGLRenderTarget & { [SIDE]?: number };

/**
 * A pooled texture can hold a smaller square framebuffer for the current view.
 * @perFrame
 */
export function setCasterScreenSide(target: CasterTarget, side: number): void {
  target[SIDE] = side;
}

/**
 * Writes the framebuffer size a caster shader sees (render_forward_clustered.cpp:2782-2787).
 * @perFrame
 */
export function readCasterScreen(target: CasterTarget, out: THREE.Vector2): void {
  const side = target[SIDE];
  out.set(side ?? target.width, side ?? target.height);
}
