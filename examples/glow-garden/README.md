# Glow Garden

Glow Garden is a small game that uses `@textscene/renderer` as an npm user does. Godot text scenes
give the visuals, and plain TypeScript gives the game logic. Godot does not run.

Walk the keeper with the arrow keys or WASD. Collect every firefly to open the gate, then walk
through the gate to the next level.

The game uses these parts of the renderer:

- `openScene` and `mountScene` open a level and draw it in the In-game mode.
- `get` and `set` read and move the keeper, flip its sprite and write the firefly count.
- `call('play')`, `call('stop')` and `call('is_playing')` walk the keeper, pulse and collect the
  fireflies, and open the gate.
- `view.update({ scene })` switches to the next level file in the same canvas.

## Run it

1. Build the renderer: `pnpm build:renderer`.
2. Start the game: `pnpm --filter @textscene/example-glow-garden dev`.

`pnpm test:example-game` builds the game and plays it in headless Chromium.

## The Godot project

`public/game/` is a Godot 4.6 project, so the Godot editor opens it. Godot wrote the `.import`
files, as it does for any project.
