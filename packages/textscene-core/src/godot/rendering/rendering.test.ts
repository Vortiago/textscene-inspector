import { describe, expect, it } from 'vitest';
import { canvasLightsPerRender, SHADOW_CASTING_SETTING_NAMES } from './rendering';

describe('SHADOW_CASTING_SETTING_NAMES', () => {
  it('names each ShadowCastingSetting by its integer, and nothing else', () => {
    expect(SHADOW_CASTING_SETTING_NAMES).toEqual({ 0: 'OFF', 1: 'ON', 2: 'DOUBLE_SIDED', 3: 'SHADOWS_ONLY' });
  });
});

describe('canvasLightsPerRender', () => {
  it('takes 256 lights when a uniform block holds 64 KiB or more', () => {
    expect([canvasLightsPerRender(65_536), canvasLightsPerRender(131_072)]).toEqual([256, 256]);
  });

  it('takes 64 lights when a uniform block holds less than 64 KiB', () => {
    expect([canvasLightsPerRender(16_384), canvasLightsPerRender(65_535)]).toEqual([64, 64]);
  });
});
