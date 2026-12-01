import type * as THREE from 'three';
import {
  automaticSkyMode,
  type SkyProcessMode,
} from '../../../godot/rendering/environment/skyRadianceUpdate.js';
import type { FastFilterQuality } from '../../../godot/rendering/environment/skyReflection.js';
import { SKY_RADIANCE_SIZE_DEFAULT } from '../../../godot/scene/sky.js';
import type { ProjectSampling } from '../../uniforms/samplerState.js';
import { uvBorderSizeOf, type SkyLight } from '../skyBindings.js';
import type { TranspiledSky } from '../transpileSky.js';
import { layerEnergiesOf, skyBakeOf, type SkyLayers } from './octmapArrays.js';
import { OctmapRadiance } from './octmapRadiance.js';
import { ShaderSkyOctmap } from './shaderSkyOctmap.js';

/** A sky's baked roughness layers as a lit surface reads them. */
export interface RadianceLayers {
  /** The roughness layers, layer 0 the radiance, each holding its texels at energy 1. */
  readonly layers: THREE.DataArrayTexture;
  /** The energy each layer was baked at, which its reads take. A layer past the last reads the last. */
  readonly layerEnergies: ArrayLike<number>;
  /** One over the radiance size (`renderer_scene_render_rd.cpp:1396`). */
  readonly pixelSize: number;
  /** The padding of each side, in UV: Godot's `uv_border_size` (`sky.cpp:1559`). */
  readonly borderSize: number;
}

/** `layers` as a lit surface reads them, each at its entry of `layerEnergies`. */
export function radianceLayersOf(
  { layout, target }: SkyLayers,
  layerEnergies: ArrayLike<number>
): RadianceLayers {
  return {
    layers: target.texture,
    layerEnergies,
    pixelSize: layout.pixelSize,
    borderSize: uvBorderSizeOf(layout.borderSize),
  };
}

/** The `Sky` resource and the render a bake takes, Godot's defaults where left out. */
export interface SkyRadianceOptions {
  /** `radiance_size` in pixels. */
  readonly radianceSize?: number;
  /** `process_mode`. Automatic resolves from what the sky reads, as with no fog that scatters the sun. */
  readonly processMode?: SkyProcessMode;
  /** The directional lights the sky's `LIGHTn_*` read. */
  readonly lights?: readonly SkyLight[];
  /** The `TIME` the sky reads. */
  readonly clock?: { readonly time: number };
  /** `background_energy_multiplier` times the exposure, which Godot bakes into each layer. */
  readonly energy?: number;
  readonly sampling?: ProjectSampling;
  /** The table of a real-time sky's fast filter, Godot's low-quality one when left out. */
  readonly fastFilterQuality?: FastFilterQuality;
}

/** A bake's layers, which the caller frees with `dispose`. */
export interface BakedSkyRadiance {
  readonly radiance: RadianceLayers;
  dispose(): void;
}

const NO_TIME = { time: 0 };

/**
 * Bakes the roughness layers of `sky`, a sky's octmap pass, as Godot bakes a sky's radiance
 * (`sky.cpp:1273-1356`). The bake owns `sky` from here on and frees it with the layers.
 */
export function bakeSkyRadiance(
  renderer: THREE.WebGLRenderer,
  sky: TranspiledSky,
  {
    radianceSize = SKY_RADIANCE_SIZE_DEFAULT,
    processMode = 'automatic',
    lights = [],
    clock = NO_TIME,
    energy = 1,
    sampling,
    fastFilterQuality,
  }: SkyRadianceOptions = {}
): BakedSkyRadiance {
  const mode =
    processMode === 'automatic'
      ? automaticSkyMode({ ...sky.usage, radianceSize, fogScattersSun: false })
      : processMode;
  const bake = skyBakeOf(mode, radianceSize);
  const octmapSky = new ShaderSkyOctmap(sky, lights, sky.usage.passColors, clock);
  const octmap = new OctmapRadiance(renderer, bake, octmapSky, energy, { sampling, fastFilterQuality });
  const radiance = radianceLayersOf(octmap.layers, layerEnergiesOf(bake.radianceFilter, energy));
  return { radiance, dispose: () => octmap.dispose() };
}
