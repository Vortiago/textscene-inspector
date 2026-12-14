import { validateManifest } from './viewManifest.mjs';

/** Only validated paths, float bits and lens enums enter the bootstrap. Host operations are history. */
export function restoreScript(saved, quote) {
  validateManifest(saved);
  const { nodes, camera } = saved;
  const poses = nodes.map(({ path, local }) => `[${quote(path)}, ${quote(local)}]`);
  return `
func _saved_pose(bits: String) -> Transform3D:
	var columns := bits.hex_decode().to_vector3_array()
	return Transform3D(columns[0], columns[1], columns[2], columns[3])

func _restore_nodes(target: Node) -> bool:
	for entry in [${poses.join(', ')}]:
		var node := target.get_node_or_null(NodePath(entry[0])) as Node3D
		if node == null or (node != target and not target.is_ancestor_of(node)):
			return _capture_error("cannot restore Node3D at " + str(entry[0]))
		node.transform = _saved_pose(entry[1])
	return true

func _restore_camera(view: Viewport) -> bool:
	var camera := view.get_camera_3d()
	if camera == null:
		return _capture_error("missing Camera3D on replay")
	# Camera3D applies the offsets and the renderer corrects depth. Neither is baked into the pose.
	var lens := ${quote(camera.lens)}.hex_decode().to_float32_array()
	camera.transform = _saved_pose(${quote(camera.local)})
	camera.keep_aspect = ${camera.keepAspect}
	camera.fov = lens[0]
	camera.size = lens[1]
	camera.near = lens[2]
	camera.far = lens[3]
	camera.frustum_offset = Vector2(lens[4], lens[5])
	camera.h_offset = lens[6]
	camera.v_offset = lens[7]
	camera.projection = ${camera.projection}
	return true
`;
}
