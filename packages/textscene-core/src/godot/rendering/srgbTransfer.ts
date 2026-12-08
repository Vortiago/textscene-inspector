/** Linear to sRGB as GLSL, Godot's `linear_to_srgb` (`tonemap.glsl:235`). */
export const GODOT_TO_SRGB_GLSL = /* glsl */ `
vec3 godotToSrgb(vec3 c) {
  return mix(c * 12.92, pow(max(c, vec3(0.0)), vec3(0.41666)) * 1.055 - 0.055, step(0.0031308, c));
}
`;
