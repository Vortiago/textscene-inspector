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
	# Native node classes need no external resource in the scene.
	if not GDExtensionManager.get_loaded_extensions().is_empty():
		return true
	var script_classes := {}
	for entry in ProjectSettings.get_global_class_list():
		script_classes[entry["class"]] = entry["path"]
	var markers: Array[String] = ["sub_emitter", "GDScript"]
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
			"scn", "res", "pck", "gdextension", "cs", "gdc":
				return true
			"gd":
				if _can_run_on_load(path, mode, script_classes):
					return true
			"tscn", "tres", "escn":
				if _contains(path, markers):
					return true
				for dependency in ResourceLoader.get_dependencies(path):
					pending.append(_resolve(dependency, path))
			_:
				if _opaque(path):
					return true
	return false


# gdscript_parser.h:1634-1637
func _can_run_on_load(path: String, mode: String, script_classes: Dictionary) -> bool:
	if mode == "runtime":
		return true
	var code := FileAccess.get_file_as_string(path)
	if mode == "editor" and code.contains("@tool"):
		return true
	# char_utils.h:59-65
	var identifiers := RegEx.create_from_string(r"extends\s+(\p{XID_Continue}*)|\p{XID_Continue}+")
	var offset := 0
	while offset < code.length():
		var entry := identifiers.search(code, offset)
		if entry == null:
			break
		offset = entry.get_end()
		if entry.get_start(1) >= 0:
			var parent := entry.get_string(1)
			if parent.is_empty() or not ClassDB.class_exists(parent):
				return true
			continue
		var identifier := entry.get_string()
		# Constructors and helpers can run before the preview detaches scripts.
		match identifier:
			"_init", "sub_emitter", "set_sub_emitter", "RenderingServer":
				return true
			"load", "preload", "ResourceLoader", "GDScript":
				return true
		if script_classes.has(identifier) and script_classes[identifier] != path:
			return true
	return false


# resource_format_binary.cpp:988-999
func _opaque(path: String) -> bool:
	var sidecar := path + ".import"
	if FileAccess.file_exists(sidecar):
		var settings := ConfigFile.new()
		if settings.load(sidecar) != OK:
			return true
		if not str(settings.get_value("params", "import_script/path", "")).is_empty():
			return true
		var type := StringName(settings.get_value("remap", "type", ""))
		for base in [&"PackedScene", &"Animation", &"AnimationLibrary", &"Script"]:
			if ClassDB.is_parent_class(type, base):
				return true
		return type == &"Resource" or not ClassDB.class_exists(type)
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		return FileAccess.file_exists(path)
	return file.get_buffer(4).get_string_from_ascii() in ["RSRC", "RSCC"]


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
