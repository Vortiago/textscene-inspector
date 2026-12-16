import type * as THREE from 'three';

/** Why `renderer`'s GPU cannot run a dispatch: each stored image draws into a float target. */
export function deviceReason(renderer: THREE.WebGLRenderer): string | undefined {
  if (renderer.extensions.has('EXT_color_buffer_float')) return undefined;
  return 'this GPU draws no float colour (EXT_color_buffer_float)';
}
