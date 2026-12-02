/** The shader a GPUParticles3D steps with when its process material steps none (`particles_storage.cpp:1180-1183`). */
export const DEFAULT_PARTICLES_SHADER = `// Default particles shader.

shader_type particles;

void process() {
	COLOR = vec4(1.0);
}
`;
