import * as THREE from 'three';
import type { SkyVolumetricFog } from '../sky/skyBindings.js';
import type { SpatialScene } from './spatialBindings.js';
import type { DirectionalLight } from './directionalLights.js';
import type { ScreenSpaceEffects } from './screenSpaceEffects.js';

/** A volumetric fog a render shows, with an empty volume. */
export const VOLUMETRIC_FOG: SkyVolumetricFog = {
  volume: new THREE.Data3DTexture(),
  inverseLength: 1,
  inverseDetailSpread: 1,
  skyAffect: 1,
  isLegacyBlending: false,
};

/** A render's SSAO, SSIL and SSR, each with an empty texture. */
export const EVERY_SCREEN_SPACE_EFFECT: ScreenSpaceEffects = {
  showsOcclusion: true,
  occlusion: new THREE.Texture(),
  lightAffect: 0,
  aoChannelAffect: 0,
  indirectLight: new THREE.Texture(),
  reflection: new THREE.Texture(),
  reflectionMipLevel: new THREE.Texture(),
  resolvesReflection: true,
};

/** A sun shining down and towards -Z: its +Z axis points up and back. */
export const SUN: DirectionalLight = {
  direction: new THREE.Vector3(0, 1, 1).normalize(),
  energy: -2,
  color: new THREE.Color(0.5, 0.25, 1),
  specular: 0.7,
  size: 0.01,
  cullMask: 0xfffffffe,
  bakeMode: 1,
  volumetricFogEnergy: 3,
};

export function frameOf(overrides: Partial<SpatialScene> = {}): SpatialScene {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.updateMatrixWorld();
  return {
    camera,
    width: 640,
    height: 640,
    time: 0,
    ambientLight: new THREE.Color(),
    hasEnvironment: false,
    emissiveExposure: 1,
    directionalLights: [],
    ...overrides,
  };
}
