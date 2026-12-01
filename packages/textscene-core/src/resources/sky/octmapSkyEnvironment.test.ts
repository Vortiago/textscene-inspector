import { describe, expect, it, vi } from 'vitest';
import { nodeTestRenderer } from '../../testing/nodeTestRenderer';
import type { SkyBake } from '../../godot/rendering/environment/skyBake';
import { OctmapRadiance, type OctmapSky } from '../../shaders/sky/radiance/octmapRadiance';
import { octmapSkyEnvironment } from './octmapSkyEnvironment';

const BAKE: SkyBake = { radianceFilter: 'importance-sample', radianceSize: 32 };

const NO_PARTS = { background: null, disposeBackground: () => {}, setLights: () => {} };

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
});
