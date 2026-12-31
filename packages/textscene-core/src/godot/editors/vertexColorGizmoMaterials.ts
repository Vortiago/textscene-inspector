// skeleton_3d_editor_plugin.cpp:1592-1597, spring_bone_3d_gizmo_plugin.cpp:234-239
export const VERTEX_COLOR_GIZMO_UNSELECTED_MATERIAL = {
  shading_mode: '0',
  transparency: '1',
  vertex_color_use_as_albedo: 'true',
  vertex_color_is_srgb: 'true',
  disable_fog: 'true',
} as const;

// skeleton_3d_editor_plugin.cpp:1601-1620, spring_bone_3d_gizmo_plugin.cpp:244-263
export const VERTEX_COLOR_GIZMO_SELECTED_SHADER = `
shader_type spatial;
render_mode unshaded, shadows_disabled;

void vertex() {
	if (!OUTPUT_IS_SRGB) {
		COLOR.rgb = mix(pow((COLOR.rgb + vec3(0.055)) * (1.0 / (1.0 + 0.055)), vec3(2.4)), COLOR.rgb * (1.0 / 12.92), lessThan(COLOR.rgb,vec3(0.04045)));
	}
	VERTEX = VERTEX;
	POSITION = PROJECTION_MATRIX * VIEW_MATRIX * MODEL_MATRIX * vec4(VERTEX.xyz, 1.0);
	POSITION.z = mix(POSITION.z, POSITION.w, 0.998);
}

void fragment() {
	ALBEDO = COLOR.rgb;
	ALPHA = COLOR.a;
}
`;
