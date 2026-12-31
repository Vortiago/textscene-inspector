import type * as THREE from 'three';
import { drawnMaterialOf } from './debugSurfaces.js';
import { setNodeObject } from './nodeObject.js';

/** Written only by `installDebugReplacementDraw`. An entry goes with its renderer. */
const installedRenderers = new WeakSet<THREE.WebGLRenderer>();

/**
 * Draws each surface with the replacement of the debug mode under way.
 * @canonical Draw a renderer's surfaces with their debug replacements
 * @notPerFrame a renderer installs it once
 */
export function installDebugReplacementDraw(renderer: THREE.WebGLRenderer): void {
  if (installedRenderers.has(renderer)) return;
  installedRenderers.add(renderer);
  const draw = renderer.renderBufferDirect.bind(renderer);
  renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    const drawn = drawnMaterialOf(material);
    if (drawn !== material) runMaterialHooks(renderer, camera, scene, geometry, drawn, object, group);
    draw(camera, scene, geometry, drawn, object, group);
  };
}

/**
 * What three runs for the material of a draw (r187 `WebGLRenderer.js:2168-2182`), for its replacement.
 * @perFrame
 */
function runMaterialHooks(
  renderer: THREE.WebGLRenderer,
  camera: THREE.Camera,
  scene: THREE.Scene,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  object: THREE.Object3D,
  group: THREE.GeometryGroup
): void {
  setNodeObject(renderer, object, material);
  material.onBeforeRender(renderer, scene, camera, geometry, object, group as unknown as THREE.Group);
}
