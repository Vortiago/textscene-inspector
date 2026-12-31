---
type: SpringBoneCollisionPlane3D
category: 3D
status: unimplemented
fixture: unit-spring-bone-collision-plane-3d.tscn
# image: unit-spring-bone-collision-plane-3d
visual: false
renders_as: nothing yet of its push on the spring bones, but its editor gizmo on its bone
---

# SpringBoneCollisionPlane3D

An infinite plane that pushes a SpringBoneSimulator3D's bones back along its normal, +Y after the node's rotation. The previewer runs no spring solver (ADR-0045), so the plane pushes nothing. It stands on its bone, carries its children and draws its editor gizmo.

## Linting

<!-- lint:begin SpringBoneCollisionPlane3D -->
Strict parsing format-checks the inherited set (4 inherited from SpringBoneCollision3D, 17 inherited from Node3D, 10 inherited from Node); `SpringBoneCollisionPlane3D` declares none of its own. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-springbonecollision3d-parent` (type-family match) | `springbonecollision3d-outside-springbonesimulator3d` | warning |
<!-- lint:end -->

SpringBoneCollisionPlane3D binds no property of its own, so it registers the parser of SpringBoneCollision3D, which reads the bone and its offsets. A value that parser cannot read keeps the default.

## The seat

Under an active SpringBoneSimulator3D that is its parent, the plane stands on its bone, as in Godot. `position_offset` turns with the bone and does not scale with it. `rotation_offset` turns the plane on the spot. The pose is the one at the simulator's place among the modifiers, and a clip that moves the bone moves the plane. A plane with no bone, or under an inactive simulator, keeps its own transform. A node that reads the plane, such as a RemoteTransform3D beneath it, reads the seat of the file pose.

## The gizmo

With the Gizmos toggle on, the plane draws the gizmo of Godot's editor, selected or not. It has an arrow along the normal and a dashed square of one metre, in blue. The lines never fade, and the scene in front hides them. The lines of the selected plane are lighter and draw over everything (ADR-0056).

## Known limitations

- **Editor only** The gizmo draws for every plane when the Gizmos toggle is on, which a capture keeps off.
- **Needs runtime** Godot's SpringBoneSimulator3D pushes its bones off this plane each frame, but here the bones hold their rest pose.
- **Approximated** While a clip plays, a RemoteTransform3D under the plane keeps the push of the file pose.
- **Approximated** A RemoteTransform3D under the plane keeps its push from where another one put the plane, before the simulator puts it back.
- **Approximated** The plane does not follow a transform track that moves its simulator, or that moves the plane itself off its bone.
