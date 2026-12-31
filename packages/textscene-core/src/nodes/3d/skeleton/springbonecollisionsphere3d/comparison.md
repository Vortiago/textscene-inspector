---
type: SpringBoneCollisionSphere3D
category: 3D
status: unimplemented
fixture: unit-spring-bone-collision-sphere-3d.tscn
# image: unit-spring-bone-collision-sphere-3d
visual: false
renders_as: nothing yet of its push on the spring bones, but its editor gizmo on its bone
---

# SpringBoneCollisionSphere3D

The sphere collider a SpringBoneSimulator3D consults while resolving its spring bones. The previewer runs no spring solver (ADR-0045), so the sphere guards nothing. It stands on its bone, carries its children and draws its editor gizmo.

## Linting

<!-- lint:begin SpringBoneCollisionSphere3D -->
Strict parsing format-checks these `SpringBoneCollisionSphere3D` properties, plus 4 inherited from SpringBoneCollision3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `inside` | true or false |  |
| `radius` | float >= 0 | warning below |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-springbonecollision3d-parent` (type-family match) | `springbonecollision3d-outside-springbonesimulator3d` | warning |
<!-- lint:end -->

`parser.ts` reads `radius` and `inside` beside the bone of the base. A `radius = wide` keeps the default.

## The seat

Under an active SpringBoneSimulator3D that is its parent, the sphere stands on its bone, as in Godot. `position_offset` turns with the bone and does not scale with it. `rotation_offset` turns the sphere on the spot. The pose is the one at the simulator's place among the modifiers, and a clip that moves the bone moves the sphere. A sphere with no bone, or under an inactive simulator, keeps its own transform. A node that reads the sphere, such as a RemoteTransform3D beneath it, reads the seat of the file pose.

## The gizmo

With the Gizmos toggle on, the sphere draws the gizmo of Godot's editor, selected or not. It has three circles in blue, or in a purple tone where `inside` is on. The lines never fade, and the scene in front hides them. The lines of the selected sphere are lighter and draw over everything (ADR-0056).

## Known limitations

- **Editor only** The gizmo draws for every sphere when the Gizmos toggle is on, which a capture keeps off.
- **Needs runtime** Godot's SpringBoneSimulator3D resolves its bones against this sphere each frame, but here the bones hold their rest pose.
- **Approximated** While a clip plays, a RemoteTransform3D under the sphere keeps the push of the file pose.
- **Approximated** A RemoteTransform3D under the sphere keeps its push from where another one put the sphere, before the simulator puts it back.
- **Approximated** The sphere does not follow a transform track that moves its simulator, or that moves the sphere itself off its bone.
