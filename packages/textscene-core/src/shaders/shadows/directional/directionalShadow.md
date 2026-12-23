# Directional shadow fitting

The fitter fits each shadow-casting directional light's shadow to the viewing camera, in one,
two or four splits by `directional_shadow_mode`. It ports Godot 4.6.3's
`RendererSceneCull::_light_instance_setup_directional_shadow`
(`servers/rendering/renderer_scene_cull.cpp:2134-2353`), the split lookup of
`scene_forward_clustered.glsl:2403-2478`, the distance fade of `:2491`, the PCF of
`scene_forward_lights_inc.glsl:283-308` and the soft shadow of `scene_forward_clustered.glsl:2310-2398`.

## Who does what

- A light declares its shadow on `userData` through `directionalShadowUserData`
  (`declaration.ts`). The DirectionalLight3D component and the preview sun do this. Neither
  sets a shadow camera. The declaration carries the split count, the three split offsets,
  `directional_shadow_blend_splits`, `directional_shadow_fade_start` and whether the light
  shares the atlas. A DirectionalLight3D defaults to four splits
  (`light_3d.cpp:606`), and so does the editor's preview sun (`node_3d_editor_plugin.cpp:10383`).
- `<SceneShadowFitter>` (`../../../r3f/SceneShadowFitter.tsx`) is mounted inside `<TscnSceneContents>`, so
  the web previewer, the VS Code extension and the visual harness all mount it. It fits every
  declared light in Godot's list of shadowed lights to the camera of each render of the scene,
  through `scene.onBeforeRender` (`r3f/sceneRenderCamera.ts`). three calls that hook after it
  updates the world matrices and before the shadow pass. So each render gets a fit to its own
  camera: the main view, a SubViewport pass that renders the shared world, and a screenshot. No
  render order matters. The positional fit runs after this one, from the same walk of the scene's
  lights (`../positional/positionalShadow.md`).
- A 3D SubViewport that renders its own portal scene hooks that scene with
  `useSceneShadowFit`. Its unmount hands every declared light its own shading and layers
  back.
- Every light in the shadow list draws into its share of one atlas texture (`shadowAtlas.ts`), and
  every lit program samples that texture through one sampler (`../../../r3f/directionalShadow/shadowAtlasChunk.ts`).
- A light without a declaration keeps its shadow camera and its map as three built them.

## Godot's light lists

Godot draws the first eight visible directional lights on a visible layer, in scenario order, and
stops there (`renderer_scene_cull.cpp:3257-3262`). Of those eight, a light whose shadow is on and
whose `sky_mode` is not Sky Only joins `lights_with_shadow` (`:3271-3273`). Only a light in that
list has a shadow. `lightLists.ts` builds both lists from the visible declared lights in pre-order.

- A light in the shadow list casts in its share of the atlas through a split sun, in one, two or
  four splits.
- A light among the eight but outside the shadow list gets no fit and no split sun. Its declarer
  derives `castShadow` from the same declaration, so that is off.
- A visible light past the eighth leaves three's render through its layers (`droppedLight.ts`), so
  it neither lights nor casts, as in Godot.
- A hidden light gets no fit and keeps no split sun, as three renders neither.

Godot builds the lists per camera, from the layers that camera sees (`:3258`). The previewer maps
neither `cull_mask` nor `layers` onto three's layers, so every camera that renders a scene sees every
light. The main view, a SubViewport pass and a screenshot all keep three's default layer. Only the 2D
light accumulation pass changes its camera's layers, and it renders a 2D canvas, which has no fitter.
So the lists ignore layers, and every render of a steady scene gets the same lists.

Lists per camera would cost more where two cameras differ. Each render would attach or release a
split sun and move every share of the atlas. three keys a program by `NUM_SUN_LIGHT_SHADOWS`
(r187 `WebGLPrograms.js:494`) and keeps each program a material compiled (`WebGLRenderer.js:2224-2247`).
So the first change compiles every lit material again, and each later change switches every
material's program and uploads its uniforms again, since the lights' state version moves
(r187 `WebGLLights.js:493-545`).

## The port

1. The slice runs from the camera's near plane to the shadow max distance or the camera's far
   plane, whichever is nearer (`:2143-2149`). An orthogonal camera ignores the max distance.
2. The splits cut the slice at `split_1`, `split_2` and `split_3` of its length (`:2170-2175`).
   The last split always ends at the slice's far end, so a light with two splits never reads
   `split_2`. With blending on, each split after the first starts where the previous one starts
   (`:2197`, `:2200`).
3. Each split's eight corners give a centre and a radius. The radius grows by one texel on each
   side (`:2282`).
4. Each box is the sphere's square across the light, with each edge snapped to four radii over
   the split's texture size (`:2303-2307`). The snap keeps the shadow's texel grid still while
   the camera moves.
5. Every visible shadowed directional light shares one atlas,
   `rendering/lights_and_shadows/directional_shadow/size` texels square, 4096 by default
   (`rendering_server.cpp:3704`). The size rounds up to a power of two, as the editor rounds it
   (`light_storage.cpp:2556`). Only a light in Godot's
   shadow list takes a share (`renderer_scene_cull.cpp:3257-3282`). The atlas splits into a grid that doubles its
   columns, then its rows, until it holds every light (`light_storage.cpp:2577-2597`). So two
   lights take its halves by width at full height.

   Within a light's share, two splits take its halves by height and four take its quadrants
   (`render_forward_clustered.cpp:2610-2630`). A split counts its texels against the larger
   side of its rectangle (`light_storage.cpp:2603-2623`): at the default size, 4096 for one light
   with one or two splits and 2048 for four. The normal bias counts in those texels (`:2347`,
   `light_storage.cpp:724`), so the fitter turns it into world units for each box.

6. The far side of each box sits one radius past its centre. The near side sits one radius plus
   `directional_shadow_pancake_size` towards the light (`:2284`, `:2327`). The cull reaches 1e6
   units further towards the light (`:2322`). For a positive pancake size the depth draw flattens a
   caster past the near side onto it (`scene_forward_clustered.glsl:679-682`) in each split that
   selects the caster. For a pancake size of 0 the near side clips it, as Godot's does.
7. The shadow fades out across the far end of the last split, from
   `directional_shadow_fade_start` of its far depth to that depth (`light_storage.cpp:752-754`).
   Past it nothing is shadowed (`scene_forward_clustered.glsl:2491`), although the boxes reach
   further.

## Selecting the casters

The split's six planes come from the extrema of its eight corners along the light axes,
before the square around the sphere grows and snaps to the texture grid. A soft shadow
widens the sides for the blocker search (`renderer_scene_cull.cpp:2233-2260,2289-2323`).
A box touching a split from outside fails the strict plane test (`renderer_scene_cull.h:210-225`).
For a camera with a frustum offset, Godot centres the split using the lens's field of view.

The project setting `rendering/lights_and_shadows/tighter_shadow_caster_culling` defaults
to true. Each sun then also tests against the viewing frustum extended towards that light
(`rendering_light_culler.cpp:231-314`). This test keeps the lens offset and admits boundary
contact. The planes and silhouette corners follow the camera even when the render target
turns clip Y. With the setting off only the split planes apply.

The surface draw hooks give the shadow pass access to the whole node's world box.
`custom_aabb` replaces the mesh box and `extra_cull_margin` grows it in local space before
the world transform. All surfaces of that instance share the selection for the duration
of one light's split draws. Each `updateMatrices` starts a new pass, even with an unchanged
camera. A moved node or a mesh, bounds or light edit is measured again on the next draw.
Until the node is placed, each surface uses its own current bounds.

## The fade

three shadows every receiver inside a shadow camera's box. Each box is a square round a sphere,
so the last one reaches past the slice's far end. The split lookup (`../../../r3f/directionalShadow/splitShadowChunk.ts`) mixes
each sun shadow towards unshadowed by the receiver's view depth, as Godot does
(`scene_forward_clustered.glsl:2491`).

- Godot's fade runs from `fade_start` of `shadow_split_offsets[3]` to that depth. Slot 3 holds
  the last split's far end in every mode (`light_storage.cpp:711`), which is the slice's far end
  (`renderer_scene_cull.cpp:2175`). The fade mixes whichever split the fragment sampled, after
  the split lookup and the soft shadow. So an orthogonal light and a light with splits fade over
  the same depths, and a small `fade_start` reaches into the nearer splits too.
- The fit gives each split sun its fade with its slots. `../../../r3f/directionalShadow/sunShadowUniforms.ts` writes it with the
  sun's other terms after each shadow pass, as one `vec2` per sun shadow, in the order of three's
  sun shadows.
- A sun no fit has placed holds a fade whose ends do not ascend, and the shader reads that as no
  fade. A light without a declaration casts on three's directional path, unfaded.

## The split lookup

A fragment takes the first split whose far end lies past its view depth (`:2408-2440`). The last
split takes everything beyond the third far end. The far ends are Godot's
`shadow_split_offsets`, and a light with two splits repeats its last far end in the slots past
it (`light_storage.cpp:704`, `:711`).

Without blending, a split's filter radius scales by the first split's far end over its own
(`:2422-2443`). So a far split's blur keeps about the same world size as the first split's.
With blending, every split keeps the full radius and mixes in the next split's shadow over the
last tenth of its own depth (`:2445-2478`). The lookup samples the next split only inside that
band, where its weight is above zero. An orthogonal light never blends
(`light_storage.cpp:705`).

## The filter

Godot's PCF kernel is a Vogel disk whose radius is `soft_shadow_scale` atlas texels on each axis
(`scene_forward_clustered.glsl:2443`, `scene_forward_lights_inc.glsl:283-308`). For a light
without an angular size, `soft_shadow_scale` is `shadow_blur` times the radius of the project's
`directional_shadow/soft_shadow_filter_quality` (`light_storage.cpp:697-703`,
`renderer_scene_render_rd.cpp:1194-1223`): 1 at Hard, 2 at the default Soft Low and 4 at Soft
Ultra. The light's declaration holds it (`godotShadowDeclaration.ts`), and the light's row writes
it (`directionalShadowRow.ts`).

`../../../r3f/directionalShadow/splitShadowChunk.ts` replaces three's five-tap PCF with Godot's `sample_directional_pcf_shadow`
for each split it samples:

- The kernel is the taps of `get_vogel_disk` for the project's directional quality: none at Hard,
  four at the default Soft Low and 32 at Soft Ultra (`rendering_server.cpp:3706`,
  `renderer_scene_render_rd.cpp:1194-1228`). The tap counts are part of the specialisation, so a
  project compiles the program of its own quality (`../../spatial/packedSpecialisation.ts`). The
  positional lookups take the disk of the positional quality.
- The kernel turns per fragment by `quick_hash` of its position, with its rows counted from the top
  of the framebuffer, as Vulkan's are (`scene_forward_lights_inc.glsl:278-281`, `:292-298`).
  The renderer's shadow pass records that framebuffer's height before each draw
  (`../shadowPass.ts`), and `TscnCanvas` mounts it beside this fitter.
- The pixel size is one texel of the whole atlas times `soft_shadow_scale` and the split's blur
  factor. The scene data reads the atlas's side from its colour texture (`../../spatial/directionalLights.ts`).

The kernel, the turn and the PCF are one GLSL block in `../../../r3f/shadowFilter/softShadowFilter.ts`,
which the omni and spot lookups share. `installSoftShadowFilter` puts it in
`shadowmap_pars_fragment` once, ahead of every shadow block, and both lookups' installs call it
first. So the soft edge's dither matches Godot's pixel for pixel where the shadow map matches. The
lookup keeps three's test that leaves a receiver outside the atlas or past its far plane unshadowed.
A map type other than PCF keeps three's own lookup.

## The soft shadow

A light that lights surfaces, with a `light_angular_distance` above zero, a shadow and a
`shadow_blur` above zero, turns on Godot's directional soft shadows for the render
(`light_storage.cpp:632`, `:680-686`). Then every directional light with an angular distance
searches for blockers in place of the PCF (`scene_forward_clustered.glsl:2310-2398`), and lights a
surface with its size term, `1 - cos` of the angle (`light_storage.cpp:670`,
`scene_forward_clustered.glsl:2617`). Without the flag, the light keeps the PCF and no size term.
`godot/rendering/lights/directionalSoftShadow.ts` holds these facts.

- The light pass defines `GODOT_USE_DIRECTIONAL_SOFT_SHADOWS` on every lit material while a light
  of any scene turns the flag on, drawn or not (`../../../r3f/shadowFilter/softShadowSearch.ts`). Only a
  program with that define compiles the search. A light that no camera draws keeps its angle off.
- Each split searches its own box (`sample_directional_soft_shadow`,
  `scene_forward_lights_inc.glsl:381-424`). The search radius grows with the receiver's distance
  from the box's light side, Godot's `range_begin` (`renderer_scene_cull.cpp:2327`, `:2349`).
  Godot measures that distance in view space from a range start in world space, so the radius moves
  with the camera. The search does the same.
- The box's size in the atlas, Godot's `uv_scale`, is the length of the slot matrix's x and y rows.
- A blending light blends each split over the whole split before it, from the camera for the first
  (`scene_forward_clustered.glsl:2348`, `:2373`, `:2398`).
- The depth grows away from the light, where Godot's reversed depth shrinks, so a blocker is a
  smaller depth.
- Godot's penumbra divides by a blocker's distance from its near plane, the range start
  (`scene_forward_lights_inc.glsl:407`). The box's near plane is the range start, so the search
  finds its depth, `lightSide`, through the slot matrix's z row, as 0. The depth draw flattens a
  blocker nearer the light to `0.9999` of the depth range (`scene_forward_clustered.glsl:679-682`),
  and the search raises any blocker to `1e-4` of the range past `lightSide`.
- The fitter widens each split's box by the tangent of the angle times its depth
  (`renderer_scene_cull.cpp:2286-2299`), so a caster the search reaches is in the box.
- The search reads the atlas's depth raw, from its colour attachment. The atlas pass of the
  positional shadows draws the suns' shares too, with `FlattenedAtlasDepthMaterial`, or
  `AtlasDepthMaterial` for a pancake size of 0, which write the depth again into that colour (`../positional/atlasDepthPass.ts`). So a `DirectionalSplitShadow`
  turns three's own update off.

## The three.js design

three r187's WebGL renderer draws a shadow with several viewports only for a light on its sun path
(`isSunLight`). `WebGLShadowMap.js:287-362` renders one viewport per slot into one map, and
`WebGLLights.js:289-326` uploads one matrix and one vec4 per slot. So every light in the shadow list
shades through three parts, whatever its split count:

- `SplitSunLight` (`splitSun.ts`), a child of the declared light on the sun path. The fitter
  attaches it with the light's first successful fit, and then hides the declared light from the
  render through its layers. Each fit copies the declared light's colour, intensity and shadow
  strength onto it. A light that stops casting or leaves the shadow list, and the fitter's
  unmount, remove it and restore the declared light.
- `DirectionalSplitShadow` (`splitShadow.ts`), the sun's shadow: one orthographic camera per
  slot, and a world-to-atlas matrix per slot. It draws into the light's share of the atlas, with
  the splits where Godot puts them in that share. A slot past the light's last split draws nothing
  and repeats the last split's matrix.
- `../../../r3f/directionalShadow/splitShadowChunk.ts`, which replaces three's cascade walk in `shadowmap_pars_fragment` with
  Godot's split lookup and PCF, and gives every sun four slots. It reads each slot's matrix as the
  three rows `../../../r3f/directionalShadow/sunShadowUniforms.ts` writes, in place of three's `mat4` (Fragment uniforms).
  `installShaderPatches` installs it when a canvas is created, before any program compiles.

`fitDirectionalShadowSplits.ts` holds the maths. It fits one box per split through
`DirectionalShadowBoxFitter`, which computes the light's axes once. It returns
the boxes, the light's fade and the four slots the shader reads. Each slot holds its split's far
end, depth bias, normal bias and blend start. The lookup never reads slot 3's blend start.

A light with one split takes the same path as one with more. three computes a sun's shadow
coordinate per fragment, as Godot does (`scene_forward_clustered.glsl:2413`), where its directional
path computes it per vertex. The two differ only in float rounding.

The other two designs cost more. One `DirectionalLight` per split lights the scene once per
split, and still needs a shader patch to pick a split by depth. A hand-rolled atlas pass would
duplicate three's caster culling, its depth materials and its shadow uniforms. The sun path
keeps all three.

## The shared atlas

Godot keeps one directional shadow atlas, and every directional light samples it through one
binding (`light_storage.cpp:2572-2621`, `scene_forward_clustered_inc.glsl:374`). Here too, one
square `WebGLRenderTarget` holds every share (`shadowAtlas.ts`). The light pass gives it the
project's size once `project.godot` loads (`../../../r3f/SceneShadowFitter.tsx`), so a frame before
that draws at 4096. A new size frees the atlas, and three builds it again at its next draw. The
atlas is one for the page, so two previews of two projects on one page share the last size set.
The light lists, the frame extents and the pixel size read the atlas's own width:

- Each `DirectionalSplitShadow` holds the atlas as its `map` from construction. three builds a map
  only for a shadow that has none (r187 `WebGLShadowMap.js:203`), so every shadow keeps it.
- `mapSize` is one split's rectangle, and the frame extents are the atlas over that rectangle. So
  every shadow asks three for the atlas's own size, and three never resizes it
  (r187 `WebGLShadowMap.js:281-285`). Each slot's viewport and matrix place the split at its texels in
  the atlas.
- three binds and clears a shadow's whole map before it draws the shadow (`:340-341`). The shadow
  pass lets only the first of these clears through in a pass (`../oneAtlasClear.ts`), so the atlas is
  cleared whole once and each later sun keeps the shares drawn before it. Godot also clears the
  whole atlas once per frame (`render_forward_clustered.cpp:1542`). That one clear turns the
  scissor off. Each sun's draws keep the scissor on its share, because a viewport does not clip a
  wide point or line.
- `../../../r3f/directionalShadow/shadowAtlasChunk.ts` replaces three's array of sun shadow samplers with one sampler,
  `directionalShadowAtlas`, in `shadowmap_pars_fragment`, `lights_fragment_begin` and
  `shadowmask_pars_fragment`. It gives every lit `ShaderLib` entry and `UniformsLib.lights` that
  uniform. three no longer finds a `sunShadowMap` uniform in the program, so it binds no unit for
  it (r187 `WebGLRenderer.js:2668-2672`).
- `cloneUniforms` clones a texture for each material (r187 `UniformsUtils.js:28-39`). The atlas's
  depth texture answers a clone with itself, so every material samples the one atlas.
- A `ShaderMaterial` with `lights: true` that does not merge `UniformsLib.lights` lacks the
  uniform. It samples three's empty shadow texture, which shadows nothing
  (r187 `WebGLUniforms.js:586-598`).
- A shadow lets go of the atlas when its sun is removed. The last holder frees the atlas's GPU
  memory, and three builds it again at the next shadow pass that draws into it.
- The atlas holds a 16-bit depth texture, as Godot's default `directional_shadow/16_bits` does
  (`rendering_server.cpp:3708`), that compares less-or-equal with linear filtering, as three's PCF
  map does (r187 `WebGLShadowMap.js:253-266`). `TscnCanvas` never reverses the depth buffer.
- `splitShadow.test.ts` reads three's shadow pass and `setRenderTarget`, and fails on a release
  that changes what the atlas relies on.

### Texture units

WebGL 2 promises only 16 texture units in a fragment program (`MAX_TEXTURE_IMAGE_UNITS`), and Chrome gives 16 on Direct3D 11 and on Metal. So the suns share the one unit of the sun shadow atlas. The omni and spot shadows share the one unit of the positional shadow atlas (`../positional/positionalShadow.md`). A sampler for each sun would pass 16 units with a material of many maps, or under a few scene features.

A Forward+ or Mobile program of a default StandardMaterial3D declares 8 samplers in a scene that shows no feature. They read the sky radiance, the frame rows, the DFG table and the two shadow atlases. They also read the albedo, metallic and roughness maps that Godot's generated shader always declares (`material.cpp:969`, `:1024`, `:1030-1042`). Each feature the render shows adds samplers. SSR, SSIL and SSAO are screen-space reflection, indirect lighting and ambient occlusion. The previewer's warning names each feature as the table does:

| Feature | Samplers |
|---|--:|
| SSR | 2 |
| SSIL | 1 |
| SSAO | 1 |
| volumetric fog | 1 |
| decals | 2 |
| light projectors | 1 |
| area lights | 3 |
| reflection probes | 1 |
| positional soft shadows | 1 |
| directional soft shadows | 1 |

A lightmapped draw declares 2 more samplers: the lightmap and its shadowmask. No program drops them.

three numbers the samplers of both stages in one sequence, and warns on each draw past `maxTextures` (r187 `WebGLTextures.js:572-586`). So the fit counts the samplers of both stages against that limit, and three does not warn for a fitted program. A skinned, blend-shape or MultiMesh draw also reads samplers in its vertex stage, so it can drop a feature that its GPU could draw.

A program past the device's texture units drops scene features for its material in the order of the table, until it fits. The lightmap, the shadow atlases, the sky radiance, the frame rows, the DFG table and the material's own maps stay, so hard shadows remain. The previewer warns once for each set of features that a material drops, and names those features and the device's limit. A program that fits drops nothing. ADR-0126 holds the decision.

`textureUnitFit.contract.test.ts` (`shaders/spatial/`) checks the counts of this section against the samplers of generated programs, and its table against the table that `textureUnitFit.test.ts` measures.

### The other designs

- A cap on the shadowed suns, tied to the material's own sampler count, drops shadows that Godot
  draws. three also sets up one light state per render (r187 `WebGLLights.js:221-549`), so a cap that
  differs between materials needs a light list per material.
- A depth texture array, one layer per light, sampled through one `sampler2DArrayShadow`. three
  r187 draws a light's shadow only into a 2D or a cube target, so it needs a shadow pass of its
  own. Each layer is the full atlas, so eight lights take eight times the memory.
- A copy of each light's own map into an atlas after the shadow pass. It samples one texture, but
  it keeps every texel twice, about 256 MiB, and adds a copy pass to each render.
- An orthogonal light on three's directional path keeps a sampler of its own beside the atlas. A
  patch that made that path sample the atlas would also do so for an undeclared light, which draws
  into its own map.

## Cost

Run [`pnpm perf:lights --shadows --godot`](../../../../../../scripts/perf/README.md#directional-shadow-casters)
to reproduce the selections below. Each camera sees the same field of 1,024 opaque boxes
with one box and the sun moving. A box drawn by several splits contributes once per split.
Godot can batch many of those objects into one draw call.

| Splits | Front | Soft sun | Orthogonal | Offset frustum |
| -----: | ----: | -------: | ---------: | -------------: |
|      1 |   938 |      746 |        359 |            198 |
|      2 |   970 |      811 |        359 |            233 |
|      4 |  1818 |     1820 |        359 |            353 |

The CPU timer covers the moving scene, fit and four frustum walks. Use the WebGL
report for actual draw calls. A slot past the last split rejects every caster three tests
against a frustum. A caster with `frustumCulled` off skips that test
(r187 `WebGLShadowMap.js:528`), so it draws into every slot, including unused slots at zero size.

The atlas is one target, as three builds a shadow map: an RG colour attachment of two bytes
that holds the depth again for the soft shadow, beside a 16-bit depth texture, so at 4096 it takes
about 64 MiB. Godot's atlas takes 32 MiB, since it stores 16-bit depth and nothing else
(`rendering_server.cpp:3708`). A change in how many lights share the atlas
moves each light's share and keeps the atlas.

### Fragment uniforms

WebGL 2 guarantees 224 fragment uniform vectors (`MAX_FRAGMENT_UNIFORM_VECTORS`), and ANGLE
packs a WebGL program's uniforms by the rule of GLSL ES 1.00 Appendix A.7. Every sun shadow
declares four slots, since the shader finds a light's slots at `shadowIndex * SUN_LIGHT_CASCADES`.
Each slot takes three vec4 rows of its matrix and a vec4. With the sun's light, its shadow and its
fade, a shadowed sun takes about 20 vectors, whatever its split count.

three declares each slot's matrix as a `mat4`, which takes four vectors. The fourth row of every
slot matrix is (0, 0, 0, 1): it is a bias times an orthographic projection times a view. So the
patch declares three vec4 rows per slot in its place, and `../../../r3f/directionalShadow/sunShadowUniforms.ts` writes them from the
slot matrices after each shadow pass. That saves four vectors per sun.

The shadow list holds at most eight lights, so a program samples at most eight sun shadows.
`node scripts/uniform-vectors/measure.mjs` measures each case in the visual harness's Chromium. It
uploads the scene, links each lit program's fragment shader again with a vertex shader that only
declares its outputs, and packs its active non-sampler uniforms by A.7, as ANGLE's
`VariablePacker` does. It prints the highest of the lit programs each scene compiles:

| Shadowed suns           | `MeshStandardMaterial` | `MeshPhysicalMaterial` with five maps, clearcoat, a sky and fog |
| ----------------------- | ---------------------- | --------------------------------------------------------------- |
| 1                       | 33                     | 60                                                              |
| 8                       | 173                    | 200                                                             |
| 9 (8 sun shadows drawn) | 173                    | 200                                                             |
| 1, soft                 | 35                     | 62                                                              |
| 8, soft                 | 189                    | 216                                                             |

A scene without a light draws the preview sun, so it counts as one sun. The ninth sun leaves the
shadow list. Every case fits the 224 vectors WebGL 2 guarantees. The harness's SwiftShader
reports 4096.

A sun with one or two splits costs the same as one with four. A program compiled with the soft
shadow's define adds two vec4 per sun shadow: the direction towards the light with the angle, and
the four slots' range starts. The slot rows give the box sizes. The rows marked soft have the
define. A slot count that varied by scene would need a define three's program key does not hold
(r187 `WebGLPrograms.js:487-494`), so a material would reuse a program compiled for another count.

## Where it differs from Godot

- **Last of two splits.** With blending on, Godot's last split of two blends towards a third
  slot it never set up. Here the last split never blends.
- **Clip planes.** Godot's editor camera clips at 0.05 and 4000 (`editor_settings.cpp:931-932`),
  and framing a node keeps both. The previewer's editor camera starts at react-three-fiber's 0.1
  and 1000. Framing sets its clip planes to a two-hundredth and two hundred times the framing
  distance (`../../../r3f/editorView/frameSceneBounds.ts`, ADR-0029). The slice, the split ends and the fade follow those
  planes. An authored Camera3D keeps its own planes, as in Godot.
