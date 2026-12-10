/** The hardcoded shader Godot draws a surface with when no material is set. */

/**
 * `ALBEDO = vec3(0.6)` in the default shader's `fragment()` (`scene_shader_forward_clustered.cpp:920`),
 * a shader constant and so linear.
 */
const DEFAULT_MATERIAL_ALBEDO = 0.6;

/** `ROUGHNESS = 0.8`, in both `vertex()` and `fragment()` (`scene_shader_forward_clustered.cpp:916,921`). */
const DEFAULT_MATERIAL_ROUGHNESS = 0.8;

/** `METALLIC = 0.2` in `fragment()` (`scene_shader_forward_clustered.cpp:922`). */
const DEFAULT_MATERIAL_METALLIC = 0.2;

/** The shader of a surface with no material (`scene_shader_forward_clustered.cpp:909`). */
export const DEFAULT_MATERIAL_SHADER = `// Default 3D material shader (Forward+).

shader_type spatial;

void vertex() {
	ROUGHNESS = ${DEFAULT_MATERIAL_ROUGHNESS};
}

void fragment() {
	ALBEDO = vec3(${DEFAULT_MATERIAL_ALBEDO});
	ROUGHNESS = ${DEFAULT_MATERIAL_ROUGHNESS};
	METALLIC = ${DEFAULT_MATERIAL_METALLIC};
}
`;
