import { parseViewportOutput, viewportProjectFiles, viewportScript } from './godotViewports.mjs';

const LINE_PREFIX = 'PARTICLES ';
const FILES = { dataFile: 'particles.json', shaderPrefix: 'particles' };

/**
 * A GPUParticles3D of the scene's process shader in each viewport. A speed scale of 0 holds it at the
 * first frame's steps: the preprocess runs at speed 1 (`particles_storage.cpp:1550-1552`), and a
 * fixed frame rate takes no step of no time after it (`:1576-1578`).
 */
export const PARTICLES_MAIN_SCRIPT = viewportScript({
  dataFile: FILES.dataFile,
  linePrefix: LINE_PREFIX,
  functions: `
func draw_pass(size: float) -> QuadMesh:
	var material := StandardMaterial3D.new()
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	material.vertex_color_use_as_albedo = true
	var quad := QuadMesh.new()
	quad.size = Vector2(size, size)
	quad.material = material
	return quad
`,
  fill: `		var process_material := ShaderMaterial.new()
		process_material.shader = load(scene.shader)
		var particles := GPUParticles3D.new()
		particles.amount = int(scene.emitter.amount)
		particles.lifetime = scene.emitter.lifetime
		particles.preprocess = scene.emitter.preprocess
		particles.fixed_fps = int(scene.emitter.fixedFps)
		particles.explosiveness = scene.emitter.explosiveness
		particles.randomness = scene.emitter.randomness
		particles.use_fixed_seed = true
		particles.seed = int(scene.emitter.seed)
		particles.speed_scale = 0.0
		particles.visibility_aabb = AABB(Vector3(-100, -100, -100), Vector3(200, 200, 200))
		particles.process_material = process_material
		particles.draw_pass_1 = draw_pass(scene.emitter.quad)
		viewport.add_child(particles)`,
});

/** The files beside the main script, keyed by their names in the project. */
export const particleProjectFiles = (scenes) =>
  viewportProjectFiles(FILES, scenes, (scene) => ({ emitter: scene.emitter }));

export const parseParticleOutput = (stdout) => parseViewportOutput(stdout, LINE_PREFIX);
