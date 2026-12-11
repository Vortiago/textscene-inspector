# A host shows its loading screen until the first drawn frame

- Status: Accepted.
- Related: ADR-0119 (a view draws its scene once its first load has settled).

## Context

A view draws nothing until its scene's first load has settled (ADR-0119). On a large scene that is several seconds of an empty viewport, with no sign that anything happens. Godot shows the project's boot splash until its first scene has loaded (`application/boot_splash/*`, `ProjectSettings.xml:295-315`). The renderer package is used by the previewer, the VS Code extension and other hosts, and each host draws its own page around the view.

## Decision

**The view status carries a loading state from a scene's attach until its first settled frame. A host draws its own loading screen while the state is set. The renderer draws none.**

- `ViewStatus.loading` is `{ splash }` until the scene first settles in any view, then null. An edit, or another view of the scene as a mode switch mounts, does not set it again. A new scene does.
- `splash` is the project's boot splash (`projectBootSplash`): its colour, its image, its stretch mode and its filter, at Godot's defaults without a project. It is null while `res://project.godot` loads, so a host never shows Godot's default colour before the project's own.
- The previewer's `LoadingScreen` covers the viewport in the splash colour and image, with a spinner. It stays below the viewport toolbar. A capture waits for it to leave.
- The first settled frame compiles every program the scene needs, so the screen covers the shader compile too. The compile holds the main thread, so the spinner turns with a CSS transform, which the compositor animates.

## Consequences

- The person sees the project's splash from the click until the whole scene draws, in the web previewer and in VS Code.
- Godot's own splash image (an empty `boot_splash/image`) is not drawn: the screen shows the colour and the spinner.
- The shader compile still blocks the main thread. Parallel compile is a later change.
