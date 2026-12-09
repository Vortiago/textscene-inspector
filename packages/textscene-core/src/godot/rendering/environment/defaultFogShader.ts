/** The fog shader of a FogVolume with no FogMaterial and no valid fog shader (`fog.cpp:265`). */
export const DEFAULT_FOG_SHADER = `
// Default fog shader.

shader_type fog;

void fog() {
DENSITY = 1.0;
ALBEDO = vec3(1.0);
}
`;
