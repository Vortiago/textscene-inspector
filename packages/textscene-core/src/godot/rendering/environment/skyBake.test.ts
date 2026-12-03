import { describe, expect, it } from 'vitest';
import { layerEnergiesOf, REAL_TIME_BAKE, roughnessLayersOf, skyBakeOf } from './skyBake';

describe('skyBakeOf', () => {
  it('importance samples a quality sky at its radiance size', () => {
    expect(skyBakeOf('quality', 128)).toEqual({ radianceFilter: 'importance-sample', radianceSize: 128 });
  });

  // `sky.cpp:1263-1267`: an incremental sky's first bake is whole, as quality.
  it('bakes an incremental sky as a quality one', () => {
    expect(skyBakeOf('incremental', 64)).toEqual(skyBakeOf('quality', 64));
  });

  it('bakes a real-time sky at 256 whatever its radiance size (edge case)', () => {
    expect(skyBakeOf('real-time', 1024)).toBe(REAL_TIME_BAKE);
  });
});

describe('roughnessLayersOf', () => {
  it("holds Godot's eight layers for an importance-sampled bake", () => {
    expect(roughnessLayersOf('importance-sample')).toBe(8);
  });

  it("holds seven for the fast filter's bake (edge case)", () => {
    expect(roughnessLayersOf('fast')).toBe(7);
  });
});

describe('layerEnergiesOf', () => {
  it('hands every layer the energy of the bake', () => {
    expect(layerEnergiesOf('fast', 2)).toEqual(Array(7).fill(2));
  });

  it('hands every layer 0 for a bake at no energy (edge case)', () => {
    expect(layerEnergiesOf('importance-sample', 0)).toEqual(Array(8).fill(0));
  });
});
