/**
 * StandardMaterial3D surface features, the noise textures that feed them, and
 * the sprites and transform-only bodies that carry them.
 */

export const MATERIAL_SCENES = [
  // The variables: live sampler pixels, Sprite3D draw size and frozen decal texels.
  { name: 'material-animated-texture', file: 'unit-material-animated-texture.tscn' },
  // The sky radiance of an AnimatedTexture panorama: the sphere lights from the shown frame.
  // Chapter: an AnimatedTexture, beside the other animated texture goldens.
  { name: 'sky-animated-panorama', file: 'unit-sky-animated-panorama.tscn' },
  // `uv1_scale` on a clamped texture scales V from the image's top edge, as Godot's top-down V
  // does: the bottom third holds the clamped blue row. Godot 4.6.3: (477,420) rgb(0,0,255).
  { name: 'material-uv1-top-edge', file: 'unit-material-uv1-top-edge.tscn' },
  { name: 'material-ao', file: 'unit-material-ao.tscn' },
  { name: 'material-diffuse-mode', file: 'unit-material-diffuse-mode.tscn' },
  { name: 'material-specular-mode', file: 'unit-material-specular-mode.tscn' },
  { name: 'material-normal-map', file: 'unit-material-normal-map.tscn' },
  // A normal map with blue 0: Godot rebuilds blue from red and green, so the flat texel shades as the
  // bare plane. A read of the stored blue turns that half dark.
  { name: 'material-normal-map-blue', file: 'unit-material-normal-map-blue.tscn' },
  // A 2 by 4 quad, so the UV density differs per axis: each texel tilts by its authored angle on
  // both axes. A tangent frame scaled by the longer axis shades the X tilts flatter.
  { name: 'material-normal-map-uv-density', file: 'unit-material-normal-map-uv-density.tscn' },
  { name: 'material-textured', file: 'unit-material-textured.tscn' },
  // World-triplanar floor tiles off the origin: each stripe sits at its world position, as Godot
  // projects it. A sample at the tile's UV shifts the stripes with each tile.
  { name: 'material-world-triplanar-floor', file: 'unit-material-world-triplanar-floor.tscn' },
  { name: 'material-override', file: 'unit-material-override.tscn' },
  // StandardMaterial3D's blend_mode MUL over an opaque quad and the background, unshaded and lit.
  { name: 'material-blend-mul', file: 'unit-material-blend-mul.tscn' },
  // A user's unshaded spatial shader on three meshes, two of them sharing one ShaderMaterial.
  { name: 'material-spatial-shader-unshaded', file: 'unit-spatial-shader-unshaded.tscn' },
  // A spatial shader's parameters of six types, a vertex() that moves the vertices, and a varying.
  { name: 'material-spatial-shader-uniforms', file: 'unit-spatial-shader-uniforms.tscn' },
  // Unshaded spatial shaders whose writes to the outputs only the light reads change nothing drawn.
  { name: 'material-spatial-shader-lit-outputs', file: 'unit-spatial-shader-lit-outputs.tscn' },
  // A lit dielectric with RIM under two suns. Godot 4.6.3: 0 px over 2/255. Ambient black: 5,426 px, max 5.
  { name: 'material-spatial-shader-lit-sun-dielectric', file: 'unit-spatial-shader-lit-sun-dielectric.tscn' },
  // A lit metal under two suns. Godot 4.6.3: 0 px over 2/255. Sun specular 0: 20,785 px, max 239/255.
  { name: 'material-spatial-shader-lit-sun-metal', file: 'unit-spatial-shader-lit-sun-metal.tscn' },
  // A lit light() shader under two suns. Godot 4.6.3: 0 px over 2/255. Ambient black: 28,079 px, max 38/255.
  { name: 'material-spatial-shader-lit-sun-light', file: 'unit-spatial-shader-lit-sun-light.tscn' },
  // A lit dielectric under a sky. Godot 4.6.3: 0 px over 2/255. The sky read black: 14,477 px, max 27/255.
  { name: 'material-spatial-shader-lit-sky-dielectric', file: 'unit-spatial-shader-lit-sky-dielectric.tscn' },
  // A lit metal under a sky. Godot 4.6.3: 0 px over 2/255. The sky read black: 20,785 px, max 66/255.
  { name: 'material-spatial-shader-lit-sky-metal', file: 'unit-spatial-shader-lit-sky-metal.tscn' },
  // A lit shader with a split sun shadow. Godot 4.6.3: 4 px over 2/255. No shadow: 15,151 px, max 199.
  { name: 'material-spatial-shader-lit-sun-shadow', file: 'unit-spatial-shader-lit-sun-shadow.tscn' },
  // Two suns' split modes, blend, distance, fade and biases in one atlas. Godot 4.6.3: 3 px, max 13.
  {
    name: 'material-spatial-shader-lit-sun-shadow-splits',
    file: 'unit-spatial-shader-lit-sun-shadow-splits.tscn',
  },
  // The variables: vertex_lighting under a shadowed and an unshadowed sun. Godot 4.6.3: 0 px over 2/255.
  {
    name: 'material-spatial-shader-lit-vertex-lighting',
    file: 'unit-spatial-shader-lit-vertex-lighting.tscn',
  },
  // The variables: debug_shadow_splits' tint and a shadow_to_opacity catcher. Godot 4.6.3: 0 px over 2/255.
  { name: 'material-spatial-shader-lit-shadow-modes', file: 'unit-spatial-shader-lit-shadow-modes.tscn' },
  // The variables: a project's forced vertex shading and no specular occlusion. Godot 4.6.3: 0 px.
  {
    name: 'material-scene-shading-overrides-lit',
    file: 'scene-shading-overrides/unit-scene-shading-overrides-lit.tscn',
  },
  // The one variable: a project's specular occlusion off, on the default lit surface. Godot 4.6.3: 0 px.
  { name: 'material-specular-occlusion-off', file: 'specular-occlusion-off/unit-specular-occlusion-off.tscn' },
  // A sun's soft shadow and transmittance through a wall. Godot 4.6.3: 75 px over 2/255, max 7.
  {
    name: 'material-spatial-shader-lit-sun-soft-shadow',
    file: 'sun-soft-shadow/unit-spatial-shader-lit-sun-soft-shadow.tscn',
    storedDepthRead: 'sampled',
  },
  // The same scene through the hand filter of four texels, the read of a GPU that filters bytes at 8 bits.
  {
    name: 'material-spatial-shader-lit-sun-soft-shadow-fetched',
    file: 'sun-soft-shadow/unit-spatial-shader-lit-sun-soft-shadow.tscn',
    storedDepthRead: 'fetched',
  },
  // The same scene through one sample of a float colour: a GPU that rounds bytes but filters floats.
  {
    name: 'material-spatial-shader-lit-sun-soft-shadow-float',
    file: 'sun-soft-shadow/unit-spatial-shader-lit-sun-soft-shadow.tscn',
    storedDepthRead: 'float',
  },
  // A RIM dielectric under two suns on gl_compatibility. Godot 4.6.3: 0 px. Forward+ template: 14,502 px.
  {
    name: 'material-spatial-shader-compatibility-lit-sun',
    file: 'compatibility-lit/unit-compatibility-lit-sun.tscn',
  },
  // Three shadowed suns in GLES3's light passes, one of four blended splits. Godot 4.6.3: 75 px, max 14.
  {
    name: 'material-spatial-shader-compatibility-lit-sun-shadows',
    file: 'compatibility-lit/unit-compatibility-lit-sun-shadows.tscn',
  },
  // A metal sphere reflects the sky from GLES3's radiance cube. Godot 4.6.3: sphere mean 0.08, max 1.
  {
    name: 'material-spatial-shader-compatibility-lit-sky',
    file: 'compatibility-lit/unit-compatibility-lit-sky.tscn',
  },
  // The variables: an omni and a spot light on gl_compatibility. Godot 4.6.3: 0 px over 2/255, max 1.
  {
    name: 'material-standard-compatibility-omni-spot',
    file: 'compatibility-lit/unit-compatibility-omni-spot-standard.tscn',
  },
  // The variables: the same lights through light() and vertex_lighting. Godot 4.6.3: 0 px over 2/255, max 1.
  {
    name: 'material-spatial-shader-compatibility-omni-spot',
    file: 'compatibility-lit/unit-compatibility-omni-spot-shader.tscn',
  },
  // The one variable: 12 equal lamps, of which the floor takes 8. Godot 4.6.3: 0 px over 2/255, max 1.
  {
    name: 'material-standard-compatibility-lamp-limit',
    file: 'compatibility-lit/unit-compatibility-lamp-limit.tscn',
  },
  // The variables: a SubViewport's picture on two materials and a Sprite3D. Godot 4.6.3: 0 px over 2/255, max 1.
  {
    name: 'material-standard-compatibility-viewport-texture',
    file: 'compatibility-lit/unit-compatibility-viewport-texture.tscn',
    camera: 'Root/Camera3D',
  },
  // The one variable: a rigid and a skinned surface share a light list. Godot 4.6.3: 0 px over 2/255, max 1.
  {
    name: 'material-spatial-shader-compatibility-skin-lamps',
    file: 'compatibility-lit/unit-compatibility-skin-lamps.tscn',
    camera: 'Root/Camera3D',
  },
  // A StandardMaterial3D through Godot's generated shader. Godot 4.6.3: 10 px over 2/255, max 9.
  {
    name: 'material-standard-material-lit',
    file: 'unit-standard-material-lit.tscn',
  },
  // The one variable: subsurf_scatter_enabled at strength 1. Godot 4.6.3: 0 px over 2/255, max 1.
  { name: 'material-subsurface-scattering', file: 'unit-material-subsurface-scattering.tscn' },
  // The variables: subsurf_scatter_skin_mode and its transmittance. Godot 4.6.3: 0 px over 2/255, max 1.
  { name: 'material-subsurface-scattering-skin', file: 'unit-material-subsurface-scattering-skin.tscn' },
  // The one variable: a program past the harness's 32 texture units. Godot 4.6.3: 3513 px over 2/255, max 15.
  { name: 'material-every-map-every-feature', file: 'unit-material-every-map-every-feature.tscn' },
  // Toon diffuse, clearcoat, rim, emission, AO, unshaded. Godot 4.6.3: 0 px over 2/255..
  {
    name: 'material-standard-material-shading-lit',
    file: 'unit-standard-material-shading-lit.tscn',
  },
  // A normal map and anisotropy under the project's roughness limiter. Godot 4.6.3: 2 px..
  {
    name: 'material-standard-material-limiter-lit',
    file: 'standard-material-limiter-lit/unit-standard-material-limiter-lit.tscn',
  },
  // An ORM map with toon specular, and alpha with no specular. Godot 4.6.3: 0 px..
  {
    name: 'material-standard-material-orm-alpha-lit',
    file: 'unit-standard-material-orm-alpha-lit.tscn',
  },
  // A missing and an absent material and two fades, all default. Godot 4.6.3: 4 px over 2/255..
  {
    name: 'material-standard-material-default-fade-lit',
    file: 'unit-standard-material-default-fade-lit.tscn',
  },
  // A missing albedo file on three material classes. Godot refuses the scene, so there is no Godot number.
  {
    name: 'material-missing-map-placeholder-lit',
    file: 'unit-material-missing-map-placeholder-lit.tscn',
  },
  // An AtlasTexture albedo's size under MSDF, on the generated shader. Godot 4.6.3: 156 px, max 46.
  {
    name: 'material-albedo-atlas-msdf',
    file: 'unit-material-albedo-atlas-msdf.tscn',
  },
  // Spatial shaders with render_mode wireframe, drawn as the edges left after cull_back and cull_disabled.
  { name: 'material-spatial-shader-wireframe', file: 'unit-spatial-shader-wireframe.tscn' },
  // Spatial shaders with cull_back, cull_front and cull_disabled, on quads that face the camera and away.
  { name: 'material-spatial-shader-cull', file: 'unit-spatial-shader-cull.tscn' },
  // Spatial shaders with blend_add, blend_sub, blend_mul and blend_premul_alpha over an orange quad.
  { name: 'material-spatial-shader-blend-modes', file: 'unit-spatial-shader-blend-modes.tscn' },
  // Spatial shaders with depth_test_disabled and depth_test_inverted behind an orange quad.
  { name: 'material-spatial-shader-depth-test', file: 'unit-spatial-shader-depth-test.tscn' },
  // A depth_draw_never spatial shader through an orange quad that crosses it.
  { name: 'material-spatial-shader-depth-draw', file: 'unit-spatial-shader-depth-draw.tscn' },
  // Spatial shaders that write ALPHA: a fade, a scissor cut, a hash cut and alpha to coverage, on orange quads.
  { name: 'material-spatial-shader-alpha', file: 'unit-spatial-shader-alpha.tscn' },
  // Spatial shaders that write DEPTH, shared and own, and a depth_prepass_alpha fade, across orange quads.
  { name: 'material-spatial-shader-depth', file: 'unit-spatial-shader-depth.tscn' },
  // The variables: a spatial shader's screen, depth and normal-roughness reads, which outline the scene.
  { name: 'material-spatial-shader-back-buffers', file: 'unit-spatial-shader-back-buffers.tscn' },
  // Spatial shaders that write FOG, FOG.rgb alone, FOG under fog_disabled, RADIANCE and IRRADIANCE, on orange.
  { name: 'material-spatial-shader-fog', file: 'unit-spatial-shader-fog.tscn' },
  // The environment's depth fog and height fog on unshaded spatial shaders: three boxes and a floor.
  { name: 'material-spatial-shader-environment-fog', file: 'unit-spatial-shader-environment-fog.tscn' },
  // The variables: an overridden colour global, a float global under two overrides, a project sampler global.
  { name: 'material-spatial-shader-globals', file: 'shader-globals/unit-shader-globals.tscn' },
  // Stencil modes on unshaded spatial shaders: an x-ray box behind a wall, a sphere cut out of a veil.
  { name: 'material-spatial-shader-stencil', file: 'unit-spatial-shader-stencil.tscn' },
  // Point and line surfaces of spatial shaders: POINT_SIZE, POINT_COORD, blend_add points and a line strip.
  { name: 'material-spatial-shader-points', file: 'unit-spatial-shader-points.tscn' },
  // The variables: a node's instance uniform values and their defaults, on shared and override materials.
  { name: 'material-spatial-shader-instance-uniforms', file: 'unit-spatial-shader-instance-uniforms.tscn' },
  // The one variable: a ReflectionProbe with box projection lighting a mirror sphere.
  { name: 'material-spatial-shader-reflection-probe', file: 'unit-spatial-shader-reflection-probe.tscn' },
  // The variables: a Decal's maps, modulate, energy and albedo mix on a floor.
  { name: 'material-spatial-shader-decal', file: 'unit-spatial-shader-decal.tscn' },
  // The variables: a shadowed omni light with a size, a shadowed spot light with a projector, a plain omni.
  { name: 'material-spatial-shader-omni-spot', file: 'unit-spatial-shader-omni-spot.tscn' },
  // The variables: a baked lightmap, and three gi_mode Dynamic spheres its capture probes light.
  { name: 'material-spatial-shader-lightmap-capture', file: 'unit-spatial-shader-lightmap-capture.tscn' },
  // The one variable: a directional lightmap, whose four SH layers the template weighs by the normal.
  { name: 'material-spatial-shader-lightmap-directional', file: 'unit-spatial-shader-lightmap-directional.tscn' },
  // VERTEX_ID counted in each surface: triangles of a shared and an own material, and points surfaces.
  { name: 'material-spatial-shader-vertex-id', file: 'unit-spatial-shader-vertex-id.tscn' },
  // CUSTOM0 to CUSTOM3 in all eight formats, and the bones and weights the vertex stage reads.
  { name: 'material-spatial-shader-custom-arrays', file: 'unit-spatial-shader-custom-arrays.tscn' },
  { name: 'material-spatial-shader-bone-attributes', file: 'unit-spatial-shader-bone-attributes.tscn' },
  { name: 'surface-material-override', file: 'unit-surface-material-override.tscn' },
  // Multi-property guard, one row each: basic PBR, emission and normal,
  // advanced PBR, transparency and glass.
  { name: 'material-features', file: 'integration-material-features.tscn' },
  // StandardMaterial3D `billboard_mode = ENABLED` on a QuadMesh: the left quad
  // turns to face the camera while the DISABLED right quad foreshortens at the
  // editor orbit. The only golden that pairs a billboard with a DISABLED quad.
  // Sprite edges antialias against the ground.
  { name: 'material-billboard', file: 'unit-material-billboard.tscn' },
  // `vertex_color_is_srgb` on two rows of particles with one colour: the upper row decodes it from
  // sRGB and draws darker than the lower row, which reads it as linear.
  { name: 'material-vertex-color-srgb', file: 'unit-material-vertex-color-srgb.tscn' },
  // A billboard that keeps a non-uniform scale beside an unscaled one: the
  // squashed sphere lights by normals turned through the scaled basis, as
  // Godot's MODELVIEW_NORMAL_MATRIX does.
  { name: 'material-billboard-keep-scale', file: 'unit-material-billboard-keep-scale.tscn' },
  // An additive, unshaded, billboarded QuadMesh with a radial GradientTexture2D
  // reads as a soft gold ring beside a metallic, emissive body. Pins the
  // additive billboard gradient glow. Additive edges are AA-sensitive.
  { name: 'coin-glow', file: 'unit-coin-glow.tscn' },
  // A GridMap tile whose material billboards, in three cells along X: each
  // square faces the camera about its own cell. The only unlit GridMap golden whose
  // tiles billboard.
  { name: 'grid-map-billboard', file: 'unit-grid-map-billboard.tscn' },
  // The same billboard on a lit, scaled tile under a shadowed sun: each tile's
  // shadow turns about its own cell, the only GridMap golden with billboard shadows.
  { name: 'grid-map-billboard-shadow', file: 'unit-grid-map-billboard-shadow.tscn' },

  // The noise rasterisation pipeline on a Sprite2D: seeded FastNoiseLite
  // ridged fBm → normalise → seamless blend skirt → Gradient ramp.
  { name: 'noisetexture2d', file: 'unit-noisetexture2d.tscn', mode: '2d' },
  // A noise texture past one upload band, so it reaches the GPU in bands. Its
  // baseline is three's whole upload, so a pass means the bands give its pixels.
  { name: 'noisetexture2d-tiled', file: 'unit-noisetexture2d-tiled.tscn', mode: '2d' },
  // The as_normal_map arm under lighting: bump_to_normal_map's sign and packing
  // and the NoColorSpace tagging show only when a lit material perturbs its
  // normals with the result.
  { name: 'noisetexture2d-normal', file: 'unit-noisetexture2d-normal.tscn' },
  // The one variable: a NoiseTexture2D's CPU mip chain, which a minified quad samples. The other
  // NoiseTexture2D goldens draw their texture near its base level.
  { name: 'noisetexture2d-mipmaps', file: 'unit-noisetexture2d-mipmaps.tscn' },
  // The one variable: the mip levels a saved Image stores, which a minified ImageTexture samples.
  // No other golden saves an Image with mipmaps.
  { name: 'imagetexture-mipmaps', file: 'unit-imagetexture-mipmaps.tscn' },
  // The FastNoiseLite domain warp, which no other noise scene turns on.
  { name: 'noisetexture2d-domain-warp', file: 'unit-noisetexture2d-domain-warp.tscn', mode: '2d' },

  // Sprite2D, Sprite3D and 3D physics bodies.
  { name: 'sprite2d', file: 'unit-sprite2d.tscn', mode: '2d' },
  { name: 'sprite3d', file: 'unit-sprite3d.tscn' },
  // The one variable: the authored frame in a SpriteFrames with no default animation.
  { name: 'animated-sprite-3d', file: 'unit-animated-sprite-3d.tscn' },
  // The one variable: the selected frame, including one of a second animation and an absent animation.
  { name: 'animated-sprite-3d-frames', file: 'unit-animated-sprite-3d-frames.tscn' },
  // The one variable: `texture_filter` per Sprite3D, over stripes at a grazing angle. Only the
  // anisotropic filters keep them, and Nearest with Mipmaps and Anisotropic needs the GPU write
  // of `viewportAnisotropy.ts`, which three skips under a nearest magnification.
  { name: 'sprite3d-texture-filter-anisotropic', file: 'unit-sprite3d-texture-filter-anisotropic.tscn' },
  // The one scene with a Sprite3D that has no texture. Godot's draw drops the mesh for both an unset
  // and a null texture (sprite_3d.cpp:798), so neither shows a placeholder between the anchors.
  { name: 'sprite3d-untextured', file: 'unit-sprite3d-untextured.tscn' },
  // An AtlasTexture crop of a normal-map sheet, minified: Godot samples the sheet's renormalised
  // chain, so the crop draws the same 45-degree colour as the sheet. An unnormalised crop draws duller.
  { name: 'atlastexture-normal-mipmap', file: 'unit-atlastexture-normal-mipmap.tscn', mode: '2d' },
  // A region_rect bigger than its texture: Godot clips neither, so the sampler
  // decides the overrun, and the two families disagree. A pair, so the shared UV
  // compositor cannot be "fixed" to agree with the wrong one.

  // The 2D canvas clamps to the edge texel: one "F" and a blue smear. Matches
  // Godot 4.6.3 pixel for pixel.
  { name: 'sprite2d-region-oversized', file: 'unit-sprite2d-region-oversized.tscn', mode: '2d' },
  // Sprite3D's material repeats: a 3x2 grid of "F"s. Measured against Godot 4.6.3.
  { name: 'sprite3d-region-oversized', file: 'unit-sprite3d-region-oversized.tscn' },
  // Transform-only bodies (ADR-0005/ADR-0008) reuse the Node3D component, so
  // the content is the child box or capsule mesh, not a grey placeholder.
  { name: 'rigidbody3d', file: 'unit-rigidbody3d.tscn' },
  { name: 'characterbody3d', file: 'unit-characterbody3d.tscn' },
  // `material_overlay`, which no other fixture sets: a second draw of the surface over the first
  // (`render_forward_clustered.cpp:4228-4241`), on the right box. Green: it never drew. Opaque red:
  // it replaced the surface. Muddied red over green: it composited, as it should. The fixture's
  // header says why the overlay is transparent, which puts it in the alpha pass.
  { name: 'meshinstance3d-material-overlay', file: 'unit-meshinstance3d-material-overlay.tscn' },
  // A material's `next_pass`, which no other fixture sets: the chained sphere is at the origin, and
  // the chain link draws one extra surface after it
  // (`render_forward_clustered.cpp:4189`), an inverted-hull outline grown along the normals.
  // The entry's camera pins both harnesses to the fixture's Camera3D at (0, 0, 3), fov 70.
  // Godot 4.6.3: (477,378) rgb(255,162,0), (520,378) rgb(255,162,0), (571,378) rgb(0,0,255).
  { name: 'material-next-pass', file: 'unit-material-next-pass.tscn', camera: 'MaterialNextPass/Camera3D' },
  // Two opaque draws of one surface at equal priority: the unshaded base and link share a shader, so
  // the link has the lower material id and draws first (`render_forward_clustered.h:517-526`). Godot
  // 4.6.3 shows the red base over the blue link at the box's centre.
  { name: 'material-next-pass-opaque-order', file: 'unit-material-next-pass-opaque-order.tscn' },
  // The base's `render_priority = 1` moves its draw after the link's, which the lit key would put
  // first. Godot 4.6.3 shows the lit red base over the blue link at the box's centre.
  { name: 'material-render-priority-opaque', file: 'unit-material-render-priority-opaque.tscn' },
  // The variables: the alpha order of a `next_pass` link, of two surfaces, of an overlay on each
  // surface, of `render_priority`, of `sorting_offset` and of `sorting_use_aabb_center`.
  // The entry's camera pins both harnesses to the fixture's Camera at (-0.1, 0, 4).
  // Godot 4.6.3: 0 px over 2/255.
  { name: 'material-alpha-order', file: 'unit-material-alpha-order.tscn', camera: 'MaterialAlphaOrder/Camera' },
  // A `surface_material_override/0` as a scene `[sub_resource]` on a mesh
  // inside an instanced `.glb`, the only .glb scene. `unit-cube.glb` has no glTF
  // material, so a dropped override draws Godot's default grey and an applied
  // one this scene's orange.
  {
    name: 'glb-surface-material-override',
    file: 'unit-glb-surface-material-override.tscn',
  },
  // The one variable: `material_override` and `material_overlay` from an override node of a mesh
  // inside an instanced `.glb`, which the scene above never sets.
  { name: 'glb-instance-materials', file: 'unit-glb-instance-materials.tscn' },
  // The variables: an overlay and a `next_pass` on a skinned `.glb` mesh of two alpha surfaces. The left
  // node sets the overlay, the right one a `next_pass` on the upper surface. A bone moves both bodies behind
  // the blue panes, so a sort at the rest pose draws the panes first. Godot 4.6.3: 0 px over 2/255.
  { name: 'glb-skinned-passes', file: 'unit-glb-skinned-passes.tscn', camera: 'GlbSkinnedPasses/Camera' },
  // A `.glb` primitive with no glTF material, lit and not overridden: the importer's own
  // non-metallic StandardMaterial3D.
  { name: 'glb-default-material', file: 'unit-glb-default-material.tscn' },
  // The one variable: a `.glb` blend shape's glTF default weight of 1, which Godot's import leaves at 0.
  { name: 'glb-blend-shape-weights', file: 'unit-glb-blend-shape-weights.tscn' },
  // The one variable: the weight a `.glb`'s animation track gives its blend shape, -0.5 at the 0.25 s seek.
  {
    name: 'glb-blend-shape-track-negative',
    file: 'unit-glb-blend-shape-animated.tscn',
    select: 'GlbBlendShapeAnimated/Quad/AnimationPlayer',
    animationTime: 0.25,
  },
  // The one variable: the same track's weight 0.5 at the 0.75 s seek, past the base shape's side.
  {
    name: 'glb-blend-shape-track-positive',
    file: 'unit-glb-blend-shape-animated.tscn',
    select: 'GlbBlendShapeAnimated/Quad/AnimationPlayer',
    animationTime: 0.75,
  },
  // The one variable: a `.glb` normal map on surfaces without TANGENT, whose tangents the import generates.
  { name: 'glb-normal-map-no-tangents', file: 'unit-glb-normal-map-no-tangents.tscn' },
  // The one variable: the same sheet's blend shape at weight 0.5, which blends each shape's own tangents.
  {
    name: 'glb-normal-map-shape-tangents',
    file: 'unit-glb-normal-map-no-tangents.tscn',
    select: 'GlbNormalMapNoTangents/Model/AnimationPlayer',
    animationTime: 0.75,
  },
  // The one variable: a `.glb` sheet's TANGENT targets at weight 0.5, added to its own TANGENT.
  {
    name: 'glb-shape-target-tangents',
    file: 'unit-glb-shape-target-tangents.tscn',
    select: 'GlbShapeTargetTangents/Model/AnimationPlayer',
    animationTime: 0.75,
  },
  // The one variable: a glTF diffuse and specular-glossiness texture pair converted on import.
  { name: 'glb-specular-glossiness', file: 'unit-glb-specular-glossiness.tscn' },
  // An emission map drawn through the UV2 Godot's importer unwrapped into the `.glb`'s unwrap
  // cache, the only scene that samples UV2. Each face shows its own patch of the gradient bands.
  { name: 'glb-lightmap-uv2', file: 'unit-glb-lightmap-uv2.tscn' },
  // The one variable, carried by no other fixture: a node-level
  // `surface_material_override/N` over a baked mesh's surface material. Surface
  // 1 is overridden and surface 0 is not, so a leak onto every surface, a
  // dropped override and a wrong index give three different images.
  // Chapter: a surface material override, not ArrayMesh geometry.
  { name: 'arraymesh-surface-override', file: 'unit-arraymesh-surface-override.tscn' },
  // The saved format of an albedo ImageTexture: the same greys as Lum8, which has no sRGB view and
  // reads raw, over RGB8, which reads as sRGB. A format read the wrong way darkens or lifts a strip.
  { name: 'material-albedo-image-format', file: 'unit-material-albedo-image-format.tscn' },
  // The import format of an albedo image file: a greyscale PNG with no sidecar imports as Lum8 and
  // reads raw, the same PNG VRAM compressed reads as sRGB, as does an RGB PNG, and an RGB PNG imported
  // as an RGTC normal map reads red and green raw with blue 0. A wrong read shifts a strip.
  { name: 'material-albedo-image-import', file: 'unit-material-albedo-image-import.tscn' },
  // The mip chain of an imported image, which Godot builds on the CPU: a red and green checker
  // averages its bytes to a dark yellow, and a normal map renormalises each level. A chain averaged
  // in linear space brightens the checker, and one left unnormalised tilts the lit strip less.
  { name: 'material-mipmap-import', file: 'unit-material-mipmap-import.tscn' },
  // The project's `texture_mipmap_bias` of -0.5 on a mipmapped checker floor seen at a grazing angle:
  // Godot samples a sharper level, so the far squares stay crisp. An unbiased floor blurs to grey sooner.
  { name: 'material-mipmap-bias', file: 'mipmap-bias/unit-material-mipmap-bias.tscn' },
  // The same bias on a normal map's reads: Godot samples a sharper level, so the far stripes keep
  // their light and dark bands. A normal read left unbiased fades them to an even grey sooner.
  { name: 'material-mipmap-bias-normal', file: 'mipmap-bias/unit-material-mipmap-bias-normal.tscn' },
  // The roughness limiter on an imported roughness map's chain: the left sphere's sidecar names its
  // normal map, so its minified highlight spreads and dims. A chain left unlimited keeps it tight.
  { name: 'material-roughness-limiter', file: 'unit-material-roughness-limiter.tscn' },
  // The limiter's derivative of a normal-mapped normal, on a map too large to minify: a coarse
  // derivative spreads the sun's highlight in 2 x 2 blocks, a per-pair difference as Godot's fine one does.
  { name: 'material-roughness-limiter-derivative', file: 'unit-material-roughness-limiter-derivative.tscn' },
  // The channel a roughness or metallic map is read from: one map holds red 20 and green and blue
  // 235, read from red. A green roughness read turns the left sphere matte, and a blue metallic read
  // turns the right one metal.
  { name: 'material-texture-channel', file: 'unit-material-texture-channel.tscn' },
  // A wrapped albedo texture: an AtlasTexture binds its whole sheet, not its region, and a
  // CanvasTexture binds Godot's white default. A cropped sheet or a drawn diffuse shows at once.
  { name: 'material-albedo-atlas-texture', file: 'unit-material-albedo-atlas-texture.tscn' },
  // ADD emission with a lit colour and a texture: each texel adds to the colour, so a multiply
  // darkens the blue and green texels to black.
  { name: 'material-emission-add', file: 'unit-material-emission-add.tscn' },
  // Decal `texture_albedo` as an inline GradientTexture2D. The albedo is all a
  // decal projects, so an unresolved slot leaves the floor bare.
  { name: 'decal-gradienttexture', file: 'unit-decal-gradienttexture.tscn' },
  // Decal `texture_albedo` as an AtlasTexture: a decal takes the texture's RID, so it projects the
  // whole sheet. A cropped region projects one red square.
  { name: 'decal-atlas-texture', file: 'unit-decal-atlas-texture.tscn' },
  // A minified decal over an import with no mipmaps: the atlas halves each level in bytes, so the
  // red and green checker draws dark yellow. A chain averaged in linear space draws it brighter.
  { name: 'decal-mipmap-import', file: 'unit-decal-mipmap-import.tscn' },
  // The one MeshInstance3D material from an external `.tres`, and the one
  // roughness map with contrast: a glossy cap and a rough one meet at a hard
  // seam. If the map fails to arrive, both caps go matte. Other roughness
  // fixtures map a flat 50% grey that renders like the scalar.
  { name: 'external-material-roughness', file: 'unit-external-material-roughness.tscn' },
];
