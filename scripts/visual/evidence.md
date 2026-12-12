# PR screenshot evidence

Start with two clean worktrees with their locked dependencies installed. Use the same machine,
Playwright Chromium and lavapipe. Set `BASE` and `HEAD_TREE` to their absolute paths. From the
checkout containing this script, run the same command in both trees, including on revisions
that already have the `ref:ours` harness but predate this script.

```sh
tool="$PWD/scripts/visual/evidence.mjs"
out=$(mktemp -d)
scene=unit-collision-shapes-2d.tscn
(cd "$BASE" && node "$tool" capture "$out/before" "$scene" --2d --collisions)
(cd "$HEAD_TREE" && node "$tool" capture "$out/after" "$scene" --2d --collisions)
node "$tool" compare revisions "$out/before" "$out/after"
```

**Before and after** require different commits and different web bundles (SHA-256 over the built
JavaScript and CSS). Both must use the same fixture ID and bytes, camera, browser version,
viewport, image dimensions and state. A count of zero changed pixels is a valid measurement.

**Two states** require one revision and bundle. Vary only the Collisions overlay or the ordered
`--set` and `--call` operations. Label the pictures with those states in the PR. See the
[Collisions on example](../../docs/screenshots/web/evidence-collisions.png).

```sh
(cd "$HEAD_TREE" && node "$tool" capture "$out/off" "$scene" --2d)
node "$tool" compare states "$out/off" "$out/after"
```

Capture runs a fresh `ref:ours` build and writes `capture.png` and `capture.json` in a new
directory outside the checkout. The browser viewport comes from that revision's harness.
For 3D, omit `--2d` for the editor orbit, or use `--frame`, `--scene-camera [path]` or
`--camera x,y,z [--look-at x,y,z]`. A free camera looks at the origin by default. Use an
explicit pose to pin the view across camera changes. The fixture must declare the requested
Camera3D directly. A path into an instance alone cannot establish its type. Without a path,
the manifest names the first resolved Camera3D.

Keep the files together. Reuse a capture only after checking its revision against the intended
commit and running `compare` again, which verifies each PNG against its recorded hash. For replay,
check out the recorded revision and pass the JSON `argv` entries in order after `capture NEW_DIR`.
Compare the new image hash with the original. Check external resources independently, since the
fixture hash covers only the served scene file. Keep the exact golden gate, Godot measurements
and independent inspection of the images.

For timing, motion or interactions, include video of the complete action in each build. For
example, with the corresponding preview running on port 4173, use
`SHOWCASE_OUT="$out/orbit" node scripts/showcase/run.mjs all-primitives` to record the orbit.
Set `SHOWCASE_CHANNEL=bundled` if system Chrome is unavailable.
Use a separate directory per build and identify the scenario, revision and timing with each clip.
