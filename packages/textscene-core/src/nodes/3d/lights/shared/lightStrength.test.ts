import { describe, expect, it } from 'vitest';
import {
  directionalLightSpecularAmount,
  lightShadowOpacity,
  lightIntensity,
  positionalLightSpecularAmount,
  signedLightEnergy,
} from './lightStrength';

describe('signedLightEnergy', () => {
  it('keeps the energy of a light that is not negative', () => {
    expect(signedLightEnergy({ light_energy: 2 })).toBe(2);
  });

  it('negates the energy of a negative light', () => {
    expect(signedLightEnergy({ light_energy: 2, light_negative: true })).toBe(-2);
  });

  it('keeps a zero energy at zero whatever the sign (edge case)', () => {
    expect(Math.abs(signedLightEnergy({ light_energy: 0, light_negative: true }))).toBe(0);
  });
});

describe('lightShadowOpacity', () => {
  it('takes the authored shadow opacity', () => {
    expect(lightShadowOpacity({ shadow_opacity: 0.25 })).toBe(0.25);
  });

  it("takes Light3D's default of 1 when the scene stores none", () => {
    expect(lightShadowOpacity({})).toBe(1);
  });

  it('keeps an opacity of 0, which is not absent (edge case)', () => {
    expect(lightShadowOpacity({ shadow_opacity: 0 })).toBe(0);
  });
});

describe('positionalLightSpecularAmount', () => {
  it('doubles the authored light_specular', () => {
    expect(positionalLightSpecularAmount({ light_specular: 0.25 })).toBe(0.5);
  });

  it("reads Light3D's default of 0.5 as an amount of 1", () => {
    expect(positionalLightSpecularAmount({})).toBe(1);
  });

  it('keeps a zero specular at zero (edge case)', () => {
    expect(positionalLightSpecularAmount({ light_specular: 0 })).toBe(0);
  });
});

describe('directionalLightSpecularAmount', () => {
  it('takes the authored light_specular as it is', () => {
    expect(directionalLightSpecularAmount({ light_specular: 0.25 })).toBe(0.25);
  });

  it("reads DirectionalLight3D's own default of 1", () => {
    expect(directionalLightSpecularAmount({})).toBe(1);
  });

  it('keeps a specular past the hint range (edge case)', () => {
    expect(directionalLightSpecularAmount({ light_specular: 20 })).toBe(20);
  });
});

it.each([
  ['DirectionalLight3D', 100000, 50000],
  ['OmniLight3D', 1000 / (4 * Math.PI), 50000 / (4 * Math.PI)],
  ['AreaLight3D', 1000 / (2 * Math.PI), 50000 / (2 * Math.PI)],
  ['SpotLight3D', 1000 / Math.PI, 50000 / Math.PI],
] as const)('scales %s before exposure', (type, defaults, authored) => {
  const light = { light_energy: 2, light_intensity: 50000 };
  expect(lightIntensity(light, type, false)).toBe(2 * Math.PI);
  expect(lightIntensity({ light_energy: 1 }, type, true)).toBe(defaults);
  expect(lightIntensity({ ...light, light_negative: true }, type, true)).toBe(-2 * authored);
  expect(lightIntensity({ ...light, light_energy: 0 }, type, true)).toBe(0);
  expect(lightIntensity({ ...light, light_intensity: 0 }, type, true)).toBe(0);
});
