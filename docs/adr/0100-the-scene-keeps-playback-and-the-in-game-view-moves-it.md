# The scene keeps playback, and the In-game view moves it

- Status: Accepted.
- Related: ADR-0012 (the transport drives the selected player), ADR-0086 (the scene is the seam a
  host writes through).

## Context

A host of `@textscene/renderer` that makes a game starts and stops animations from its own code, as
a script calls `play` and `stop`. The **Animation transport** plays only the selected driver, and
only the editor's dock moves it, so a host had no way to start an animation.

## Decision

**A call writes the playback into the scene, and the In-game view draws it.**

- `ScenePlayback` (`scene/playback/`) keeps, per AnimationPlayer or AnimatedSprite2D, the animation
  a call assigned, whether it plays, its speed and the clip time where the next frame sets the
  playhead. Each call that moves the playhead counts one seek. A pause and a stop that keeps the pose
  write no track (`animation_player.cpp:640-642`, `790-808`), so a view that stands at their clip
  time draws nothing.
- The view tells the scene the clip time it drew. That time is Godot's `pos`, which
  `current_animation_position`, `frame`, `frame_progress`, `pause` and a replay read. With no view,
  the scene reads the clip time of the last seek, so a host with no view gets Godot's answers.
- The play family ports Godot's checks and errors (`animation_player.cpp:398-560`,
  `animated_sprite_2d.cpp:343-589`): `play` with `custom_speed` and `from_end`, `play_backwards`,
  `pause`, `stop`, `advance`, `is_playing`, and the setters of `frame`, `frame_progress` and
  `animation`. A negative speed plays backwards, and a clip that does not loop ends at its start.
- The In-game view mounts `RuntimePlaybackScope`. In it, each driver reads a **Runtime transport**
  built from the scene's playback in place of the **Animation transport**, so the drivers and the
  **Clip playback** stay the ones the editor uses. AnimatedSprite2D keeps its **Playback step**.
- The view reports the end of an animation that does not loop. The scene then stops it, unless a
  later call made a new seek.
- The 3D and 2D modes keep the **Animation transport** and its selection rule (ADR-0012).
- When the In-game view mounts a player, it runs the player's ready: `play(autoplay)` unless a call
  moved the player first (`animation_player.cpp:148-153`, `animated_sprite_2d.cpp:186-190`). With no
  view, the scene answers the autoplay animation as playing, as a running game does.

## Departures from Godot

- A play that Godot blends (`custom_blend`, `blend_times` or `playback_default_blend_time`,
  `animation_player.cpp:464-500`) switches at once and logs a warning. The weighted blend of
  `animation_mixer.cpp:1572-1640` is not ported for any driver (#1225).

## Consequences

- An AnimationTree (#2303), an AnimatedSprite3D (#2302) and the AnimationPlayer of an imported GLB
  (#2304) take no call.
- No signal reaches the host, so a host polls `is_playing` to learn of the end.
