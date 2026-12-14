import { describe, expect, it } from 'vitest';
import { sRGBChannelToLinear as linear } from '../../../utils/colorSpace';
import { decodeStandardMaterial3D } from './decode';
import { emissionScalars } from './emission';

describe('emissionScalars', () => {
  it('is fully off when emission is disabled', () => {
    const s = emissionScalars({ r: 1, g: 1, b: 1, a: 1 }, 4, false);
    expect(s.emissive).toEqual([0, 0, 0]);
    expect(s.emissiveIntensity).toBe(0);
  });

  it('converts sRGB→linear and leaves the energy as the intensity below 1', () => {
    const s = emissionScalars({ r: 0.5, g: 0.5, b: 0.5, a: 1 }, 3);
    // Peak floors at 1, so an in-range colour keeps energy as the intensity.
    expect(s.emissiveIntensity).toBeCloseTo(3, 6);
    expect(s.emissive[0]).toBeCloseTo(linear(0.5), 6);
  });

  it('matches Godot for a known HDR channel', () => {
    // The one assertion here that does not go through the same transfer function
    // the code uses, so an error in the curve itself cannot hide: Godot's
    // `Color::srgb_to_linear` takes the pow branch and extrapolates past 1.
    //   ((2 + 0.055) / 1.055) ^ 2.4 = 4.9538458
    const s = emissionScalars({ r: 2, g: 0, b: 0, a: 1 }, 1);
    expect(s.emissiveIntensity).toBeCloseTo(4.9538458, 6);
  });

  it('converts BEFORE taking the peak, so an HDR colour keeps its hue', () => {
    const s = emissionScalars({ r: 2, g: 0.5, b: 0, a: 1 }, 1);
    const peak = linear(2);
    expect(s.emissiveIntensity).toBeCloseTo(peak, 6);
    expect(s.emissive[0]).toBeCloseTo(1, 6);
    expect(s.emissive[1]).toBeCloseTo(linear(0.5) / peak, 6);
    // Converting after normalising would give linear(0.5 / 2) / 1 instead: a
    // different, more saturated colour.
    expect(s.emissive[1]).not.toBeCloseTo(linear(0.5 / 2), 4);
  });

  it('reconstructs the linear colour when intensity and colour are multiplied back', () => {
    const s = emissionScalars({ r: 2, g: 0.5, b: 0, a: 1 }, 2);
    // What the shader ultimately computes is emissive * intensity, and that must
    // equal Godot's linear(emission) * energy channel for channel.
    expect(s.emissive[0] * s.emissiveIntensity).toBeCloseTo(linear(2) * 2, 5);
    expect(s.emissive[1] * s.emissiveIntensity).toBeCloseTo(linear(0.5) * 2, 5);
  });

  it("treats an absent colour as black, matching Godot's default", () => {
    const s = emissionScalars(undefined, 2);
    expect(s.emissive).toEqual([0, 0, 0]);
    expect(s.emissiveIntensity).toBeCloseTo(2, 6);
  });

  it('never yields a negative intensity', () => {
    expect(emissionScalars({ r: 1, g: 1, b: 1, a: 1 }, -5).emissiveIntensity).toBe(0);
  });

  it('keeps the energy for an ADD texture, floored at zero', () => {
    expect(emissionScalars({ r: 2, g: 0, b: 0, a: 1 }, 3).emissionEnergy).toBe(3);
    expect(emissionScalars(undefined, -5).emissionEnergy).toBe(0);
    expect(emissionScalars(undefined, 3, false).emissionEnergy).toBe(0);
  });
});

it('uses nits only in a physical project', () => {
  const properties = { emission_enabled: 'true', emission_energy_multiplier: '2', emission_intensity: '320' };
  expect(decodeStandardMaterial3D(properties, true).emission.emissiveIntensity).toBe(640);
  expect(decodeStandardMaterial3D(properties, false).emission.emissiveIntensity).toBe(2);
  expect(decodeStandardMaterial3D({ emission_enabled: 'true' }, true).emission.emissiveIntensity).toBe(1000);
  expect(
    decodeStandardMaterial3D({ ...properties, emission_intensity: '0' }, true).emission.emissiveIntensity
  ).toBe(0);
});
