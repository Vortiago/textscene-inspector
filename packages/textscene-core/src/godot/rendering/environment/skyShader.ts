/** The sky Godot draws for a sky material whose shader does not compile (`sky.cpp:807-814`, `:1480-1488`). */
export const GODOT_DEFAULT_SKY = `// Default sky shader.

shader_type sky;

void sky() {
\tCOLOR = vec3(0.0);
}
`;

/** A built-in whose read sets the sky shader's `uses_light` (`sky.cpp:81-100`). */
export const SKY_LIGHT_BUILT_IN = /^LIGHT[0-3]_/;

/** `DIRECTIONAL_LIGHT_ENABLED` (`sky.glsl:72`). */
export const SKY_DIRECTIONAL_LIGHT_ENABLED = 1;

/** sky.cpp:707 */
export const MAX_SKY_LIGHTS = 4;

/** The sky Godot draws to fog a colour background, its `clear_color` set each frame (`sky.cpp:877-886`). */
export const GODOT_FOG_SKY = `// Default clear color sky shader.

shader_type sky;

uniform vec4 clear_color;

void sky() {
\tCOLOR = clear_color.rgb;
}
`;
