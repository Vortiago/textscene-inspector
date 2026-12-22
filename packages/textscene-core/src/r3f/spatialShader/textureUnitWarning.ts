import { spatialShaderName } from '../../shaders/fault/shaderRefusal.js';
import { textureUnitDropOf } from '../../shaders/spatial/textureUnitFit.js';
import type { TranspiledSpatial } from '../../shaders/spatial/transpileSpatial.js';
import { warnOnce } from '../../utils/warnOnce.js';
import type { SurfaceShader } from './surfaceShader.js';

/**
 * Has the fit of `spatial` warn once for `shader` when a program fits the device only without features.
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

function warnOfDrop(shader: SurfaceShader, spatial: TranspiledSpatial): void {
  const drop = textureUnitDropOf(spatial);
  if (!drop) return;
  warnOnce(
    shader,
    'texture units',
    `[material] The previewer draws ${spatialShaderName(shader.generatedFor)} without ${drop.features.join(', ')}: ` +
      `its program needs more than the ${drop.limit} texture units this device has.`
  );
}
