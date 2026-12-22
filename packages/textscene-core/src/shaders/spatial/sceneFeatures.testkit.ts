import * as THREE from 'three';
import type { SkyVolumetricFog } from '../sky/skyBindings.js';
import type { ScreenSpaceEffects } from './screenSpaceEffects.js';

export const VOLUMETRIC_FOG: SkyVolumetricFog = {
  volume: new THREE.Data3DTexture(),
  inverseLength: 1,
  inverseDetailSpread: 1,
  skyAffect: 1,
  isLegacyBlending: false,
};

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
