extends SceneTree

## Writes lodSphere.tres, a SphereMesh with Godot's LODs saved as an ArrayMesh, and lodSphere.godot.json, its LODs.


func _init() -> void:
	var directory: String = OS.get_cmdline_user_args()[0]
	var sphere := SphereMesh.new()
	sphere.radial_segments = 12
	sphere.rings = 6
	var mesh := ImporterMesh.new()
	mesh.add_surface(Mesh.PRIMITIVE_TRIANGLES, sphere.get_mesh_arrays())
	mesh.generate_lods(20.0, 0.0, [])
	var lods := []
	for lod in mesh.get_surface_lod_count(0):
		lods.append({"edgeLength": mesh.get_surface_lod_size(0, lod), "indices": Array(mesh.get_surface_lod_indices(0, lod))})
	ResourceSaver.save(mesh.get_mesh(), directory.path_join("lodSphere.tres"))
	FileAccess.open(directory.path_join("lodSphere.godot.json"), FileAccess.WRITE).store_string(JSON.stringify({"lods": lods}) + "\n")
	quit()
