/** `sky_scene_state.fog_shader` (`sky.cpp:877-886`): a clear colour background draws its fog through it. */
export const CLEAR_COLOR_SKY_SHADER = `
// Default clear color sky shader.

shader_type sky;

uniform vec4 clear_color;

void sky() {
	COLOR = clear_color.rgb;
}
`;
