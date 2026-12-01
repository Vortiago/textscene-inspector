import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { FastFilterQuality } from '../../godot/rendering/environment/skyReflection';
import type { Sky } from '../../resources/sky/types';
import { compatibilitySkyUpdatePlan, holdSkyBake } from './skyBake';

type BakeInput = Parameters<typeof holdSkyBake>[1];

const gl = {} as THREE.WebGLRenderer;

/** A bake input of `sky` at `fastFilterQuality`, with nothing else set. */
function inputOf(sky: Sky, fastFilterQuality?: FastFilterQuality): BakeInput {
  return {
    sky,
    fastFilterQuality,
    asBackground: true,
    lights: { lights: [], key: '' },
    buildEnvironment: () => null,
    energyMultiplier: 1,
    rotation: new THREE.Euler(),
  };
}

/** Whether `first` and `second` hold one bake of `sky`. */
function isSharedBake(sky: Sky, first?: FastFilterQuality, second?: FastFilterQuality): boolean {
  const held = holdSkyBake(gl, inputOf(sky, first), 0);
  const other = holdSkyBake(gl, inputOf(sky, second), 0);
  return held.bake === other.bake;
}

describe('holdSkyBake', () => {
  it('shares one bake of an importance-sampled sky across fast filter qualities', () => {
    const sky = { radianceFilter: 'importance-sample' } as Sky;

    expect(isSharedBake(sky, 'low', 'high')).toBe(true);
  });

  it('gives a fast-filtered sky a bake for each fast filter quality', () => {
    const sky = { radianceFilter: 'fast' } as Sky;

    expect(isSharedBake(sky, 'low', 'high')).toBe(false);
  });

  it('reads no fast filter quality as the low one', () => {
    const sky = { radianceFilter: 'fast' } as Sky;

    expect(isSharedBake(sky, undefined, 'low')).toBe(true);
  });
});

describe('holdSkyBake of a gl_compatibility sky', () => {
  const sky = { radianceFilter: 'importance-sample' } as Sky;
  const toneMapped = (exposure: number): BakeInput => ({
    ...inputOf(sky),
    toneMapping: { mode: 2, exposure, white: 1, agxContrast: 1.25 },
  });

  it('bakes again at another tone mapping, which its radiance cube holds', () => {
    expect(holdSkyBake(gl, toneMapped(1), 0).bake).not.toBe(holdSkyBake(gl, toneMapped(2), 0).bake);
  });
});

describe('compatibilitySkyUpdatePlan', () => {
  it("filters a real-time sky's seven octmap layers, as many as its radiance cube has mips", () => {
    const sky = { radianceFilter: 'fast', radianceSize: 256, processMode: 'incremental' } as Sky;

    expect(compatibilitySkyUpdatePlan(sky, false)).toEqual({ mode: 'incremental', layers: 7 });
  });

  it('filters each octmap layer of a sky with more layers than the radiance cube has mips', () => {
    const sky = { radianceFilter: 'importance-sample', radianceSize: 256, processMode: 'incremental' } as Sky;

    expect(compatibilitySkyUpdatePlan(sky, false)).toEqual({ mode: 'incremental', layers: 8 });
  });
});
