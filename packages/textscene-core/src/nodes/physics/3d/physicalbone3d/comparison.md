---
type: PhysicalBone3D
category: 3D
status: limitation
fixture: unit-physical-bone-3d-joint.tscn
# image: unit-physical-bone-3d-joint
visual: false
renders_as: a transform group with a joint gizmo
---

# PhysicalBone3D

A physical bone connects a skeleton bone to its nearest ancestor with a physical body in the same simulator. It resolves bone names and parents from the scene's Skeleton3D or from the skeleton imported with a GLB. The previewer seats each body as Godot does on load. The seat is the skeleton's global transform times the bone's global pose times `body_offset`, with the scale and shear taken out. The joint draws at that seat with the joint offset applied.

Each body seats as it enters the tree. A body directly under a Skeleton3D seats through the skeleton's own simulator, which `animate_physical_bones` turns on and off. A body whose parent is neither a simulator of a skeleton nor a Skeleton3D keeps its stored transform. A node that reads the body, such as a RemoteTransform3D beneath it, reads the seat of the file pose.

An active simulator binds the first body of each bone and puts it back on its seat on each pass. That body seats on the pose at the simulator's place among the skeleton's modifiers. A modifier after the simulator does not move it, and a clip does. Any other body seats once, on the pose before any modifier.

A RemoteTransform3D that targets a body pushes it after its seat. The push stays on a body that no simulator resets, and an active simulator puts a bound body back on its seat.

## Linting

<!-- lint:begin PhysicalBone3D -->
Strict parsing format-checks these `PhysicalBone3D` properties, plus 6 inherited from PhysicsBody3D, 6 inherited from CollisionObject3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `angular_damp` | float >= 0 | error below |
| `angular_damp_mode` | enum 0-1 (COMBINE/REPLACE) | warning |
| `angular_velocity` | Vector3(x, y, z), or the Vector3i spelling Godot converts |  |
| `body_offset` | Transform3D(12 floats) |  |
| `bone_name` | quoted string or &"name" |  |
| `bounce` | float 0-1 | error |
| `can_sleep` | true or false |  |
| `custom_integrator` | true or false |  |
| `friction` | float 0-1 | error |
| `gravity_scale` | float |  |
| `joint_constraints/*` | joint-type-dependent constraint (float or bool — see PinJointData/ConeJointData/HingeJointData/SliderJointData/SixDOFJointData) |  |
| `joint_offset` | Transform3D(12 floats) |  |
| `joint_rotation` | Vector3(x, y, z), or the Vector3i spelling Godot converts |  |
| `joint_type` | enum 0-5 (NONE/PIN/CONE/HINGE/SLIDER/6DOF) | warning |
| `linear_damp` | float >= 0 | error below |
| `linear_damp_mode` | enum 0-1 (COMBINE/REPLACE) | warning |
| `linear_velocity` | Vector3(x, y, z), or the Vector3i spelling Godot converts |  |
| `mass` | float >= 0.01 | error at or below 0, warning below 0.01 |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-collisionobject3d-scale` (type-family match) | `collisionobject3d-non-uniform-scale` | warning |
| `valid-collisionobject3d` (type-family match) | `collisionobject3d-needs-collision-shape` | warning |
| `valid-physicalbone3d-collision-shape` | `physicalbone3d-joint-constraint-without-joint` | error |
|  | `physicalbone3d-joint-constraint-wrong-joint-type` | error |
<!-- lint:end -->

The lenient parser reads `bone_name`, the body and joint offsets, and the joint rotation. It applies `joint_constraints/…` keys to the current `joint_type` in file order and converts angles from degrees to radians. An unknown type draws no joint.

## Known limitations

- **Editor only** With Gizmos on, each bound joint draws in the joint colour, faint when unselected.
- **Needs runtime** Only a running game simulates the ragdoll.
- **Approximated** While a clip plays, a RemoteTransform3D under a body keeps the push of the file pose.
- **Approximated** A RemoteTransform3D under a body keeps its push from where the body stood before an active simulator resets it.
- **Approximated** A body does not follow a transform track that moves its skeleton or an ancestor.
