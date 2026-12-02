import { describe, expect, it } from 'vitest';
import { canvasLightsPerRender, SHADOW_CASTING_SETTING_NAMES } from './rendering';

describe('SHADOW_CASTING_SETTING_NAMES', () => {
  it('names each ShadowCastingSetting by its integer, and nothing else', () => {
    expect(SHADOW_CASTING_SETTING_NAMES).toEqual({ 0: 'OFF', 1: 'ON', 2: 'DOUBLE_SIDED', 3: 'SHADOWS_ONLY' });
  });
});

describe('canvasLightsPerRender', () => {
  it("takes Godot's 256 lights when the uniform block holds them, 32 KiB or more", () => {
    expect([canvasLightsPerRender(32_768), canvasLightsPerRender(65_536)]).toEqual([256, 256]);
  });

  it("takes the lights of 128 bytes each that a smaller block holds, 128 in WebGL 2's smallest 16 KiB", () => {
    expect(canvasLightsPerRender(16_384)).toBe(128);
  });
});
