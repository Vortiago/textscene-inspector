/** The framebuffer height as the soft shadow filter reads it, through the uniform the install gives. */

import * as THREE from 'three';
import { FRAMEBUFFER_ROWS_UNIFORM, installFramebufferRowsUniform } from './framebufferRows';

/** The one buffer every lit material reads the height from. It installs the uniform first. */
export function installedFramebufferRows(): Float32Array {
  installFramebufferRowsUniform();
  const lights = THREE.UniformsLib.lights as Record<string, THREE.IUniform>;
  return lights[FRAMEBUFFER_ROWS_UNIFORM]!.value as Float32Array;
}
