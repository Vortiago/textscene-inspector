extends SceneTree

const GENERATE_TANGENT_ARRAYS := 8
const FORCE_DISABLE_MESH_COMPRESSION := 64
## The scene importer's default `lods/normal_merge_angle` (resource_importer_scene.cpp:2619).
const NORMAL_MERGE_ANGLE := 20.0


func _vertices(arrays: Array) -> Dictionary:
	var uvs = arrays[Mesh.ARRAY_TEX_UV]
	return {
		"positions": Array(arrays[Mesh.ARRAY_VERTEX]).map(func(v: Vector3) -> Array: return [v.x, v.y, v.z]),
		"normals": Array(arrays[Mesh.ARRAY_NORMAL]).map(func(n: Vector3) -> Array: return [n.x, n.y, n.z]),
		"uvs": Array(uvs).map(func(uv: Vector2) -> Array: return [uv.x, uv.y]) if uvs else [],
	}


func _lods(mesh: ImporterMesh, surface: int) -> Array:
	var lods := []
	for lod in mesh.get_surface_lod_count(surface):
		lods.append({
			"distance": mesh.get_surface_lod_size(surface, lod),
			"indices": Array(mesh.get_surface_lod_indices(surface, lod)),
		})
	return lods


func _init() -> void:
	var result := {}
	for file in OS.get_cmdline_user_args():
		var state := GLTFState.new()
		GLTFDocument.new().append_from_file(file, state, GENERATE_TANGENT_ARRAYS | FORCE_DISABLE_MESH_COMPRESSION)
		var mesh: ImporterMesh = state.get_meshes()[0].mesh
		mesh.generate_lods(NORMAL_MERGE_ANGLE, 0.0, [])
		result[file.get_file()] = {"vertices": _vertices(mesh.get_surface_arrays(0)), "lods": _lods(mesh, 0)}
	print(JSON.stringify(result))
	quit()
