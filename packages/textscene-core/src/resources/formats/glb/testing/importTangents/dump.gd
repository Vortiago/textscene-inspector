# Prints the tangents Godot's glTF import gives each glb named on the command line, as JSON on one line.
# godot --headless -s dump.gd -- <file.glb>...
extends SceneTree

const GENERATE_TANGENT_ARRAYS := 8
const FORCE_DISABLE_MESH_COMPRESSION := 64


func _vertices(arrays: Array) -> Array:
	var rows := []
	var tangents: PackedFloat32Array = arrays[Mesh.ARRAY_TANGENT]
	for vertex in arrays[Mesh.ARRAY_VERTEX].size():
		var position: Vector3 = arrays[Mesh.ARRAY_VERTEX][vertex]
		var uv: Vector2 = arrays[Mesh.ARRAY_TEX_UV][vertex] if arrays[Mesh.ARRAY_TEX_UV] else Vector2()
		var tangent := Array(tangents.slice(vertex * 4, vertex * 4 + 4)) if tangents else []
		rows.append({"position": [position.x, position.y, position.z], "uv": [uv.x, uv.y], "tangent": tangent})
	return rows


func _init() -> void:
	var result := {}
	for file in OS.get_cmdline_user_args():
		var state := GLTFState.new()
		GLTFDocument.new().append_from_file(file, state, GENERATE_TANGENT_ARRAYS | FORCE_DISABLE_MESH_COMPRESSION)
		var mesh: ArrayMesh = state.get_meshes()[0].mesh.get_mesh()
		var base := mesh.surface_get_arrays(0)
		var shapes := mesh.surface_get_blend_shape_arrays(0).map(
			func(shape: Array) -> Array: return Array(shape[Mesh.ARRAY_TANGENT]) if shape[Mesh.ARRAY_TANGENT] else []
		)
		result[file.get_file()] = {"vertices": _vertices(base), "shapeTangents": shapes}
	print(JSON.stringify(result))
	quit()
