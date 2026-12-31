# A host shows its loading screen until the first drawn frame

- Status: Accepted.
- Related: ADR-0119 (a view draws its scene once its first load has settled).

## Context

A view draws nothing until its scene's first load has settled (ADR-0119). On a large scene that is several seconds of an empty viewport, with no sign that anything happens. Godot shows the project's boot splash until its first scene has loaded (`application/boot_splash/*`, `ProjectSettings.xml:295-315`). The renderer package is used by the previewer, the VS Code extension and other hosts, and each host draws its own page around the view.

## Decision

**The view status carries a loading state from a scene's attach until its first settled frame. A host draws its own loading screen while the state is set. The renderer draws none.**

- `ViewStatus.loading` holds `splash` until the scene first settles in any view. It then becomes null. An edit or a mode switch that opens another view of the same scene leaves `loading` null. A new scene starts loading again.
- A pass can report how many frames a still view has left to draw, for example to capture its remaining reflection probes. The optional `loading.framesToConverge` reports that estimate. An edit clears the estimate. A frame with no pending work can give a new estimate, which can be higher. Only the first settled frame ends the wait.
- `splash` is the project's boot splash (`projectBootSplash`): its colour, its image, its stretch mode and its filter, at Godot's defaults without a project. It is null while the settings of the project load, so a host never shows Godot's default colour before the project's own.
- The previewer's `LoadingScreen` covers the viewport in the splash colour and image. It stays below the viewport toolbar. A capture waits for it to leave.
- After a scene text edit or a Display or quality change, the viewport stays interactive. If the view still awaits a settled frame after 300 ms, a corner indicator appears until the latest change settles. Camera movement and work on unchanged text and settings leave it hidden.
- A helper that a Display toggle shows keeps its compiled programs for the view's life, as Godot keeps its default canvas shader (`renderer_canvas_render_rd.cpp:1762`), its gizmo materials (`node_3d_editor_gizmos.cpp:906`) and its sky material shaders (`sky_material.cpp:37`). Only the first switch of a toggle compiles. The `kept programs` E2E scenario checks this for the gizmos, the collision shapes, the navigation overlay, the grid and the preview sun and sky. It also checks that each flip shows the "Updating preview…" badge until the view draws it.
- The loading indicator shows the file name when known and the work still pending. As one file can name others, the count can grow. A percentage would need a total the view does not yet know. The indicator sits in the centre of the viewport, or lower when the project has artwork at the centre. The web previewer uses the same indicator while fetching the scene file.
- A view's first drawn frame draws every object, in view or not (`uncullEveryObject`), then culls again. That frame compiles each program a camera move would, in the render state the passes draw with, before the screen leaves. On `demos/3d/platformer/game.tscn` an orbit compiled 9 programs after the screen left, and now 1. A `compileAsync` of the scene ahead of the draw built 17 programs no pass used, because its render state is not the passes'.
- Shader compilation can hold the main thread for several seconds. The cube and moving light use CSS transforms so the compositor can animate them during that wait. Where there is room, an explanation appears after three seconds on the first frame. It mentions software rendering only when the view detects it. With reduced motion, the indicator stays still and the explanation appears immediately.

## Consequences

![The loading indicator while the first frame draws in software](../screenshots/web/preview-loading.gif)

- The person sees the project's splash from the click until the whole scene draws, in the web previewer and in VS Code.
- An empty `boot_splash/image` leaves the project colour and the loading indicator. The previewer omits Godot's own logo.
- The shader compile still blocks the main thread, behind the screen. Parallel compile is a later change.
- The first drawn frame costs more than the next: it draws the objects out of view once.
