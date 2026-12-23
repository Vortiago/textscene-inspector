import * as THREE from 'three';
import type { SkyVolumetricFog } from '../sky/skyBindings.js';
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
