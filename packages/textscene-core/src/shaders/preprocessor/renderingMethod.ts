/** The renderers Godot draws with. */
export type Renderer = 'forward_plus' | 'mobile' | 'gl_compatibility';

/** The project's `rendering/renderer/rendering_method` as written, which Godot's OS reports unchanged. */
export type RenderingMethod = Renderer | (string & {});

/**
 * The renderer that draws `method`: Forward+ for a name of no renderer, as Godot logs and draws it.
 * @perFrame
 */
export function rendererOf(method: RenderingMethod): Renderer {
  if (method === 'mobile') return 'mobile';
  return method === 'gl_compatibility' ? 'gl_compatibility' : 'forward_plus';
}

// renderer_scene_render_rd.cpp:1662, render_forward_mobile.cpp:3391, rasterizer_scene_gles3.cpp:1147
export function drawsVolumetricFog(renderer: Renderer): boolean {
  return renderer === 'forward_plus';
}
