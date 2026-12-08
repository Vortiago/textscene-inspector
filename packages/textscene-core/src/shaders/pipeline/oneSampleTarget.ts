import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

type GlContext = WebGLRenderingContext | WebGL2RenderingContext;

/** Each context's `antialias` attribute, fixed for the context's life. */
const isAntialiased = perObject((context: GlContext) => context.getContextAttributes()?.antialias === true);

/** Whether the renderer draws into a target with more than one sample per pixel. */
function drawsMultisampled(renderer: THREE.WebGLRenderer): boolean {
  const target = renderer.getRenderTarget();
  if (target) return target.samples > 0;
  return isAntialiased(renderer.getContext());
}

/**
 * Whether WebGL skips the alpha to coverage `material` turns on, as the target has one sample.
 * @perFrame
 */
export const coversOneSample = (material: THREE.Material, renderer: THREE.WebGLRenderer): boolean =>
  material.alphaToCoverage && !drawsMultisampled(renderer);
