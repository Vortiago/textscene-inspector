# AnimationPlayer drives sibling objects through a THREE.AnimationMixer rooted at root_node

- Status: Accepted. Name binding amended by the exact-binding amendment, and the playhead by the clip-time amendment (both below).

Every other node component renders only itself (the "each component renders itself" invariant, with non-visual types as transform-only groups per ADR-0005 and ADR-0008). An AnimationPlayer animates *other* nodes, named by `NodePath("Child:property")` tracks. A `THREE.AnimationMixer` built on the player's **Animation root** (`root_node`, default `..`, the parent of the player) drives them. It binds `THREE.KeyframeTrack`s by name-path (`"Mesh.position"`). `THREE.PropertyBinding` resolves each target by a search of the subtree. It finds the named, transform-bearing object through the unnamed pickable wrappers of the dispatcher, so the mixer overrides the base transform of that object while it plays. `useFrame` steps the playback, gated by the scene-level **Animation transport**. The transport starts stopped on load, showing the authored pose, until the user presses play.

Rejected: a central animation-value context that computes per-frame values and pushes them into every animatable component. The mixer keeps *all* animation logic inside the AnimationPlayer slice, and every target component (sprite2d, meshinstance3d, the Node2D/Node3D bases, …) stays untouched. The cost is three dependencies. The name-based binding of three.js must resolve through the wrapper nesting of the dispatcher (a test pins it). Target names must be unique within the subtree of `root_node`. Tracks must not reach above it.

## Consequences

- The slice supports `value` tracks for `position`/`rotation`/`rotation_degrees`/`scale` over any NodePath that resolves at or below the animation root, at any depth. The `bezier` (#1192) and the `method`, `audio` and `animation` (#1836) track types are deferred.
- **Track names carry the target name alone, never the path.** `PropertyBinding` reads only the final segment and searches the whole subtree of the mixer root, so the ancestors in the path add nothing. The cost is name-based binding: `A/Target` and `Wrong/Target` are indistinguishable, and a duplicated name binds to whichever THREE finds first. Exact binding through `clipAction(clip, targetObject)` would remove that class of ambiguity. It is proposed, not built.
- **A track that resolves above the animation root is dropped with a warning.** `PropertyBinding` never leaves the subtree of the mixer root. A literal `..` in a track name is outside its grammar and throws while the action is built. Rejected: raising the mixer root to reach such a target. It re-points every `NodePath(".")` track in the player at the raised ancestor, and widens the name search for tracks that never needed it. Exact binding through `clipAction` is the route to `..` support.
- **One `resolveTrackBinding` decides both the track names of the clip and `resolveTrackTarget`.** It applies Godot's rule that `..` cancels the previous segment, so `Sprite/..` is the root and `A/../B` is `B`. The two must agree. A target that `resolveTrackTarget` misses is still driven by the mixer but loses the YXZ Euler reorder and the base-transform snapshot. A multi-axis rotation then composes in the Euler order of THREE, and the target stays displaced after stop.
- **Rotation fidelity:** rotation drives per-component `.rotation[x|y|z]` (NumberKeyframeTrack), not a whole-`.rotation` VectorKeyframeTrack. A whole-Euler write bypasses the onChange of Euler and leaves `.quaternion` (which builds the matrix) stale, so nothing rotates. Per-component lerp also matches Godot and supports a full turn beyond 180°. Targets are reordered to Godot's `YXZ` Euler order so multi-axis rotations compose identically. `loop_mode` 2 plays the clip there and back.
- AnimationPlayer is a *transform-only group that is also an animation driver*: invisible but not inert.
- Playback is non-deterministic over time, so playback fixtures stay out of the visual-regression manifest (like Label3D). The default (stopped) render stays byte-stable.

> **Amendment (exact binding):** a Track binds the node its NodePath names, not a name found in a
> subtree. These parts above no longer hold: the mixer rooted at `root_node` in the title, the
> name-path binding in the first two paragraphs, "at or below the animation root" in the first
> bullet, and the three bullets on name-only Track names, on dropping a `..` Track and on
> `resolveTrackBinding`. Now:
>
> - `resolveAnimationRootPath` resolves `root_node` from the player's own path, and each Track
>   resolves from that root, both with Godot's `get_node` walk (`resolveRelativePath`). A clip
>   template names each Track by its target's scene path (`Root/Right/Arm.position`). A path that
>   climbs above the scene root reaches nothing, and the player drops it with a warning. A `..`
>   sibling of the Animation root binds like any other node, and the root does not move.
> - The walk follows `_update_caches` (`animation_mixer.cpp:661-666`, `:689`, `:714`). An empty
>   `root_node` reaches nothing, so the player drives nothing (`node.cpp:1894`). An absolute path
>   measures from the SceneTree root, which a preview has no counterpart for, so it reaches
>   nothing. A `%Name` segment reads the owner's unique-name table, the player's for `root_node`
>   and the Animation root's for a Track. A Track with `enabled = false` is skipped.
> - Each driver calls `bind()` when it builds a mixer, the player's own or an AnimationTree's
>   (ADR-0019). `bind()` reads the scene as it stands then. A target inside a sub-scene or glTF
>   that loads later is missing, so each `scene` or `glb` load asks the binding `isStale()`: whether
>   a path it missed now resolves. Only then does the driver rebuild its mixer (`useRebindKey`), and
>   playback resumes from the time each clip last drew. A path that stays missing never rebuilds, and
>   never warns twice. `trackTargets.ts` finds the object the
>   dispatcher registered at that path: the named group inside its wrapper. It reaches content that
>   no path registers, such as a glTF scene, from the longest registered prefix, one name for each
>   remaining segment. That walk never enters another node's wrapper. `bind()` renames the Track
>   to the object's uuid, which `PropertyBinding.findNode` matches exactly. A path with no target
>   warns and binds nothing, so `Left/Arm` and `Right/Arm` never collide and `Nope/Arm` moves
>   nothing.
> - The mixer roots on the scene, `useThree().scene`. A node can escape its parent's three group
>   (ADR-0008), so only the scene is an ancestor of every target. Inside a SubViewport it is the
>   viewport's own scene.
> - The driver entry carries `bind()`, which returns the bound clips and the objects they move.
>   Every driver snapshots exactly those objects. The YXZ Euler reorder happens in `bind`, so an
>   AnimationTree that plays an unselected player's clips gets it too.
>   `bind` takes the `root_motion_track` of the mixer that plays the clips and leaves out the
>   transform tracks at that path, so an AnimationTree and its player each hold their own node.
> - Rejected: one action per target through `clipAction(clip, target)`. One animation would
>   become several actions, which the **Clip playback** would have to stand on one time and weight
>   together. The uuid keeps one clip per animation.

> **Amendment (clip time):** the **Clip playback** module (`r3f/animation/clipPlayback/`) keeps the
> playhead of each clip, and THREE only samples. One module plays the clips of an AnimationPlayer, a
> GLB animation driver and an AnimationTree (ADR-0014, ADR-0019). Now:
>
> - Each frame moves the playhead as `animation_player.cpp:158-226` does (`scene/playback/playhead.ts`,
>   which the scene's own calls use too). The module writes the **Clip time** to `action.time` and calls
>   `mixer.update(0)`, so no action runs on by itself.
> - Every reader of the playhead reads `playheadOf(clip)` after that step: the pushed value tracks, the
>   bone tracks and the transport's readout.
> - An end of a ping-pong clip turns the playhead, at most once for each step. A clip moves back at a
>   negative speed or while it is turned, and not where both hold.
> - A `play` of a player clears the turn and goes on from the time it shows, or from 0 at the end of
>   the clip (`animation_player.cpp:509`, `:528-530`). A seek keeps the turn, and a loop override that
>   changes the loop mode clears it. A tree has rules of its own for a play and a seek (ADR-0019).
> - A stop and a deselect forget every playhead, and a new binding keeps them. A player also forgets a
>   clip that another one replaces. A tree keeps the time of a clip that leaves its blend
>   (`animation_tree.cpp:315`).
> - A discrete value track that the registry pushes shows the key at or before the playhead while the
>   clip time rises, and the key at or after it while the clip time falls. It falls while the
>   playhead moves back, as on a return pass, and on a paused seek back
>   (`animation_mixer.cpp:1635-1646`, `animation_player.cpp:668`). A discrete track that the mixer
>   plays shows the key at or before the playhead, as THREE's `InterpolateDiscrete` does.
> - An inactive player holds its pose and its playheads, also over a new binding, and goes on from
>   there once it is active (`animation_mixer.cpp:465-477`). A play, a pause and a seek of the
>   Animation tab wait until then, and a stop applies at once. Godot refuses the seek
>   (`animation_player.cpp:664`), but the pose would then not reach the time that the tab shows.
> - Over a held pose, a skeleton modifier goes on until it ends its turn (`skeleton_3d.cpp:427-433`).
>   A running game does this for each held pose that shows, and the Animation tab only while it plays.
> - The store of the pushed values keeps one value for each driver of a key, and shows the one of the
>   driver that wrote last. A held value changes at its place in that order, and a release shows the
>   value of the driver before. A held clip writes no track again (`animation_player.cpp:357-358`,
>   `805-807`), so a held pose that is drawn once more keeps its place (`posePlace.ts`). What
>   was on its way lands first, and goes over the other drivers. What follows the redrawn pose lands
>   with it, and keeps its own place too, unless an edit changed what gives the pose. The clip that
>   an edit gives a player goes on with the history of the skeleton modifiers.
> - A held relay, or a skeleton that a held one drives, goes over the other drivers once it moves
>   (`remote_transform_3d.cpp:118-126`, `bone_attachment_3d.cpp:155-176`). It does so only while
>   the pose that it follows shows. The modifiers of a held skeleton under another driver stop their
>   turn until its pose shows again.
> - Where several mixers move one object, each writes its values on each frame, as Godot does, so the
>   last one shows. THREE skips a value that did not change. When one of them ends, the others show at
>   once, and the authored pose comes back after the last (`movedTargets.ts`). The relay of a
>   `RemoteTransform3D` is one of these writers. It lands at the flush of its frame, so after each
>   sample of that frame and before those of the next one (`writeOrder.ts`).
> - The authored pose is the one of the text as it stands at the stop. An edit of a `transform` while a
>   clip plays shows at once in the parts that the clip does not move, and in the others at the stop.
> - A mixer holds the actions of the **Blend program** alone, because each write reads each action.
> - THREE picks the end slopes of a spline only while it advances an action. The module calls THREE's
>   private `_setEndings` when the loop mode of a clip changes, so a cubic track without a loop or with
>   a ping-pong loop matches THREE's own advance.
> - Rejected: the clock of THREE behind the same interface. The pass is then THREE's private count of
>   finished passes, and one long step turns a clip more than once.
