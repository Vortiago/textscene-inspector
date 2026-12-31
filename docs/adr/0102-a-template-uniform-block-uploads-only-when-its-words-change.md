# A template uniform block uploads only when its words change

- Status: Accepted
- Related: ADR-0093 (a program's storage buffers share one row texture), ADR-0101 (the canvas light
  array is a uniform block uploaded once a render), ADR-0095 (the 2D light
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

The nodes handler updates the nodes before it binds the blocks for a draw
(`nodesHandler.ts`, `bindBlocks`). During the update, `DrawHooks` runs each **draw hook**
once for the draw. A change to a packed word advances the version of the block.
Each context uploads that version once. The context assigns binding points from the
top down, above the groups that three binds.

Translated spatial surfaces share the scene blocks of a pass. Godot fills one buffer
per pass index (`render_forward_clustered.cpp:689-712`). In the preview, the first
draw that needs a block writes and packs it. Programs that share the same scene bindings
read the same words through `TemplateBlock.shareEachDraw` (`spatial/spatialPass.ts`).

Mobile uses full light lists. Forward+ can use masks, so each renderer has its
own copy. A program can declare a block such as `DirectionalShadows` after
the draw hook. The pass fills the new rows from the same scene before the
first upload.

The depth, opaque and alpha lists have separate passes. Each shadow viewport starts
a pass, even when two faces reuse a camera and a rectangle. A change of target,
dimensions, face, mip level or viewport also starts a pass. A nested render
has its own slots. On return, each block reads the outer slot again. The next render reuses
the buffers and reads the scene afresh.

A material takes the textures of the pass on its first draw. Each draw still selects
its program and binds its own instances, material uniforms, lightmap and paired lights.
A specialised member stays a constant that the program folds.

A host calls `writeSpatialBindings` in `beforeEachDraw`. By default, each call
reads the scene record again so a host can edit it between draws. The preview
sets `shareWithinPass: true` on its scene record. A host can do the same to
share the packed words until the pass ends or the host supplies a new record.
If a shared value changes within a pass, the host supplies a new record.

A call outside the draw hook writes directly to the material's own blocks.
A host can supply its own reader with `TemplateBlock.readEachDraw`. That reader
can call `words()` to use a private copy of the active pass. Other blocks keep
their shared words.

The binding tables specify which members the pass supplies. A hook can
override those values for the current draw. The other members keep the
material's values across draws. For example, Compatibility supplies
`TonemapData.exposure` and the host can set `TonemapData.brightness`.
A block combines those values only for a material that uses its own members.

Reading a scalar keeps the block shared. The host can edit a vector, matrix
or array in place. For these reads, the draw uses a private copy.

The canvas `light_array` is a uniform block node of the same kind (ADR-0101).

## Considered Options

- **three's uniform groups.** Rejected: they compare and upload each group at each draw.

## Consequences

On lavapipe, the dungeon's scene draw falls from 31 to 37 ms of CPU a frame to 22 to 24 ms, with no
rise in GPU time. The sun-shadow fixture falls from 16 to 18 ms to 3.3 ms on SwiftShader. Pixels
are unchanged against Godot. A block takes one of the 12 uniform blocks WebGL 2 promises in each
stage, which `canvasFit.test.ts` counts.
