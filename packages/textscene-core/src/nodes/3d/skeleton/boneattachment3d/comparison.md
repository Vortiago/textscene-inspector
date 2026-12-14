---
type: BoneAttachment3D
category: 3D
status: limitation
fixture: unit-bone-attachment-3d-follow.tscn
image: unit-bone-attachment-3d-follow
renders_as: nothing (a transform-only group whose children ride their bone)
---

# BoneAttachment3D

Sits on the global pose of one bone, so its children ride that bone. The skeleton is the
Skeleton3D that is its parent, or the node `external_skeleton` names under `use_external_skeleton`
(`bone_attachment_3d.cpp:128-142`). The index `bone_idx` at 0 or more wins. A negative one takes
the first bone `bone_name` names (`:113-126`).

An instancing file applies the five setters in file order. A valid index also sets the name.
An invalid index keeps the name for binding on tree entry. A name selects its bone on the
current skeleton (`bone_attachment_3d.cpp:117-119,178-214`). Turning off `override_pose`
resets that bone to its local rest (`skeleton_3d.cpp:908-914`).

The previewer seats the node on the bone pose over the live scene tree, after the modifiers and
the bone poses a clip writes. The scene API reads the seated local transform unless a relay writes it.
An unbound attachment keeps its own transform.

The same setters apply to an attachment imported from a GLB. It starts on its imported bone,
so an invalid name leaves it at the import pose. An attachment added by the scene can ride
a bone of the imported Skeleton3D by name or index. A driver writes to the same bone table
that poses the skinned mesh.

An external attachment can bind before its skeleton enters the tree. Each skeleton signals after
its children enter. A listener uses its skeleton's position when it receives the signal
(`bone_attachment_3d.cpp:299-311`, `skeleton_3d.cpp:296-301,347`). A modifier that copies a node
reads the position its attachment has at that update. Instance setters can leave the listener on
its earlier skeleton. On playback, that signal reads the current bone of the addressed skeleton
(`bone_attachment_3d.cpp:242-263,294-311`). When several tracks update those skeletons, the mixer
writes all bone tracks before the skeletons signal. A modifier or external rider that reads the
retargeted attachment sees the position it has when its own skeleton signals.

With `override_pose` on, the attachment writes its transform to the bone. An external attachment first
converts its global transform to skeleton space (`bone_attachment_3d.cpp:155-176`). The default paused
preview runs the queued transform changes and the skeleton updates they cause. A rider can carry another
driver, so a chain can take several updates to settle. A moving cycle shows the last skin and rider poses
at the reference capture frame. A rider can carry a RemoteTransform3D that moves an ordinary
parent or a second driver. The transform queue places the target and updates the bone from that position.

During bone-track playback, each skeleton runs its modifiers and then calls the connected attachments
in order. A rider connected before the driver sees the pose at that point in the signal. A later rider
and the skin see the written bone (`bone_attachment_3d.cpp:294-321`, `skeleton_3d.cpp:344-403`).
A rider can carry a driver on the same skeleton or on another one. On each draw the preview flushes
the queued driver transforms before the next bone-track sample. Holding a seek lets those transforms
settle across draws. An induced update runs the target modifier on the new bone pose and moves its
riders, even when the playhead stays at the same time. A carried RemoteTransform3D pushes its
target through the same transform queue, including a target that carries another driver. When the clip also
animates that target, a partial relay uses its current animated transform for the parts it keeps.
A self-driving cycle runs once per preview draw. Godot can also advance it on a physics tick.
Stopping preview playback restores the paused file pose.

## Linting

<!-- lint:begin BoneAttachment3D -->
Strict parsing format-checks these `BoneAttachment3D` properties, plus 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `bone_idx` | integer >= -1 | error below |
| `bone_name` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `external_skeleton` | NodePath("path/to/node") |  |
| `override_pose` | true or false |  |
| `use_external_skeleton` | true or false |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-boneattachment3d-skeleton` (type-family match) | `boneattachment3d-parent-not-skeleton3d` | warning |
|  | `boneattachment3d-external-skeleton-unset` | warning |
<!-- lint:end -->

The parser reads the five own properties. `bone_name` comes in as its plain text, `bone_idx` as an
int and the two flags as bools. The seat resolves the `external_skeleton` literal against the live
tree. Only strict still format-checks the lot, so a bad value here is an error rather than a
substitution.

## Known limitations

- Riders can differ when Godot continues processing a modifier chain on a skeleton configured to run while paused ([#2234](https://github.com/Vortiago/textscene-inspector/issues/2234)).
