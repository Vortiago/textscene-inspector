import { GODOT_VERSION } from '../language/instructionTable.generated.js';

/** The fog shader of a FogVolume with no FogMaterial and no valid fog shader (`fog.cpp:265`). */
export const DEFAULT_FOG_SHADER = `
// Default fog shader.

shader_type fog;

void fog() {
DENSITY = 1.0;
ALBEDO = vec3(1.0);
}
`;

/** `FogMaterial::_update_shader` (`fog_material.cpp:146`), whose uniforms take the material's properties. */
export const FOG_MATERIAL_SHADER = `
// NOTE: Shader automatically converted from Godot Engine ${GODOT_VERSION}.stable's FogMaterial.

shader_type fog;

uniform float density : hint_range(0, 1, 0.0001) = 1.0;
uniform vec4 albedo : source_color = vec4(1.0);
uniform vec4 emission : source_color = vec4(0, 0, 0, 1);
uniform float height_falloff = 0.0;
uniform float edge_fade = 0.1;
uniform sampler3D density_texture: hint_default_white;


void fog() {
    DENSITY = density * clamp(exp2(-height_falloff * (WORLD_POSITION.y - OBJECT_POSITION.y)), 0.0, 1.0);
    DENSITY *= texture(density_texture, UVW).r;
    DENSITY *= pow(clamp(-2.0 * SDF / min(min(SIZE.x, SIZE.y), SIZE.z), 0.0, 1.0), edge_fade);
    ALBEDO = albedo.rgb;
    EMISSION = emission.rgb;
}
`;
