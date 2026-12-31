import type * as THREE from 'three';
import { COLOUR_DEPTH_SCOPE } from './colourDepth.js';
import { DEPTH_ONLY_SCOPE } from './depthPrepass.js';
import { PREPASS_SCOPE } from './prepassView.js';
import { installScissorTracking } from './drawOffscreen.js';
import { installDrawnRange } from './drawnRange.js';
import { scopeToDraw } from './drawScope.js';
import { OUTSIDE_LIST_SCOPE } from './opaqueSurfaces.js';
import { CASTER_SCOPE } from './shadowCasters.js';

/**
 * Keeps a draw's range, depth state, caster camera and place from a render inside it.
 *
 * @canonical Install what a draw keeps from a render inside it
 */
export function installDrawScopes(renderer: THREE.WebGLRenderer): void {
  if (renderer.state) installScissorTracking(renderer);
  installDrawnRange(renderer);
  scopeToDraw(renderer, PREPASS_SCOPE);
  scopeToDraw(renderer, DEPTH_ONLY_SCOPE);
  scopeToDraw(renderer, COLOUR_DEPTH_SCOPE);
  scopeToDraw(renderer, CASTER_SCOPE);
  scopeToDraw(renderer, OUTSIDE_LIST_SCOPE);
}
