const RIGID = `{
"aabb": AABB(-6, -0.9, 0, 0.8000002, 0.8, 1e-05),
"format": 34359738369,
"primitive": 3,
"vertex_count": 3,
"vertex_data": PackedByteArray("AADAwGZmZr8AAAAAAADAwMjMzL0AAAAAZmamwGZmZr8AAAAA")
}`;

const POSED = `{
"aabb": AABB(-6, 0.1, 0, 0.8000002, 0.8, 1e-05),
"bone_aabbs": [AABB(-6, 0.1, 0, 0.8000002, 0.8, 1e-05)],
"format": 34359741441,
"primitive": 3,
"skin_data": PackedByteArray("AAAAAAAAAAD//wAAAAAAAAAAAAAAAAAA//8AAAAAAAAAAAAAAAAAAP//AAAAAAAA"),
"vertex_count": 3,
"vertex_data": PackedByteArray("AADAwM3MzD0AAAAAAADAwGdmZj8AAAAAZmamwM3MzD0AAAAA")
}`;

const OUTGROWN = `{
"aabb": AABB(-6, 0.1, 0, 0.8000002, 0.8, 1e-05),
"bone_aabbs": [AABB(0, 0, 0, -1, -1, -1), AABB(0, 0, 0, -1, -1, -1), AABB(-6, 0.1, 0, 0.8000002, 0.8, 1e-05)],
"format": 34359741441,
"primitive": 3,
"skin_data": PackedByteArray("AgAAAAAAAAD//wAAAAAAAAIAAAAAAAAA//8AAAAAAAACAAAAAAAAAP//AAAAAAAA"),
"vertex_count": 3,
"vertex_data": PackedByteArray("AADAwM3MzD0AAAAAAADAwGdmZj8AAAAAZmamwM3MzD0AAAAA")
}`;

/** Godot 4.6.3 saved three surfaces at x = -6. The upper triangle can bind to joint 0 or missing joint 2. */
export function mixedSkinScene(x = 6, bound = true, skipped?: 'first' | 'last'): string {
  const pair =
    skipped === 'first' ? [OUTGROWN, POSED] : skipped === 'last' ? [POSED, OUTGROWN] : [RIGID, POSED];
  return `[gd_scene format=4]

[sub_resource type="ArrayMesh" id="Triangles"]
_surfaces = [${pair.join(', ')}]

[node name="Root" type="Node3D"]

[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "Joint"
bones/0/parent = -1
bones/0/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
bones/0/position = Vector3(${x}, 0, 0)
bones/0/rotation = Quaternion(0, 0, 0, 1)
bones/0/scale = Vector3(1, 1, 1)

[node name="Mesh" type="MeshInstance3D" parent="."]
mesh = SubResource("Triangles")
skeleton = NodePath("${bound ? '../Rig' : ''}")
`;
}
