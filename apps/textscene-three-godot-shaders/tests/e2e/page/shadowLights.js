import * as THREE from 'three';
import {
  declarePositionalShadow,
  declareSunShadow,
  directionalShadowOf,
  positionalShadowOf,
} from '@textscene/three-godot-shaders';
import { euler, lightAxis } from './godotView.js';

/** The three light of each light of `lights`, by its type, placed as Godot places it. */
const LIGHT_OF_TYPE = {
  DirectionalLight3D: () => new THREE.DirectionalLight(),
  OmniLight3D: () => new THREE.PointLight(),
  SpotLight3D: () => new THREE.SpotLight(),
};

/** A three light that casts the shadow of the Godot light `spec`, shining down its own -Z axis. */
function castingLight({ type, position = [0, 0, 0], rotation = [0, 0, 0], properties }, renderingMethod) {
  const light = LIGHT_OF_TYPE[type]();
  light.position.fromArray(position);
  light.rotation.copy(euler(rotation));
  if (light.target) light.target.position.copy(light.position).sub(lightAxis(rotation));
  if (type === 'DirectionalLight3D') declareSunShadow(light, properties, renderingMethod);
  else declarePositionalShadow(light, properties);
  return light;
}

/** The three light of each light of `lights` that casts a shadow, keyed by its index in `lights`. */
export function shadowLights(lights = [], renderingMethod) {
  const casting = new Map();
  lights.forEach((spec, index) => {
    if (spec.properties?.shadow_enabled) casting.set(index, castingLight(spec, renderingMethod));
  });
  return casting;
}

/** The shadow of the light at `index`, as its last shadow pass drew it, or nothing. */
export function shadowOf(casting, index) {
  const light = casting.get(index);
  if (!light) return undefined;
  return (light.isDirectionalLight ? directionalShadowOf(light) : positionalShadowOf(light)) ?? undefined;
}
