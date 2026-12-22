import { spatialShaderName } from '../../shaders/fault/shaderRefusal.js';
import { textureUnitDropOf } from '../../shaders/spatial/textureUnitFit.js';
import type { TranspiledSpatial } from '../../shaders/spatial/transpileSpatial.js';
import { warnOnce } from '../../utils/warnOnce.js';
import type { SurfaceShader } from './surfaceShader.js';

/**
 * Warns once for `shader` when the last render of `spatial` draws without a feature to fit the device.
 * @notPerFrame read once for each program three keys
 */
export function warnOfDroppedFeatures(shader: SurfaceShader, spatial: TranspiledSpatial): void {
  const drop = textureUnitDropOf(spatial);
  if (!drop) return;
  warnOnce(
    shader,
    'texture units',
    `[material] The previewer draws ${spatialShaderName(shader.generatedFor)} without ${drop.features.join(', ')}: ` +
      `its program needs more than the ${drop.limit} texture units this device has.`
  );
}
