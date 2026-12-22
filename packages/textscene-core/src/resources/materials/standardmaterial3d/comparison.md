---
type: StandardMaterial3D
category: Resources
renders_as: a THREE.MeshStandardMaterial / MeshPhysicalMaterial
---

# StandardMaterial3D

Godot's default 3D surface. The scalar PBR base maps onto `MeshStandardMaterial`, and clearcoat, rim, anisotropy or refraction upgrade it to `MeshPhysicalMaterial`. Each section drives one feature from its own fixture.

In a project with physical light units enabled, `emission_intensity` (1,000 nits by default) multiplies `emission_energy_multiplier` for the emission colour and texture. Each viewport applies its own exposure to the result.

## Metallic / roughness

<!-- compare: image=unit-material-metallic status=done fixture=unit-material-metallic.tscn -->

A `metallic = 1.0`, `roughness = 0.1` sphere reflects the preview sky. Both engines render the same blue-grey mirror. The preview glow blooms the sun's highlight into the same halo in both.

## Metallic and roughness map channels

<!-- compare: image=unit-material-texture-channel status=done fixture=unit-material-texture-channel.tscn -->

Godot reads a roughness map and a metallic map from the channel that `roughness_texture_channel` and `metallic_texture_channel` name, red by default. One map holds red 20 and green and blue 235. The left sphere takes it as roughness from red, so it is glossy. The right sphere takes it as metallic from red, so it is a dielectric, as in Godot.

## Emission

<!-- compare: image=unit-material-emissive status=done fixture=unit-material-emissive.tscn -->

An emissive sphere at `emission_energy = 2.0` glows cyan in both, and the preview environment blooms it. `emission_operator` is honoured, including MULTIPLY with no texture, which emits nothing. `emission_on_uv2` samples the mesh's UV2. The `glb-lightmap-uv2` golden draws it through a GLB's unwrapped UV2. The `primitive-mesh-uv2` golden draws it through the UV2 that each ported primitive builds under `add_uv2`.

## Emission texture

<!-- compare: image=unit-material-emission-add status=done fixture=unit-material-emission-add.tscn -->

ADD emission with both a dark red colour and a texture. Godot emits `(emission + texture) * energy` (`material.cpp:1788`). The previewer adds the texel to the colour too, so the blue texel reads magenta and the green one amber.

## ViewportTexture in another slot

<!-- compare: image=unit-sub-viewport-texture-emission status=done fixture=unit-sub-viewport-texture-emission.tscn -->

A SubViewport's target in the emission slot, over a black albedo. A material binds every slot by RID, so the target glows as it draws through the albedo in `unit-sub-viewport-texture`. A target in a pass cycle draws the missing-texture material from any slot.

## ViewportTexture sampler state

<!-- compare: image=unit-sub-viewport-texture-sampler status=done fixture=unit-sub-viewport-texture-sampler.tscn -->

A SubViewport's 8x8 target on three unshaded quads. The material's sampler applies to the target as it does to any texture (`material.cpp:760`). `texture_repeat` wraps at the edge, `uv1_scale` tiles the target, and `texture_filter = 0` keeps its texels as blocks. Both engines draw the same three quads.

## Normal map

<!-- compare: image=unit-material-normal-map-blue status=done fixture=unit-material-normal-map-blue.tscn -->

`normal_texture` reads red and green only. Both engines rebuild blue from them (`scene_forward_clustered.glsl:1437-1438`). So a map with blue 0 shades its flat texel as the bare plane, and its tilted texel brighter. An RGTC import stores no blue, so this read is the only one that shades it. A glTF material reads its normal map the same way, as Godot imports it as a StandardMaterial3D. A glTF surface without `TANGENT` reads it in the tangents Godot's import generates, and each blend shape in its own. The `glb-normal-map-no-tangents`, `glb-normal-map-shape-tangents` and `glb-shape-target-tangents` goldens draw them. Both engines tilt the normal in a frame whose tangent and binormal have unit length. So a quad with a different UV density per axis tilts each texel by its authored angle.

## Roughness limiter on a normal map

<!-- compare: image=unit-material-roughness-limiter-derivative status=done fixture=unit-material-roughness-limiter-derivative.tscn -->

A smooth metal sphere under a bumpy normal map, lit by the sun. Godot's screen-space roughness limiter spreads the highlight by the difference of the normal between the two pixels of a pair (`scene_forward_clustered.glsl:1660`). WebGL 2 has no fine derivative, so the previewer reads the normal map one texel along the pair and takes the same difference.

## Clearcoat

<!-- compare: image=unit-material-clearcoat status=done fixture=unit-material-clearcoat.tscn -->

A red sphere with a glossy clear coat. `clearcoat` maps to `MeshPhysicalMaterial.clearcoat`, and both engines show the same tight highlight over the red body. As in Godot, the coat dims only the sky's ambient light and reflection beneath it, not an omni, spot or directional light.

## Rim

<!-- compare: image=unit-material-rim status=limitation fixture=unit-material-rim.tscn -->

Godot's `rim` is a Fresnel edge term on a dark sphere. It maps to `sheen` with a low `sheenRoughness`, and the body matches Godot.

- **Approximated** The sheen is a crescent where view meets light, not an even ring round the silhouette.

## Anisotropy

<!-- compare: image=unit-material-anisotropy status=done fixture=unit-material-anisotropy.tscn -->

`anisotropy` stretches the specular highlight along the mesh's tangent. The SphereMesh carries Godot's tangents, so both engines draw a soft ring round the pole.

## Anisotropy flowmap

<!-- compare: image=unit-material-anisotropy-flowmap status=done fixture=unit-material-anisotropy-flowmap.tscn -->

`anisotropy_flowmap` carries direction in red and green and strength in alpha. The PNG has zero blue throughout. Its alpha bands switch the streak on and off across the right sphere. The left sphere has uniform strength.

## ViewportTexture as an anisotropy flowmap

<!-- compare: image=unit-sub-viewport-texture-flowmap status=done fixture=unit-sub-viewport-texture-flowmap.tscn -->

The left quad reads the plain view of a SubViewport. Two opaque ColorRects encode perpendicular directions, so the highlight changes direction halfway down the quad. The right quad has the same anisotropy without a flowmap.

## Ambient occlusion

<!-- compare: image=unit-material-ao status=done fixture=unit-material-ao.tscn -->

The left plate reads a checkerboard AO map at `ao_light_affect = 1.0`, and the right plate has AO off. Both engines draw black occluded cells under the sun, since the map darkens direct light as well as ambient light. `ao_texture_channel` picks the map channel, and `ao_on_uv2` samples the mesh's UV2.

## Diffuse mode

<!-- compare: image=unit-material-diffuse-mode status=done fixture=unit-material-diffuse-mode.tscn -->

`diffuse_mode` picks the light's diffuse term: Burley, Lambert, Lambert wrap and toon, left to right, lit from the right. Both engines brighten Burley's rim, wrap the light past Lambert's terminator and band the toon sphere. Godot's default material draws Lambert.

## Specular mode

<!-- compare: image=unit-material-specular-mode status=done fixture=unit-material-specular-mode.tscn -->

`specular_mode` picks the light's specular term: SchlickGGX, toon and disabled, left to right. Both engines draw a soft highlight, a hard-edged toon disc and no highlight. Toon writes to the diffuse, so the albedo tints it.

## Refraction

<!-- compare: image=unit-material-refraction status=limitation fixture=unit-material-refraction.tscn -->

Godot's refraction distorts the background, so the sphere reads bright. `refraction_enabled` maps to `transmission` plus `thickness`, which reads dark here. The forced opacity and depth write match Godot.

- **Approximated** The screen-space distortion is not reproduced, and the surface is not dimmed by `1 - ref_amount`, so it reads brighter than Godot's.

## Subsurface scattering

<!-- compare: image=unit-material-subsurface-scattering status=done fixture=unit-material-subsurface-scattering.tscn -->

`subsurf_scatter_enabled` blurs the lit sphere's diffuse light over the frame's depth, so its terminator and its shadow edge soften. The specular light stays sharp, as in Godot. `subsurf_scatter_strength`, `subsurf_scatter_skin_mode`, `subsurf_scatter_texture` and every `rendering/environment/subsurface_scattering/*` project setting take effect. A translated shader that writes `SSS_STRENGTH` scatters the same way. Under `render_mode sss_mode_skin` it blurs with the skin kernel and weights its transmittance with Godot's skin profile. A world with no Environment scatters too. A viewport with `transparent_bg` scatters nothing, as in Godot.

- **Renderer gap** Under `msaa_3d`, WebGL 2 draws no subsurface scattering: Godot averages the depth samples, and WebGL 2 cannot read the samples of a multisampled depth.

## Height mapping

<!-- compare: image=unit-material-heightmap status=done fixture=unit-material-heightmap.tscn -->

Both engines shift every texture coordinate by the depth the heightmap reads, along the view direction in the surface's tangent frame. So the silhouette stays a smooth sphere. Deep parallax steps through Godot's layers, and the flips and the inverted texture follow Godot. Triplanar mapping turns height mapping off, and an unshaded material shifts its albedo too, as in Godot.

## Triplanar mapping

<!-- compare: image=unit-material-world-triplanar-floor status=done fixture=unit-material-world-triplanar-floor.tscn -->

A triplanar UV set samples each of its textures at the vertex position on each of the three axis planes. It blends the samples by the normal raised to `uv1_triplanar_sharpness`. `uv1_scale` and `uv1_offset` scale and move the position on all three axes, as in Godot. Under `uv1_world_triplanar` the position and the normal are the world's, so a pattern stays put as a mesh moves. UV2 does the same for the slots that read UV2. The normal map reads in the tangent frame Godot writes for a projected surface, and so does height mapping under UV2 triplanar. A shadow cuts its alpha at the projected albedo. The two floor tiles of the golden sit off the origin, and their stripes fall where Godot puts them.

## Billboard keep scale

<!-- compare: image=unit-material-billboard-keep-scale status=done fixture=unit-material-billboard-keep-scale.tscn -->

A billboard faces the camera. Under `billboard_keep_scale` it keeps the node's scale on each axis. Godot turns the normals by that scaled basis, not by its inverse transpose. The squashed sphere on the left lights as Godot lights it.

## Texture filter

<!-- compare: image=unit-material-texture-filter status=done fixture=unit-material-texture-filter.tscn -->

`texture_filter` picks the sampler every texture slot reads through. `texture_repeat` rides the same helper. Godot's repeat default is on while three's is clamp, so the applier states Repeat at bind time. An unauthored material tiles a clamped arrival on a source-shared clone. A ViewportTexture albedo samples through the same filter, repeat and UV transform in the material's program. Its render target is shared and never cloned. `texture_mipmap_bias` comes from the project or the SubViewport that renders the material. It offsets the mip level of every mipmapped slot through one uniform that each render pass writes. A `NEAREST` or `LINEAR` material has no mip levels, so the bias leaves it alone. The anisotropic filters sample `1 << level` taps at the `anisotropic_filtering_level` of the viewport that draws (`material_storage.cpp:2461`). Each viewport allocates its own samplers (`render_scene_buffers_rd.cpp:120`), so the level is the project's or a SubViewport's own. Each 3D draw writes its level onto the GPU texture, so one material draws at two levels in two viewports (`viewportAnisotropy.ts`). The `material-texture-filter-anisotropic` golden shows the four mipmap filters at a grazing angle. The reference driver and the browser's pick different taps, so the render differs from `pnpm ref:godot` (see the comparison README).

## Point size

<!-- compare: image=unit-point-mesh status=done fixture=unit-point-mesh.tscn -->

A PointMesh draws one square per vertex, and `use_point_size` with `point_size` sets its side in pixels. Without the flag a point is one pixel. A textured point samples its albedo across the square, as Godot does. A point carries no normal array, so Godot lights it as a normal along +Z in node space, and both sides do the same. Cull mode does not turn a point's normal and does not hide the point. Godot hides a front-culled point only in the first frames, while its pipeline compiles. A point casts a shadow of its point size, as Godot draws it under a directional, a spot or an omni light.

## Point shadow under an omni light

<!-- compare: image=unit-point-mesh-omni-shadow status=done fixture=unit-point-mesh-omni-shadow.tscn -->

A 40 px point that draws shadows only hangs under an omni light, above a floor the camera looks straight down at. Both engines cast a faint square of the point's size on the floor, beside the darker square of the previewer's sun.

## Vertex colour in sRGB

<!-- compare: image=unit-material-vertex-color-srgb status=unreviewed fixture=unit-material-vertex-color-srgb.tscn -->

`vertex_color_use_as_albedo` reads the vertex colour into the albedo, and `vertex_color_is_srgb` decodes that colour from sRGB to linear first. Two rows of particles share one colour: the upper row's material decodes it and draws darker, and the lower row's reads it as linear. A particle's colour multiplies the vertex colour before the decode, as in Godot.

## Next pass

<!-- compare: image=material-next-pass status=done fixture=unit-material-next-pass.tscn camera=MaterialNextPass/Camera3D -->

A material's `next_pass` draws one extra surface beside its own. Godot adds every link after the links before it, as the chain walk runs (`render_forward_clustered.cpp:4183-4201`). In the opaque pass the sort below places a link. In the alpha pass a link draws before the draw it covers. Godot keeps an instance's draws newest first (`render_forward_clustered.cpp:4147-4148`), and its alpha sort compares priority and depth alone (`render_forward_clustered.h:713-717`). The fixture's pass culls front faces, so its back faces draw a rim round the sphere. Unshaded blue with `grow = true` offsets each vertex by `grow_amount = 0.03` along its normal (`material.cpp:1458-1461`), in model space before the node's transform. The rim therefore sits outside the orange edge. The link resolves against the starting material's own tables and decodes through the one bag derivation. Every surface owner mounts the chain the same way: MeshInstance3D, CPUParticles3D, CSG, GridMap and the GLB surface override. Each link shares the base draw's geometry and draws unpicked. Each link casts nothing, since the surface's own draw casts the geometry once. A GLB link reads the holder's own draw state: its instances, its culling, its visual layers and its per-surface hooks. An overlay draws once for each surface, after that surface's chain, as Godot adds it (`render_forward_clustered.cpp:4228-4241`).

At equal `render_priority`, the opaque sort draws the lower shader id first, then the lower material id (`render_forward_clustered.h:517-526`). The previewer ranks each shader and material in the order a fresh Godot run builds them, and the opaque sort reads the ranks. A material builds its shader at its first use, unless an earlier material has the same shader key (`material.cpp:3153-3157`, `material.h:421-463`). A material uses its `next_pass` before it builds its own id (`material.cpp:2097-2113`). So a base and a link with one key draw with the deepest link first, and the base covers its links. With different keys, the key built first draws first. A ShaderMaterial builds its shader when it loads (`material.cpp:416-424`). The walk follows the node properties in file order, and covers the materials that are sub-resources of the root scene. A material from a `.tres` file, an instanced scene or an imported GLB has no rank, and keeps three's order. The opaque priority fills 8 unsigned bits, so a negative `render_priority` draws after 127 (`render_forward_clustered.cpp:4161`). After the material, the sort orders by mesh, surface, depth layer, light flags and LOD, and each run of equal draws draws as one (ADR-0125).

- **Unimplemented** A stencil-reading link's own draw: the chain continues past it (`material.cpp:916-968`). The 3D world buffer has a stencil buffer, which only a translated spatial shader's `stencil_mode` tests so far.
- **Approximated** A transparent link or overlay draws at three's per-object order, so it sorts apart from every unrelated transparent draw, whatever their depths. Godot keeps one sort on the material's `render_priority` and the depth (`render_forward_clustered.h:713-717`), and the previewer reads no material's `render_priority`.
- **Approximated** A GLB chain sibling never joins the range fade. `fadedMeshMaterials` tracks the clone's own slots, so a fading surface's link stays opaque while its surface fades.
- **Unimplemented** `grow` offsets the colour pass's vertices only. The alpha-depth prepass and the shadow depth draw the un-offset position, where Godot's depth variant runs the same vertex body. `surfaceDepthMaterial` clones the depth base without the grow injection. The billboard offset records its depth injection at `materialBag.ts:235-236`.

## Blend mode

<!-- compare: image=material-blend-mul status=done fixture=unit-material-blend-mul.tscn -->

`blend_mode = 3` (multiply) draws the surface colour times the colour behind it, with Godot's attachment: source factor `DST_COLOR`, destination factor `ZERO` (`material_storage.cpp:651-716`). An unshaded and a lit quad each cover an orange quad. Both engines draw the same darkened orange.

## Texture units

<!-- compare: image=unit-material-every-map-every-feature status=limitation fixture=unit-material-every-map-every-feature.tscn -->

A program past the device's texture units drops scene features for its material, in the order of ADR-0126, until it fits. The fixture's ball reads every map but refraction under every Forward+ feature of Godot 4.6.3. So on the 32-unit reference harness, it draws without screen-space reflection (SSR). The floor fits and keeps every feature. The previewer warns once for each set of features that a material drops to fit.

- **Approximated** On a 16-unit device, as Chrome is on Direct3D 11 and on Metal, a material draws without the scene features it drops.
- **Not drawn** A material whose program passes the device's texture units in one stage with every scene feature dropped draws nothing, where Godot's Forward+ renderer draws it.
- **Approximated** The sun's soft shadow leaves a few scattered pixels of the floor a little lighter or darker than Godot's.

## Linting

<!-- lint:begin StandardMaterial3D -->
Strict parsing format-checks the inherited set (131 inherited from BaseMaterial3D, 2 inherited from Material, 2 inherited from Resource); `StandardMaterial3D` declares none of its own. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
<!-- lint:end -->

The lenient parser never rejects. Each field falls back to Godot's default through the shared value decoders, so a malformed `roughness` renders with default roughness. A texture reference it cannot resolve leaves the slot empty, and the mesh renders untextured.

## Generated shader

The material draws the shader text Godot generates for it (`material.cpp:685`) through the lit scene template. An ORMMaterial3D and a surface with no material draw the same way. The roughness limiter then reads the project's `screen_space_roughness_limiter` settings. `unit-standard-material-lit.tscn` draws an albedo map, a normal map, roughness and metallic under a shadowed sun this way. `unit-material-albedo-atlas-msdf.tscn` draws an MSDF albedo AtlasTexture with a margin, whose own size the shader reads (`material.cpp:2545`).

## Known limitations

- **Approximated** Under msaa_3d Disabled, alpha to coverage cuts at alpha 0.5, where lavapipe draws a 2 by 2 dither and another driver can differ.
- **Approximated** Under msaa_3d 2X, the browser places the two samples elsewhere than Godot's Vulkan driver, so edges differ, where 4X matches.
- **Approximated** Under msaa_3d, `ALPHA_TO_COVERAGE_AND_TO_ONE` stores the ramped alpha where Godot stores 1, so a transparent background shows the edge fainter.
- **Approximated** `ALPHA_HASH` keeps about Godot's share of pixels but not the same pixels, as the ported hash's `fract(1e4 * sin())` rounds differently on each GPU (`scene_forward_aa_inc.glsl:3-39`).
- **Shader missing** `proximity_fade_*` and `distance_fade_*` decide the pass but are not rendered, so the surface stays at full opacity.
- **Not supported** An albedo AtlasTexture whose `atlas` is another AtlasTexture draws the missing-texture placeholder.
