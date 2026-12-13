extends SceneTree

# One Forward+ shadow object is a mesh in a split. Batching can put several in one draw.
func _initialize() -> void:
	measure.call_deferred()


func objects() -> int:
	return root.get_render_info(Viewport.RENDER_INFO_TYPE_SHADOW, Viewport.RENDER_INFO_OBJECTS_IN_FRAME)


func measure() -> void:
	var scene := (load("res://casters.tscn") as PackedScene).instantiate()
	root.add_child(scene)
	for frame in range(5):
		await RenderingServer.frame_post_draw
	var together := objects()
	var meshes: Array[MeshInstance3D] = []
	for node in scene.get_children():
		if node is MeshInstance3D:
			if node.name != "Caster%d" % meshes.size():
				printerr("Unexpected caster order")
				quit(1)
				return
			meshes.append(node)
			node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	await RenderingServer.frame_post_draw
	await RenderingServer.frame_post_draw
	if objects() != 0:
		printerr("Unexpected shadow objects with all casters off")
		quit(1)
		return

	var counts := []
	for mesh in meshes:
		mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		# The render thread can still report the previous frame on the first draw.
		await RenderingServer.frame_post_draw
		await RenderingServer.frame_post_draw
		counts.append(objects())
		mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

	var size := root.get_texture().get_size()
	print("shadow-casters ", JSON.stringify({
		"version": Engine.get_version_info().string,
		"method": RenderingServer.get_current_rendering_method(),
		"adapter": RenderingServer.get_video_adapter_name(),
		"size": [size.x, size.y],
		"objects": together,
		"counts": counts,
	}))
	quit()
