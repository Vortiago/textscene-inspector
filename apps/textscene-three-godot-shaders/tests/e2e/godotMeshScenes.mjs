import { parseViewportOutput, viewportProjectFiles, viewportScript } from './godotViewports.mjs';

const LINE_PREFIX = 'MESH ';
const FILES = { dataFile: 'meshes.json', shaderPrefix: 'mesh' };

/** One MeshInstance3D of an uncompressed ArrayMesh in each viewport. */
export const MESH_MAIN_SCRIPT = viewportScript({
  dataFile: FILES.dataFile,
  linePrefix: LINE_PREFIX,
  functions: `
func vectors(values: Array) -> PackedVector3Array:
	var packed := PackedVector3Array()
	for value in values:
		packed.append(vector(value))
	return packed

func vector2s(values: Array) -> PackedVector2Array:
	var packed := PackedVector2Array()
	for value in values:
		packed.append(Vector2(value[0], value[1]))
	return packed

func floats(values: Array) -> PackedFloat32Array:
	var packed := PackedFloat32Array()
	for value in values:
		packed.append_array(PackedFloat32Array(value))
	return packed

func ints(values: Array) -> PackedInt32Array:
	var packed := PackedInt32Array()
	for value in values:
		packed.append_array(PackedInt32Array(value))
	return packed

func colors(values: Array) -> PackedColorArray:
	var packed := PackedColorArray()
	for value in values:
		packed.append(Color(value[0], value[1], value[2], value[3]))
	return packed

func material_of(entry: Dictionary) -> Material:
	var material: Material = ClassDB.instantiate(entry["class"])
	for name in entry.properties:
		material.set(name, str_to_var(entry.properties[name]))
	return material

func sky_of(entry: Dictionary) -> Sky:
	var sky := Sky.new()
	sky.sky_material = material_of(entry.material)
	return sky

func world_of(scene: Dictionary) -> WorldEnvironment:
	var environment := Environment.new()
	if scene.has("sky"):
		environment.background_mode = Environment.BG_SKY
		environment.sky = sky_of(scene.sky)
	if scene.has("fog"):
		environment.fog_enabled = true
		for property in scene.fog:
			var value = scene.fog[property]
			environment.set(property, Color(value[0], value[1], value[2]) if value is Array else value)
	for property in scene.get("tonemap", {}):
		environment.set(property, scene.tonemap[property])
	if scene.has("volumetric"):
		environment.volumetric_fog_enabled = true
		for property in scene.volumetric:
			environment.set(property, str_to_var(scene.volumetric[property]))
	var world := WorldEnvironment.new()
	world.environment = environment
	return world

func fog_volume_of(entry: Dictionary) -> FogVolume:
	var volume := FogVolume.new()
	volume.shape = entry.shape
	volume.size = vector(entry.size)
	volume.position = vector(entry.position)
	if entry.has("material"):
		volume.material = material_of(entry.material)
	else:
		var shader_material := ShaderMaterial.new()
		shader_material.shader = load(entry.shader)
		volume.material = shader_material
	return volume

func light_of(entry: Dictionary) -> Light3D:
	var light: Light3D = ClassDB.instantiate(entry.type)
	light.rotation = degrees(entry.rotation)
	if entry.has("position"):
		light.position = Vector3(entry.position[0], entry.position[1], entry.position[2])
	for property in entry.properties:
		var value = entry.properties[property]
		light.set(property, Color(value[0], value[1], value[2]) if value is Array else value)
	return light

func set_instance_values(instance: GeometryInstance3D, object: Dictionary) -> void:
	var values: Dictionary = object.get("instance", {})
	for name in values:
		instance.set_instance_shader_parameter(name, str_to_var(values[name]))

func mesh_of(scene: Dictionary) -> ArrayMesh:
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vectors(scene.mesh.positions)
	arrays[Mesh.ARRAY_NORMAL] = vectors(scene.mesh.normals)
	if scene.mesh.has("tangents"):
		arrays[Mesh.ARRAY_TANGENT] = floats(scene.mesh.tangents)
	if scene.mesh.has("uvs"):
		arrays[Mesh.ARRAY_TEX_UV] = vector2s(scene.mesh.uvs)
	if scene.mesh.has("uv2s"):
		arrays[Mesh.ARRAY_TEX_UV2] = vector2s(scene.mesh.uv2s)
	if scene.mesh.has("colors"):
		arrays[Mesh.ARRAY_COLOR] = colors(scene.mesh.colors)
	var flags := Mesh.ARRAY_FLAG_COMPRESS_ATTRIBUTES if scene.get("compressed", false) else 0
	for custom in 4:
		var key := "custom%ds" % custom
		if scene.mesh.has(key):
			arrays[Mesh.ARRAY_CUSTOM0 + custom] = floats(scene.mesh[key])
			flags |= Mesh.ARRAY_CUSTOM_RGBA_FLOAT << (Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT + custom * Mesh.ARRAY_FORMAT_CUSTOM_BITS)
	if scene.mesh.has("bones"):
		arrays[Mesh.ARRAY_BONES] = ints(scene.mesh.bones)
		arrays[Mesh.ARRAY_WEIGHTS] = floats(scene.mesh.weights)
	if scene.mesh.has("indices"):
		arrays[Mesh.ARRAY_INDEX] = PackedInt32Array(scene.mesh.indices)
	var primitives := { "triangles": Mesh.PRIMITIVE_TRIANGLES, "lines": Mesh.PRIMITIVE_LINES, "points": Mesh.PRIMITIVE_POINTS }
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(primitives[scene.get("primitive", "triangles")], arrays, [], {}, flags)
	return mesh
`,
  fill: `		var material: Material
		if scene.has("material"):
			material = material_of(scene.material)
		else:
			var shader_material := ShaderMaterial.new()
			shader_material.shader = load(scene.shader)
			material = shader_material
		var instance := MeshInstance3D.new()
		instance.mesh = mesh_of(scene)
		instance.material_override = material
		instance.position = vector(scene.object.position)
		instance.rotation = degrees(scene.object.rotation)
		instance.scale = vector(scene.object.scale)
		set_instance_values(instance, scene.object)
		var holder: Node = viewport
		if scene.has("parent"):
			var parent := Node3D.new()
			parent.position = vector(scene.parent.position)
			parent.rotation = degrees(scene.parent.rotation)
			parent.scale = vector(scene.parent.scale)
			viewport.add_child(parent)
			holder = parent
		holder.add_child(instance)
		for other in scene.get("others", []):
			var drawn := MeshInstance3D.new()
			drawn.mesh = instance.mesh
			drawn.material_override = material
			if other.has("shader"):
				drawn.material_override = ShaderMaterial.new()
				drawn.material_override.shader = load(other.shader)
			if other.has("material"):
				drawn.material_override = material_of(other.material)
			drawn.position = vector(other.object.position)
			drawn.rotation = degrees(other.object.rotation)
			drawn.scale = vector(other.object.scale)
			set_instance_values(drawn, other.object)
			holder.add_child(drawn)
		for entry in scene.get("lights", []):
			viewport.add_child(light_of(entry))
		for entry in scene.get("volumes", []):
			viewport.add_child(fog_volume_of(entry))
		if scene.has("fog") or scene.has("sky") or scene.has("tonemap") or scene.has("volumetric"):
			viewport.add_child(world_of(scene))`,
});

/** The shader file of the other object `other` of scene `index`, which has a source of its own. */
const otherShader = (index, other) => `mesh_${index}_${other}.gdshader`;

/** The fog shader file of the FogVolume `volume` of scene `index`. */
const volumeShader = (index, volume) => `mesh_${index}_volume_${volume}.gdshader`;

/** The files beside the main script, keyed by their names in the project. */
export function meshProjectFiles(scenes) {
  const files = viewportProjectFiles(FILES, scenes, (scene, index) => ({
    mesh: scene.mesh,
    object: scene.object,
    ...(scene.parent ? { parent: scene.parent } : {}),
    ...(scene.compressed ? { compressed: true } : {}),
    ...(scene.primitive ? { primitive: scene.primitive } : {}),
    ...(scene.fog ? { fog: scene.fog } : {}),
    ...(scene.sky ? { sky: scene.sky } : {}),
    ...(scene.lights ? { lights: scene.lights } : {}),
    ...(scene.material ? { material: scene.material } : {}),
    ...(scene.tonemap ? { tonemap: scene.tonemap } : {}),
    ...(scene.volumetric ? { volumetric: scene.volumetric } : {}),
    ...(scene.volumes
      ? {
          volumes: scene.volumes.map(({ source, ...entry }, volume) =>
            source ? { ...entry, shader: `res://${volumeShader(index, volume)}` } : entry
          ),
        }
      : {}),
    ...(scene.others
      ? {
          others: scene.others.map(({ object, source, material }, other) => ({
            object,
            ...(source ? { shader: `res://${otherShader(index, other)}` } : {}),
            ...(material ? { material } : {}),
          })),
        }
      : {}),
  }));
  const ownShaders = scenes.flatMap((scene, index) =>
    (scene.others ?? []).flatMap(({ source }, other) => (source ? [[otherShader(index, other), source]] : []))
  );
  const volumeShaders = scenes.flatMap((scene, index) =>
    (scene.volumes ?? []).flatMap(({ source }, volume) =>
      source ? [[volumeShader(index, volume), source]] : []
    )
  );
  return { ...files, ...Object.fromEntries(ownShaders), ...Object.fromEntries(volumeShaders) };
}

export const parseMeshOutput = (stdout) => parseViewportOutput(stdout, LINE_PREFIX);
