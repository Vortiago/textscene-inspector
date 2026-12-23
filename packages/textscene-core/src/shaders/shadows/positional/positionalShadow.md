# Positional shadow atlas

Every omni, spot and area shadow draws into one atlas texture, and every lit program samples it
through one sampler. It ports Godot 4.6.3's positional shadow atlas: the slot allocation
(`light_storage.cpp:2155-2522`), the spot shadow pass into its slot
(`render_forward_clustered.cpp:2712-2718`), the omni cube and its copy into two paraboloids
(`:2676-2695`, `:2722-2738`, `copy_effects.cpp:1082-1119`) and both lookups
(`scene_forward_lights_inc.glsl:310-379`, `:474-597`, `:776-847`). The area shadow ports Godot
4.7.2's: one paraboloid in one slot (4.7.2 `render_forward_clustered.cpp:2755-2768`) and its lookup
(4.7.2 `scene_forward_lights_inc.glsl:1008-1110`).

## Who does what

- A light declares its shadow on `userData` through `positionalShadowUserData` (`declaration.ts`).
  OmniLight3D, SpotLight3D and AreaLight3D do this.
- `<SceneShadowFitter>` and `useSceneShadowFit` (`../../../r3f/SceneShadowFitter.tsx`) hook each render of a
  scene. One walk of the scene's lights serves the directional fit
  (`../directional/directionalShadow.md`) and then this one. Each render asks the atlas of the
  viewport that renders for slots, in Godot's order (`fitScenePositionalShadows.ts`).
- The first fit gives the light the shadow that draws into the atlas (`adoptAtlasShadow.ts`): an
  `AtlasSpotShadow` or an `AtlasOmniShadow`. The new shadow copies what the light's component set
  on the old one. AreaLight3D attaches its `AtlasAreaShadow` itself, as three's `RectAreaLight`
  has no shadow.
- A light without a slot reads its shadow opacity as zero, and gets its own opacity back with its
  next slot (`slotOpacity.ts`).
- `<CanvasRendererScope>` (`../../../r3f/canvasRenderer/CanvasRendererScope.tsx`) wraps each canvas
  renderer's shadow pass (`../shadowPass.ts`). The pass draws the selected lights into their slots
  and leaves the other slots intact for the colour pass and the fog.
- `<SceneShadowFitter>` writes each area light's shadow terms into uniform arrays, in three's order
  of its rect area lights (`../../../r3f/areaLight/areaLightShadowUniforms.ts`).
- `../../../r3f/positionalShadow/positionalShadowChunk.ts` replaces three's omni and spot lookups with Godot's, and adds the area
  lookup that the area light chunk calls (`../../../r3f/positionalShadow/positionalShadowLookup.ts`). It installs once at import
  of `../../../r3f/TscnCanvas.tsx`, before any program compiles.

## When a light draws

A positional map belongs to its light in one viewport. Moving only the camera leaves the map in
place unless the light needs a different slot. Directional splits still draw for every view.

- `casterChanges.ts` walks the visible scene once per pass. A caster entering, leaving or moving
  tests both its former and current bounds against each light's volume and pairing mask. A change
  to cast mode, geometry, skin, instance data or the shader's depth inputs can change a shadow
  even when the bounds stay the same.
- `positionalUpdates.ts` advances the light version when the dirty light reaches the view.
  On the first draw, extra planes reject casters that cannot shadow the view. The next draw
  fills the entire map. If two cameras see the light in one frame it uses full draws while
  that continues and for 60 frames after (`renderer_scene_cull.h:711-756`).
- Each slot records the version that was actually drawn. A new or reassigned slot needs a draw.
  A missed light or a map that exceeds the remaining budget keeps its update pending. A frame
  can draw 512 shadow views including the directional splits. A spot or area costs one, a pair
  of paraboloids costs two and a cube costs six (`renderer_scene_cull.cpp:2370,2438,2527,3504`).
- The Performance panel and `textscene.profile()` count updates, tight updates and reuses per
  visible light per viewport. The Shadows step counts all shadow draws including the sun.
  `pnpm test:godot-ref positionalShadows` checks the sequence against Godot's Forward+ monitor.
  `pnpm test:perf --scene omni-spot-lights` verifies reuse on the production browser build.

## The atlas texture

Each viewport owns its slot layout. When a light gets a slot, the fit selects a target for the
following draw. The preview keeps enough storage for the default root (4096 × 4096) and a
SubViewport (2048 × 2048), or up to five default SubViewports without a root atlas. That is
80 MiB for RG8 colour and D16 depth. Smaller targets count as a default SubViewport towards
the limit. A single larger atlas uses the pool alone at the requested resolution.

When views share a target, the backing texture fits the largest of them. Each view still
allocates slots in its requested atlas size. The draw and the lookup both divide the slot
coordinates by the physical side, so a 128-texel slot occupies exactly 128 texels even in a
larger texture. The caster shader's `SCREEN_UV` uses the requesting view's atlas size
(`render_forward_clustered.cpp:2782`, `scene_forward_clustered.glsl:1294`). Only adding or
removing a view, or editing its settings, can resize a target.

Switching writers invalidates the maps in that target. The next view redraws its slots without
asking three to allocate a framebuffer. A departing view can release the storage only when
no other view uses it. Removing the last large request shrinks a shared target.

- The depth is 16-bit, as Godot's atlas stores it by default (`light_storage.cpp:2531-2533`).
- A linear filter compares it, as Godot's `shadow_sampler` does
  (`scene_shader_forward_clustered.cpp:995-1001`). Godot compares `GREATER` on its reversed depth,
  so here a receiver reads as lit only where it is strictly nearer than the caster: `Less`.
- The colour attachment holds the depth again, as two 8-bit channels, high byte in red. A lit draw
  compares the depth texture, and the blocker search reads the depth uncompared, which one texture
  cannot do in one draw. Every depth draw into the atlas writes it (`../../../r3f/positionalShadow/atlasDepthMaterials.ts`), and
  so does the omni copy.
- The depth texture and the colour texture answer a uniform clone with themselves, so every
  material samples the active atlas (r187 `UniformsUtils.js:28-41`).

## Spot shadows

three's own pass never draws a spot shadow (`autoUpdate` is off), because three's depth material
writes no packed depth into the colour. The shadow pass then runs three's pass again with the
slotted spot lights alone, each caster wearing `AtlasDepthMaterial` as its `customDepthMaterial`.

An `AtlasSpotShadow` holds the atlas as its `map`. three builds a map only for a shadow that has
none (r187 `WebGLShadowMap.js:203`), so it never builds one. Its `mapSize` is the slot, and its frame
extents are the atlas over the slot, so three asks for the atlas's own size and never resizes it.
Its one viewport is the slot.

three calls `updateMatrices` before it binds and clears the atlas for the light
(r187 `WebGLShadowMap.js:291`, `:340-341`). The shadow then:

1. Turns its camera to the light's own axes, as Godot's spot camera takes the light's transform
   (`renderer_scene_cull.cpp:2582`). three aims at the target with the world's up, which rolls the
   slot's texels about the light's axis.
2. Builds its matrix with the slot's rectangle, so the lookup reads the slot, as Godot's
   `atlas_rect` places it (`scene_forward_lights_inc.glsl:846`).
3. Sets the atlas's scissor to the slot. three binds a target with its own scissor
   (r187 `WebGLRenderer.js:3067-3097`), so the light's draws stay inside the slot.

When every occupied slot is redrawn, `../oneAtlasClear.ts` lets the first projected draw
clear the entire atlas. Otherwise each projected or paraboloid draw clears its own rectangle
(`render_forward_clustered.cpp:1570`). Copies of updated omni cubes run after those draws.

## Omni shadows

Godot's default omni mode is Cube (`light_3d.cpp:647-650`). It renders a cube of half the slot per
face, and then copies the cube into two paraboloids in neighbouring slots
(`render_forward_clustered.cpp:2680`, `:2732-2734`). The second slot is the next one in the row, or
the first of the next row after a row's last slot (`light_storage.h:683-691`).

- three renders an `AtlasOmniShadow` into its own cube (`fitCube`). The copy reads the cube's depth
  at each texel, which a depth texture allows only unfiltered and uncompared, so the cube compares
  nothing and filters nothing. The copy filters the four nearest texels itself, as Godot's linear
  sampler does. A texel past a face's edge reads the neighbouring face.
- three gives the renderer no hook between its shadow pass and its draw. So
  `installShadowPass` wraps `renderer.shadowMap.render`: three's own pass, then the slotted spot
  and area lights, then each omni light's copy, before the draw uploads the lights
  (r187 `WebGLRenderer.js:1750-1765`).
- `OmniShadowCopy` ports `cube_to_dp.glsl`. Each texel of a slot holds the distance to the light
  over its range, along the direction its paraboloid maps it to. The first slot holds the light's
  -Z half, and the second its +Z half. Godot's cube follows its own face convention, which its copy
  undoes by turning the lookup over in y. `OmniCubeCamera` turns three's faces with the light, as
  Godot's (`renderer_scene_cull.cpp:2468`), so the copy reads the cube in the light's own directions.
- A copy is a render of its own. It neither clears nor resets the frame's render info, and the
  pass restores the render target after the last copy.

In Dual Paraboloid mode, Godot draws each caster straight into the two paraboloids and bends its
vertices (`render_forward_clustered.cpp:2695-2710`). `AtlasOmniShadow` then renders no cube. It hands
three one `ParaboloidHalfLight` per paraboloid (`dualParaboloidShadow.ts`). Each half draws its slot
through a `ParaboloidCamera`, with the casters culled by Godot's planes for that half
(`DUAL_PARABOLOID_CULL_PLANES`).

The lookup reads the slot from the omni light's `pointShadowMatrix`. Its upper rows hold Godot's
world-to-light transform (`light_storage.cpp:989-991`). Its bottom row, which a light-space position
never needs, holds the first slot's corner and the step to the second, in units of the atlas
texture. three writes the matrix while it renders the cube (r187 `WebGLShadowMap.js:322`), so the pass
writes it after the copy. three hands each light's own matrix to the lit programs by reference
(r187 `WebGLLights.js:446`).

## Area shadows

An AreaLight3D's shadow is one paraboloid facing the light's -Z, which Godot renders straight into
one slot: each vertex bends onto the paraboloid, and its depth is its distance to the light over
the range plus half the rectangle's diagonal (4.7.2 `scene_forward_clustered.glsl:503-518`).

- `AtlasAreaShadow` holds the atlas as its `map`, with its slot as its one viewport, as a spot
  shadow does. Its camera has the light's pose and a projection that maps the bent depth onto the
  depth range (`ParaboloidCamera`).
- Its caster volume is the light's box: the range in front of the rectangle, widened by its half
  sides. A caster's world box must meet the box's planes, as Godot culls an instance's AABB
  (4.7.2 `renderer_scene_cull.cpp:2599-2662`). three's own test takes the bounding sphere.
- three never draws the shadow by itself (`autoUpdate` is off). The shadow pass then runs three's
  pass again with the slotted area lights alone. Each caster wears `ParaboloidDepthMaterial` as its
  `customDepthMaterial` for that pass, as three's depth material is private
  (r187 `WebGLShadowMap.js:435-439`). A surface that cuts its alpha keeps the bend in its own copy.
- The lookup searches for blockers when the light has a `light_size` and a `shadow_blur`, and
  filters with the omni PCF otherwise (4.7.2 `light_storage.cpp:1199-1210`). Every area light
  pairs its receivers with soft shadows (4.7.2 `renderer_scene_cull.cpp:1795`).
- The area light chunk multiplies both of Godot's terms by the shadow, through
  `GODOT_AREA_SHADOW`. A program without the positional lookups reads every area light as lit.

## The lookups

`../../../r3f/positionalShadow/positionalShadowLookup.ts` ports Godot's lookups:

- The receiver offsets: the normal bias in ten texels of the slot, scaled by how far the surface
  turns from the light, and the depth bias in Godot's units (`:483-489`, `:586-595`, `:780-787`).
- `sample_pcf_shadow` for a spot light: `soft_shadow_scale` atlas texels (`:310-335`, `:847`).
- `sample_omni_pcf_shadow` for an omni light, inside a paraboloid inset one texel per side. A tap
  that leaves the unit disc reads the other paraboloid (`:337-379`, `:476-478`).
  The volumetric fog reads the same slot without the inset, as Godot's fog does (4.7.2
  `volumetric_fog_process.glsl:502-511`). `godotOmniSlot` in `../../../r3f/positionalShadow/paraboloidUv.ts` decodes the slot for
  both, with the inset as its argument.
- The blocker search of a light with a `light_size` and a `shadow_blur`: the taps of the penumbra
  kernel of the project's `positional_shadow/soft_shadow_filter_quality`, eight at Soft Low, find
  the blockers, and eight more spread the penumbra by their average depth
  (`:491-570`, `:789-837`, `renderer_scene_render_rd.cpp:1147-1176`). It reads four texels of the
  colour and filters them as Godot's linear sampler filters the depth. A spot light's taps stay
  inside its slot.
- The soft shadow's scale: `shadow_blur` times the radius of the project's positional quality, or
  `shadow_blur` alone for a light that searches for blockers. The light's declaration holds the
  radius, and the light's row writes the scale (`../../spatial/positionalLights.ts`). Godot's
  lookups read the penumbra's size only times its scale. A spot light's lookup turns that spread
  into units of the atlas through its range and its cone (`light_storage.cpp:1015-1019`).
- The PCF kernel of the project's positional quality: the taps of `get_vogel_disk`, none at Hard,
  four at the default Soft Low and 32 at Soft Ultra (`renderer_scene_render_rd.cpp:45-55`,
  `:1147-1181`), as `godot/rendering/lights/softShadowKernel.ts` computes them.
- The kernel's turn: `quick_hash` of the fragment's position (`:278-281`, `:343-350`). Vulkan counts
  `gl_FragCoord` rows from the top and WebGL from the bottom, so the lookups count from the top of
  the framebuffer the render draws into (`../../../r3f/shadowFilter/framebufferRows.ts`). The same pixel then
  takes the same turn as in Godot.

The kernel, its turn and the spot PCF are one GLSL block in `../../../r3f/shadowFilter/softShadowFilter.ts`,
which the directional lookup shares (`../directional/directionalShadow.md`). The positional
install puts it in `shadowmap_pars_fragment` first, once, ahead of every shadow block.

## Texture units

Every lit Forward+ or Mobile program that receives shadows reads the atlas depth that the lookups compare, whether a light casts a shadow or not. A light that searches for blockers adds the atlas colour. A program reads the colour only for an instance that pairs with a light with a size, as Godot's `sc_use_light_soft_shadows` folds the read out (`render_forward_clustered.cpp:426`). So a program without such a light binds no colour sampler.

`../directional/directionalShadow.md` holds the unit limit, the units of each feature and the order a program drops them in.

## Where it differs from Godot

- **Shared texture.** A PCF tap at a slot's edge can read the neighbouring slot. In Godot that slot
  holds a light of the same viewport. Here it can hold another viewport's light.
- **Memory.** At 4096 the atlas takes 64 MiB, where Godot's takes 32 MiB, because the colour
  attachment holds the depth again for the area light's blocker search.
- **Depth convention.** The copy writes depth for three's standard depth buffer. `TscnCanvas` never
  reverses it.
- **Spot projector.** A spot light's matrix maps into its slot, and three reads a spot light's
  projector `map` through the same matrix. No node gives a spot light one.
