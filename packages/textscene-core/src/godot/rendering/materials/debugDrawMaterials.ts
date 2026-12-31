const overdrawShader = (alpha: number): string => `shader_type spatial;

render_mode blend_add, unshaded, fog_disabled;

void fragment() {
	ALBEDO = vec3(0.4, 0.8, 0.8);
	ALPHA = ${alpha};
}
`;

/** `scene_shader_forward_clustered.cpp:942-954`. */
export const OVERDRAW_SHADER = overdrawShader(0.1);

/** `rasterizer_scene_gles3.cpp:4485-4496`. */
export const COMPATIBILITY_OVERDRAW_SHADER = overdrawShader(0.2);

/** `scene_shader_forward_clustered.cpp:965-975`. */
export const SHADOW_SPLITS_SHADER = `shader_type spatial;

render_mode debug_shadow_splits, fog_disabled;

void fragment() {
	ALBEDO = vec3(1.0, 1.0, 1.0);
}
`;
