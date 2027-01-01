/**
 * Meshes, CSG defaults, external ArrayMesh geometry, GridMap, 3D navigation and the texel
 * passes of an image import: the goldens whose subject is what reaches the renderer.
 */

export const GEOMETRY_SCENES = [
  { name: 'plane-mesh', file: 'unit-plane-mesh.tscn' },
  // A rotated and scaled plane. transform.regression.test.ts pins its transform
  // decomposition, and this baseline pins what it looks like.
  { name: 'plane-rotated-scaled', file: 'edge-plane-rotated-scaled.tscn' },
  { name: 'all-meshes', file: 'integration-all-meshes.tscn' },
  // Shadow-bearing: the shadow map is the most GPU-sensitive content in the set,
  // since soft-edge PCF sampling differs across drivers.
  { name: 'all-primitives', file: 'integration-all-primitives.tscn' },
  // Every CSG dimension omitted, so the render depends on our parser defaults
  // matching Godot's (CSGBox3D 1,1,1). The other CSG fixtures set every
  // dimension. The 1x1 ruler plate underneath gives the eye a scale.
  { name: 'csg-defaults', file: 'unit-csg-defaults.tscn' },
  // Nodes parented under a MeshInstance3D and an OmniLight3D. A component that
  // destructures only `node` drops the subtree the dispatcher hands it. Every
  // other 3D fixture hangs its content off Node3D.
  { name: 'subtree-under-leaf-nodes', file: 'unit-subtree-under-leaf-nodes.tscn' },
  // `cast_shadow = SHADOWS_ONLY`: the box is absent from the colour buffer while
  // its shadow lands and the sphere under it renders. `visible = false` cannot
  // do it: three skips an invisible object in the shadow pass and its subtree.
  // Soft-shadow edges are GPU-sensitive.
  { name: 'shadows-only', file: 'unit-shadows-only.tscn' },
  // A SoftBody3D draws its box at rest, with no simulation. No other scene shows a regression in
  // it: the box is the only node here that draws.
  { name: 'soft-body-3d', file: 'unit-soft-body-3d.tscn' },
  // A CPUParticles3D settled to a fixed seed: four boxes in a row, each an instance of the mesh
  // coloured through `vertex_color_use_as_albedo`.
  { name: 'cpuparticles3d-row', file: 'unit-cpuparticles3d-row.tscn' },
  // GPUParticles3D settled to a fixed seed: a sphere, a sphere surface, a box and a ring of
  // particles, each an unshaded dot coloured by the material.
  { name: 'gpuparticles3d-shapes', file: 'unit-gpuparticles3d-shapes.tscn' },
  // GPUParticles3D copied by the draw order and the alignment, through a camera turned 30 degrees:
  // four flying quads, one per `transform_align`, and two clouds of lit alpha quads, by lifetime and by depth.
  { name: 'gpuparticles3d-align-order', file: 'unit-gpuparticles3d-align-order.tscn' },
  // GPUParticles3D trails over a curved flight: a RibbonTrailMesh and a TubeTrailMesh whose materials set
  // `use_particle_trails` bend along the path, and a ribbon whose material does not draws whole at each section.
  { name: 'gpuparticles3d-trails', file: 'unit-gpuparticles3d-trails.tscn' },
  // The variables: a ShaderMaterial under `particle_trails`, on an unshaded ribbon and a lit tube.
  { name: 'gpuparticles3d-trails-shader', file: 'unit-gpuparticles3d-trails-shader.tscn' },
  // The variables: a GPUParticles3D's process material, a shader in world or local space, or none.
  { name: 'gpuparticles3d-shader', file: 'unit-gpuparticles3d-shader.tscn' },
  // The variables: a sphere attractor that pulls, a box that pushes and a vector field, on one emitter.
  { name: 'gpuparticles3d-attractors', file: 'unit-gpuparticles3d-attractors.tscn' },
  // The variables: a box collider and a sphere collider under a rigidly colliding emitter.
  { name: 'gpuparticles3d-colliders', file: 'unit-gpuparticles3d-colliders.tscn' },
  // The one variable: an SDF collider over a baked Texture3D under a rigidly colliding emitter.
  { name: 'gpuparticles3d-sdf', file: 'unit-gpuparticles3d-sdf.tscn' },
  // The one variable: a height field collider drawn from the meshes under it.
  { name: 'gpuparticles3d-heightfield', file: 'unit-gpuparticles3d-heightfield.tscn' },
  // The variables: a sub-emitter fed at a constant rate, and one fed as each parent particle ends.
  { name: 'gpuparticles3d-sub-emitter', file: 'unit-gpuparticles3d-sub-emitter.tscn' },
  // The variables: the colour of a ParticleProcessMaterial and of a process shader in gl_compatibility.
  // Godot 4.6.3: the boxes read as authored, (128, 76, 204) and (102, 179, 77), at most 1/255 from ours.
  {
    name: 'gpuparticles3d-compatibility-color',
    file: 'compatibility-lit/unit-compatibility-particle-colors.tscn',
  },
  // A MultiMeshInstance3D with a buffer: four boxes in a row, each coloured by its instance colour.
  { name: 'multimeshinstance3d-instances', file: 'unit-multi-mesh-instance-3d-instances.tscn' },
  // The one variable: the renderer. The same four instances through GLES3's instancing variant.
  {
    name: 'multimeshinstance3d-instances-compatibility',
    file: 'compatibility-lit/unit-compatibility-multi-mesh-instances.tscn',
  },
  // A DIRECTED_POINTS CPUParticles3D: a column of boxes above its one point, turned into the point's
  // normal frame and coloured from `emission_colors`.
  { name: 'cpuparticles3d-directed-points', file: 'unit-cpuparticles3d-directed-points.tscn' },
  // The particles draw an ArrayMesh lines surface, one set of segments at each of four particles.
  // Chapter: the lines surface a particle draws, beside the particle goldens.
  { name: 'array-mesh-lines-cpuparticles3d', file: 'unit-array-mesh-lines-cpuparticles3d.tscn' },
  // Points whose emission projects by world triplanar: each particle takes its own colour.
  { name: 'cpuparticles3d-triplanar-points', file: 'unit-cpuparticles3d-triplanar-points.tscn' },
  // An ArrayMesh triangle-strip surface, read as triangles as Godot reads it.
  { name: 'arraymesh-triangle-strip', file: 'unit-arraymesh-triangle-strip.tscn' },
  // Five boxes against `visibility_range`: the framed camera is past A's end and short of B's
  // begin, so both vanish while A's child stays, and C and D blend at a SELF margin fade.
  { name: 'visibility-range', file: 'unit-visibility-range.tscn' },
  // The variables: custom_aabb and extra_cull_margin bring shader-displaced boxes into the camera.
  { name: 'instance-cull-bounds', file: 'unit-instance-cull-bounds.tscn', camera: 'Root/Camera3D' },
  // Spheres that name the box below as their visibility parent: a box past its begin hides its
  // sphere, one short of it hides itself, and a DEPENDENCIES margin fades the sphere in.
  { name: 'visibility-parent', file: 'unit-visibility-parent.tscn' },
  // Bars under one texel of a single shadow map and about three of the first
  // of Godot's default four splits. Crisp stripes need the near split to draw.
  { name: 'directional-shadow-splits', file: 'unit-directional-shadow-splits.tscn' },
  // Posts running away from the view past a short shadow max distance. The near
  // posts cast, the fade thins the next and the far ones cast nothing.
  { name: 'directional-shadow-fade', file: 'unit-directional-shadow-fade.tscn' },
  // Two orthogonal suns, so each map is half the atlas wide. The posts' shadows,
  // which lie across that width, spread into faint smudges. The bars cast as under one sun.
  { name: 'directional-shadow-shared-atlas', file: 'unit-directional-shadow-shared-atlas.tscn' },
  // A slab 400 units towards the sun, past every split box, casts on the ground in view.
  // Godot 4.6.3: 0 px over 2/255.
  {
    name: 'directional-shadow-far-caster',
    file: 'unit-directional-shadow-far-caster.tscn',
    camera: 'DirectionalShadowFarCasterRoot/Camera3D',
  },
  // The one variable: the project's directional shadow atlas at 1024, so the sun's edges soften wider.
  {
    name: 'directional-shadow-atlas-size',
    file: 'directional-shadow-atlas-size/unit-directional-shadow-atlas-size.tscn',
  },
  // An omni light and a spot light, each with `shadow_blur = 4` and alone under a
  // dark sun. A board's straight shadow edge fades over the width of the light's
  // PCF kernel.
  // Chapter: a light's shadow edge on geometry, not its gizmo.
  { name: 'omni-light-shadow-blur', file: 'unit-omni-light-shadow-blur.tscn' },
  // Chapter: a light's shadow edge on geometry, not its gizmo.
  { name: 'spot-light-shadow-blur', file: 'unit-spot-light-shadow-blur.tscn' },
  // An omni and a spot light at range 0, which light nothing, and at range 0.3, which light a
  // small pool each. The header states why no other golden shows it.
  { name: 'light-range-floor', file: 'unit-light-range-floor.tscn' },
  // A Sky Only sun and a Light Only sun, both in view. Only the first draws in
  // the sky, and only the second lights the box and ground.
  { name: 'directional-light-sky-mode', file: 'unit-directional-light-sky-mode.tscn' },
  // Nine shadowed suns, and only the ninth has energy. Godot draws eight directional
  // lights and stops, so the ground and the post hold only the ambient light.
  { name: 'directional-light-limit', file: 'unit-directional-light-limit.tscn' },
  // CSG `material` as an ExtResource .tres beside an inline SubResource one. A
  // resolver of the inline form alone draws the external one white, and the
  // other CSG fixtures declare theirs inline. The left box is green, the right red.
  { name: 'csg-external-material', file: 'unit-csg-external-material.tscn' },
  // A Sprite2D whose `texture` is a CanvasTexture sub-resource wrapping the
  // image its sibling references directly. CanvasTexture is a Texture2D, so
  // both markers must render the same.
  // Chapter: a texture wrapper that must reach the renderer unchanged.
  { name: 'sprite2d-canvastexture', file: 'unit-sprite2d-canvastexture.tscn', mode: '2d' },
  // 2D geometry parity in one frame: Line2D corner joints (sharp and round),
  // Polygon2D `polygons` index lists and `invert_enabled`, and the
  // NavigationRegion2D navmesh, which mirrors about the region origin without
  // the Y-flip. Thin joint wedges and navmesh edges are AA-sensitive.
  {
    name: '2d-geometry-parity',
    file: 'unit-2d-geometry-parity.tscn',
    navigation: true, mode: '2d' },
  // Two AreaLight3D panels of the same light_energy and different area_size.
  // Godot normalises the colour by the area (area_normalize_energy, default
  // true), so both plates read the same. Without it the 4 x 0.05 strip is 5x
  // dimmer.
  { name: 'area-light-normalize', file: 'unit-area-light-normalize.tscn' },
  // Four spheres under one AreaLight3D, in the default, toon, specular-disabled
  // and clearcoat light modes. area-light-normalize draws only matte plates.
  { name: 'area-light-modes', file: 'unit-area-light-modes.tscn' },
  // Two equal area lights, one half way through its camera distance fade.
  { name: 'area-light-distance-fade', file: 'unit-area-light-distance-fade.tscn' },
  // An AreaLight3D's shadow: the box's paraboloid shadow on the ground. The
  // other area light goldens set no shadow.
  { name: 'area-light-shadow', file: 'unit-area-light3d.tscn' },
  // The normalize scene's panel with a red-to-blue area_texture. The other area light goldens
  // set no texture, so they draw the flat light_color.
  { name: 'area-light-texture', file: 'unit-area-light-texture.tscn' },
  // A clearcoat sphere beside a bare one, under an omni light and a sky. The
  // coat dims only the sky's light beneath it. No other golden coats a sphere
  // under a punctual light or a sky.
  // Chapter: the coat's shading on a mesh, not a material's texture filter.
  { name: 'material-clearcoat-layering', file: 'unit-material-clearcoat-layering.tscn' },
  // A glossy sphere under an omni and a directional light, each at its own
  // light_specular. No other golden sets a light's specular amount.
  { name: 'light-specular', file: 'unit-light-specular.tscn' },
  // External ArrayMesh .tres: a decoded quad with Godot's packed normals.
  { name: 'arraymesh', file: 'unit-arraymesh.tscn' },
  // A text .gltf whose buffer and base colour image are separate files, which
  // no .glb scene has. A missed buffer draws the placeholder, a missed image an
  // untextured quad, so the checker shows both arrived.
  { name: 'gltf-external', file: 'unit-gltf-external.tscn' },
  // The variables: imported blend shape defaults and per-instance weights.
  // Chapter: imported mesh geometry, not a GLB node or its overrides.
  { name: 'glb-blend-shapes', file: 'unit-glb-blend-shapes.tscn' },
  // A glTF image takes its sidecar's texel passes: the default alpha-border pass turns the
  // magenta behind a transparent edge green, as Godot's import does.
  { name: 'gltf-alpha-border', file: 'unit-gltf-alpha-border.tscn' },
  // The alpha-border pass on a soft-edged texture: transparent magenta texels take the disc's green,
  // so the magnified edge fades green. Godot 4.6.3 and the previewer move together, up to 21/255
  // per channel at the fringe if the sidecar turns the pass off.
  // Chapter: a texel pass of an image import, which this chapter holds.
  { name: 'sprite-2d-soft-alpha-border', file: 'unit-sprite-2d-soft-alpha-border.tscn', mode: '2d' },
  // The same quad with a four-band atlas pins V orientation, which the
  // material-less `arraymesh` cannot see. Godot's V origin is the image top and
  // textures load with flipY=true, so a pass-through V samples upside down.
  // Green reads at the top, red at the bottom.
  { name: 'arraymesh-uv', file: 'unit-arraymesh-uv.tscn' },
  // The one variable: Godot 4.2+ attribute compression, which no other .tres
  // uses. Positions are uint16 spanning the aabb, the tangent frame an axis-angle
  // triple, UVs uint16. Read at the uncompressed stride, NaN positions reach the
  // camera fit and the frame is blank.
  { name: 'arraymesh-compressed', file: 'unit-arraymesh-compressed.tscn' },
  // The one variable: the tangents an ArrayMesh stores, in both layouts. Anisotropy and a normal
  // map bend with them, and no other ArrayMesh scene uses either.
  { name: 'arraymesh-tangents', file: 'unit-arraymesh-tangents.tscn' },
  // A surface material as a `[sub_resource]` of the mesh's own `.tres`, the form
  // Godot writes when a mesh carries its own materials. No other scene uses it.
  // The left plate's ExtResource material is the control, so a regression turns
  // only the right plate white.
  { name: 'arraymesh-own-material', file: 'unit-arraymesh-own-material.tscn' },
  // An ArrayMesh in a zstd-compressed binary `.res`, each surface with the file's own material.
  { name: 'binary-resource-mesh', file: 'unit-binary-resource-mesh.tscn' },
  // `material_override` over an ArrayMesh, one golden per mesh source. The
  // override must reach every surface of the right instance, and the left one
  // is the control. `material-override` drives a BoxMesh, whose slots come from
  // the override map rather than from the decoded surfaces.

  // An external `.tres` decoded by the resource pipeline.
  { name: 'arraymesh-material-override', file: 'unit-arraymesh-material-override.tscn' },
  // A `[sub_resource type="ArrayMesh"]` decoded straight from the scene.
  {
    name: 'arraymesh-scene-material-override',
    file: 'unit-arraymesh-scene-material-override.tscn',
  },
  { name: 'grid-map', file: 'unit-grid-map.tscn' },
  // Static markers at the origin and (1,1,1): in a GridMap-only scene the
  // camera auto-fit hides a uniform shift. With Godot's default
  // cell_center_x/y/z the cell sits on the (1,1,1) marker, and without the
  // half-cell offset it moves to the origin.
  { name: 'grid-map-centering', file: 'unit-grid-map-centering.tscn' },
  // The only GridMap item that is a PrimitiveMesh, a BoxMesh the library embeds with its own
  // material: a placeholder, a wrong size or a lost material shows here.
  { name: 'grid-map-inline-mesh', file: 'unit-grid-map-inline-mesh.tscn' },
  // The only GridMap that sets cell_scale: a scale dropped, or applied to each cell's place, shows here.
  { name: 'grid-map-cell-scale', file: 'unit-grid-map-cell-scale.tscn' },
  // Chapter: the 3D navmesh is mesh geometry, the 2D one is on the canvas.
  { name: 'navigation-region-3d', file: 'unit-navigation-region-3d.tscn' },
  // The 3D half of `sprite2d-gradienttexture`: Sprite3D decodes sRGB in hardware
  // before filtering, the opposite of the 2D canvas, so a procedural texture can
  // be right for Sprite2D and tagged wrongly here.
  { name: 'sprite3d-gradienttexture', file: 'unit-sprite3d-gradienttexture.tscn' },
  // A GradientTexture2D with no gradient holds no image, so the sprite draws Godot's placeholder
  // over a quad sized by the texture's width and height. Godot 4.6.3 `pnpm ref:diff` measures it within 1/255.
  { name: 'sprite3d-gradient-no-gradient', file: 'unit-sprite3d-gradient-no-gradient.tscn' },
  { name: 'sprite3d-nested-modulate', file: 'unit-sprite3d-nested-modulate.tscn' },
  // The pass a default-`alpha_cut` sprite lands in, which Godot reads off the
  // generated shader: a texture with transparent texels in front of an opaque
  // wall. An opaque-list sprite paints a black rectangle here and looks right in
  // every other sprite scene. Content: a flat quad and an antialiased edge band.
  { name: 'sprite3d-blended-pass', file: 'unit-sprite3d-blended-pass.tscn' },
  // Which SpriteBase3D and Label3D surfaces a sun shadows from: a cut or opaque surface and a
  // depth prepass cast, and a blended surface or one with no depth test casts nothing.
  { name: 'sprite3d-shadow', file: 'unit-sprite3d-shadow.tscn' },
  { name: 'label3d-shadow', file: 'unit-label3d-shadow.tscn' },
  // The one variable: the `material_override` and `material_overlay` of a SpriteBase3D and of a
  // Label3D, whose own materials every other scene of theirs draws. The sprite's override samples
  // the frame and the flip the quad's UVs hold.
  { name: 'sprite3d-instance-materials', file: 'unit-sprite3d-instance-materials.tscn' },
  { name: 'label3d-instance-materials', file: 'unit-label3d-instance-materials.tscn' },
  // The one variable: an AtlasTexture with a margin on a Sprite3D, under its own material and
  // under a `material_override`. The quad covers the region alone, with the UVs of the atlas.
  { name: 'sprite3d-atlas-instance-materials', file: 'unit-sprite3d-atlas-instance-materials.tscn' },
  // The one variable: `outline_render_priority`, below the fill's priority and equal to it.
  { name: 'label3d-outline-priority', file: 'unit-label3d-outline-priority.tscn' },
  // The one variable: `shaded`. An unshaded label, a shaded label and a shaded back face under one
  // coloured sun at N·L = 0.5.
  { name: 'label3d-shaded', file: 'unit-label3d-shaded.tscn', camera: 'Root/Camera3D' },
  // The one variable: the `font` of a Label3D, with an outline ring under an embolden.
  { name: 'label3d-scene-font', file: 'unit-label3d-scene-font.tscn' },
  // The one variable: a BMFont as the font of a TextMesh, which draws nothing, and of two Label3Ds.
  { name: 'label3d-bmfont', file: 'unit-label3d-bmfont.tscn' },
  // The one variable: a Label3D and a TextMesh draw a character the font lacks from its fallback chain.
  { name: 'label3d-text-mesh-font-fallbacks', file: 'unit-label3d-text-mesh-font-fallbacks.tscn' },
  // The one variable: a precomposed character the font lacks, drawn by a Label3D and a TextMesh as its base
  // and marks, the marks at the offsets of the font's GPOS, of a font with no GPOS script and of one with no mark lookup.
  { name: 'label3d-text-mesh-decomposed-marks', file: 'unit-label3d-text-mesh-decomposed-marks.tscn' },
  // The one variable: how a Label3D lays its text out. Wrap at `width`, FILL, TOP and BOTTOM
  // vertical alignment, `offset` and `uppercase`, seen through the scene's own camera.
  { name: 'label3d-layout', file: 'unit-label3d-layout.tscn', camera: 'Root/Camera3D' },
  // The one variable: a Label3D's paragraph direction, language and structured override.
  { name: 'label3d-text-direction', file: 'unit-label3d-text-direction.tscn', camera: 'Root/Camera3D' },
  // The default font's glyph pages with a mip chain (`gui/theme/default_font_generate_mipmaps`), seen
  // small at a project mipmap bias of -1. A raster without the chain draws the same text sparkling.
  { name: 'label3d-glyph-mipmaps', file: 'label3d-glyph-mipmaps/unit-label3d-glyph-mipmaps.tscn' },
  // A whole-node FIXED_Y billboard takes the camera's axes, so sprites off the screen centre
  // face the camera's forward axis, and a turned parent leaves no trace.
  { name: 'sprite3d-billboard-fixed-y', file: 'unit-sprite3d-billboard-fixed-y.tscn' },
  // A shifted PROJECTION_FRUSTUM camera, looked through as the scene renders it.
  // Chapter: a projection the scene renders through, not a camera gizmo or exposure.
  { name: 'camera-frustum', file: 'unit-camera-frustum.tscn', camera: 'Root/Camera3D' },
  // The one variable: `lod_bias` on six imported spheres at one distance, full detail to the coarsest LOD.
  // Chapter: the mesh a LOD picks, not a MeshInstance2D.
  { name: 'mesh-lod', file: 'unit-mesh-lod.tscn', camera: 'Root/Camera3D' },
  // The one variable: the project's occlusion culling, which culls the sphere behind an undrawn wall.
  {
    name: 'occlusion-culling',
    file: 'occlusion-culling/unit-occlusion-culling.tscn',
    camera: 'Root/Camera3D',
  },
  // The one variable: distance, so each GridMap octant picks its own mesh LOD along four octants of spheres.
  {
    name: 'gridmap-octant-lod',
    file: 'gridmap-octant-lod/unit-gridmap-octant-lod.tscn',
    camera: 'Root/Camera3D',
  },
  // The one variable: equal surfaces of equal instances drawn as one instanced draw: mirrored, tinted, glass.
  { name: 'repeated-draws', file: 'unit-repeated-draws.tscn', camera: 'Root/Camera3D' },
  // The one variable: the frustum of CameraAttributesPhysical on the scene camera.
  // Chapter: a projection the scene renders through, not a camera gizmo.
  { name: 'camera3d-physical-frustum', file: 'unit-camera3d-physical-frustum.tscn', camera: 'Root/Camera3D' },
];
