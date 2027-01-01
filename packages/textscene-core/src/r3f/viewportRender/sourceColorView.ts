import type { ViewportTextureView } from '../../resources/textures/viewporttexture/useViewportTextureSlot.js';
import { useProjectRenderer } from '../hooks/useProjectRenderer.js';

/** The view of a ViewportTexture that a `source_color` sampler of a 3D surface reads. */
export function useSourceColorView(): ViewportTextureView {
  // drivers/gles3/shaders/scene.glsl:2199
  return useProjectRenderer() === 'gl_compatibility' ? 'plain' : 'decoding';
}
