# A view draws its scene once its first load has settled

- Status: Accepted.
- Related: ADR-0115 (a render that reads no light draws no shadow map).

## Context

Godot loads a scene whole before it instantiates it (`editor_node.cpp:4745-4792`), so its first frame shows every node with its resources. The previewer loads textures, fonts, resources and code modules after the scene's nodes mount. Until now each frame drew whatever had loaded.

A frame drawn before a light texture loads draws the lit items unlit, with a placeholder light atlas. That is a specialisation and texture state Godot never draws, and three builds a program for it. three keeps each program a material has used until the material is freed, so the extra program stays. On `unit-pointlight2d-blend.tscn` the program count was 2, 3 or 4 from run to run, by load timing, and the `pnpm test:perf` budget failed at random.

## Decision

**A canvas draws nothing until the first load of the scene it shows has settled. Then it draws every frame, and a later load draws as it arrives. A new scene in the same canvas is held again.**

- Settled means no resource, texture, font or module work in flight for `COMMIT_FRAMES_AFTER_SETTLE` frames in a row, so the consumers of the last load have committed (`SettledFrames`, which the reflection probes count with too).
- One hold per canvas (`FirstLoadHold`), keyed by its renderer. Every pass that draws checks it: the 2D canvas frame, the 3D compositor, the SubViewport passes, the root viewport's present, the reflection probe captures and the particle height field.
- The frame loop runs while the draw is held: the loads, the settle count and the SubViewport update clock still advance, so the first drawn frame draws each SubViewport. The reflection probes count only drawn frames: a capture on the first drawn frame moves the probe goldens by up to 202/255.
- The view status counts no held frame as drawn, so a view is not settled, and a capture does not answer, before its first real draw.
- A canvas with no `FirstLoadHold`, as in a unit test, draws every frame.
- A view outside a `ResourceLoaderProvider` has no work to wait on and draws from its first frame.

## Consequences

- No program is built for a half-loaded scene. `unit-pointlight2d-blend.tscn` builds 2 programs on every run (10 of 10 runs locally and 6 of 6 `pnpm test:perf --scene pointlight2d` runs, 2 to 4 before).
- The view shows nothing until its scene has loaded, then the whole scene, as Godot's editor does. The view status still names the work it waits for.
- A scene's first draw comes `COMMIT_FRAMES_AFTER_SETTLE` frames after its last load ends.
