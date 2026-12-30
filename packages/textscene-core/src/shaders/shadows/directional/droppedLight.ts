import type * as THREE from 'three';
import { hideLight, ownLayerMask, showLight } from './hiddenLight.js';
import { splitSunOf } from './splitSun.js';

/**
 * The dropped lights. Written only by `dropLight`. An entry clears when `restoreDroppedLight` shows
 * the light again or the light leaves its parent.
 */
const droppedLights = new WeakSet<THREE.DirectionalLight>();

/** @perFrame */
export function isDropped(light: THREE.DirectionalLight): boolean {
  return droppedLights.has(light);
}

/**
 * Takes the light out of the render. A second call changes nothing.
 * @perFrame
 */
export function dropLight(light: THREE.DirectionalLight): void {
  if (isDropped(light)) return;
  // Another camera can draw the light in the same frame, so it keeps its split sun.
  splitSunOf(light)?.layers.disableAll();
  hideLight(light);
  droppedLights.add(light);
  light.addEventListener('removed', restoreRemovedLight);
}

/**
 * Puts a dropped light back in the render with its own layers. Any other light stays as it is.
 * @perFrame
 */
export function restoreDroppedLight(light: THREE.DirectionalLight): void {
  if (!isDropped(light)) return;
  light.removeEventListener('removed', restoreRemovedLight);
  droppedLights.delete(light);
  const sun = splitSunOf(light);
  if (sun) sun.layers.mask = ownLayerMask(light);
  else showLight(light);
}

/** A light that leaves the scene leaves the fitter's reach, so it takes its own layers back. */
function restoreRemovedLight(event: { target: THREE.Object3D }): void {
  restoreDroppedLight(event.target as THREE.DirectionalLight);
}
