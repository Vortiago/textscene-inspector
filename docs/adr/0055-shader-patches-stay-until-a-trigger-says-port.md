# Shader patches stay until a trigger says port

- Status: Superseded by ADR-0076 for the port. The port draws every 3D surface and every canvas
  shader, and the 3D lit patches are gone. The program edits under "What stays" keep the anchor
  checks below. Amended on 2026-11-11 (TSL node materials, the port started), on 2026-11-13 (the
  port is Godot's shaders, ADR-0075) and on 2026-12-10 (translated materials are the default).
- Related: ADR-0038 (one owner for every program input), ADR-0039, ADR-0072 (the module the node
  materials live in), ADR-0075 (the goal that sets the scope of the port).

## Context

The renderer drew Godot's lit surface by splicing Godot's GLSL into three's built-in shader chunks
and programs at string anchors. `programInjections.test.ts` lists the program injections.

A port of Godot's scene shader into our own `ShaderMaterial` costs 40 to 50 files, and every 3D
golden moves. The cost grows by about 15% per 20 rendering pull requests. A port now costs about
the same as a port later, so the calendar does not decide when to port.

## Decision

Keep the splices while the port runs, and make a missed anchor fail loudly.

- Every edit of a program's text goes through `r3f/programEdit/chunkPatch.ts`. `editedShader`
  throws when an anchor does not occur exactly once. `installChunkEdits` warns, and the tests
  throw on that warning. `shaderTextSpliceConformance.test.ts` rejects a raw `.replace` on shader
  text.
- `programInjections.test.ts` applies every program injection to three's real programs. A three.js
  upgrade then shows a list of failing anchors, not wrong pixels.

The port is TSL node materials. They draw on `WebGLRenderer` through three's `WebGLNodesHandler`,
and the same nodes draw on `WebGPURenderer` later. A `ShaderMaterial` does not run on the WebGPU
backend. [`docs/webgpu-tsl-spike.md`](../webgpu-tsl-spike.md) holds the measurements. ADR-0076
records how the port is built: Godot's shading language through one transpiler, Godot's own
shaders and a user's shaders alike.

While the port runs:

- The node path stays behind one switch. With the switch off, every golden stays pixel-identical.
- A change to the lit surface lands in the node path, not in a new patch.
- A golden may move by at most 1/255 when a material switches to nodes, and only if its comparison
  with Godot does not get worse.
- The webview bundle ceiling is 1,150,000 B. The pull request that removes the patches measures the
  bundle and proposes the next ceiling.

## What stays

No Godot surface draws through a patched three program. These edits stay, each on a program the
previewer draws itself:

- The 2D canvas edits: the canvas light shader (`r3f/lighting2d/`), the sRGB multiply, the clip
  mask, the rectangular lines and the point size.
- The Control painters: the text raster and the colour picker's shapes.
- The editor gizmos' mipmap bias and pixel dither fade.
- The atlas depth materials of a caster with no depth variant (`r3f/positionalShadow/`).

## Consequences

The anchor test does not catch three changing code next to an anchor that it keeps. The goldens
catch that. The port has its own issues. It is not a change inside another pull request.
