import * as THREE from 'three';
import { flatAmbientEnergy, isFlatAmbientLight } from '../ambientLight.js';
import { TrackedObjects } from '../trackedObjects.js';
import { visibleInTree } from '../visibleInTree.js';
import { perObject } from '@textscene/utils/perObject';
import { hasEnvironmentOn } from '../environment/sceneEnvironment.js';

const trackedAmbientLightsOf = perObject(
  (scene: THREE.Scene) => new TrackedObjects(scene, isFlatAmbientLight)
);

/** Scratch for one light's colour, overwritten by the next. */
const scaledColor = new THREE.Color();

/**
 * render_scene_data_rd.cpp:163-233
 * @param target The clear colour of this pass. An Environment replaces it with the flat lights.
 * @perFrame
 */
export function sceneAmbientLight(scene: THREE.Scene, target: THREE.Color): THREE.Color {
  return hasEnvironmentOn(scene) ? sumOfFlatAmbientLights(scene, target) : target;
}

/** @perFrame */
function sumOfFlatAmbientLights(scene: THREE.Scene, target: THREE.Color): THREE.Color {
  target.setRGB(0, 0, 0);
  const lights = trackedAmbientLightsOf(scene).current();
  for (let index = 0; index < lights.length; index++) {
    const light = lights[index]!;
    if (!visibleInTree(light)) continue;
    target.add(scaledColor.copy(light.color).multiplyScalar(flatAmbientEnergy(light)));
  }
  return target;
}
