import { beforeEach, describe, expect, it } from 'vitest';
import { occlusionFold, occlusionSlot, SSAO_FOLD } from '../screenSpaceAmbientOcclusion/ssaoUniforms';
import {
  mipLevelSlot,
  reflectionSlot,
  SHOWS_RESOLVED_REFLECTION,
} from '../screenSpaceReflection/ssrUniforms';
import { SCREEN_SPACE_STATE, screenSpaceState } from './screenSpaceState';
import { shownScreenSpaceEffects } from './shownEffects';

beforeEach(() => {
  screenSpaceState.fill(0);
  occlusionFold.fill(0);
});

/** Shows the occlusion, with a texture drawn or not, at the given affects. */
function showOcclusion(hasOcclusion: boolean, lightAffect = 0.25, aoChannelAffect = 0.5): void {
  screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion] = 1;
  occlusionFold[SSAO_FOLD.lightAffect] = lightAffect;
  occlusionFold[SSAO_FOLD.aoChannelAffect] = aoChannelAffect;
  occlusionFold[SSAO_FOLD.hasOcclusion] = hasOcclusion ? 1 : 0;
}

describe('shownScreenSpaceEffects', () => {
  it('shows the occlusion slot while SSAO draws an occlusion', () => {
    showOcclusion(true);

    expect(shownScreenSpaceEffects()).toMatchObject({ showsOcclusion: true, occlusion: occlusionSlot });
  });

  it('folds the affects of SSAO into its effects', () => {
    showOcclusion(true, 0.25, 0.5);

    expect(shownScreenSpaceEffects()).toMatchObject({ lightAffect: 0.25, aoChannelAffect: 0.5 });
  });

  it('shows no occlusion slot while SSAO draws none (edge case)', () => {
    showOcclusion(false);

    expect(shownScreenSpaceEffects()).toMatchObject({ showsOcclusion: true, occlusion: null });
  });

  it('shows the reflection slot while SSR draws', () => {
    screenSpaceState[SCREEN_SPACE_STATE.showsReflection] = 1;

    expect(shownScreenSpaceEffects().reflection).toBe(reflectionSlot);
  });

  it('shows the mip level slot with a full-size reflection the colour pass resolves', () => {
    screenSpaceState[SCREEN_SPACE_STATE.showsReflection] = SHOWS_RESOLVED_REFLECTION;

    expect(shownScreenSpaceEffects()).toMatchObject({
      reflection: reflectionSlot,
      reflectionMipLevel: mipLevelSlot,
      resolvesReflection: true,
    });
  });

  it('resolves no half-size reflection, which the resolve pass drew at full size', () => {
    screenSpaceState[SCREEN_SPACE_STATE.showsReflection] = 1;

    expect(shownScreenSpaceEffects().resolvesReflection).toBe(false);
  });

  it('shows neither slot while both effects are off', () => {
    expect(shownScreenSpaceEffects()).toMatchObject({
      showsOcclusion: false,
      occlusion: null,
      reflection: null,
    });
  });

  it('shows no occlusion slot once SSAO hides, whatever its fold last held (edge case)', () => {
    showOcclusion(true);
    screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion] = 0;

    expect(shownScreenSpaceEffects().occlusion).toBeNull();
  });
});
