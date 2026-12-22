import { describe, expect, it } from 'vitest';
import type { TscnNode } from '../../../../parser/types';
import { lightIconModulate } from './iconModulate';

function light(lightColor: string): TscnNode {
  return { properties: { light_color: lightColor } } as unknown as TscnNode;
}

describe('lightIconModulate', () => {
  it('keeps a fully saturated colour', () => {
    expect(lightIconModulate(light('Color(1, 0, 0, 1)'))).toEqual({ r: 1, g: 0, b: 0, a: 1 });
  });

  it('brightens a dim colour to full value and keeps its saturation', () => {
    // Hue 0, saturation 0.5: value 1 gives (1, 0.5, 0.5).
    expect(lightIconModulate(light('Color(0.5, 0.25, 0.25, 1)'))).toEqual({ r: 1, g: 0.5, b: 0.5, a: 1 });
  });

  // Each tint is what Godot 4.6.3 gives for `Color.from_hsv(color.h, color.s, 1)`.
  it.each([
    ['Color(0.2, 0.4, 0.8, 1)', { r: 0.25, g: 0.5000001192092896, b: 1, a: 1 }],
    ['Color(0.9, 0.3, 0.7, 1)', { r: 1, g: 0.3333333730697632, b: 0.7777776718139648, a: 1 }],
    ['Color(1, 0.93, 0.8, 1)', { r: 1, g: 0.9300000071525574, b: 0.800000011920929, a: 1 }],
    ['Color(0.123, 0.456, 0.789, 1)', { r: 0.15589356422424316, g: 0.5779467821121216, b: 1, a: 1 }],
  ])('keeps the hue of %s', (lightColor, tint) => {
    expect(lightIconModulate(light(lightColor))).toEqual(tint);
  });

  it('gives white for a grey, which has no saturation', () => {
    expect(lightIconModulate(light('Color(0.5, 0.5, 0.5, 1)'))).toEqual({ r: 1, g: 1, b: 1, a: 1 });
  });

  it('gives white for black, where Godot reads hue 0 and saturation 0', () => {
    expect(lightIconModulate(light('Color(0, 0, 0, 1)'))).toEqual({ r: 1, g: 1, b: 1, a: 1 });
  });

  it('drops the light colour alpha, as set_hsv does with its default alpha', () => {
    expect(lightIconModulate(light('Color(1, 0, 0, 0.2)')).a).toBe(1);
  });
});

it('tints the icon only under physical light units', () => {
  const node = light('Color(1,1,1,1)');
  expect(lightIconModulate(node, true).g).toBeCloseTo(0.97399509, 6);
  expect(lightIconModulate(node, false).g).toBe(1);
});
