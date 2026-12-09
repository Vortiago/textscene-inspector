import type { ScreenSpaceEffects } from '../../shaders/spatial/screenSpaceEffects.js';
import { occlusionFold, occlusionSlot, SSAO_FOLD } from '../screenSpaceAmbientOcclusion/ssaoUniforms.js';
import { indirectLightSlot } from '../screenSpaceIndirectLighting/ssilUniforms.js';
import {
  mipLevelSlot,
  reflectionSlot,
  SHOWS_RESOLVED_REFLECTION,
} from '../screenSpaceReflection/ssrUniforms.js';
import { SCREEN_SPACE_STATE, screenSpaceState } from './screenSpaceState.js';

/**
 * What the render that draws now shows of its screen-space effects, read as the classic programs read it.
 * @perFrame
 */
export function shownScreenSpaceEffects(): ScreenSpaceEffects {
  const showsOcclusion = screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion] === 1;
  const showsReflection = screenSpaceState[SCREEN_SPACE_STATE.showsReflection]!;
  return {
    showsOcclusion,
    occlusion: showsOcclusion && occlusionFold[SSAO_FOLD.hasOcclusion] === 1 ? occlusionSlot : null,
    lightAffect: occlusionFold[SSAO_FOLD.lightAffect]!,
    aoChannelAffect: occlusionFold[SSAO_FOLD.aoChannelAffect]!,
    indirectLight: screenSpaceState[SCREEN_SPACE_STATE.showsIndirectLight] === 1 ? indirectLightSlot : null,
    reflection: showsReflection > 0 ? reflectionSlot : null,
    reflectionMipLevel: showsReflection > 0 ? mipLevelSlot : null,
    resolvesReflection: showsReflection === SHOWS_RESOLVED_REFLECTION,
  };
}
