/** The shader that steps a particle when the process material steps none (`particles_storage.cpp:1180`). */
export const DEFAULT_PARTICLES_SHADER = `// Default particles shader.

shader_type particles;

void process() {
	COLOR = vec4(1.0);
}
`;
