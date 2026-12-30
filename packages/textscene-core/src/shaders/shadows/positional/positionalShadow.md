# Positional shadow atlas

Every omni, spot and area shadow draws into one atlas texture, which every lit surface reads as
Godot's `shadow_atlas`. The atlas ports Godot 4.6.3's: the slot allocation
(`light_storage.cpp:2155-2522`), the spot shadow pass into its slot
(`render_forward_clustered.cpp:2712-2718`), and the omni cube with its copy into two paraboloids
(`:2676-2695`, `:2722-2738`, `copy_effects.cpp:1082-1119`). The area shadow ports Godot
4.7.2's: one paraboloid in one slot (4.7.2 `render_forward_clustered.cpp:2755-2768`). Each surface
draws Godot's own shader text (ADR-0076), so that text does the lookups.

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
- `positionalShadowRow.ts` gives each light with a slot its shadow row, and
  `../../../r3f/surfaceLight/positionalSurfaceLights.ts` publishes the rows with the scene's omni, spot
  and area lights. A light without a slot gets no row, so it shadows nothing.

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
- A camera with another `cull_mask` shows other casters, so its first render draws the map again.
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
  cannot do in one draw. In the previewer, depth draws and the omni copy write colour when a view needs
  raw depth. The first such read redraws visible maps in the rectangle around depth-only changes.
  A partial pass first copies the stored depth in that rectangle into the colour channels
  (`refillAtlasColour.ts`). This covers both sides of an omni light and any hidden slots.
  A shared target remembers raw reads through the next frame on the same canvas, so an early view
  can prepare colour for a later one. A new fit or a release clears that view's demand immediately.
  A paused view keeps its slots and stops requesting colour after a frame without a draw.
  Renders inside a shadow reader use their own materials without replacing the view's demand.
  A cube copy clears no texels. A slot clear leaves a cube with updates off intact. Only an unscissored
  atlas clear makes the entire colour attachment stale.
  Dropping the last reader leaves every kept slot in place.
- `atlasDepthKinds.ts` lists the depth draws. A surface that draws Godot's text casts with its own depth
  variant (`../transpiledCaster.ts`). Any other caster draws with a depth material of
  `../../../r3f/positionalShadow/atlasDepthMaterials.ts`.

## Spot shadows

three's own pass never draws a spot shadow (`autoUpdate` is off), because three's depth material
writes no packed depth into the colour. The shadow pass then runs three's pass again with the
slotted spot lights alone, each caster wearing the `spot` depth as its `customDepthMaterial`.

An `AtlasSpotShadow` holds the atlas as its `map`. three builds a map only for a shadow that has
none (r187 `WebGLShadowMap.js:203`), so it never builds one. Its `mapSize` is the slot, and its frame
extents are the atlas over the slot, so three asks for the atlas's own size and never resizes it.
Its one viewport is the slot.

three calls `updateMatrices` before it binds and clears the atlas for the light
(r187 `WebGLShadowMap.js:291`, `:340-341`). The shadow then:

1. Turns its camera to the light's own axes, as Godot's spot camera takes the light's transform
   (`renderer_scene_cull.cpp:2582`). three aims at the target with the world's up, which rolls the
   slot's texels about the light's axis.
2. Builds its matrix with the slot's rectangle, so the volumetric fog's lookup reads the slot, as
   Godot's `atlas_rect` places it (`scene_forward_lights_inc.glsl:846`).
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

The inset leaves a border that a filtered raw read can sample. The copy includes this border
and both halves. It leaves the depth texture intact and restores its compare and filter.

An omni light's row holds the first slot's rectangle, the step to the second and the light's pose,
which gives Godot's `shadow_matrix` (`light_storage.cpp:981-1003`).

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
  pass again with the slotted area lights alone. Each caster wears the `paraboloid` depth as its
  `customDepthMaterial` for that pass, as three's depth material is private
  (r187 `WebGLShadowMap.js:435-439`).
- The lookup searches for blockers when the light has a `light_size` and a `shadow_blur`, and
  filters with the omni PCF otherwise (4.7.2 `light_storage.cpp:1199-1210`). Every area light
  pairs its receivers with soft shadows (4.7.2 `renderer_scene_cull.cpp:1795`).
- The lookup is part of the area light text that the template carries
  (`../../template/areaLightTemplate.ts`).

## The lookups

Godot's text holds the lookups (`scene_forward_lights_inc.glsl:310-379`, `:474-597`, `:776-847`, and
4.7.2 `:1008-1110` for an area light). `../../spatial/positionalShadows.ts` gives it what a lookup reads:

- The atlas: the depth texture for the compared reads and the colour for the raw ones. A raw read takes
  four texels of the colour and filters them in the shader, as Godot's linear sampler filters the depth.
  The GPU would filter the two bytes at 8 bits.
- The pixel size: one texel of the atlas texture.
- The two kernels of the project's `positional_shadow/soft_shadow_filter_quality`: the taps of
  `get_vogel_disk` for the PCF, none at Hard, four at the default Soft Low and 32 at Soft Ultra, and
  the taps of the blocker search, eight at Soft Low (`renderer_scene_render_rd.cpp:45-55`,
  `:1147-1181`), as `godot/rendering/lights/softShadowKernel.ts` computes them.

Each light's row holds its soft shadow's scale: `shadow_blur` times the radius of the project's
positional quality, or `shadow_blur` alone for a light that searches for blockers
(`light_storage.cpp:986-999`, `:1015-1022`, `../../spatial/positionalLights.ts`).

Vulkan counts `gl_FragCoord` rows from the top of the framebuffer, so the template's does too
(`../../template/vulkanStage.ts`). The kernel's turn, `quick_hash` of the fragment's position
(`scene_forward_lights_inc.glsl:278-281`, `:343-350`), is then Godot's at each pixel.

The volumetric fog reads the same slots with a lookup of its own (`../../../r3f/fog/volumetricFogShaders.ts`).
It takes an omni slot without the inset of one texel that a surface takes (4.7.2
`volumetric_fog_process.glsl:502-511`). It reads the depth texture raw, so its draw turns the compare
and the filter off (`../filter/uncomparedDepth.ts`).

## Texture units

Every lit Forward+ or Mobile program that receives shadows reads the atlas depth that the lookups compare, whether a light casts a shadow or not. A light that searches for blockers adds the atlas colour. A program reads the colour only for an instance that pairs with a light with a size, as Godot's `sc_use_light_soft_shadows` folds the read out (`render_forward_clustered.cpp:426`). So a program without such a light binds no colour sampler.

`../directional/directionalShadow.md` holds the unit limit, the units of each feature and the order a program drops them in.

## Where it differs from Godot

- **Camera mask.** The first render of a camera with another `cull_mask` draws the map again. Godot
  keeps the old map until the light or one of its casters changes. The previewer then shows what a
  new Godot run with that camera shows, as it moves from the editor's camera to the game's in one
  viewport.
- **Shared texture.** A PCF tap at a slot's edge can read the neighbouring slot. In Godot that slot
  holds a light of the same viewport. Here it can hold another viewport's light.
- **Memory.** At 4096 the atlas takes 64 MiB, where Godot's takes 32 MiB, because the colour
  attachment holds the depth again for the blocker search.
- **Depth convention.** The copy writes depth for three's standard depth buffer. `TscnCanvas` never
  reverses it.
