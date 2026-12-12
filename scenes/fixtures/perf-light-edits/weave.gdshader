shader_type spatial;

uniform float bands = 7.0;
uniform vec3 dye : source_color = vec3(0.2, 0.55, 0.85);

float weave(vec2 p) {
	return sin(p.x * bands * TAU) * cos(p.y * bands * TAU);
}

void fragment() {
	float thread = 0.5 + 0.5 * weave(UV);
	ALBEDO = mix(dye, vec3(0.84, 0.34, 0.16), thread);
	ROUGHNESS = 0.2 + thread * 0.65;
}
