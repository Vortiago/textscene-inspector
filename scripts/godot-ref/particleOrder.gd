extends Node3D


func _ready() -> void:
	var args := OS.get_cmdline_user_args()
	var ordered := _needs_order(args[0], args[1])
	var answer := FileAccess.open(args[2], FileAccess.WRITE)
	if answer == null:
		get_tree().quit(1)
		return
	answer.store_string(str(ordered))
	answer.close()
	get_tree().quit()


func _needs_order(scene: String, mode: String) -> bool:
	var seen := {}
	var pending: Array[String] = [scene]
	while not pending.is_empty():
		var path: String = pending.pop_back()
		if seen.has(path):
			continue
		seen[path] = true
		if not path.begins_with("res://"):
			return true
		match path.get_extension().to_lower():
			"scn", "res", "pck", "gdextension":
				return true
			"cs", "gdc":
				if mode != "game":
					return true
			"gd":
				if mode == "runtime" or (mode == "editor" and _contains(path, ["@tool"])):
					return true
			"tscn", "tres", "escn":
				var markers: Array[String] = ["sub_emitter"]
				if mode != "game":
					markers.append("@tool" if mode == "editor" else "GDScript")
				if _contains(path, markers):
					return true
				for dependency in ResourceLoader.get_dependencies(path):
					pending.append(_resolve(dependency, path))
	return false


# resource_format_text.cpp:949-973
func _resolve(dependency: String, source: String) -> String:
	var fields := dependency.split("::", true, 2)
	var path := fields[0]
	if path.begins_with("uid://"):
		var id := ResourceUID.text_to_id(path)
		if ResourceUID.has_id(id):
			return ResourceUID.get_id_path(id)
		if fields.size() != 3:
			return ""
		path = fields[2]
	if path.is_relative_path():
		path = source.get_base_dir().path_join(path)
	return path.simplify_path()


# A packed mesh can occupy a single line much larger than the rest of the scene.
func _contains(path: String, markers: Array[String]) -> bool:
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		return true
	var overlap := 0
	for marker in markers:
		overlap = maxi(overlap, marker.length() - 1)
	var tail := ""
	while file.get_position() < file.get_length():
		var chunk := file.get_buffer(65536)
		if chunk.is_empty():
			return true
		var text := tail + chunk.get_string_from_ascii()
		for marker in markers:
			if text.contains(marker):
				return true
		tail = text.right(overlap)
	return false
