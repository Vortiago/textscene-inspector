/** Opt-in code of the reference bootstrap. The camera and the world keep their own compositors. */
export const VIEW_PROBE = `
# One slot between the two draw signals (rendering_server_default.cpp:208-222,436-450).
class ViewProbe extends CompositorEffect:
	var _target: RID
	var _lock := Mutex.new()
	var _begun := 0
	var _ended := 0
	var _matches := 0
	var _result := {}
	var _error := ""

	func _init(target: RID) -> void:
		_target = target
		effect_callback_type = EFFECT_CALLBACK_TYPE_POST_TRANSPARENT
		RenderingServer.frame_pre_draw.connect(_begin)
		RenderingServer.frame_post_draw.connect(_end)

	func _begin() -> void:
		_lock.lock()
		if _begun != _ended:
			_error = "overlapping capture draws"
		_begun += 1
		_matches = 0
		_result = {}
		_lock.unlock()

	func _end() -> void:
		_lock.lock()
		_ended += 1
		if _ended != _begun:
			_error = "unpaired capture draw"
		_lock.unlock()

	# Only value types leave the render thread. RenderData expires at the end of this call.
	func _render_callback(kind: int, data: RenderData) -> void:
		if kind != EFFECT_CALLBACK_TYPE_POST_TRANSPARENT:
			return
		var buffers := data.get_render_scene_buffers() as RenderSceneBuffersRD
		if buffers == null or buffers.get_render_target() != _target:
			return
		var scene := data.get_render_scene_data()
		var record := {
			"target": str(buffers.get_render_target().get_id()),
			"targetSize": size_of(buffers.get_target_size()),
			"internalSize": size_of(buffers.get_internal_size()),
			"views": scene.get_view_count(),
			"camera": pose(scene.get_cam_transform()),
			# Depth correction and any jitter are already included (render_scene_data_rd.cpp:40-45).
			"correctedProjection": projection(scene.get_cam_projection()),
		}
		_lock.lock()
		if _begun != _ended + 1:
			_error = "capture callback outside a draw"
		_matches += 1
		record["ordinal"] = _begun
		_result = record
		_lock.unlock()

	func finish() -> Dictionary:
		RenderingServer.frame_pre_draw.disconnect(_begin)
		RenderingServer.frame_post_draw.disconnect(_end)
		_lock.lock()
		var last := _result
		last["completed"] = _ended
		last["callbacks"] = _matches
		last["rootTarget"] = str(_target.get_id())
		if _error != "":
			last["error"] = _error
		_lock.unlock()
		return last

	# Godot stores these columns as single precision floats. Keep the exact bits, including signed zero.
	static func pose(value: Transform3D) -> String:
		var b := value.basis
		return PackedVector3Array([b.x, b.y, b.z, value.origin]).to_byte_array().hex_encode()

	static func projection(value: Projection) -> String:
		return PackedVector4Array([value.x, value.y, value.z, value.w]).to_byte_array().hex_encode()

	static func size_of(value: Vector2i) -> Array:
		return [value.x, value.y]

var _probe: ViewProbe
var _measured_camera: Camera3D
var _settled := false

func _capture_error(reason: String) -> bool:
	printerr("Forward+ capture: ", reason)
	_refused = true
	return false

func _begin_capture(view: Viewport) -> bool:
	if view != get_tree().root or view.use_xr:
		return _capture_error("expected a mono root viewport")
	if RenderingServer.get_current_rendering_method() != "forward_plus" or RenderingServer.get_current_rendering_driver_name() != "vulkan":
		return _capture_error("expected Forward+ on Vulkan")
	var camera := view.get_camera_3d()
	if camera == null:
		return _capture_error("missing root Camera3D")
	if camera.compositor != null:
		return _capture_error("the camera already has a compositor")
	# WorldEnvironment installs its compositor on the shared world (world_environment.cpp:98-104).
	for environment in view.find_children("*", "WorldEnvironment", true, false):
		if environment.compositor != null and environment.get_viewport().find_world_3d() == view.find_world_3d():
			return _capture_error("the world already has a compositor")
	_measured_camera = camera
	_probe = ViewProbe.new(RenderingServer.viewport_get_render_target(view.get_viewport_rid()))
	var compositor := Compositor.new()
	compositor.compositor_effects = [_probe]
	camera.compositor = compositor
	return true

func _finish_capture(view: Viewport, target: Node, paths: Array, path: String) -> void:
	var draw := _probe.finish()
	var camera := _measured_camera
	camera.compositor = null
	_measured_camera = null
	_probe = null
	if not _settled or view.get_camera_3d() != camera:
		_capture_error("the view did not settle or the active camera changed")
		return
	var nodes := []
	for requested in paths:
		var node := target.get_node_or_null(NodePath(requested)) as Node3D
		if node == null or (node != target and not target.is_ancestor_of(node)):
			_capture_error("expected a Node3D at " + requested)
			return
		nodes.append({"path": requested, "local": ViewProbe.pose(node.transform), "global": ViewProbe.pose(node.global_transform)})
	var lens := PackedFloat32Array([camera.fov, camera.size, camera.near, camera.far, camera.frustum_offset.x, camera.frustum_offset.y, camera.h_offset, camera.v_offset])
	var selected := camera == target or target.is_ancestor_of(camera)
	var file := FileAccess.open(path, FileAccess.WRITE)
	if file == null:
		_capture_error("could not save measured state")
		return
	file.store_string(JSON.stringify({
		"revision": Engine.get_version_info().hash,
		"draw": draw,
		"viewport": {
			"size": ViewProbe.size_of(Vector2i(view.get_visible_rect().size)),
			"msaa": view.msaa_3d, "screenSpaceAA": view.screen_space_aa, "taa": view.use_taa,
			"scaling": view.scaling_3d_mode, "scale": PackedFloat32Array([view.scaling_3d_scale]).to_byte_array().hex_encode(),
		},
		"camera": {
			"path": str(target.get_path_to(camera)) if selected else null,
			"local": ViewProbe.pose(camera.transform),
			"global": ViewProbe.pose(camera.global_transform),
			"adjusted": ViewProbe.pose(camera.get_camera_transform()),
			"projection": camera.projection, "keepAspect": camera.keep_aspect,
			"lens": lens.to_byte_array().hex_encode(),
			"rawProjection": ViewProbe.projection(camera.get_camera_projection()),
		},
		"nodes": nodes,
	}))
	file.close()
`;
