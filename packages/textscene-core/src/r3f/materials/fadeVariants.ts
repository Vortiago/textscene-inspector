/**
 * A surface's material state in the two passes its geometry instance's fade can draw it in:
 * unfaded, and the alpha pass a fade below the threshold forces (`godot/rendering/fadeAlpha.ts`). The
 * scene cull picks one of the two materials per render (`swappedMaterials.ts`).
 */

import type * as THREE from 'three';

/** One value for each pass a geometry instance's fade can draw a surface in. */
export interface FadeVariants<T> {
  unfaded: T;
  alphaPass: T;
}

/** A pass a geometry instance's fade can draw a surface in. */
export type FadePass = keyof FadeVariants<unknown>;

/** The material state a geometry instance's fade changes. */
interface SurfaceAlpha {
  /** The alpha the surface's shader multiplies in: 1 where it reads none. */
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
}

/** A surface's alpha state, with its depth write once its geometry instance moves it to the alpha pass. */
export interface AlphaPassSurface extends SurfaceAlpha {
  /** Its depth write in the alpha pass, which also skips the depth prepass. */
  alphaPassDepthWrite: boolean;
  /** Its blend mode, which the fade leaves as it is. Omitted is MIX. */
  blending?: THREE.Blending;
}
