# Driver gaps are `unimplemented`, not `linter-only`

- Status: Accepted (2026-10-02). Amended on 2026-10-22 by the gizmo amendment below.
- Related: ADR-0008 (invisible render intent: `transform-only` stays the claim that
  the node's own geometry is nil), ADR-0005 (physics bodies are transform-only by
  design, not by omission), ADR-0031 (resource slices share the status vocabulary).

## Context

`linter-only` on a comparison sheet claims the node's runtime effect is nil: it
draws nothing and moves nothing, so there is no render to assess. Skeleton
modifiers, IK solvers, the XR pose writers (`XRBodyModifier3D`,
`XRHandModifier3D`, `OpenXRHand`), the blend-shape writer `XRFaceModifier3D`,
the XR render-model nodes, `Skeleton2D`, `ShaderGlobalsOverride`
and RemoteTransform all claimed it.
Each has a real Godot runtime effect: a `SkeletonModifier3D` feeds bone poses
through `Skeleton3D::_process_modifiers` (`skeleton_3d.cpp:1166`), a
`RemoteTransform3D` relays its transform on each transform change
(`remote_transform_3d.cpp`, `_update_remote`), and an `OpenXRRenderModel`
mounts a child scene (`openxr_render_model.cpp:72`, `add_child`). Calling those
nil-effect was a false claim, and the taxonomy forced it: a gap had no legal
combination, because `transform-only` plus `unimplemented` is refused, so a
mislabel could only land on `linter-only`.

## Decision

**The status axis is completeness of the node's runtime effect, not geometry.**
Geometry decides only the finished nil case.

| Godot effect | Previewer | Registration | Sheet status |
| --- | --- | --- | --- |
| Draws | draws | `draws` (default) | `done` / `limitation` / `unreviewed` |
| Drives, driving implemented | drives | `transform-only` (+ `scenePass`) | `done` / `limitation` |
| Draws or drives, missing | gap | `pending` (base kept, badge shows gap) | `unimplemented` |
| Nil (no geometry, no drive) | nil | `transform-only`, no `scenePass` | `linter-only` |

`unimplemented` widens to "Godot has a runtime effect for it, own draw or
driving, and the previewer does not implement it yet". `linter-only` keeps
"runtime effect genuinely nil". A driver gap registers `pending` on its base
component, so `visible`, the workspace split and every golden are unchanged; only
the badge moves to the gap. Guards in `sheets.test.mjs` hold the line. A type
in `runtimeEffectNodes.data.mjs` (every driver and self-drawing type, each with
its engine cite) must meet its sheet and may not claim `linter-only`. It may
register `transform-only` only with an implemented drive: a `scenePass`, or a
driver component of its own (AnimationPlayer, AnimationTree). A registration
carrying a `scenePass` may not claim `linter-only` either. Every
`SkeletonModifier3D` and `SpringBoneCollision3D` type in `node-catalog.json`
must be in the ledger, so a new subclass cannot drop out of it.

## Considered Options

- **A new status value** (`driver-gap`): rejected. It duplicates `unimplemented`
  one axis over, and the gallery, nav and rollup all key off the five existing
  values.
- **Keep `transform-only` on the gaps and only fix the sheets**: rejected. The
  registry's `rendersOwnVisual` reads the intent, and the outliner badge is the
  user-visible half of the honesty; a `transform-only` registration says
  "complete while invisible" (ADR-0008), which is the claim under repair.
- **Treat session-fed draws and drives as nil-effect**: rejected for what a
  session makes a node do to the scene, write bone poses or mount a model. The
  absence here is a missing implementation, the same shape as the XR composition
  layers already marked `unimplemented`. A session that updates only a node's
  own transform is the keep-list below, not a drive of another node.

## Consequences

The ledger of runtime effects is `runtimeEffectNodes.data.mjs`: a type absent
from it claims a nil effect. Deliberate exclusions keep `linter-only`, because
the previewer's contract says their effect is nil here, not missing: physics
bodies, `PhysicalBone2D`/`PhysicalBone3D` ragdoll physics (ADR-0005
settled these as transform-only by design), navigation nodes, `OccluderInstance3D`, and `Bone2D` (the
bone `Skeleton2D` moves, not a driver itself). The XR trackers (`XRNode3D`,
`XRController3D`, `XROrigin3D`, `XRAnchor3D`) stay too: a session updates only
their own transform, their children ride the normal hierarchy the previewer
renders, and they drive no other node. `BoneAttachment3D` also writes only its
own transform, but from a bone pose the scene file already holds, with no
session, so following that pose is a drive the previewer can run and has not.
`RemoteTransform2D`/`3D` are the middle row: the relay is implemented once at
load, so their sheets move to `limitation`, not to a gap. `SpringArm3D` places its
children only outside the editor (`spring_arm_3d.cpp:39`), and the previewer
shows the editor pose, as it does for a physics body. So it is no gap and is not in
the ledger: it registers as a drawing type for its length gizmo, and its sheet is `limitation`
with a **Needs runtime** line.

## Amendment: a nil-effect type with an editor gizmo

`VisibleOnScreenNotifier3D` and `VisibleOnScreenEnabler3D` have no runtime effect on the screen, and
Godot's editor draws a box gizmo for them (`visible_on_screen_notifier_3d_gizmo_plugin.cpp:149-194`).
A node whose own drawing is its editor gizmo registers a component that draws, with no `renderIntent`,
as `Marker3D` does (ADR-0056). Its sheet is not `linter-only`, because that status needs a
`transform-only` registration. A gizmo is not the Godot effect of a node, so a gizmo changes no
`pending` registration and no `unimplemented` sheet: `ReflectionProbe`, `VoxelGI`, `FogVolume` and the
particle emitters keep the intent and the status their effect has.

`PinJoint3D`, `ConeTwistJoint3D`, `HingeJoint3D`, `SliderJoint3D` and `Generic6DOFJoint3D` draw the Joint3D editor gizmo (`joint_3d_gizmo_plugin.cpp`) the same
way: each registers a component of its own that wraps `Node3D` and adds the gated gizmo, and each sheet
is `limitation` with an **Editor only** line and a **Needs runtime** line for the joint simulation.

`PinJoint2D`, `GrooveJoint2D`, `DampedSpringJoint2D`, `RayCast2D`, `ShapeCast2D` and `CollisionPolygon2D` draw a
shape drawing in their own `NOTIFICATION_DRAW` (`pin_joint_2d.cpp:42`, `ray_cast_2d.cpp:166`,
`collision_polygon_2d.cpp:126`). Each registers a component of its own that draws it as the node's pixels, and
each sheet has an **Editor only** line. The sheets of the joints and the casts are `limitation`, with a
**Needs runtime** line for what only the simulation decides. No Godot joint draws nothing, so no joint keeps
`linter-only`.

`VisibleOnScreenNotifier2D`, `VisibleOnScreenEnabler2D` and `RootMotionView` follow the same rule. Each draws
an overlay from its own code in the editor alone (`visible_on_screen_notifier_2d.cpp:111-115`,
`root_motion_view.cpp:88-166`), so each registers a component that draws, and its sheet is `limitation` with an
**Editor only** line.

## Amendment: BackBufferCopy drives the screen readers after it

`BackBufferCopy` draws nothing, and it sets the back buffer that each later `hint_screen_texture`
read of its canvas reads (`renderer_canvas_render_rd.cpp:762-769`). That is a runtime effect, so it
is in the ledger as a driver. Its component lists its copy with the canvas pass, and its sheet
compares it on a golden.
