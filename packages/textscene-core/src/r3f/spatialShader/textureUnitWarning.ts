import { spatialShaderName } from '../../shaders/fault/shaderRefusal.js';
import { textureUnitDropOf } from '../../shaders/spatial/textureUnitFit.js';
import type { TranspiledSpatial } from '../../shaders/spatial/transpileSpatial.js';
import { warnOnce } from '../../utils/warnOnce.js';
import type { SurfaceShader } from './surfaceShader.js';

/**
 * Has the fit of `spatial` warn once, naming `shader`, when a program fits the device only without features.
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
  // Once for each build, not each shader: a skinned build or a new scene drops features of its own.
  warnOnce(
    spatial,
    'texture units',
    `[material] The previewer draws ${spatialShaderName(shader.generatedFor)} without ${features}: ` +
      `its program needs more than the ${drop.limit} texture units this device has.`
  );
}
