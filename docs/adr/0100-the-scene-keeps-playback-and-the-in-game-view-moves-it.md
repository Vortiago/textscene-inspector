# The scene keeps playback, and the In-game view moves it

- Status: Accepted.
- Related: ADR-0012 (the transport drives the selected player), ADR-0086 (the scene is the seam a
  host writes through), #1532 (scene time in the In-game view).

## Context

A host of `@textscene/renderer` that makes a game starts and stops animations from its own code, as
a script calls `play` and `stop`. The **Animation transport** plays only the selected driver, and
only the editor's dock moves it, so a host had no way to start an animation.

## Decision

**A call writes the playback into the scene, and the In-game view draws it.**

- `ScenePlayback` (`scene/playback/`) keeps, per AnimationPlayer or AnimatedSprite2D, the animation
  a call assigned, whether it plays, its speed and where the next frame sets the playhead: the start,
  held, or the end. Each call that moves the playhead counts one seek.
- `play`, `pause`, `stop`, `is_playing` and the current and assigned animation port Godot's checks
  and errors (`animation_player.cpp:422-593`, `animated_sprite_2d.cpp:477-540`). They answer from
  the scene alone, so a host with no view gets Godot's answers.
- The In-game view mounts `RuntimePlaybackScope`. In it, each driver reads a **Runtime transport**
  built from the scene's playback in place of the **Animation transport**, so the drivers, the mixer
  and the **Playback step** stay the ones the editor uses.
- The view reports the end of an animation that does not loop. The scene then stops it, unless a
  later call made a new seek.
- The 3D and 2D modes keep the **Animation transport** and its selection rule (ADR-0012).

The scene answers an `autoplay` animation as playing, as a running game does. The view plays it
from the first call, until #1532 runs scene time in the In-game view.

## Consequences

- A blend and a play from the end throw, since this release ports neither.
- An AnimationTree and an AnimatedSprite3D take no call.
- No signal reaches the host, so a host polls `is_playing` to learn of the end.
