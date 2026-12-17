---
type: LimitAngularVelocityModifier3D
category: 3D
status: limitation
fixture: unit-limit-angular-velocity-modifier-3d.tscn
# image: unit-limit-angular-velocity-modifier-3d
visual: false
renders_as: a rotation speed limit on the bones of the parent Skeleton3D
---

# LimitAngularVelocityModifier3D

While a clip plays, the bones in each chain turn toward their animated pose at up to `max_angular_velocity` radians per second. With `exclude` on, the limit applies to every bone outside the chains instead. The mesh and its bone attachments follow the same pose. Pausing holds that pose. A still frame or a scrub starts at the current rotation, so the limiter changes nothing in the fixture.

## Linting

<!-- lint:begin LimitAngularVelocityModifier3D -->
Strict parsing format-checks these `LimitAngularVelocityModifier3D` properties, plus 2 inherited from SkeletonModifier3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `chain_count` | integer >= 0 | error below |
| `chains/#/*` | LimitAngularVelocityModifier3D chain |  |
| `exclude` | true or false |  |
| `joint_count` | any value (no format constraint) |  |
| `joints/#/*` | read-only (derived from LimitAngularVelocityModifier3D's per-chain root_bone and end_bone) |  |
| `max_angular_velocity` | float >= -0.0001 | warning below |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-skeletonmodifier3d-parent` (type-family match) | `skeletonmodifier3d-parent-not-skeleton3d` | warning |
| `valid-limitangularvelocitymodifier3d-chain-indices` (type-family match) | `limitangularvelocitymodifier3d-chain-index-out-of-range` | error |
<!-- lint:end -->

The lenient parser ignores a negative `chain_count`, keeps a negative `max_angular_velocity` and ignores writes to the derived `joints/<i>/` keys.

## Known limitations

- **Needs runtime** Godot advances the limiter from the first process frame, while the previewer waits for the user to start a clip.
- **Needs runtime** A skeleton with no bone track in the playing clip stays at its still pose.
- **Approximated** A modifier that reads a target moved by a transform track can still see its file position.
- **Not drawn** A limiter under a Skeleton3D inside an instanced GLB has no effect.
