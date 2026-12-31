---
type: SpringBoneCollisionCapsule3D
category: 3D
status: unimplemented
fixture: unit-spring-bone-collision-capsule-3d.tscn
# image: unit-spring-bone-collision-capsule-3d
visual: false
renders_as: nothing yet of its push on the spring bones, but its editor gizmo on its bone
---

# SpringBoneCollisionCapsule3D

The capsule-shaped collider a SpringBoneSimulator3D consults while resolving its spring bones. The previewer runs no spring solver (ADR-0045), so the capsule guards nothing. It stands on its bone, carries its children and draws its editor gizmo.

## Linting

<!-- lint:begin SpringBoneCollisionCapsule3D -->
Strict parsing format-checks these `SpringBoneCollisionCapsule3D` properties, plus 4 inherited from SpringBoneCollision3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `height` | float >= 0 | warning below |
| `inside` | true or false |  |
| `radius` | float >= 0 | warning below |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-springbonecollision3d-parent` (type-family match) | `springbonecollision3d-outside-springbonesimulator3d` | warning |
| `valid-springbonecollisioncapsule3d-shape` | `springbonecollisioncapsule3d-radius-exceeds-half-height` | error |
<!-- lint:end -->

`parser.ts` reads `radius`, `height` and `inside` beside the bone of the base. Strict reports a `radius` past half of `height`. Godot's setters then rewrite the other property, in file order, and the parser does the same.

## The seat

Under an active SpringBoneSimulator3D that is its parent, the capsule stands on its bone, as in Godot. `position_offset` turns with the bone and does not scale with it. `rotation_offset` turns the capsule on the spot. The pose is the one at the simulator's place among the modifiers, and a clip that moves the bone moves the capsule. A capsule with no bone, or under an inactive simulator, keeps its own transform. A node that reads the capsule, such as a RemoteTransform3D beneath it, reads the seat of the file pose.

## The gizmo

With the Gizmos toggle on, the capsule draws the gizmo of Godot's editor, selected or not. It has two outlines, a ring at each end and four sides, in blue. They take a purple tone where `inside` is on. The lines never fade, and the scene in front hides them. The lines of the selected capsule are lighter and draw over everything (ADR-0056).

## Known limitations

- **Editor only** The gizmo draws for every capsule when the Gizmos toggle is on, which a capture keeps off.
- **Needs runtime** Godot's SpringBoneSimulator3D resolves its bones against this capsule each frame, but here the bones hold their rest pose.
- **Approximated** While a clip plays, a RemoteTransform3D under the capsule keeps the push of the file pose.
- **Approximated** A RemoteTransform3D under the capsule keeps its push from where another one put the capsule, before the simulator puts it back.
- **Approximated** The capsule does not follow a transform track that moves its simulator, or that moves the capsule itself off its bone.
