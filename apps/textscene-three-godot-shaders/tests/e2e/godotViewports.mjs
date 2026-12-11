import {
  FRAMES_BEFORE_READ,
  printedField,
  printedImages,
} from '../../../../scripts/godot-probes/godotRun.mjs';

/**
 * One SubViewport per scene, with a Camera3D for a scene with a camera. `fill` adds the rest to `viewport`.
 * @canonical a Godot run that prints one viewport image per scene
 */
export function viewportScript({ dataFile, linePrefix, functions = '', fill }) {
  return `extends Node

func degrees(values: Array) -> Vector3:
	return Vector3(deg_to_rad(values[0]), deg_to_rad(values[1]), deg_to_rad(values[2]))

const MSAA_OF_SAMPLES := {1: Viewport.MSAA_DISABLED, 2: Viewport.MSAA_2X, 4: Viewport.MSAA_4X, 8: Viewport.MSAA_8X}

func vector(values: Array) -> Vector3:
	return Vector3(values[0], values[1], values[2])

func global_texture(texture: Dictionary) -> ImageTexture:
	var bytes := PackedByteArray()
	for texel in texture.texels:
		bytes.append_array(PackedByteArray(texel))
	var image := Image.create_from_data(int(texture.width), int(texture.height), false, Image.FORMAT_RGBA8, bytes)
	return ImageTexture.create_from_image(image)

func global_value(entry: Dictionary) -> Variant:
	return global_texture(entry.texture) if entry.has("texture") else str_to_var(entry.value)

# An override takes a texture's RID, not the texture (material_storage.cpp:1702), so this keeps each alive.
var override_textures: Array = []

func set_globals(scene: Dictionary) -> void:
	for entry in scene.get("globals", []):
		if entry.has("texture"):
			RenderingServer.global_shader_parameter_set(entry.name, global_value(entry))
	for entry in scene.get("overrides", []):
		var value: Variant = global_value(entry)
		if value is Texture2D:
			override_textures.append(value)
			value = value.get_rid()
		RenderingServer.global_shader_parameter_set_override(entry.name, value)
${functions}
func _ready() -> void:
	var data: Array = JSON.parse_string(FileAccess.get_file_as_string("res://${dataFile}"))
	if not data.is_empty():
		set_globals(data[0])
	var viewports: Array = []
	for scene in data:
		var viewport := SubViewport.new()
		viewport.size = Vector2i(int(scene.width), int(scene.height))
		viewport.own_world_3d = true
		viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		viewport.msaa_3d = MSAA_OF_SAMPLES[int(scene.get("msaa", 1))]
		add_child(viewport)
		if scene.has("camera"):
			var camera := Camera3D.new()
			camera.fov = scene.camera.fov
			camera.rotation = degrees(scene.camera.rotation)
			if scene.camera.has("position"):
				camera.position = vector(scene.camera.position)
			if scene.camera.has("near"):
				camera.near = scene.camera.near
			if scene.camera.has("far"):
				camera.far = scene.camera.far
			if scene.camera.get("projection", "") == "orthogonal":
				camera.projection = Camera3D.PROJECTION_ORTHOGONAL
				camera.size = scene.camera.size
			if scene.camera.get("projection", "") == "frustum":
				camera.projection = Camera3D.PROJECTION_FRUSTUM
				camera.size = scene.camera.size
				camera.frustum_offset = Vector2(scene.camera.offset[0], scene.camera.offset[1])
			viewport.add_child(camera)
${fill}
		viewports.append(viewport)
	for frame in ${FRAMES_BEFORE_READ}:
		await RenderingServer.frame_post_draw
	print("GODOT ", Engine.get_version_info().string)
	for index in data.size():
		var image: Image = viewports[index].get_texture().get_image()
		image.convert(Image.FORMAT_RGBA8)
		print("${linePrefix}", data[index].name, " ", image.get_data().hex_encode())
	get_tree().quit()
`;
}

/** The data file and one shader file per scene, keyed by their names in the project. */
export function viewportProjectFiles({ dataFile, shaderPrefix }, scenes, fieldsOf) {
  const data = scenes.map((scene, index) => ({
    name: scene.name,
    width: scene.width,
    height: scene.height,
    camera: scene.camera,
    ...(scene.msaa ? { msaa: scene.msaa } : {}),
    ...(scene.globals ? { globals: scene.globals } : {}),
    ...(scene.overrides ? { overrides: scene.overrides } : {}),
    ...fieldsOf(scene, index),
    shader: `res://${shaderPrefix}_${index}.gdshader`,
  }));
  return {
    [dataFile]: JSON.stringify(data),
    // A scene of BaseMaterial3D surfaces has no shader of its own.
    ...Object.fromEntries(
      scenes.flatMap((scene, index) =>
        scene.source === undefined ? [] : [[`${shaderPrefix}_${index}.gdshader`, scene.source]]
      )
    ),
  };
}

/** Each scene's RGBA8 bytes in `stdout`, top row first, keyed by name, with Godot's version. */
export function parseViewportOutput(stdout, linePrefix) {
  return { godot: printedField(stdout, 'GODOT '), images: printedImages(stdout, linePrefix) };
}

/** Godot runs per clock, rendering method and globals, plain scenes first: a run holds one of each. */
export function godotRuns(scenes) {
  const runs = new Map();
  for (const scene of scenes) {
    const { clock, renderingMethod, depthPrepass, globals, overrides, rendering } = scene;
    const key =
      clock || renderingMethod || depthPrepass === false || globals || overrides || rendering
        ? JSON.stringify([
            clock,
            renderingMethod,
            depthPrepass === false,
            hasCompatibilityEnvironment(scene),
            globals,
            overrides,
            rendering,
          ])
        : '';
    if (!runs.has(key)) runs.set(key, { scenes: [], options: runOptions(scene) });
    runs.get(key).scenes.push(scene);
  }
  return [...runs.entries()]
    .sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : 0))
    .flatMap(([, run]) => runsOfAtMost(run, SCENES_PER_RUN_AT_MOST));
}

/** A run of 44 sky scenes passed Godot's 300 s limit on CI, so a group runs in parts far under it. */
export const SCENES_PER_RUN_AT_MOST = 16;

/** `run` as runs of at most `size` scenes each, in order, with its options. */
function runsOfAtMost({ scenes, options }, size) {
  return Array.from({ length: Math.ceil(scenes.length / size) }, (_, index) => ({
    scenes: scenes.slice(index * size, (index + 1) * size),
    options,
  }));
}

/** GLES3 keeps the last Environment's ambient in a viewport with none (rasterizer_scene_gles3.cpp:1622). */
const hasCompatibilityEnvironment = ({ renderingMethod, fog }) =>
  renderingMethod === 'gl_compatibility' && !!fog;

/** `rendering` holds a scene's own lines of the project's `[rendering]` section. */
function runOptions({ clock, renderingMethod, depthPrepass, globals, rendering: lines = [] }) {
  const method = renderingMethod ? `renderer/rendering_method="${renderingMethod}"\n` : '';
  const prepass = depthPrepass === false ? 'driver/depth_prepass/enable=false\n' : '';
  const rendering = `${method}${prepass}${lines.map((line) => `${line}\n`).join('')}`;
  const shaderGlobals = globals ? shaderGlobalsSection(globals) : '';
  if (!clock) return { arguments: [], settings: (rendering && `[rendering]\n${rendering}`) + shaderGlobals };
  // `--fixed-fps` steps `TIME` by 1/fps, with no jitter fix to shorten a step (`rasterizer_gles3.cpp:101`).
  return {
    arguments: ['--fixed-fps', String(clock.fixedFps)],
    settings: `[rendering]\n${rendering}${ROLLOVER_KEY}${clock.rolloverSeconds}\n${NO_JITTER_FIX}${shaderGlobals}`,
  };
}

/** The project's globals, in order; a texture's path stays empty, as `set_globals` sets its texture. */
function shaderGlobalsSection(globals) {
  const entries = globals.map(
    ({ name, type, value = '""' }) => `${name}={\n"type": "${type}",\n"value": ${value}\n}\n`
  );
  return `\n[shader_globals]\n\n${entries.join('\n')}`;
}

const ROLLOVER_KEY = 'limits/time/time_rollover_secs=';
const NO_JITTER_FIX = '\n[physics]\ncommon/physics_jitter_fix=0.0\n';
