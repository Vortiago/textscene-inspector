import { disposeSkyLayers } from '../../shaders/sky/radiance/octmapArrays';
import type { OctmapRadiance } from '../../shaders/sky/radiance/octmapRadiance';
import type { SkyBackdrop } from '../../r3f/sky/skyBackground';
import type { SkyEnvironment, SkyLight } from './build';

/** What a sky's environment holds beside its radiance. */
interface SkyEnvironmentParts {
  background: SkyBackdrop | null;
  disposeBackground: () => void;
  setBackgroundLights: (lights: readonly SkyLight[]) => void;
  setRadianceLights: (lights: readonly SkyLight[]) => void;
}

/** The environment of `radiance`. A sky no render dirties after its build keeps only its layers. */
export function octmapSkyEnvironment(
  radiance: OctmapRadiance,
  isDirtiable: boolean,
  { background, disposeBackground, setBackgroundLights, setRadianceLights }: SkyEnvironmentParts
): SkyEnvironment {
  // The background's fog reads the lights each frame (sky.cpp:1074-1098), whether or not the radiance does.
  if (!isDirtiable) {
    const layers = radiance.releaseLayers();
    const dispose = () => {
      disposeBackground();
      disposeSkyLayers(layers);
    };
    return { background, layers, setLights: setBackgroundLights, dispose };
  }
  const dispose = () => {
    disposeBackground();
    radiance.dispose();
  };
  return {
    background,
    layers: radiance.layers,
    radianceInPlace: radiance,
    setLights: (lights) => {
      setBackgroundLights(lights);
      setRadianceLights(lights);
    },
    dispose,
  };
}
