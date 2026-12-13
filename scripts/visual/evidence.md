# PR capture evidence

`evidence.mjs` captures a scene preview, records its inputs and compares two captures.

## Compare revisions

Use two clean worktrees with their locked dependencies installed. Both need the `ref:ours`
harness from commit `bd8f735bd` or newer. Use the same machine, Playwright Chromium and
lavapipe. Set `BASE` and `HEAD_TREE` to the absolute paths of the worktrees. Run these commands
from the checkout that contains `evidence.mjs`.

```sh
tool="$PWD/scripts/visual/evidence.mjs"
out=$(mktemp -d)
scene=unit-collision-shapes-2d.tscn
(cd "$BASE" && node "$tool" capture "$out/before" "$scene" --2d --collisions)
(cd "$HEAD_TREE" && node "$tool" capture "$out/after" "$scene" --2d --collisions)
node "$tool" compare revisions "$out/before" "$out/after"
```

**Before and after** require different commits and different web bundles. The bundle hash
covers the built JavaScript and CSS in `dist/assets`. Changes to HTML, public files or external
resources alone cannot establish a different bundle. The fixture hash covers only the served
scene file. Check external resources independently.

Both captures must match in fixture ID and bytes, camera, viewport, canvas size, state and
Chromium version. The command also compares the WebGL and Chromium renderer strings and
the driver version when Chromium reports it. Zero changed pixels is a valid result.

## Compare states

**Two states** require one revision and bundle. Vary only the Collisions overlay or the ordered
`--set` and `--call` operations. Label both states in the PR. See the
[Collisions on example](../../docs/screenshots/web/evidence-collisions.png).

```sh
(cd "$HEAD_TREE" && node "$tool" capture "$out/off" "$scene" --2d)
node "$tool" compare states "$out/off" "$out/after"
```

## Choose a camera

For 3D, omit `--2d` for the editor orbit, or use `--frame`, `--scene-camera [path]` or
`--camera x,y,z [--look-at x,y,z]`. A free camera looks at the origin by default. Use an
explicit pose to pin the view across camera changes. The manifest records the Transform3D
and field of view each checkout injects in `freeCamera`. Both must match even when the command
lines agree. Recapture older free-camera images whose manifests lack these fields.

The fixture must declare the requested Camera3D directly. The harness tries the path below
the root, then retries without the first segment. For example, `X/Eye` can select `World/Eye`.
The command rejects a missing camera. Without a path, the manifest names the first declared Camera3D.

## Replay or reuse a capture

`capture` runs a fresh `ref:ours` build. It writes `capture.png` and `capture.json` in a new
directory outside the checkout. The browser viewport comes from that revision's harness.

Keep both files together. Before reuse, check the revision against the intended commit.
Run `compare` again to verify each PNG against its recorded hash. For replay, check out
the recorded revision and pass the JSON `argv` entries in order after `capture NEW_DIR`.
Compare the PNG hashes. Keep the exact golden gate, Godot measurements and independent
inspection of the captures.

## Record motion

For timing, motion or interactions, include video of the complete action in each build.
For example, run the corresponding preview on port 4173 and record its orbit with
`SHOWCASE_OUT="$out/orbit" node scripts/showcase/run.mjs all-primitives`.
Set `SHOWCASE_CHANNEL=bundled` if system Chrome is unavailable.
Use a separate directory per build and identify the scenario, revision and timing with each clip.
