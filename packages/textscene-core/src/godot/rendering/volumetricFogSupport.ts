type Renderer = 'forward_plus' | 'mobile' | 'gl_compatibility';

// renderer_scene_render_rd.cpp:1662, render_forward_mobile.cpp:3391, `Environment.xml:362`
export function drawsVolumetricFog(renderer: Renderer): boolean {
  return renderer === 'forward_plus';
}
