import { projectRenderingMethod } from '../../parser/projectSettingsParser.js';
import type { ViewportTextureView } from '../../resources/textures/viewporttexture/useViewportTextureSlot.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';

/** The view of a ViewportTexture that a `source_color` sampler of a 3D surface reads. */
export function useSourceColorView(): ViewportTextureView {
  const { settings } = useProjectSettings();
  // drivers/gles3/shaders/scene.glsl:2199
  return projectRenderingMethod(settings) === 'gl_compatibility' ? 'plain' : 'decoding';
}
