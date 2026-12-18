extends SceneTree

const GENERATE_TANGENT_ARRAYS := 8
const FORCE_DISABLE_MESH_COMPRESSION := 64
## The scene importer's default `lods/normal_merge_angle` (resource_importer_scene.cpp:2619).
const NORMAL_MERGE_ANGLE := 20.0


func _vertices(arrays: Array) -> Dictionary:
	var normals = arrays[Mesh.ARRAY_NORMAL]
	var uvs = arrays[Mesh.ARRAY_TEX_UV]
	var colors = arrays[Mesh.ARRAY_COLOR]
	return {
		"positions": Array(arrays[Mesh.ARRAY_VERTEX]).map(func(v: Vector3) -> Array: return [v.x, v.y, v.z]),
		"normals": Array(normals).map(func(n: Vector3) -> Array: return [n.x, n.y, n.z]) if normals else [],
		"uvs": Array(uvs).map(func(uv: Vector2) -> Array: return [uv.x, uv.y]) if uvs else [],
		"colors": Array(colors).map(func(c: Color) -> Array: return [c.r, c.g, c.b, c.a]) if colors else [],
	}


## The skin's rest pose as the scene importer passes it (resource_importer_scene.cpp:2569-2599).
func _skinned_pose_transforms(state: GLTFState) -> Array:
	if state.get_skins().is_empty():
		return []
	var scene := GLTFDocument.new().generate_scene(state)
	var instance: Node = scene.find_children("*", "ImporterMeshInstance3D", true, false)[0]
	var skin: Skin = instance.skin
	var skeleton: Skeleton3D = instance.get_node(instance.skeleton_path)
	var poses := []
	for bind in skin.get_bind_count():
		var bone := skeleton.find_bone(skin.get_bind_name(bind))
		if skin.get_bind_name(bind).is_empty():
			bone = skin.get_bind_bone(bind)
		poses.append(skeleton.get_bone_global_pose(bone) * skin.get_bind_pose(bind))
	scene.free()
	return poses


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
		mesh.generate_lods(NORMAL_MERGE_ANGLE, 0.0, _skinned_pose_transforms(state))
		result[file.get_file()] = {"vertices": _vertices(mesh.get_surface_arrays(0)), "lods": _lods(mesh, 0)}
	print(JSON.stringify(result))
	quit()
