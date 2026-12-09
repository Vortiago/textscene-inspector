import type * as THREE from 'three';

/**
 * @canonical Whether an object is a three.js light
 * @perFrame
 */
export function isLight(object: THREE.Object3D): object is THREE.Light {
  return (object as THREE.Light).isLight === true;
}

/**
 * @canonical Whether a three.js light is a point light
 * @perFrame
 */
export function isPointLight(light: THREE.Light): light is THREE.PointLight {
  return (light as THREE.PointLight).isPointLight === true;
}

/**
 * @canonical Whether a three.js light is a spot light
 * @perFrame
 */
export function isSpotLight(light: THREE.Light): light is THREE.SpotLight {
  return (light as THREE.SpotLight).isSpotLight === true;
}
