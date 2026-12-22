import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { baseMaterialSurface } from '../material/baseMaterialShader.js';
import { MIN_SAMPLERS, samplersOf } from '../template/programLimits.testkit.js';
import type { SpecialisedRender } from './packedSpecialisation.js';
import { EVERY_SCREEN_SPACE_EFFECT, VOLUMETRIC_FOG } from './sceneFeatures.testkit.js';
import { specialiseSpatial } from './spatialBindings.js';
import { dropNextFeatures } from './textureUnitFit.js';
import { transpileSpatial, type TranspiledSpatial } from './transpileSpatial.js';

/** The budget of a test that builds up to 4 lit programs, at about 1 s each on a loaded host. */
export const LIT_BUILDS_TIMEOUT_MS = 20_000;

/** A render that shows no feature a lit program can drop. */
export const BARE: SpecialisedRender = { drawsDirectionalSoftShadows: false, directionalLights: [] };

/** A render that shows every feature a lit program can drop. */
export const EVERY_FEATURE: SpecialisedRender = {
  drawsDirectionalSoftShadows: true,
  directionalLights: [],
  screenSpaceEffects: EVERY_SCREEN_SPACE_EFFECT,
  volumetricFog: VOLUMETRIC_FOG,
  holdsDecals: true,
  pairedLights: { hasSoftShadows: true, hasProjector: true },
  drawsAreaLights: true,
  holdsReflectionProbes: true,
};

/** A lit StandardMaterial3D with each of `enabledProperties` on, as a scene's properties set them. */
export const litSpatial = (enabledProperties: readonly string[] = []): TranspiledSpatial =>
  transpileSpatial(
    baseMaterialSurface(
      'StandardMaterial3D',
      Object.fromEntries(enabledProperties.map((property) => [property, 'true'])),
      {}
    ).code
  );

/** Both stages, as the nodes handler counts them against the device's texture units. */
export function samplersNow(spatial: TranspiledSpatial): number {
  const program = generatedMaterialProgram(spatial.material);
  return samplersOf(program.vertex) + samplersOf(program.fragment);
}

/** The samplers of a lit StandardMaterial3D with no map, specialised for `render`. */
export function litSamplers(render: SpecialisedRender): number {
  const spatial = litSpatial();
  specialiseSpatial(spatial, render);
  return samplersNow(spatial);
}

/** `spatial` specialised for `render`, then fitted as the nodes handler asks on a device of `limit` units. */
export function fitted(
  render: SpecialisedRender,
  spatial = litSpatial(),
  limit = MIN_SAMPLERS
): TranspiledSpatial {
  specialiseSpatial(spatial, render);
  const samplers = samplersNow(spatial);
  if (samplers > limit) spatial.material.onOverTextureUnits?.(samplers, limit, () => samplersNow(spatial));
  return spatial;
}

/** Each feature in the order ADR-0125 drops it, with the samplers it adds to a lit program. */
export const DROP_TABLE = [
  ['SSR', 2],
  ['SSIL', 1],
  ['SSAO', 1],
  ['volumetric fog', 1],
  ['decals', 2],
  ['light projectors', 1],
  ['area lights', 3],
  ['reflection probes', 1],
  ['positional soft shadows', 1],
  ['directional soft shadows', 1],
] as const;

/** The samplers of a lit program of `EVERY_FEATURE` with no drop, then after each drop in order. */
export function samplersAfterEachDrop(): number[] {
  const spatial = litSpatial();
  specialiseSpatial(spatial, EVERY_FEATURE);
  const counts = [samplersNow(spatial)];
  for (let step = 0; step < DROP_TABLE.length; step++) {
    // One sampler over the limit drops the next shown feature alone.
    dropNextFeatures(spatial, 1, 0);
    specialiseSpatial(spatial, EVERY_FEATURE);
    counts.push(samplersNow(spatial));
  }
  return counts;
}
