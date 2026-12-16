import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { nodeTestRenderer } from '../../testing/nodeTestRenderer';
import type { SkyBake } from '../../godot/rendering/environment/skyBake';
import { OctmapRadiance, type OctmapSky } from '../../shaders/sky/radiance/octmapRadiance';
import { octmapSkyEnvironment } from './octmapSkyEnvironment';
import type { SkyLight } from './build';

const BAKE: SkyBake = { radianceFilter: 'importance-sample', radianceSize: 32 };

const NO_PARTS = {
  background: null,
  disposeBackground: () => {},
  setBackgroundLights: () => {},
  setRadianceLights: () => {},
};

const SUN: SkyLight = {
  direction: new THREE.Vector3(0, 1, 0),
  color: new THREE.Color(1, 1, 1),
  energy: 1,
  size: 0,
};

/** An octmap sky that draws nothing and records whether it was freed. */
function recordedSky() {
  const sky = { draw: vi.fn<OctmapSky['draw']>(), dispose: vi.fn() };
  return { sky };
}

describe('octmapSkyEnvironment', () => {
  it('keeps a bake in place for a sky a render can dirty', async () => {
    const { renderer } = await nodeTestRenderer();
    const radiance = new OctmapRadiance(renderer, BAKE, recordedSky().sky, 1);

    const environment = octmapSkyEnvironment(radiance, true, NO_PARTS);

    expect(environment.radianceInPlace).toBe(radiance);
  });

  it('keeps only the layers of a sky no render dirties (edge case)', async () => {
    const { renderer } = await nodeTestRenderer();
    const { sky } = recordedSky();
    const radiance = new OctmapRadiance(renderer, BAKE, sky, 1);

    const environment = octmapSkyEnvironment(radiance, false, NO_PARTS);

    expect(environment.radianceInPlace).toBeUndefined();
    expect(sky.dispose).toHaveBeenCalledOnce();
  });

  it('frees the background and the radiance together', async () => {
    const { renderer } = await nodeTestRenderer();
    const { sky } = recordedSky();
    const disposeBackground = vi.fn();
    const radiance = new OctmapRadiance(renderer, BAKE, sky, 1);

    octmapSkyEnvironment(radiance, true, { ...NO_PARTS, disposeBackground }).dispose();

    expect([disposeBackground.mock.calls.length, sky.dispose.mock.calls.length]).toEqual([1, 1]);
  });

  it('shows new lights to the background of a sky no render dirties, as its fog reads them', async () => {
    const { renderer } = await nodeTestRenderer();
    const radiance = new OctmapRadiance(renderer, BAKE, recordedSky().sky, 1);
    const setBackgroundLights = vi.fn();
    const setRadianceLights = vi.fn();
    const parts = { ...NO_PARTS, setBackgroundLights, setRadianceLights };

    octmapSkyEnvironment(radiance, false, parts).setLights?.([SUN]);

    expect(setBackgroundLights).toHaveBeenCalledWith([SUN]);
    expect(setRadianceLights).not.toHaveBeenCalled();
  });

  it('shows new lights to the background and the radiance of a sky a render can dirty', async () => {
    const { renderer } = await nodeTestRenderer();
    const radiance = new OctmapRadiance(renderer, BAKE, recordedSky().sky, 1);
    const setBackgroundLights = vi.fn();
    const setRadianceLights = vi.fn();
    const parts = { ...NO_PARTS, setBackgroundLights, setRadianceLights };

    octmapSkyEnvironment(radiance, true, parts).setLights?.([SUN]);

    expect(setBackgroundLights).toHaveBeenCalledWith([SUN]);
    expect(setRadianceLights).toHaveBeenCalledWith([SUN]);
  });
});
