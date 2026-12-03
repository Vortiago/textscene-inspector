import {
  REAL_TIME_RADIANCE_SIZE,
  REAL_TIME_ROUGHNESS_LAYERS,
  SKY_ROUGHNESS_LAYERS_DEFAULT,
} from './skyReflection';
import type { SkyProcessMode } from './skyRadianceUpdate';

/** GGX importance sampling, or a real-time sky's fast filter at its fixed size (`sky.cpp:590-592`). */
export type SkyBake =
  | { radianceFilter: 'fast'; radianceSize: typeof REAL_TIME_RADIANCE_SIZE }
  | { radianceFilter: 'importance-sample'; radianceSize: number };

/** A real-time sky's bake, at `REAL_TIME_RADIANCE_SIZE` whatever its `radiance_size`. */
export const REAL_TIME_BAKE: SkyBake = { radianceFilter: 'fast', radianceSize: REAL_TIME_RADIANCE_SIZE };

/** How Godot bakes the layers of a sky updated in `mode` (`sky.cpp:1335-1344`). */
export function skyBakeOf(mode: SkyProcessMode, radianceSize: number): SkyBake {
  return mode === 'real-time' ? REAL_TIME_BAKE : { radianceFilter: 'importance-sample', radianceSize };
}

/** The roughness layers of a sky baked with `radianceFilter`, seven when real-time (`sky.cpp:1547-1550`). */
export function roughnessLayersOf(radianceFilter: SkyBake['radianceFilter']): number {
  return radianceFilter === 'fast' ? REAL_TIME_ROUGHNESS_LAYERS : SKY_ROUGHNESS_LAYERS_DEFAULT;
}

/** The energy of each layer of a bake at `energy`, which Godot bakes into every layer. */
export function layerEnergiesOf(radianceFilter: SkyBake['radianceFilter'], energy: number): number[] {
  return new Array<number>(roughnessLayersOf(radianceFilter)).fill(energy);
}
