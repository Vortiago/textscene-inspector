import type * as THREE from 'three';
import type { Vector3 } from '../../../godot/math/vector.js';
import {
  automaticSkyMode,
  type SkyProcessMode,
} from '../../../godot/rendering/environment/skyRadianceUpdate.js';
import type { FastFilterQuality } from '../../../godot/rendering/environment/skyReflection.js';
import { SKY_RADIANCE_SIZES, SKY_RADIANCE_SIZE_DEFAULT } from '../../../godot/scene/sky.js';
import type { ProjectSampling } from '../../uniforms/samplerState.js';
import { uvBorderSizeOf, type SkyLight } from '../skyBindings.js';
import { disposeSky, type TranspiledSky } from '../transpileSky.js';
import { layerEnergiesOf, skyBakeOf, type SkyBake } from '../../../godot/rendering/environment/skyBake.js';
import type { SkyLayers } from './octmapArrays.js';
import { OctmapRadiance } from './octmapRadiance.js';
import { cappedBake } from './radianceBake.js';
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

/**
 * `layers` as a lit surface reads them, each at its entry of `layerEnergies`.
 * @perFrame
 */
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
  /** `radiance_size` in pixels. An importance-sampled sky above 256 bakes at 256. */
  readonly radianceSize?: number;
  /** `process_mode`. Automatic resolves from what the sky reads. */
  readonly processMode?: SkyProcessMode;
  /** The directional lights the sky's `LIGHTn_*` read. */
  readonly lights?: readonly SkyLight[];
  /** The camera's global position, which `POSITION` reads (`sky.cpp:1330`). The origin when left out. */
  readonly position?: Readonly<Vector3>;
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

/** How a sky's octmap pass draws and is filtered, the bake's own choice of layers left out. */
type OctmapRadianceOptions = Omit<SkyRadianceOptions, 'radianceSize' | 'processMode'>;

/** A sky's octmap pass baked in place, and the lights its next bake draws. */
export interface SkyOctmapRadiance {
  readonly radiance: OctmapRadiance;
  setLights(lights: readonly SkyLight[]): void;
}

/** `sky`'s octmap pass, which owns `sky` from here on. Frees `sky` if the pass cannot be made. */
function octmapSkyOf(sky: TranspiledSky, lights: readonly SkyLight[], clock: { readonly time: number }) {
  try {
    return new ShaderSkyOctmap(sky, lights, sky.usage.passColors, clock);
  } catch (error) {
    disposeSky(sky);
    throw error;
  }
}

/** Bakes the layers of `sky`'s octmap pass as `bake` (`sky.cpp:1273-1356`), and owns `sky` from here on. */
export function octmapRadianceOf(
  renderer: THREE.WebGLRenderer,
  sky: TranspiledSky,
  bake: SkyBake,
  {
    lights = [],
    clock = NO_TIME,
    energy = 1,
    sampling,
    fastFilterQuality,
    position,
  }: OctmapRadianceOptions = {}
): SkyOctmapRadiance {
  const octmapSky = octmapSkyOf(sky, lights, clock);
  const radiance = new OctmapRadiance(renderer, bake, octmapSky, energy, {
    sampling,
    fastFilterQuality,
    position,
  });
  return { radiance, setLights: (next) => octmapSky.setLights(next) };
}

/** Frees `sky`, which the bake owns, and throws `message`. */
function refuse(sky: TranspiledSky, message: string): never {
  disposeSky(sky);
  throw new Error(message);
}

/** Refuses a sky not transpiled for the octmap pass, or a size `Sky` does not offer (`sky.h:41-47`). */
function assertBakeable(sky: TranspiledSky, radianceSize: number): void {
  if (sky.pass !== 'octmap') {
    refuse(sky, `expected a sky transpiled for the octmap pass, got the ${sky.pass} pass`);
  }
  if (!SKY_RADIANCE_SIZES.includes(radianceSize)) {
    const sizes = `${SKY_RADIANCE_SIZES.slice(0, -1).join(', ')} or ${SKY_RADIANCE_SIZES.at(-1)}`;
    refuse(sky, `expected a radiance size of ${sizes}, got ${radianceSize}`);
  }
}

/** `sky`'s layers for Forward+ and Mobile, its bake resolved from `processMode` as Godot's is. Owns `sky`. */
export function bakeSkyRadiance(
  renderer: THREE.WebGLRenderer,
  sky: TranspiledSky,
  { radianceSize = SKY_RADIANCE_SIZE_DEFAULT, processMode = 'automatic', ...options }: SkyRadianceOptions = {}
): BakedSkyRadiance {
  assertBakeable(sky, radianceSize);
  // No fog: a sun scatter only makes a sky incremental, whose first bake is whole (`sky.cpp:1263-1267`).
  const mode =
    processMode === 'automatic'
      ? automaticSkyMode({ ...sky.usage, radianceSize, fogScattersSun: false })
      : processMode;
  const bake = cappedBake(skyBakeOf(mode, radianceSize));
  const { radiance: octmap } = octmapRadianceOf(renderer, sky, bake, options);
  const radiance = radianceLayersOf(octmap.layers, layerEnergiesOf(bake.radianceFilter, options.energy ?? 1));
  return { radiance, dispose: () => octmap.dispose() };
}
