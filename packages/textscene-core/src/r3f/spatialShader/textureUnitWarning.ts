import { spatialShaderName } from '../../shaders/fault/shaderRefusal.js';
import { textureUnitDropOf } from '../../shaders/spatial/textureUnitFit.js';
import type { TranspiledSpatial } from '../../shaders/spatial/transpileSpatial.js';
import { warnOnce } from '../../utils/warnOnce.js';
import type { SurfaceShader } from './surfaceShader.js';

/**
 * Warns, naming `shader`, once for each set of features a program of `spatial` fits the device without.
 * @notPerFrame a surface wraps its fit once
 */
export function warnOfDroppedFeatures(shader: SurfaceShader, spatial: TranspiledSpatial): void {
  const fit = spatial.material.onOverTextureUnits;
  if (!fit) return;
  spatial.material.onOverTextureUnits = (samplers, limit, rebuild) => {
    const fits = fit(samplers, limit, rebuild);
    if (fits) warnOfDrop(shader, spatial);
    return fits;
  };
}

const FEATURE_LIST_FORMAT = new Intl.ListFormat('en-GB', { type: 'conjunction' });

function warnOfDrop(shader: SurfaceShader, spatial: TranspiledSpatial): void {
  const drop = textureUnitDropOf(spatial);
  if (!drop) return;
  const features = FEATURE_LIST_FORMAT.format(drop.features);
  // Once for each build and its drops: a skinned build, a lightmap or a new light drops its own features.
  warnOnce(
    spatial,
    `texture units without ${features}`,
    `[material] The previewer draws ${spatialShaderName(shader.generatedFor)} without ${features}: ` +
      `its program needs more than the ${drop.limit} texture units this device has.`
  );
}
