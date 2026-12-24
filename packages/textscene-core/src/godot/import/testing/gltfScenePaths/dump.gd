# Prints the scene Godot's importer builds for each glb in res://, as JSON on one line.
# Run from the project that measure.mjs writes: godot --headless --path . -s dump.gd
extends SceneTree


# The texts a scene file stores for the node, but for the resources and the bones, which `bones` lists.
func _values(node: Node3D) -> Dictionary:
	var values := {}
	for property in node.get_property_list():
		if not property.usage & PROPERTY_USAGE_STORAGE or property.name.begins_with("bones/"):
			continue
		var value = node.get(property.name)
		var class_default = ClassDB.class_get_property_default_value(node.get_class(), property.name)
		if value == null or value is Object or value == class_default:
			continue
		values[property.name] = var_to_str(value)
	return values


func _describe(root: Node, node: Node) -> Dictionary:
	var entry := {"path": str(root.get_path_to(node)), "type": node.get_class()}
	if node is Skeleton3D:
		var bones := []
		for bone in node.get_bone_count():
			bones.append(node.get_bone_name(bone))
		entry["bones"] = bones
	if node is BoneAttachment3D:
		entry["bone"] = node.bone_name
	elif node is Node3D:
		entry["values"] = _values(node)
	return entry


func _walk(root: Node, node: Node, out: Array) -> void:
	for child in node.get_children():
		out.append(_describe(root, child))
		_walk(root, child, out)


func _init() -> void:
	var result := {}
	var directory := DirAccess.open("res://")
	for file in directory.get_files():
		if not file.ends_with(".glb"):
			continue
		var root: Node3D = load("res://" + file).instantiate()
		var nodes := []
		_walk(root, root, nodes)
		result[file] = {"isRootVisible": root.visible, "nodes": nodes}
		root.free()
	print(JSON.stringify(result))
	quit()
