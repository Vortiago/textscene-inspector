# The VS Code webview loads one script file

- Status: Accepted. Budget amended (below).
- Related: ADR-0042 (the procedural-texture worker, which the script starts from a `blob:` URL).
- Amends: ADR-0055 (the webview bundle ceiling).

## Context

Desktop VS Code serves every file a webview fetches through the webview's service worker. Since
VS Code 1.130, that worker lets at most 32 response bodies from the host be open at one time
(`maxActiveHostResourceResponseBodies` in `src/vs/workbench/contrib/webview/browser/pre/service-worker.js`).
Every preview of the extension has the same webview origin, so all previews share the 32 places.

A preview that closes during its load keeps the places of its open requests. The worker frees a
place only when its request ends, and a request to a closed preview ends at the worker's 30 s
timeout (`resolveTimeout`). A request that finds no free place waits, and it gives no error.

The webview built with code splitting fetched 77 files at once on load. One preview closed during
its load took all 32 places, so every preview opened in the next 30 s loaded nothing, and a capture
ended at its 30 s load deadline (#2075).

## Decision

**The VS Code webview builds as one script file and one stylesheet.** The esbuild build of
`apps/textscene-vscode` sets `splitting: false`, so a dynamic `import()` in core is bundled into
`dist/webview/webview.js`. A preview closed during its load then holds at most two places.

`pnpm check:bundle-size` fails when the build writes a script beside `webview.js`, and when the
script is over its gzipped ceiling (`scripts/check-bundle-size/webviewBudget.mjs`). The ceiling
is the measured 2,462,515 B, so any growth raises it here with its reason. It replaces ADR-0055's 1,150,000 B, which
held only the canvas-paint closure of the split build. The bake of a sky's layers through Godot's
octmap compute stages (`shaders/template/compute`, `shaders/sky/radiance/octmapPasses.ts`) adds 5,479 B of
the measure. The other 4,818 B over the measure before it are the shader branch's growth that no
measure recorded. Godot's coefficient table for the high-quality fast filter of a sky's radiance
(`skyFastFilterHighQualityCoefficients.ts`) adds 44,073 B of the measure. A lit spatial shader under
directional lights (`shaders/spatial/directionalLights.ts`, `dfgTexture.ts`, `r3f/surfaceLight`), with
the project's roughness limiter and a glTF light's Godot energy, adds 4,429 B. The sky's light on a lit
surface (`shaders/spatial/sceneSky.ts`, `r3f/surfaceLight/sceneSkyLight.ts`) adds 16 B. A Sprite2D with a
user's `canvas_item` shader and its CanvasTexture's maps (`r3f/canvasShader`, `shaders/canvas/compileCanvas.ts`)
adds 5,843 B. The same shader on tiles, Polygon2D, Line2D, MeshInstance2D and AnimatedSprite2D, with the padded
tile atlas (`r3f/canvasShader`, `resources/tileset/paddedAtlas.ts`), adds 4,032 B. A sun's hard shadow on a lit
surface adds 1,341 B. A `canvas_item` shader's screen
built-ins over Godot's viewport and the runtime tile atlas built in a worker (`r3f/canvasShader`, `workers/jobs.ts`)
add 4,489 B. A StandardMaterial3D or ORMMaterial3D drawn through the shader Godot writes for it
(`shaders/material`, `r3f/spatialShader/surfaceShader.ts`) adds 10,065 B. The texture states that end its wait and draw
the missing-texture placeholder for a shader's map (`r3f/shaderTextures`) add 2,069 B. The setter casts, the program
key's texture formats and the shared-program refusal (`shaders/material`, `shaders/uniforms`) add 2,335 B.
A canvas item without a shader of its own drawn through the canvas template behind its switch
(`r3f/canvasShader`, `shaders/canvas`) adds 1,208 B. CPUParticles2D, MultiMeshInstance2D and a skinned Polygon2D drawn through the canvas template
(`shaders/canvas/canvasMultiMesh.ts`, `r3f/canvasShader`) add 1,423 B.
A sun's soft shadow and transmittance on a lit surface, with its three reads of the stored depth and the probe that
picks one (`r3f/directionalShadow`), and the frame recording (`r3f/frameProfile`), add 2,371 B. A lit canvas item
drawn through the canvas template's lit variant, with its light rows and the shared program of one shader
(`r3f/lighting2d/lightRows.ts`, `shaders/canvas/canvasLights.ts`, `r3f/canvasShader`), adds 5,994 B, with the cull of its batches by item rect. The
texture upload count of the frame recording (`r3f/frameProfile/textureUploads.ts`) adds 42 B. A user's `light()` under
2D lights, with its 17 light built-in rows (`shaders/language/instructionTable.generated.ts`), adds 574 B.
A spatial shader in a gl_compatibility project drawn through Godot's GLES3 scene shader, its template text,
mode table and directional passes (`shaders/spatial/compatibility`, `gles3/` template files), adds 51,207 B.
The caster bias of a sun's shadow pass in a gl_compatibility project (`r3f/positionalShadow/atlasDepthMaterials.ts`) adds 637 B.
The radiance cube of a sky in a gl_compatibility project, its GLES3 sky pass, filter and bindings
(`resources/sky/cubeRadiance.ts`, `shaders/sky/cubemapSky.ts`), a MUL surface's second light draw and the light check of a specialised render add 4,194 B.
The 2D shadow atlas that the lit variant reads, with Godot's occluder pass (`r3f/lighting2d/templateShadows.ts`,
`shaders/canvas/canvasShadowAtlas.ts`, `shaders/canvas/canvasOcclusion.ts`), adds 4,294 B.
The Performance panel's Record run, with its GitHub issue link and the function times of its sampling profiler
(`r3f/frameProfile/runIssue`, `r3f/frameProfile/functionTimes`), adds 3,842 B.
The sky bake in the shader module, its cube and mip copies as TSL passes
(`shaders/sky/radiance/radianceCopies.ts`) and the frame profile's sky radiance step add 3,233 B.
The merge of main at 5cb238d08 adds 33,814 B. Main's own measure grew 24,591 B over the same commits.
A per-view count of the code imports a view waits on adds 49 B.
The merge of the 2D shadow atlas into this sync adds 357 B more: the atlas parts a lit draw hands its light pass.
The merge of the Record run into this sync adds 18 B more.
The merge of the sky bake into this sync takes 1,653 B off the measure.
A GPUParticles3D stepped by a particles shader, with Godot's default particles shader and the element pass of a
compute stage (`r3f/particlesShader`, `shaders/particles`, `shaders/template/compute/elementPasses.ts`), adds 7,128 B, with the settle spread over frames.
A CanvasGroup and a `clip_children` owner drawn through Godot's default group and clip shaders, with the screen
texture read under the uniform's filter and repeat (`r3f/canvasGroup`, `shaders/uniforms/backBuffer.ts`), add 3,197 B.
A spatial shader's screen, depth and normal-roughness reads, with the frame's back buffer passes and Godot's
best-fit normal table (`shaders/spatial/backBuffers.ts`, `shaders/pipeline/bestFitNormalsTable.ts`), add 7,363 B.
The merge of main at b7255640b, with the `@textscene/utils` package and the editor pose on open, adds 4,001 B.

The shader translator adds about 464,000 B to the script. The groups below gzip alone, so they are shares
of that growth, not exact bytes:

| Group | Gzipped alone | What it is |
| --- | --- | --- |
| Godot's GLSL template text, all 91 files | 192,531 B | The shader source the translator links into |
| `godot/variant`, `string`, `expression`, `math` | 148,200 B | Godot's Expression and Variant, for `#if` |
| `shaders/language` | 99,821 B | The Godot shading language parser |
| `shaders/template` | 47,515 B | Template parse, link and emit |
| The spatial and sky translators | 52,960 B | `shaders/uniforms`, `spatial`, `sky` and the rest |
| `godot/classdb`, `io`, `crypto` and so on | 19,546 B | Decompression and hashes for `#if` file reads |
| The draw side of the translated shaders | 13,865 B | `r3f/sky`, `r3f/spatialShader` and the rest |

The run time reads 16 of the 91 template files now. The script ships all 91, which later slices of
the translator read, at about 140,000 B over the 16 alone.

On main, a change that outgrew the last measure recorded its measured growth:
the editor camera node (ADR-0091) added 1,820 B, the panels that read the scene through node
handles added 1,413 B, the Scene tree on node handles added 409 B, its review fixes added 685 B,
the inspector on node handles added 5,525 B, its review fixes added 266 B,
the scene failure field with its review fixes added 257 B, the reads of each place a
scene names a resource, as Godot 4.6.3 fails them, added 847 B, the scene failure on the
scene with Godot's line number and a per-view count of loads added 337 B, the order in
which Godot takes a file's headings with its review fixes added 170 B, the walk
of a file only the text reads with its review fixes added 142 B, one click travel, the
snapped Sprite2D edit rect and the remapped glTF materials added 487 B, their review fixes
added 278 B, and a 2D pan and zoom with no scene render, the scene-render count and a pan press
the browser cannot turn into a text selection added 109 B, and the 2D light pass that keeps its
buffers while its inputs hold (ADR-0095) added 668 B, and its review fixes added 374 B, and the
AnimationTree dominant-clip playhead guard added 10 B, and reading a heading as Godot's tag parser
does added 3,000 B.

> **Amendment (budget):** on main, the budget is a fixed 2,003,597 B, 200 KB above the last measured size,
> not the measured size itself. Before, every growth, a 10 B guard included, failed at the
> measure and raised the ceiling one measurement at a time, so small fixes churned
> `webviewBudget.mjs`. The last measured size still moves per change and the report prints the
> growth against it. When the script reaches the fixed budget, the change is a moment to look at
> minimising, not to raise the limit.
> The shader branch keeps its ceiling at the measure until it lands on main, so each of its
> slices records its growth above. The landing, which #1451 owns, sets the fixed budget for the
> merged script.

## Consequences

- The whole script loads on each preview open: about 2.44 MB gzipped, where the canvas-paint
  closure of the split build was about 1.07 MB. A local load of the two builds took the same time,
  about 0.5 s.
- A dynamic `import()` in core stays lazy in its evaluation, and the web previewer and the
  renderer package keep their own chunks.
- A cut-off copy of the script still fails its import, and the panel loads a new document once
  (`webviewLoadFailed`). No chunk can fail after the page runs.
- About 16 previews closed during their load within 30 s still fill the 32 places. Only VS Code can
  free a closed preview's places sooner (#2077).
- `check:bundle-size` is the guard, not an integration test. A test that fails on the split build
  needs about 10 previews closed during their load, and these hold places that the suites around
  it need for 30 s.
- The web previewer keeps its chunks, so `pnpm check:bundle-size:web` guards its first paint
  (`scripts/check-bundle-size/webFirstPaint.mjs`): the entry scripts and their static imports. It
  fails when they hold a module loaded only on demand, that is a dynamic `import()` target or a
  module no static import from the entry reaches. The web previewer job checks this for the dev
  edition, and `pnpm build:pages` checks it for the public edition. Only the public edition also
  fails over a gzipped ceiling, 1,485,138 B, which a change raises by its measured growth as above.
  The 2D pan and zoom with no scene render and the scene-render count added 62 B to it, and the
  2D light pass that keeps its buffers while its inputs hold (ADR-0095) added 502 B, and its review fixes 543 B.
  Replaying instanced BoneAttachment3D setters and retaining the bone poses they read adds 3,072 B.
  The shared decal and area light atlas owner and its fitting raised the public first paint from
  1,303,024 B to 1,303,447 B, an increase of 423 B and 129 B above the previous ceiling.
  Keeping each resource decode with its live scene or file added 578 B, from 1,303,447 B to 1,304,025 B.
  Resolving file-backed StyleBoxes, sharing their file scope and preserving relative paths across both hosts added 512 B, from 1,304,025 B to 1,304,537 B.
  Rejecting a pending node write after source replacement added 14 B, from 1,304,537 B to 1,304,551 B.
  Native attachment pose writes and their skin, rider and relay updates added 5,512 B, from 1,304,551 B to 1,310,063 B.
  Reading a heading as Godot's tag parser does added 4,623 B, from 1,310,063 B to 1,314,686 B.
  Porting `find_children` and moving the controls help onto the view added 1,677 B, from 1,314,686 B to 1,316,363 B.
  The merge of main into the shader branch at 5cb238d08 measures 1,474,987 B, 158,624 B over main. The growth is the shader
  branch's code in the first paint, which main does not hold.
  The 2D shadow rows a light pass keeps add 2,121 B, to 1,477,108 B. The occluder pass, which links Godot's template,
  loads with the lazy lit draw instead (`shaders/canvas/shadowAtlasKit.ts`).
  The Performance panel's Record run and its GitHub issue link add 3,679 B, to 1,480,787 B.
  The merge of the sky bake takes 483 B off, to 1,480,304 B.
  A GPUParticles3D that picks its process material, the particles ShaderMaterial kind and Godot's default particles
  shader text add 2,430 B, to 1,482,734 B. The shader stepper loads on demand.
  The CanvasGroup and `clip_children` default shaders with the screen texture read add 1,397 B, to 1,484,131 B.
  The mount a spatial shader's back buffers go into, and the best-fit normal table both fill paths share, add 714 B,
  to 1,484,845 B. Their passes load with the shader.
  On main, moving the shared helpers into `@textscene/utils` split the first paint into more chunks and added 912 B, from 1,315,784 B to 1,316,696 B.
  On main, opening each scene of a project at the editor pose it was left at, and the camera node's `treeEntered` and `observe`, added 1,460 B, from main's measured 1,315,904 B to 1,317,364 B.
  The merge of main into the shader branch at b7255640b measures 1,485,138 B, 293 B over the branch's 1,484,845 B.
  The dev first paint holds the generated fixture manifest, which grows with each fixture. The three.js chunk holds only the three.js build, so
  the addons a dynamic `import()` reaches stay out of it.
