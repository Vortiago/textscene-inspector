import type * as THREE from 'three';
import { followInstanceUniforms } from '../shaders/uniforms/instanceSlots.js';
import { followVisualLayers } from './visualLayers.js';
import { followInstanceFade } from './materials/instanceFade.js';

/** What every draw of a surface takes from its holder, with its layers, instance uniforms and fade. */
export const SURFACE_DRAW_STATE = [
  'frustumCulled',
  'intersectsFrustum',
  'castShadow',
  'onBeforeRender',
  'onAfterRender',
  'onBeforeShadow',
  'onAfterShadow',
] as const;

type DrawStateKey = (typeof SURFACE_DRAW_STATE)[number] | 'receiveShadow' | 'renderOrder' | 'layers';

/**
 * `draw` draws as `holder` does at each draw, so a live edit of the holder reaches it.
 *
 * @canonical The draw state a draw follows from its holder
 */
export function followSurfaceDrawState(
  draw: THREE.Object3D,
  holder: THREE.Object3D,
  keys: readonly DrawStateKey[]
): void {
  // A walk that writes `draw` writes its holder too, which `draw` reads, so the write is dropped.
  for (const key of keys) Object.defineProperty(draw, key, { get: () => holder[key], set: () => {} });
  followVisualLayers(draw, holder);
  followInstanceUniforms(draw, holder);
  followInstanceFade(draw, holder);
}
