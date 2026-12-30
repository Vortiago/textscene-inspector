# Non-visual nodes render as invisible transform-only groups; no viewport placeholder

- Status: Accepted. Partly amended by ADR-0018 and ADR-0056, by the Label3D parity amendment, by the
  render-intent split amendment, by the parent-space amendment and by ADR-0045 (all below).
- Generalises ADR-0005 (physics bodies as transform-only groups).
- Related: ADR-0006 (viewport-mode seam, `showCollisions` toggle).
- Supersedes the visible grey-box placeholder of `GenericNodeFallback`.

## Context

`GenericNodeFallback` (`r3f/internal/generic-node-fallback/Component.tsx`) drew a
semi-transparent grey cube **plus** a floating `Type: Name` text label for every node type with
no registered render component. The unregistered 3D types were `CharacterBody3D`, `RigidBody3D`,
`Skeleton3D`, `Path3D` and `PathFollow3D`. None of them draw anything in this
previewer, so a scene with several of them filled with grey boxes and overlapping labels. ADR-0005
declared `RigidBody3D`/`CharacterBody3D` transform-only, but only `StaticBody3D`/`Area3D` were
registered that way. `Label3D` rasterises text onto a plane in the 3D scene, which adds to the noise.

## Decision

The render contract has **two outcomes**, and "renders nothing" is an explicit render intent, not an
accident of a missing registration:

1. **Visible renderer**, or **invisible transform-only group**: a `<group>` that positions its children
   and draws nothing itself. There is no third "placeholder" outcome. The grey cube and its always-on
   label are removed.
2. **Known non-visual types**, whose runtime output is empty by nature: physics bodies (`StaticBody3D`,
   `RigidBody3D`, `CharacterBody3D`, `Area3D`), `Skeleton3D`, `Path3D` and `PathFollow3D`. They render
   as transform-only groups that reuse the Node3D transform parse (per ADR-0005), beside
   `Node3D`/`Node2D`. The physics bodies and `Skeleton3D` register `renderIntent: 'transform-only'`
   (see the render-intent split amendment). `Path3D` and `PathFollow3D` have gizmos
   (ADR-0056).
3. **Not-implemented types** also render as invisible transform-only groups: children still show, and
   the node itself draws nothing. Where Godot draws something at runtime that the previewer does not
   draw yet, the type registers `renderIntent: 'pending'`, never `'transform-only'`. The `SceneTreeViewer`, which lists every node with its type, is where an
   unsupported type is discoverable. The viewport stays clean.
4. **In-viewport text** (`Label3D` and any node-drawn text) is gated behind a `showLabels` flag on
   `ViewportModeContext`, surfaced in `ViewportToolbar` next to `showCollisions` (ADR-0006). The flag
   was off by default. The Label3D parity amendment makes it on by default. With the flag off,
   `Label3D` renders an invisible marker group.

Do not wire up the unregistered node types so that they render. The invisibility is deliberate, not an
omission.

## Consequences

- The 3D view does not signal an unsupported node type. The scene tree does: a **Not Implemented**
  badge marks each node of a `pending` or an unregistered type (ADR-0045). A `transform-only` node
  has no badge, because Godot draws nothing for it either.
- A transform-only group must still position its children, so every non-visual type needs at least
  the Node3D-level `transform` parsed. `GenericNodeFallback` reads the transform defensively (identity
  when absent). Children of an unparsed unknown type therefore land at the origin of their parent.
  That is acceptable: the alternative was a misplaced grey box.

> **Amendment (ADR-0018, replaced by ADR-0056):** `Marker3D`, `Path3D` and `PathFollow3D` draw a
> gizmo (marker cross, curve polyline, follow handle), and PathFollow3D follows the parent curve.
> ADR-0056 gives the state of each gizmo: the cross and the curve draw for every node, and the
> follow handle draws only while its node is selected. The Gizmos toggle hides all of them. They
> still position their children identically (the transform-only guarantee holds). The physics
> bodies, `Skeleton3D` and the not-implemented types are unchanged.

> **Amendment (Label3D parity):** `showLabels` defaults **on** (context default plus provider
> `initialShowLabels`). Godot always rasterises `Label3D` text at runtime, so a viewport that hides it
> reads as "unsupported" rather than "parity". The flag and its `ViewportToolbar` toggle are
> unchanged. A user who finds the text cluttered turns it off, like the collision gizmo. With the flag
> off, `Label3D` still renders an invisible marker group.

> **Amendment (ADR-0027):** a **geometry contributor** (a CSG node inside the subtree of a CSG root)
> draws nothing itself, yet unlike every other transform-only type it *has* geometry of its own. The
> boolean result of its CSG root consumes its solid instead of drawing it where it sits. This adds no
> third outcome. It is a role on top of the second one, as `AnimationPlayer` is a transform-only group
> that is also an animation driver (ADR-0011). "Draws nothing itself" keeps its meaning. A contributor
> also mounts an *invisible* bounds-proxy mesh so per-node selection and `F`-to-frame work. That draws
> nothing either: the three.js raycaster skips invisible objects, while `bounds.ts` keys on `.geometry`
> alone.

> **Amendment (render-intent split):** this ADR describes the render mechanism, an invisible group
> that positions its children. Intent is recorded apart from mechanism, because the mechanism serves
> both nodes that draw nothing by nature and nodes nobody has implemented.
> `NodeComponentRegistration.renderIntent: 'transform-only'` means finished-and-invisible (sheet
> status `linter-only`). `renderIntent: 'pending'` means not-implemented (sheet status
> `unimplemented`), and the base component still mounts so the node keeps its workspace. The
> dispatcher applies a Node3D's `visible` to every type alike. No registration at all is also not-implemented. All three render as an invisible
> transform-only group, and `GenericNodeFallback` applies the Node3D transform. A type that Godot
> draws at runtime and the previewer does not is in the second group: it is a gap, not a node that
> draws nothing by nature. The physics bodies and `Skeleton3D` stay in the first, as do `Path3D` and `PathFollow3D` at runtime.
> Their runtime output is empty, and what an editor draws for them is the business of ADR-0056.

> **Amendment (parent space):** a transform-only group positions its children only where Godot
> links them to it. Godot links a Node3D to its parent only when the parent is a Node3D
> (`node_3d.cpp:150`). It composes both the global transform (`:656-660`) and the visibility
> (`:1132-1143`) through that link alone. A CanvasItem links only to a CanvasItem parent, and
> otherwise reads its visibility from a CanvasLayer parent or the Window (`canvas_item.cpp:309-348`).
> So a Node3D under a plain `Node` (Timer, AnimationPlayer, an organising `Node`) takes nothing from
> the Node3D above that `Node`.
>
> - `godot/scene/parentSpace.ts` states the rule: a child escapes a parent in the Node3D or CanvasItem
>   family when it is not of that family. `<ParentSpaceScope>` moves such a child's three object
>   to the nearest world root, outside every ancestor group, because three hides a whole subtree
>   below one invisible object. That is the viewport's, or a CanvasLayer's, since a canvas root
>   draws on its CanvasLayer's canvas. The eye toggle follows the same rule, as the editor's does.
> - Rejected: an R3F `createPortal`. It gives every component inside a scene of its own, and
>   WorldEnvironment, Decal and the light helpers write to `useThree().scene`. Only the three
>   object moves, so the React tree, `useThree()` and every context stay as they were.
> - A typed node whose parent path descends into an instanced `.glb` takes the same move.
>   `GlbAttachedChildren` attaches its three object to the GLB object that path resolves to
>   (`findGlbTarget`), so the node takes that object's transform and visibility as Godot adds it
>   to that node (`packed_scene.cpp:157-165`, `:541`).
> - A node whose class the file does not state stays in its parent's group (`nodeEscapesParent`).
>   An `instance=` node takes the sub-scene root's class (ADR-0013), and a `.glb` root is a Node3D.
>   An override heading takes the class of the node it overrides. The children of a merged
>   instance escape or stay by the sub-scene root's class.
> - A `top_level` Node3D keeps its parent link, so it stays in place and still hides with its
>   parent. `<TopLevelScope>` composes its world matrix from the world root instead of its parent.
>   The editor and a loaded game agree, since Godot sets the flag before the node enters the tree
>   (`node_3d.cpp:1044-1058`).
> - `globalMatrix3D` applies the same rule for the passes that run before anything mounts.

> **Amendment (ADR-0045):** The first group is **nil or already implemented**. A driver whose Godot
> effect moves or deforms *other* nodes is a gap while that drive is missing, so `Skeleton3D`,
> `BoneAttachment3D`, the `SkeletonModifier3D` family (modifiers, targets, constraints, simulators),
> the IK solvers (`SkeletonIK3D`, `FABRIK3D`, `CCDIK3D`, `SplineIK3D`, `JacobianIK3D`, `TwoBoneIK3D`)
> and the XR pose writers (`XRBodyModifier3D`, `XRHandModifier3D`, `XRFaceModifier3D`, `OpenXRHand`,
> `OpenXRRenderModel`, `OpenXRRenderModelManager`) register `renderIntent: 'pending'`, sheet status
> `unimplemented`. The render-intent-split sentence "The physics bodies and `Skeleton3D` stay in the
> first" holds only for the physics bodies. Their runtime output is nil in a previewer. A driver's is
> not, it is only absent here. The self-transform trackers (`XRNode3D`, `XRController3D`,
> `XROrigin3D`, `XRAnchor3D`) stay in the first: a session updates only their own transform, and
> children ride the rendered hierarchy.

> **Amendment (skinned draw):** `Skeleton3D` registers `transform-only` with a **Live scene pass** (ADR-0060) that binds each
> MeshInstance3D naming it to the **Automatic skin**. That is an implemented drive (ADR-0045), so its
> sheet status is `limitation`.

> **Amendment (bone gizmo, ADR-0056):** `Skeleton3D` draws its bone gizmo, so it declares no `renderIntent`
> and takes the default, `draws`. It still positions its children as a Node3D does.
