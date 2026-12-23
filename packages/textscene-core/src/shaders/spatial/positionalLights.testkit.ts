import * as THREE from 'three';
import type { PositionalLight } from './positionalLights.js';

/** An omni light at (x, y, z) that shines down -Z where `overrides` makes it a spot light. */
export function lightAt(
  x: number,
  y: number,
  z: number,
  overrides: Partial<PositionalLight> = {}
): PositionalLight {
  return {
    isSpot: false,
    transform: new THREE.Matrix4().makeTranslation(x, y, z),
    energy: 1,
    color: new THREE.Color(1, 1, 1),
    range: 5,
    attenuation: 1,
    spotAngle: 45,
    spotAttenuation: 1,
    size: 0,
    specular: 0.5,
    cullMask: 0xfffff,
    bakeMode: 2,
    volumetricFogEnergy: 1,
    ...overrides,
  };
}
