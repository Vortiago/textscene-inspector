import { INSTANCE_SHADER_PREFIX } from './instanceShaderParameters.js';

/** A GeometryInstance3D also accepts this spelling (visual_instance_3d.cpp:301). */
export const LEGACY_3D_PREFIX = 'shader_uniforms/';

/**
 * visual_instance_3d.cpp:296-309
 * @canonical Resolve a GeometryInstance3D instance parameter property's stored name
 */
export function geometryInstanceProperty(key: string): string {
  if (key.startsWith(LEGACY_3D_PREFIX)) key = key.replaceAll(LEGACY_3D_PREFIX, INSTANCE_SHADER_PREFIX);
  if (
    !key.startsWith(INSTANCE_SHADER_PREFIX) ||
    !key.includes(INSTANCE_SHADER_PREFIX, INSTANCE_SHADER_PREFIX.length)
  )
    return key;
  return INSTANCE_SHADER_PREFIX + key.replaceAll(INSTANCE_SHADER_PREFIX, '');
}
