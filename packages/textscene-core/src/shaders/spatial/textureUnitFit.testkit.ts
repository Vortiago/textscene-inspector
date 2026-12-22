import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { baseMaterialSurface } from '../material/baseMaterialShader.js';
import { MIN_SAMPLERS, samplersOf } from '../template/programLimits.testkit.js';
import type { SpecialisedRender } from './packedSpecialisation.js';
import { EVERY_SCREEN_SPACE_EFFECT, VOLUMETRIC_FOG } from './sceneFeatures.testkit.js';
import { specialiseSpatial } from './spatialBindings.js';
import { transpileSpatial, type TranspiledSpatial } from './transpileSpatial.js';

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
