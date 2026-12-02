# A template uniform block uploads only when its words change

- Status: Accepted
- Related: ADR-0093 (a program's storage buffers share one row texture), ADR-0095 (the 2D light
  pass keeps its buffers while its inputs hold), #2273, #2249, #2259.

## Context

Godot binds each uniform block of a template as a buffer it writes when a value changes: the
canvas's `CanvasData` once a render (`renderer_canvas_render_rd.cpp:578-620`), a material's
uniforms when the material changes, and `params` as a push constant at each draw.

three r187 holds a node uniform group in a buffer of its own, but compares and uploads each group
at every draw of every object (`WebGLUniformsGroups.js:149-235`). Each compare builds a string key
for each member (`WebGLUniformsGroups.js:169`). On `dungeon.tscn` with the translated canvas
template, the scene draw cost 31 to 37 ms of CPU a frame on lavapipe, and the spatial sun-shadow
fixture cost 16 to 18 ms, most of it in those compares and in the uniforms three set one by one.

## Decision

Each interface block of a template, and each plain array uniform of the default block, is a
**template block** (`template/templateBlock.ts`): a `UniformBlockNode` of `uvec4` slots, laid out
at std140 (`blockLayout.ts`), with a writer for each leaf member. A binding writes a member through
its writer, as it wrote a uniform node. The stage reads each member from its slots
(`blockReader.ts`).

At each draw, the nodes handler first runs every node's update, then binds the draw's blocks
(`nodesHandler.ts`, `bindBlocks`). A block's node re-encodes its members into its words. When a
word changed, the words take a new version, and the block's buffer uploads once for that version,
however many draws read it. Each block binds at a point of its own, from the top point of the
context down, above the points three binds its groups at.

A specialised member stays a constant that the program folds, as before. A material's own
uniforms (`materialBits`) use the same block and version.

The per-draw work a draw does before its blocks bind, such as `bindCanvasData`, is a **draw
hook** (`DrawHooks` in `templateUniforms.ts`): it runs once a draw, in the update of the draw's
block nodes, so every value is written before the upload.

The canvas `light_array` stays in the row texture of ADR-0093. Read from a uniform block at the
light's index, which varies across an item's fragments, it cost more GPU time on lavapipe than a
`texelFetch` of the row texture.

## Considered Options

- **three's uniform groups.** Rejected: they compare and upload each group at each draw.
- **A `uniformBufferBlock` per stage with three's own binding.** Rejected: three binds a block at
  its own index (`WebGLState.js:1185`), and uploads it again at each draw.
- **`light_array` in a uniform block, as Godot's GLES3 renderer reads it
  (`rasterizer_canvas_gles3.cpp:2776-2780`).** Measured and rejected for the reason above.

## Consequences

On lavapipe, the dungeon's scene draw falls from 31 to 37 ms of CPU a frame to 22 to 24 ms, with no
rise in GPU time. The sun-shadow fixture falls from 16 to 18 ms to 3.3 ms on SwiftShader. Pixels
are unchanged against Godot. A block takes one of the 12 uniform blocks WebGL 2 promises in each
stage, which `canvasFit.test.ts` counts.
