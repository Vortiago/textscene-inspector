# Third-party notices

TextScene Inspector is MIT licensed (see `LICENSE`). It additionally contains, and
distributes, material from the third parties below.

Runtime npm dependencies are not enumerated here; each carries its own licence in its
published package. FastNoiseLite, the Brotli decoder and bidi-js are the exceptions, since
their packages keep the licence in a source comment that a bundler strips, or beside the code.

---

## Godot Engine

<https://github.com/godotengine/godot>

TextScene Inspector reproduces Godot's rendering behaviour, and doing that faithfully means
transcribing engine code rather than approximating it. The files listed below are ports of
Godot Engine source, used under the MIT licence. Each carries the same notice inline.

### Transcribed source

| File | Derived from |
|---|---|
| `packages/textscene-core/src/godot/scene/easingEquations.ts` | `scene/animation/easing_equations.h` and `scene/animation/tween.cpp` |
| `packages/textscene-core/src/shaders/sky/materials/proceduralSkyMaterial.ts` | `scene/resources/3d/sky_material.cpp` (`ProceduralSkyMaterial::_update_shader`) |
| `packages/textscene-core/src/shaders/sky/materials/panoramaSkyMaterial.ts` | `scene/resources/3d/sky_material.cpp` (`PanoramaSkyMaterial::_update_shader`) |
| `packages/textscene-core/src/shaders/sky/materials/physicalSkyMaterial.ts` | `scene/resources/3d/sky_material.cpp` (`PhysicalSkyMaterial::_update_shader`) |
| `packages/textscene-core/src/shaders/sky/materials/clearColorSky.ts` | `servers/rendering/renderer_rd/environment/sky.cpp` (the sky shader of a clear colour background) |
| `packages/textscene-core/src/shaders/material/renderModes.ts` | `scene/resources/material.cpp` (`BaseMaterial3D::_update_shader`: the `render_mode` and `stencil_mode` lines) |
| `packages/textscene-core/src/shaders/material/materialUniforms.ts` | `scene/resources/material.cpp` (`BaseMaterial3D::_update_shader`: the uniforms of the generated shader) |
| `packages/textscene-core/src/shaders/material/vertexFunction.ts` | `scene/resources/material.cpp` (`BaseMaterial3D::_update_shader`: the generated shader's `vertex()`) |
| `packages/textscene-core/src/shaders/material/fragmentFunction.ts` | `scene/resources/material.cpp` (`BaseMaterial3D::_update_shader`: the generated shader's helper functions and the first part of `fragment()`) |
| `packages/textscene-core/src/shaders/material/fragmentEffects.ts` | `scene/resources/material.cpp` (`BaseMaterial3D::_update_shader`: the alpha, refraction, fade, surface layer, scattering and detail parts of `fragment()`) |
| `packages/textscene-core/src/shaders/material/stencilEffect.ts` | `scene/resources/material.cpp` (`BaseMaterial3D::_prepare_stencil_effect`) |
| `packages/textscene-core/src/shaders/canvas/canvasItemMaterialShader.ts` | `scene/resources/canvas_item_material.cpp` (`CanvasItemMaterial::_update_shader`) |
| `packages/textscene-core/src/shaders/template/templateText.ts` | `canvas.glsl`, `canvas_uniforms_inc.glsl`, `scene_forward_lights_inc.glsl` and `forward_clustered/scene_forward_clustered*.glsl` of `servers/rendering/renderer_rd/shaders/` (the lines that each edit replaces) |
| `packages/textscene-core/src/godot/rendering/defaultCanvasShader.ts` | `servers/rendering/renderer_rd/renderer_canvas_render_rd.cpp` (the default CanvasGroup shader and the default clip children shader) |
| `packages/textscene-core/src/shaders/fog/volumetric/volumetricFogProcess.ts` | `servers/rendering/renderer_rd/environment/fog.cpp` (`VolumetricFog::update`, the frame's parameters and pass order) |
| `packages/textscene-core/src/godot/rendering/environment/skyCoords.ts` | `servers/rendering/renderer_rd/shaders/environment/sky.glsl` (`atan2_approx` and `SKY_COORDS`) |
| `packages/textscene-core/src/godot/rendering/acosApprox.ts` | `servers/rendering/renderer_rd/shaders/environment/sky.glsl` (`acos_approx`) |
| `packages/textscene-core/src/resources/sky/skyLayerShaders.ts` | `servers/rendering/renderer_rd/shaders/oct_inc.glsl` (the octahedral map) |
| `packages/textscene-core/src/shaders/sky/radiance/radianceCopies.ts` | `servers/rendering/renderer_rd/shaders/oct_inc.glsl` and `effects/cube_to_octmap.glsl` (the cube into the octmap) |
| `packages/textscene-core/src/resources/sky/cubemapFilterShader.ts` | `drivers/gles3/shaders/effects/cubemap_filter.glsl` |
| `packages/textscene-core/src/r3f/areaLight/ltcIntegral.ts` | `servers/rendering/renderer_rd/shaders/area_lights_inc.glsl` (the edge fit, the horizon clip and the LTC integrals for diffuse and specular) |
| `packages/textscene-core/src/r3f/areaLight/areaTextureFetch.ts` | `servers/rendering/renderer_rd/shaders/area_lights_inc.glsl` (`fetch_ltc_lod` and the form-factor texture fetch) |
| `packages/textscene-core/src/r3f/areaLight/atlasLayout.ts` | `servers/rendering/renderer_rd/storage_rd/texture_storage.cpp` (`update_area_light_atlas`: the cell sizes) |
| `packages/textscene-core/src/r3f/textureAtlas/atlasPacking.ts` | `servers/rendering/renderer_rd/storage_rd/texture_storage.cpp` (`update_area_light_atlas` and `update_decal_atlas`: the best-fit skyline packing and the doubling of the width) |
| `packages/textscene-core/src/shaders/language/godotNumber.ts` | `core/string/ustring.cpp` (`built_in_strtod` and `String::num`) and `servers/rendering/shader_compiler.cpp` (`get_constant_text`) |
| `packages/textscene-core/src/shaders/language/tokenizer.ts` | `servers/rendering/shader_language.cpp` (`_get_token` and its messages) |
| `packages/textscene-core/src/shaders/language/parse.ts` | `servers/rendering/shader_language.cpp` (`_parse_expression`, the swizzle rules and their messages) |
| `packages/textscene-core/src/shaders/language/instructionTable.generated.ts` | `servers/rendering/shader_language.h`, `shader_language.cpp`, `shader_types.cpp` and `shader_preprocessor.cpp` (the rows of the instruction table) |
| `packages/textscene-core/src/nodes/3d/decal/decalAtlasLayout.ts` | `servers/rendering/renderer_rd/storage_rd/texture_storage.cpp` (`update_decal_atlas`: the cell sizes, the atlas size and each rectangle) |
| `packages/textscene-core/src/r3f/areaLight/atlasMipmaps.ts` | `servers/rendering/renderer_rd/storage_rd/texture_storage.cpp` (the atlas's mip chain) and `servers/rendering/renderer_rd/shaders/effects/copy.glsl` (the Gaussian blur) |
| `packages/textscene-core/src/godot/rendering/lights/ltcTable.generated.ts` | `servers/rendering/storage/ltc/ltc_lut1.dds` and `ltc_lut2.dds` (Godot 4.7.2's LTC tables, which Eric Heitz fitted, baked by `scripts/godot-ltc/bake-ltc.mjs`) |
| `packages/textscene-core/src/r3f/controls/native/themeIconRasters.generated.ts` | `scene/theme/icons/*.svg` rasterised by `modules/svg/image_loader_svg.cpp` (ThorVG) through `DPITexture::create_from_string`, baked by `scripts/godot-theme-icons/bake-theme-icons.mjs` |
| `packages/textscene-core/src/godot/rendering/environment/toneMapping.ts` | `servers/rendering/storage/environment_storage.cpp` (`environment_get_white` and the white of `environment_get_tonemap_parameters`) |
| `packages/textscene-core/src/shaders/effects/toneMapParams.ts` | `servers/rendering/renderer_rd/effects/tone_mapper.cpp` (the push constant `tonemapper` fills) and `tone_mapper.h` (`TonemapSettings`) |
| `packages/textscene-core/src/shaders/effects/bokehDof.ts` | `servers/rendering/renderer_rd/effects/bokeh_dof.cpp` (`bokeh_dof_compute`: the passes per shape and quality, and their sizes) |
| `packages/textscene-core/src/shaders/effects/luminance.ts` | `servers/rendering/renderer_rd/effects/luminance.cpp` (`luminance_reduction`: the reduce levels and the adaption) |
| `packages/textscene-core/src/shaders/effects/gaussianBlur.ts` | `servers/rendering/renderer_rd/effects/copy_effects.cpp` (`gaussian_blur`) and `servers/rendering/renderer_rd/shaders/effects/copy.glsl` (the gaussian blur) |
| `packages/textscene-core/src/shaders/effects/gaussianGlow.ts` | `servers/rendering/renderer_rd/effects/copy_effects.cpp` (`gaussian_glow`: the first pass and the level passes) |
| `packages/textscene-core/src/shaders/effects/gaussianTaps.ts` | `servers/rendering/renderer_rd/shaders/effects/copy.glsl` (the cache pairs and the kernel sums) |
| `packages/textscene-core/src/shaders/effects/postProcess.ts` | `servers/rendering/renderer_rd/renderer_scene_render_rd.cpp` (`_render_buffers_post_process`: the order of depth of field, auto exposure, glow and the tone map) |
| `packages/textscene-core/src/shaders/pipeline/sampleResolve.ts` | `servers/rendering/renderer_rd/shaders/effects/resolve.glsl` (the depth and normal-roughness sample selection) |
| `packages/textscene-core/src/shaders/effects/occlusion/generateOcclusion.ts` | `servers/rendering/renderer_rd/effects/ss_effects.cpp` (`generate_ssao`: the SSAO passes, their sizes and push constants) |
| `packages/textscene-core/src/shaders/effects/screenSpaceDepth/downsampleDepth.ts` | `servers/rendering/renderer_rd/effects/ss_effects.cpp` (`downsample_depth`: the linear depth SSAO and SSIL read) |
| `packages/textscene-core/src/shaders/effects/indirectLight/generateIndirectLight.ts` | `servers/rendering/renderer_rd/effects/ss_effects.cpp` (`screen_space_indirect_lighting`: the SSIL passes, their sizes and push constants) |
| `packages/textscene-core/src/shaders/effects/subsurfaceScattering/scatterSubsurface.ts` | `servers/rendering/renderer_rd/effects/ss_effects.cpp` (`sub_surface_scattering`: the two blur passes and their push constants) |
| `packages/textscene-core/src/shaders/effects/subsurfaceScattering/specularMergeDraw.ts` | `servers/rendering/renderer_rd/effects/copy_effects.cpp` (`merge_specular`: the merge of the specular light) |
| `packages/textscene-core/src/shaders/effects/lastFrame/copyLastFrame.ts` | `servers/rendering/renderer_rd/effects/ss_effects.cpp` (`copy_internal_texture_to_last_frame`: the last frame and its levels) |
| `packages/textscene-core/src/shaders/effects/deinterleavedGather.ts` | `servers/rendering/renderer_rd/effects/ss_effects.cpp` (the gather constants and each slice's push constants SSAO and SSIL share) |
| `packages/textscene-core/src/shaders/effects/reflection/generateReflection.ts` | `servers/rendering/renderer_rd/effects/ss_effects.cpp` (`screen_space_reflection`: the SSR passes, their sizes and push constants) |
| `packages/textscene-core/src/shaders/effects/reflection/separableFilter.ts` | `servers/rendering/renderer_rd/shaders/effects/screen_space_reflection_filter.glsl` (the Gaussian weights and the roughness radius of the reflection's blur) |
| `packages/textscene-core/src/godot/rendering/environment/depthOfField.ts` | `scene/resources/camera_attributes.cpp` (`CameraAttributesPhysical::_update_frustum`, the practical blur defaults) and `servers/rendering/storage/camera_attributes_storage.h` (when a frame draws a depth of field) |
| `packages/textscene-core/src/utils/colorSpace.ts` | `core/math/color.h` (`Color::srgb_to_linear`, `Color::linear_to_srgb`) |
| `packages/textscene-core/src/godot/math/okHsl.ts` | `core/math/color.cpp` (`Color::set_ok_hsl`, `get_ok_hsl_h`, `get_ok_hsl_s`, `get_ok_hsl_l`) and `thirdparty/misc/ok_color.h` (`srgb_to_okhsl`, `okhsl_to_srgb` and their shared helpers) |
| `packages/textscene-core/src/godot/math/okLab.ts` | `thirdparty/misc/ok_color.h` (`linear_srgb_to_oklab`, `oklab_to_linear_srgb`) |
| `packages/textscene-core/src/resources/textures/gradienttexture2d/sample.ts` | `scene/resources/gradient.h` (`Gradient::get_color_at_offset`, `transform_color_space`, `inv_transform_color_space`) and `scene/resources/gradient_texture.cpp` (`GradientTexture2D::_get_gradient_offset_at`) |
| `packages/textscene-core/src/godot/math/color.ts` | `core/math/color_names.inc` (the X11 named-colour table, transcribed verbatim) and `core/math/color.cpp` (`Color::find_named_color`'s name normalisation, `Color::named`, `Color::inverted`) |
| `packages/textscene-core/src/resources/materials/standardmaterial3d/emission.ts` | `scene/resources/material.cpp` (`BaseMaterial3D::_update_shader` emission block, `set_emission_energy_multiplier`) |
| `packages/textscene-core/src/nodes/3d/csg/smoothNormals.ts` | `modules/csg/csg_shape.cpp` (`CSGShape3D::update_shape` normal accumulation, `flip_faces`) and `core/math/plane.h` (`Plane(p1, p2, p3)`) |
| `packages/textscene-core/src/nodes/3d/csg/csgbox3d/boxGeometry.ts` | `modules/csg/csg_shape.cpp` (`CSGBox3D::_build_brush`) |
| `packages/textscene-core/src/nodes/3d/csg/csgcylinder3d/cylinderGeometry.ts` | `modules/csg/csg_shape.cpp` (`CSGCylinder3D::_build_brush`) |
| `packages/textscene-core/src/nodes/3d/csg/csgsphere3d/sphereGeometry.ts` | `modules/csg/csg_shape.cpp` (`CSGSphere3D::_build_brush`) |
| `packages/textscene-core/src/nodes/3d/csg/csgpolygon3d/polygonGeometry.ts` | `modules/csg/csg_shape.cpp` (`CSGPolygon3D::_build_brush`, the frame-walking loop and its cap/wall emission) |
| `packages/textscene-core/src/nodes/3d/csg/csgpolygon3d/extrusionCounts.ts` | `modules/csg/csg_shape.cpp` (`CSGPolygon3D::_build_brush`'s extrusion/end-cap counts, csg_shape.cpp:2201-2231) |
| `packages/textscene-core/src/nodes/3d/csg/csgpolygon3d/polygonSweepFrames.ts` | `modules/csg/csg_shape.cpp` (`CSGPolygon3D::_build_brush`'s frame basis), `core/math/triangulate.cpp` (`Triangulate::get_area`) and `core/math/transform_3d.cpp` (`Transform3D::looking_at`) |
| `packages/textscene-core/src/nodes/3d/csg/csgpolygon3d/sweepFaceBuffer.ts` | `modules/csg/csg_shape.cpp` (`CSGPolygon3D::_build_brush`'s face buffer and its `face -= extrusion_face_count` rewind) |
| `packages/textscene-core/src/nodes/3d/csg/csgtorus3d/torusGeometry.ts` | `modules/csg/csg_shape.cpp` (`CSGTorus3D::_build_brush`) |
| `packages/textscene-core/src/resources/meshes/spheremesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`SphereMesh::create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/capsulemesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`CapsuleMesh::create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/cylindermesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`CylinderMesh::create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/torusmesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`TorusMesh::_create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/tubetrailmesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`TubeTrailMesh::_create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/ribbontrailmesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`RibbonTrailMesh::_create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/prismmesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`PrismMesh::_create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/pointmesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`PointMesh::_create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/textmesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`TextMesh::_create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/textmesh/glyphMesh.ts` | `scene/resources/3d/primitive_meshes.cpp` (`TextMesh::_generate_glyph_mesh_data`) |
| `packages/textscene-core/src/godot/math/convexDecomposition.ts` | `core/math/geometry_2d.cpp` (`Geometry2D::decompose_many_polygons_in_convex`) |
| `packages/textscene-core/src/godot/math/clipper/mergeManyPolygons.ts` | `core/math/geometry_2d.cpp` (`Geometry2D::merge_many_polygons`). The Clipper2 section covers this file too. |
| `packages/textscene-core/src/resources/meshes/textmesh/textMeshLines.ts` | `scene/resources/3d/primitive_meshes.cpp` (`TextMesh::_generate_glyph_mesh_data`'s line breaking and `HORIZONTAL_ALIGNMENT_FILL` justification) |
| `packages/textscene-core/src/r3f/controls/native/text/sfntOutlines.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_font_get_glyph_contours`) |
| `packages/textscene-core/src/r3f/controls/native/text/sfntGlyf.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_font_get_glyph_contours`) and FreeType's TrueType glyph loader |
| `packages/textscene-core/src/r3f/controls/native/text/glyphContours.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_font_get_glyph_contours`) |
| `packages/textscene-core/src/r3f/controls/native/text/sfntCff.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_font_get_glyph_contours`) and FreeType's outline scaling |
| `packages/textscene-core/src/r3f/controls/native/text/variation/axisCoordinates.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_ensure_cache_for_size`, which writes the variations, and `_tag_to_name`) |
| `packages/textscene-core/src/godot/text/openTypeNames.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_insert_feature` calls and `_tag_to_name`) |
| `packages/textscene-core/src/godot/text/numberFormat.ts` | `core/string/translation_server.cpp` (`TranslationServer::format_number`) and `core/string/locales.h` (`num_system_data`) |
| `packages/textscene-core/src/godot/text/standardizeLocale.ts` | `core/string/translation_server.cpp` (`TranslationServer::standardize_locale`, `Locale`) and `core/string/locales.h` (`script_list`, `locale_variants`, `locale_renames`, `country_renames`) |
| `packages/textscene-core/src/r3f/controls/native/text/sfntCmap.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_font_get_glyph_index`) |
| `packages/textscene-core/src/resources/meshes/boxmesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`BoxMesh::create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/planemesh/build.ts` | `scene/resources/3d/primitive_meshes.cpp` (`PlaneMesh::_create_mesh_array`) |
| `packages/textscene-core/src/resources/meshes/planemesh/lightmapSizeHint.ts` | `scene/resources/3d/primitive_meshes.cpp` (`PlaneMesh::_update_lightmap_size` and the setters that call it) |
| `packages/textscene-core/src/resources/meshes/primitivemesh/fallbackUv2.ts` | `scene/resources/3d/primitive_meshes.cpp` (`PrimitiveMesh::_update`'s UV2 fallback and `get_uv2_scale`) |
| `packages/textscene-core/src/resources/formats/binaryresource/parse.ts` | `core/io/resource_format_binary.cpp` (`ResourceLoaderBinary::open` and `::load`) |
| `packages/textscene-core/src/resources/formats/binaryresource/compressedStream.ts` | `core/io/file_access_compressed.cpp` (`FileAccessCompressed::open_after_magic` and its block reads) and `core/io/compression.cpp` (`Compression::decompress`) |
| `packages/textscene-core/src/resources/formats/binaryresource/variants.ts` | `core/io/resource_format_binary.cpp` (`ResourceLoaderBinary::parse_variant`) and `core/variant/variant_parser.cpp` (`VariantWriter::write`) |
| `packages/textscene-core/src/r3f/lightmap/lightmapProgram.ts` | `servers/rendering/renderer_rd/shaders/forward_clustered/scene_forward_clustered.glsl` (the bicubic lightmap filter and the lightmap read, spherical harmonics included) |
| `packages/textscene-core/src/resources/meshes/primitivemesh/flipFaces.ts` | `scene/resources/3d/primitive_meshes.cpp` (`PrimitiveMesh::_update`'s `flip_faces` block) |
| `packages/textscene-core/src/r3f/lighting2d/CanvasLightPass.tsx` | `drivers/gles3/shaders/canvas.glsl` (the canvas light pass: `base_color`, `canvas_modulation`, the light loop) and `servers/rendering/renderer_canvas_cull.cpp` (`light->item_mask & ci->light_mask`) |
| `packages/textscene-core/src/r3f/lighting2d/canvasItemLighting.ts` | `drivers/gles3/shaders/canvas.glsl` (`MODE_UNSHADED` / `MODE_LIGHT_ONLY` guards, `light_only_alpha`) and `servers/rendering/renderer_canvas_cull.cpp` (the item cull-mask test) |
| `packages/textscene-core/src/r3f/lighting2d/apartLight.ts` | `servers/rendering/renderer_rd/renderer_canvas_render_rd.cpp` (a positional light's height and a directional light's direction and height) |
| `packages/textscene-core/src/r3f/lighting2d/normalMappedLighting.ts` | `servers/rendering/renderer_rd/shaders/canvas.glsl` (the normal map decode, `light_normal_compute` and the light loop) |
| `packages/textscene-core/src/r3f/lighting2d/lightQuad.ts` | `drivers/gles3/shaders/canvas.glsl` (`light_blend_compute`'s three blend modes, when a `shadow_color` contributes, `light_base_color` energy packing) |
| `packages/textscene-core/src/r3f/lighting2d/lightBlend.ts` | `servers/rendering/renderer_rd/shaders/canvas.glsl` (`light_blend_compute` and the `shadow_color` mix of the light loop) |
| `packages/textscene-core/src/r3f/lighting2d/lightQuadShaders.ts` | `servers/rendering/renderer_rd/shaders/canvas.glsl` (the light texture tap and `light_color` of a PointLight2D) |
| `packages/textscene-core/src/r3f/lighting2d/shadowMap/shadowMapTexture.ts` | `servers/rendering/renderer_rd/renderer_canvas_render_rd.cpp` (the shadow atlas's `R32_SFLOAT` format and its nearest, repeat-on-u sampler) |
| `packages/textscene-core/src/r3f/lighting2d/shadowMap/shadowSampling.ts` | `servers/rendering/renderer_viewport.cpp` (the light pose a PointLight2D's quad reads: `xform_cache` and `radius_cache`) |
| `packages/textscene-core/src/r3f/lighting2d/shadowMap/shadowShader.ts` | `servers/rendering/renderer_rd/shaders/canvas.glsl` (`light_shadow_compute`'s NONE, PCF5 and PCF13 taps, `texture_shadow`, the `shadow_pos` quadrant block, the directional shadow lookup and the `shadow_color` mix), `servers/rendering/renderer_rd/renderer_canvas_render_rd.cpp` (`shadow_pixel_size`) |
| `packages/textscene-core/src/r3f/lighting2d/itemLightList.ts` | `servers/rendering/renderer_rd/renderer_canvas_render_rd.cpp` (`canvas_render_items`'s per-item light list) |
| `packages/textscene-core/src/r3f/lighting2d/lightCullKey.ts` | `drivers/gles3/rasterizer_canvas_gles3.cpp` (`_record_item_commands`'s per-item light test) and `servers/rendering/renderer_viewport.cpp` (`_draw_viewport`'s per-canvas `layer_min`/`layer_max` filter) |
| `packages/textscene-core/src/r3f/canvasPaintOrder.ts` | `servers/rendering/renderer_canvas_cull.cpp` (`_attach_canvas_item_for_draw`'s per-`z_final` append order and `_cull_canvas_item`'s behind/ahead child split — the whole of Godot's canvas draw order) and `scene/main/canvas_layer.cpp` (`CanvasLayer::set_layer`) |
| `packages/textscene-core/src/r3f/canvasRootScope.tsx` | `scene/main/canvas_item.cpp` (`CanvasItem::get_parent_item`'s null answer for a failed parent cast or a `top_level` item, `_enter_canvas`'s reparent at the canvas, `_handle_visibility_change`'s propagation into a top_level child) and `servers/rendering/renderer_canvas_cull.cpp` (`_render_canvas_item_tree`'s per-canvas-root cull from the canvas transform, a white modulate, z 0 and a null material owner) |
| `packages/textscene-core/src/r3f/lighting2d/canvasItemPlacement.tsx` | `servers/rendering/renderer_canvas_cull.cpp` (`_cull_canvas_item`'s `z_relative` accumulation and CLAMP, `_attach_canvas_item_for_draw`'s `ci->z_final`) |
| `packages/textscene-core/src/r3f/lighting2d/shadowMap/shadowPolarMap.ts` | `drivers/gles3/rasterizer_canvas_gles3.cpp` (`RasterizerCanvasGLES3::light_update_shadow`'s four 90° projections and quadrant viewport packing, `occluder_polygon_set_shape`'s edge extrusion), `drivers/gles3/shaders/canvas_occlusion.glsl` (`depth = dot(direction, vtx.xy)`, `out_depth = depth / z_far`), `drivers/gles3/shaders/canvas.glsl` (the `pos_box` / `pos_rot` quadrant mapping) and `servers/rendering/renderer_viewport.cpp` (`radius_cache`, the `radius/1000` and `radius*1.1` clip planes) |
| `packages/textscene-core/src/r3f/lighting2d/shadowMap/directionalShadowMap.ts` | `servers/rendering/renderer_rd/renderer_canvas_render_rd.cpp` (`light_update_directional_shadow`'s parallel projection across the clip rect's diagonal) and `servers/rendering/renderer_viewport.cpp` (the directional occluder cull swept by `max_distance`) |
| `packages/textscene-core/src/r3f/lighting2d/directionalLightQuad.ts` | `servers/rendering/renderer_rd/renderer_canvas_render_rd.cpp` (`canvas_render_items`' directional colour and `color.a × energy` alpha) |
| `packages/textscene-core/src/r3f/controls/native/controlRectSolver.ts` | `scene/gui/control.cpp` (`Control::_size_changed`'s anchor/offset edge solve, its minimum-size floor with `GROW_DIRECTION_*` and its right-to-left position mirror, `Control::set_rect`/`_compute_offsets`'s inverse of that mirror, `Control::get_combined_minimum_size`, `get_anchorable_rect`) |
| `packages/textscene-core/src/r3f/controls/native/internalControls.ts` | `scene/main/node.cpp` (`Node::add_child`'s `INTERNAL_MODE_FRONT` and `INTERNAL_MODE_BACK`, which order internal children before and after the authored ones) |
| `packages/textscene-core/src/r3f/controls/native/buildSolveTree.ts` | `scene/main/canvas_item.cpp` (`CanvasItem::get_parent_item`'s direct-parent-only cast and `_enter_canvas`'s reparent-at-CanvasLayer fallback when it fails) and `scene/gui/container.cpp` (`Container::as_sortable_control`'s Control cast and `top_level` rejection, which bound the `visible` a container writes onto its children) |
| `packages/textscene-core/src/r3f/controls/native/controlPixelSnap.ts` | `scene/gui/control.cpp` (`Control::_update_canvas_item_transform`'s whole-pixel translation snap and its `is_inside_tree` / 45°-rotation gates), `core/config/project_settings.cpp` (the `gui/common/snap_controls_to_pixels` default and `_GLOBAL_DEF`'s keep-the-loaded-value rule) and `main/main.cpp` (the `bool` read that booleanizes the setting) |
| `packages/textscene-core/src/r3f/controls/native/controlClipGeometry.ts` | `servers/rendering/renderer_canvas_cull.cpp` (`_cull_canvas_item`'s clip-rect intersection with the enclosing clipper and the separate `final_clip_rect.position` / `.size` rounding that becomes the scissor) and `core/math/vector2.cpp` / `core/math/math_funcs.h` (`Vector2::round` → `Math::round`, half away from zero) |
| `packages/textscene-core/src/r3f/controls/native/controlClipping.tsx` | `servers/rendering/renderer_canvas_cull.cpp` (`_cull_canvas_item`'s clip-rect intersection with the enclosing clipper and the separate `final_clip_rect.position` / `.size` rounding that becomes the scissor) and `core/math/vector2.cpp` / `core/math/math_funcs.h` (`Vector2::round` → `Math::round`, half away from zero) |
| `packages/textscene-core/src/nodes/2d/bone2d/boneKite.ts` | `scene/2d/skeleton_2d.cpp` (the editor kite of `Bone2D::_editor_get_bone_shape` and its `NOTIFICATION_DRAW`) |
| `packages/textscene-core/src/nodes/2d/polygon2d/polygonSkin.ts` | `scene/2d/polygon_2d.cpp` (the bone weights of `NOTIFICATION_DRAW`), `servers/rendering/rendering_server.cpp` (the 16-bit weight store) and `servers/rendering/renderer_rd/shaders/skeleton.glsl` (the 2D skin) |
| `packages/textscene-core/src/nodes/2d/polygon2d/polygonShapes.ts` | `scene/2d/polygon_2d.cpp` (the `invert` ring of `NOTIFICATION_DRAW`) |
| `packages/textscene-core/src/nodes/2d/skeleton2d/skeletonRig.ts` | `scene/2d/skeleton_2d.cpp` (`Skeleton2D::_update_bone_setup`: the bone order and the bind pose) |
| `packages/textscene-core/src/nodes/2d/skeleton2d/modificationStack/stackRun.ts` | `scene/2d/skeleton_2d.cpp` (`Skeleton2D::execute_modifications`: the override of each bone and the apply step), `scene/resources/2d/skeleton/skeleton_modification_stack_2d.cpp` (`SkeletonModificationStack2D::execute`) and `scene/resources/2d/skeleton/skeleton_modification_2d_stackholder.cpp` (`_execute`) |
| `packages/textscene-core/src/nodes/2d/skeleton2d/modificationStack/stackPose.ts` | `scene/2d/node_2d.cpp` (`Node2D::set_rotation`, `rotate`, `set_global_rotation`, `set_global_transform`, `get_angle_to` and `_update_xform_values`) |
| `packages/textscene-core/src/nodes/2d/skeleton2d/modificationStack/clampAngle.ts` | `scene/resources/2d/skeleton/skeleton_modification_2d.cpp` (`SkeletonModification2D::clamp_angle`) |
| `packages/textscene-core/src/nodes/2d/skeleton2d/modificationStack/lookAt.ts` | `scene/resources/2d/skeleton/skeleton_modification_2d_lookat.cpp` (`SkeletonModification2DLookAt::_execute`) |
| `packages/textscene-core/src/nodes/2d/skeleton2d/modificationStack/twoBoneIk.ts` | `scene/resources/2d/skeleton/skeleton_modification_2d_twoboneik.cpp` (`SkeletonModification2DTwoBoneIK::_execute`) |
| `packages/textscene-core/src/nodes/2d/skeleton2d/modificationStack/ccdIk.ts` | `scene/resources/2d/skeleton/skeleton_modification_2d_ccdik.cpp` (`SkeletonModification2DCCDIK::_execute` and `_execute_ccdik_joint`) |
| `packages/textscene-core/src/nodes/2d/skeleton2d/modificationStack/fabrik.ts` | `scene/resources/2d/skeleton/skeleton_modification_2d_fabrik.cpp` (`SkeletonModification2DFABRIK::_execute`, `chain_backwards` and `chain_forwards`) |
| `packages/textscene-core/src/nodes/2d/ui/margincontainer/nativeSolver.ts` | `scene/gui/margin_container.cpp` (`MarginContainer::get_minimum_size`, `MarginContainer::_notification`'s `NOTIFICATION_SORT_CHILDREN`) and `scene/gui/container.cpp` (`Container::fit_child_in_rect`) |
| `packages/textscene-core/src/nodes/2d/ui/centercontainer/nativeSolver.ts` | `scene/gui/center_container.cpp` (`CenterContainer::get_minimum_size`, `CenterContainer::_notification`'s `NOTIFICATION_SORT_CHILDREN`) and `scene/gui/container.cpp` (`Container::fit_child_in_rect`) |
| `packages/textscene-core/src/nodes/windows/window/embedding.ts` | `scene/main/viewport.cpp` (`Viewport::_sub_window_register`, `_sub_window_update_order`) |
| `packages/textscene-core/src/nodes/windows/window/contentScale.ts` | `scene/main/window.cpp` (`Window::_update_viewport_size`'s content scale) and `scene/main/viewport.cpp` (`Viewport::_sub_window_update`'s target rect and black bars) |
| `packages/textscene-core/src/nodes/windows/window/decoration.ts` | `scene/main/viewport.cpp` (`Viewport::_sub_window_update`'s title and close icon placement) |
| `packages/textscene-core/src/nodes/windows/popuppanel/contentLayout.ts` | `scene/gui/popup.cpp` (`PopupPanel::_get_contents_minimum_size`, `_update_child_rects`) |
| `packages/textscene-core/src/nodes/windows/popupmenu/menuItems.ts` | `scene/gui/popup_menu.cpp` (`PopupMenu::_get_item_icon_size`, the check icon sizes and the gutter width of `_get_contents_minimum_size`) |
| `packages/textscene-core/src/nodes/windows/popupmenu/menuLayout.ts` | `scene/gui/popup_menu.cpp` (`PopupMenu::_get_item_height`, `_get_contents_minimum_size`, `_update_shadow_offsets`, the item rows of `_draw_items`) |
| `packages/textscene-core/src/nodes/windows/popupmenu/menuDrawing.ts` | `scene/gui/popup_menu.cpp` (`PopupMenu::_draw_items`: separators, check marks, icons and text) |
| `packages/textscene-core/src/nodes/windows/popupmenu/menuTheme.ts` | `scene/gui/popup_menu.cpp` (the `PopupMenu` theme items) |
| `packages/textscene-core/src/nodes/windows/window/panelInsets.ts` | `scene/gui/popup.cpp` (`PopupPanel::_update_shadow_offsets`) and `scene/gui/popup_menu.cpp` (`PopupMenu::_update_shadow_offsets`) |
| `packages/textscene-core/src/nodes/windows/window/largestChildMinimum.ts` | `scene/gui/popup.cpp` (`PopupPanel::_get_contents_minimum_size`) and `scene/gui/dialogs.cpp` (`AcceptDialog::_get_contents_minimum_size`) |
| `packages/textscene-core/src/nodes/2d/ui/shared/everyChildFills.ts` | `scene/gui/popup.cpp` (`PopupPanel::_update_child_rects`) and `scene/gui/dialogs.cpp` (`AcceptDialog::_update_child_rects`) |
| `packages/textscene-core/src/nodes/windows/acceptdialog/dialogLayout.ts` | `scene/gui/dialogs.cpp` (`AcceptDialog::_update_child_rects`, `_get_contents_minimum_size`) |
| `packages/textscene-core/src/nodes/windows/acceptdialog/dialogParts.ts` | `scene/gui/dialogs.cpp` (`AcceptDialog::AcceptDialog`'s internal Label, Button row and panel, `_update_theme_item_cache`) |
| `packages/textscene-core/src/nodes/windows/filedialog/body.ts` | `scene/gui/file_dialog.cpp` (`FileDialog::FileDialog`'s Control tree, `update_customization`, `_update_option_controls`) |
| `packages/textscene-core/src/nodes/windows/filedialog/fileList.ts` | `scene/gui/file_dialog.cpp` (`FileDialog::update_file_list`: the folders then files, the hidden names, the first filter and the selected row) |
| `packages/textscene-core/src/godot/string/stringCompare.ts` | `core/string/ustring.cpp` (`String::casecmp_to` and the other comparisons) |
| `packages/textscene-core/src/godot/string/wildcard.ts` | `core/string/ustring.cpp` (`String::match`, `String::matchn`) |
| `packages/textscene-core/src/godot/string/caseMapping.ts` | `core/string/ucaps.h` (`_find_upper`, `_find_lower`) |
| `packages/textscene-core/src/nodes/2d/ui/shared/fitChildInRect.ts` | `scene/gui/container.cpp` (`Container::fit_child_in_rect`) and `scene/gui/control.h` (the `SizeFlags` bitmask, `Container::as_sortable_control`'s visibility test) |
| `packages/textscene-core/src/nodes/2d/ui/shared/boxContainerResort.ts` | `scene/gui/box_container.cpp` (`BoxContainer::_resort`) |
| `packages/textscene-core/src/nodes/2d/ui/shared/boxContainerSolver.ts` | `scene/gui/box_container.cpp` (`BoxContainer::get_minimum_size`) |
| `packages/textscene-core/src/nodes/2d/ui/shared/splitContainerSolver.ts` | `scene/gui/split_container.cpp` (`SplitContainer::_update_default_dragger_positions`, `_update_dragger_positions`, `_get_valid_range`, `_get_separation`, `_resort`, `get_minimum_size`, `SplitContainerDragger::_notification`'s `NOTIFICATION_DRAW` icon-draw condition) and `scene/gui/container.cpp` (`Container::fit_child_in_rect`) |
| `packages/textscene-core/src/nodes/2d/ui/gridcontainer/nativeSolver.ts` | `scene/gui/grid_container.cpp` (`GridContainer::_notification`'s `NOTIFICATION_SORT_CHILDREN` handler, `GridContainer::get_minimum_size`), `scene/gui/container.cpp` (`Container::fit_child_in_rect`, `Container::as_sortable_control`) and `scene/gui/control.cpp` (`Control::set_rect`/`Control::_size_changed`'s minimum-size floor, which every `fit_child_in_rect` call re-triggers) |
| `packages/textscene-core/src/r3f/canvasGroup/compositeRect.ts` | `servers/rendering/renderer_canvas_cull.cpp` (`_attach_canvas_item_for_draw`'s canvas group rect fit) |
| `packages/textscene-core/src/nodes/2d/ui/graphelement/parser.ts` | `scene/gui/graph_element.cpp` (`GraphElement::set_selectable`'s forced `set_selected(false)`) |
| `packages/textscene-core/src/nodes/2d/ui/graphelement/nativeSolver.ts` | `scene/gui/graph_element.cpp` (`GraphElement::_resort`, `GraphElement::get_minimum_size`) and `scene/gui/container.cpp` (`Container::fit_child_in_rect`, `Container::as_sortable_control`) |
| `packages/textscene-core/src/nodes/2d/ui/graphelement/graphTitlebar.ts` | `scene/gui/graph_node.cpp` (`GraphNode`'s internal `titlebar_hbox`/`title_label` construction, `_resort`'s titlebar geometry) and `scene/gui/graph_frame.cpp` (the same shape) — `Label::_shape`'s OFF-autowrap minimum size and `Label::_get_line_rect`'s line placement |
| `packages/textscene-core/src/nodes/2d/ui/graphnode/parser.ts` | `scene/gui/graph_node.cpp` (`GraphNode::_set`/`_get`/`_get_property_list`'s `slot/<index>/<leaf>` family, `GraphNode::set_slot`'s erase condition) |
| `packages/textscene-core/src/nodes/2d/ui/graphnode/nativeSolver.ts` | `scene/gui/graph_node.cpp` (`GraphNode::_resort`, `GraphNode::get_minimum_size`, `NOTIFICATION_DRAW`'s port/slot-stylebox row geometry) and `scene/gui/container.cpp` (`Container::fit_child_in_rect`) |
| `packages/textscene-core/src/nodes/2d/ui/graphnode/Component.tsx` | `scene/gui/graph_node.cpp` (`GraphNode::_notification`'s `NOTIFICATION_DRAW`) |
| `packages/textscene-core/src/nodes/2d/ui/graphframe/nativeSolver.ts` | `scene/gui/graph_frame.cpp` (`GraphFrame::_resort`, `GraphFrame::get_minimum_size`) and `scene/gui/container.cpp` (`Container::fit_child_in_rect`) |
| `packages/textscene-core/src/nodes/2d/ui/graphframe/Component.tsx` | `scene/gui/graph_frame.cpp` (`GraphFrame::_notification`'s `NOTIFICATION_DRAW`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/nativeSolver.ts` | `scene/gui/graph_edit.cpp` (`GraphEdit::_update_scroll_offset`, position half) and `scene/gui/control.cpp` (`Control::_size_changed`'s anchor formula) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/grid.ts` | `scene/gui/graph_edit.cpp` (`GraphEdit::_draw_grid`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/connections.ts` | `scene/gui/graph_edit.cpp` (`GraphEdit::set_connections`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/connectionCurve.ts` | `scene/gui/graph_edit.cpp` (`GraphEdit::get_connection_line`) and `scene/resources/curve.cpp` (`Curve2D::_bake_segment2d`, `Curve2D::tessellate`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/connectionPorts.ts` | `scene/gui/graph_node.cpp` (`GraphNode::_port_pos_update`, `get_output_port_position`/`get_input_port_position`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/connectionEndpoints.ts` | `scene/gui/graph_edit.cpp` (`GraphEdit::_update_connections`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/connectionStroke.ts` | `scene/gui/graph_edit.cpp` (`GraphEdit::default_connections_shader`, `GraphEdit::_get_shader_line_width`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/ConnectionLine.tsx` | `scene/gui/graph_edit.cpp` (`GraphEdit::_update_connections`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/Component.tsx` | `scene/gui/graph_edit.cpp` (`GraphEdit::_notification`'s `NOTIFICATION_DRAW`) |
| `packages/textscene-core/src/nodes/2d/ui/panelcontainer/nativeSolver.ts` | `scene/gui/panel_container.cpp` (`PanelContainer::get_minimum_size`, `PanelContainer::_notification`'s `NOTIFICATION_SORT_CHILDREN` content-rect inset) and `scene/gui/container.cpp` (`Container::fit_child_in_rect`) |
| `packages/textscene-core/src/nodes/2d/ui/subviewportcontainer/nativeSolver.ts` | `scene/gui/subviewport_container.cpp` (`SubViewportContainer::get_minimum_size` and its `stretch` early return) and `scene/main/viewport.h` (`Viewport`'s `Size2i size = Size2i(512, 512)` default) |
| `packages/textscene-core/src/nodes/2d/ui/scrollcontainer/nativeSolver.ts` | `scene/gui/scroll_container.cpp` (`ScrollContainer::get_minimum_size`, `_update_scrollbars`, `_update_scrollbar_position`, `_reposition_children`), `scene/gui/scroll_bar.cpp` (`ScrollBar::get_minimum_size`, `get_grabber_size`, `get_area_size`, `get_grabber_offset`, `NOTIFICATION_DRAW`'s grabber-rect math) and `scene/gui/range.cpp` (`Range::get_as_ratio`, `Range::set_page`'s own CLAMP) |
| `packages/textscene-core/src/nodes/2d/ui/texturerect/nativeSolver.ts` | `scene/gui/texture_rect.cpp` (`TextureRect::get_minimum_size`'s `expand_mode` contribution, `TextureRect::_notification`'s `NOTIFICATION_DRAW` `stretch_mode` draw-rect math) and `scene/main/canvas_item.h` (`TextureFilter`/`TextureRepeat`) |
| `packages/textscene-core/src/nodes/2d/ui/label/nativeSolver.ts` | `scene/gui/label.cpp` (`Label::get_minimum_size` and its `autowrap_mode` branch, backed by `_update_visible`'s per-line height sum and `get_line_height`'s empty-text fallback; `Label::_shape`'s `int width` line-break width and the wrapped `minsize` it leaves behind, plus its trailing `update_minimum_size()`; `Label::_notification`'s `NOTIFICATION_RESIZED` paragraph invalidation; `Label::get_layout_data`'s `vbegin`/`vsep` vertical-alignment math and `_get_line_rect`'s `int(...)` per-line horizontal offsets; `_update_visible`/`get_layout_data`'s own `lines_skipped`/`max_lines_visible` visible-line window; `draw_text`'s per-glyph `visible_characters`/`visible_characters_behavior` skip union and `Label::_shape`'s pre-shape `substr`; the `label_settings`-over-theme precedence in `get_minimum_size`/`_update_visible`/`NOTIFICATION_DRAW`) and `scene/theme/default_theme.cpp` (Label's `line_spacing` 3 at theme scale 1) |
| `packages/textscene-core/src/nodes/2d/ui/richtextlabel/listing.ts` | `scene/gui/rich_text_label.cpp` (`_find_margin`, `_get_prefix`, `_add_list_prefixes`, `_find_list`, `_find_list_item`, and the marker draw in `_draw_line`) |
| `packages/textscene-core/src/nodes/2d/ui/richtextlabel/paragraph.ts` | `scene/gui/rich_text_label.cpp` (`_find_alignment`, `_find_direction`, `_find_stt`, `_find_language` and the `[p]` option arms of `append_text`) |
| `packages/textscene-core/src/nodes/2d/ui/richtextlabel/nativeSolver.ts` | `scene/gui/rich_text_label.cpp` (`RichTextLabel::get_minimum_size`, backed by `get_content_height`/`get_content_width`) and `scene/theme/default_theme.cpp` (the bold/italic `FontVariation`'s `set_variation_embolden(1.2)`/`set_variation_transform`'s `0.2` shear) |
| `packages/textscene-core/src/nodes/2d/ui/richtextlabel/scrollBar.ts` | `scene/gui/rich_text_label.cpp` (`_update_scroll_exceeds`, `_prepare_scroll_anchor`, `_update_follow_vc` and the `vscroll` setup in the constructor) |
| `packages/textscene-core/src/nodes/2d/ui/shared/visibleChars.ts` | `scene/gui/label.cpp` (`Label::set_visible_characters`, `Label::set_visible_ratio` and `draw_text`'s per-glyph `visible_characters`/`visible_characters_behavior` skip) and `scene/gui/rich_text_label.cpp` (`set_visible_characters`, `set_visible_ratio` and `get_total_glyph_count`) |
| `packages/textscene-core/src/nodes/2d/ui/richtextlabel/visibleCharacters.ts` | `scene/gui/rich_text_label.cpp` (the `trim_chars` and `trim_glyphs` skips of `_draw_line`, `_shape_line`'s Before Shaping cut and `get_total_glyph_count`) |
| `packages/textscene-core/src/nodes/2d/ui/button/nativeSolver.ts` | `scene/gui/button.cpp` (`Button::get_minimum_size_for_text_and_icon`) |
| `packages/textscene-core/src/nodes/2d/ui/menubar/nativeSolver.ts` | `scene/gui/menu_bar.cpp` (`MenuBar::get_minimum_size`, `MenuBar::shape`, `MenuBar::_get_menu_item_rect`, `MenuBar::_draw_menu_item`'s normal-state StyleBox/font-colour selection and `MenuBar::_refresh_menu_names`'s title-vs-name fallback) |
| `packages/textscene-core/src/nodes/2d/ui/menubutton/nativeSolver.ts` | `scene/gui/button.cpp` (`Button::get_minimum_size_for_text_and_icon`, reused unchanged since `menu_button.cpp` overrides neither) |
| `packages/textscene-core/src/nodes/2d/ui/foldablecontainer/nativeSolver.ts` | `scene/gui/foldable_container.cpp` (`FoldableContainer::get_minimum_size`, `_update_title_min_size`, `_get_title_style`/`_get_title_icon`/`_get_actual_alignment`, `_notification`'s `NOTIFICATION_SORT_CHILDREN` content-fitting and `set_visible(!folded)` branches) and `scene/theme/default_theme.cpp` (FoldableContainer's arrow icon registrations) |
| `packages/textscene-core/src/r3f/controls/native/FlippableStyleBox.tsx` | `scene/gui/foldable_container.cpp` (`FoldableContainer::_draw_flippable_stylebox`) and `scene/gui/tab_bar.cpp` (`TabBar::_draw_tab`) |
| `packages/textscene-core/src/r3f/controls/native/styleBoxDrawRect.ts` | `scene/resources/style_box_flat.cpp`, `style_box_texture.cpp` and `style_box.cpp` (`get_draw_rect`) |
| `packages/textscene-core/src/r3f/controls/native/buttonBase.ts` | `scene/gui/button.cpp` (`Button::_notification`'s `NOTIFICATION_DRAW` icon/text content-layout math and `Button::_fit_icon_size`) |
| `packages/textscene-core/src/nodes/2d/ui/checkbox/nativeSolver.ts` | `scene/gui/check_box.cpp` (`CheckBox::get_minimum_size`, `get_icon_size`, `_notification`'s `NOTIFICATION_DRAW` icon placement, `is_radio`) and `scene/gui/base_button.cpp` (`BaseButton::get_draw_mode`) |
| `packages/textscene-core/src/nodes/2d/ui/optionbutton/nativeSolver.ts` | `scene/gui/option_button.cpp` (`OptionButton::get_minimum_size`, `_refresh_size_cache`, `_notification`'s `NOTIFICATION_DRAW` arrow placement) |
| `packages/textscene-core/src/nodes/2d/ui/tabbar/tabBarModel.ts` | `scene/gui/tab_bar.cpp` (`TabBar::get_minimum_size`, `TabBar::get_tab_width`, `TabBar::_notification`) |
| `packages/textscene-core/src/nodes/2d/ui/tabbar/minimumSize.ts` | `scene/gui/tab_bar.cpp` (`TabBar::get_minimum_size`) |
| `packages/textscene-core/src/nodes/2d/ui/tabbar/tabBarLayout.ts` | `scene/gui/tab_bar.cpp` (`TabBar::_notification`, `TabBar::_draw_tab`) |
| `packages/textscene-core/src/nodes/2d/ui/tabbar/nativeSolver.ts` | `scene/gui/tab_bar.cpp` (`TabBar::get_tab_width`, `TabBar::_update_cache`, `TabBar::ensure_tab_visible`, `TabBar::_ensure_no_over_offset`, `TabBar::_draw_tab`) and `scene/theme/default_theme.cpp` (TabBar's `font_selected_color`/`font_unselected_color`/`font_disabled_color`/icon-colour theme defaults) |
| `packages/textscene-core/src/godot/scene/defaultTheme/styleBoxes.ts` | `scene/theme/default_theme.cpp` (`make_flat_stylebox`, `make_empty_stylebox` and their rounding of each length and of the corner detail) |
| `packages/textscene-core/src/godot/scene/defaultTheme/button.ts` | `scene/theme/default_theme.cpp` (the colours, constants and styleboxes of Button, MenuBar, LinkButton, OptionButton, MenuButton, CheckBox, CheckButton, ColorPickerButton, FlatButton and FlatMenuButton) |
| `packages/textscene-core/src/godot/scene/defaultTheme/label.ts` | `scene/theme/default_theme.cpp` (the colours, constants and `normal` stylebox of Label and its variations) |
| `packages/textscene-core/src/godot/scene/defaultTheme/ranges.ts` | `scene/theme/default_theme.cpp` (the styleboxes and constants of HScrollBar, VScrollBar, HSlider, VSlider, ProgressBar and SpinBox) |
| `packages/textscene-core/src/godot/scene/defaultTheme/tabs.ts` | `scene/theme/default_theme.cpp` (the colours, constants and styleboxes of TabContainer and TabBar) |
| `packages/textscene-core/src/godot/scene/defaultTheme/containers.ts` | `scene/theme/default_theme.cpp` (the styleboxes and constants of the panels, the box, grid, flow, margin, split, scroll and foldable containers and the separators) |
| `packages/textscene-core/src/godot/scene/defaultTheme/textEdits.ts` | `scene/theme/default_theme.cpp` (the colours, constants and styleboxes of LineEdit, TextEdit and CodeEdit) |
| `packages/textscene-core/src/godot/scene/defaultTheme/richTextLabel.ts` | `scene/theme/default_theme.cpp` (the colours, constants and styleboxes of RichTextLabel) |
| `packages/textscene-core/src/godot/scene/defaultTheme/lists.ts` | `scene/theme/default_theme.cpp` (the colours, constants and styleboxes of Tree and ItemList) |
| `packages/textscene-core/src/godot/scene/defaultTheme/graphs.ts` | `scene/theme/default_theme.cpp` (the colours, constants and styleboxes of GraphEdit, GraphEditMinimap, GraphNode and GraphFrame) |
| `packages/textscene-core/src/godot/scene/defaultTheme/windows.ts` | `scene/theme/default_theme.cpp` (the colours, constants and styleboxes of Window, AcceptDialog, FileDialog, PopupPanel, PopupDialog and PopupMenu) |
| `packages/textscene-core/src/godot/scene/defaultTheme/colorPicker.ts` | `scene/theme/default_theme.cpp` (the colours, constants and styleboxes of ColorPicker and ColorPresetButton) |
| `packages/textscene-core/src/nodes/2d/ui/tabcontainer/nativeSolver.ts` | `scene/gui/tab_container.cpp` (`TabContainer::get_minimum_size`, `TabContainer::_repaint`, `TabContainer::_update_margins`, `TabContainer::_get_tab_height`/`_get_tab_rect`) |
| `packages/textscene-core/src/nodes/2d/ui/tabcontainer/internalControls.ts` | `scene/gui/tab_container.cpp` (`TabContainer::TabContainer`, `TabContainer::_on_theme_changed`, `TabContainer::_repaint`, `TabContainer::_update_margins`, `TabContainer::set_all_tabs_in_front`) |
| `packages/textscene-core/src/nodes/2d/ui/tabcontainer/tabLayout.ts` | `scene/gui/tab_container.cpp` (`TabContainer::_repaint`, `TabContainer::_update_margins`, `TabContainer::_get_tab_height`) |
| `packages/textscene-core/src/nodes/2d/ui/tabcontainer/loadStrip.ts` | `scene/gui/tab_container.cpp` (`TabContainer::_update_margins`, `TabContainer::add_child_notify`) and `scene/gui/tab_bar.cpp` (`TabBar::ensure_tab_visible`, `TabBar::set_tab_hidden`) |
| `packages/textscene-core/src/nodes/2d/ui/lineedit/nativeSolver.ts` | `scene/gui/line_edit.cpp` (`LineEdit::get_minimum_size`, `_notification`'s `NOTIFICATION_DRAW` content-rect/alignment/colour selection and its `right_icon`/clear-button inset and caret-fallback math, `LineEdit::_get_right_icon_size`) |
| `packages/textscene-core/src/nodes/2d/ui/lineedit/fitIconMinimum.ts` | `scene/gui/line_edit.cpp` (`LineEdit::get_minimum_size` at each recompute of a load, `LineEdit::_get_right_icon_size`) and `scene/gui/control.cpp` (`Control::_update_minimum_size`, `Control::_size_changed`) |
| `packages/textscene-core/src/nodes/2d/ui/textedit/nativeSolver.ts` | `scene/gui/text_edit.cpp` (`TextEdit::get_minimum_size`, `_update_scrollbars`'s `content_size_cache`, `_update_wrap_at_column`, `get_line_height`, `TextEdit::Text::get_line_height`, `adjust_viewport_to_caret`/`_adjust_viewport_to_caret_horizontally`'s own always-(0,0) trace, `_notification`'s `NOTIFICATION_DRAW` `left_margin`/`xmargin_beg`/`xmargin_end` row band, `TextEdit::Text::invalidate_cache`/`invalidate_all_lines`'s tab-align vector) and the bare content-size pad (`text_edit.cpp:8614`) |
| `packages/textscene-core/src/nodes/2d/ui/textedit/minimap.ts` | `scene/gui/text_edit.cpp` (the minimap arm of `NOTIFICATION_DRAW`: the view rectangle, the row bars, the tab stops and the wrapped-row indent) |
| `packages/textscene-core/src/nodes/2d/ui/textedit/scrollBars.ts` | `scene/gui/text_edit.cpp` (`_update_scrollbars`'s bar rects, visible rows, total rows and ranges) |
| `packages/textscene-core/src/nodes/2d/ui/codeedit/nativeSolver.ts` | `scene/gui/code_edit.cpp` (`CodeEdit::CodeEdit()`'s fixed gutter construction order and each gutter's own width setter, `_update_draw_main_gutter`, `_text_changed`'s line-number digit count, `_line_number_draw_callback`, `_update_line_number_gutter_width`, `set_line_numbers_zero_padded`) and `scene/theme/default_theme.cpp` (CodeEdit's `folded_code_region_color` and `line_length_guideline_color`) |
| `packages/textscene-core/src/nodes/2d/ui/codeedit/delimiterRegions.ts` | `scene/gui/code_edit.cpp` (`_set_delimiters`'s per-type entry loop, `_add_delimiter`'s repeated-key refusal and longest-first insertion, `_update_delimiter_cache`, `_is_in_delimiter`, `get_delimiter_start_position`, `get_delimiter_end_position`, `_update_code_region_tags`) |
| `packages/textscene-core/src/nodes/2d/ui/codeedit/lineFolding.ts` | `scene/gui/code_edit.cpp` (`can_fold_line`, `is_line_code_region_start`, `is_line_code_region_end`) and `scene/gui/text_edit.cpp` (`get_indent_level`) |
| `packages/textscene-core/src/resources/styles/codehighlighter/decode.ts` | `scene/resources/syntax_highlighter.cpp` (`CodeHighlighter`'s `ADD_PROPERTY` declarations and `add_color_region`'s key-validation/insertion-order rules) |
| `packages/textscene-core/src/resources/styles/codehighlighter/highlight.ts` | `scene/resources/syntax_highlighter.cpp` (`CodeHighlighter::_get_line_syntax_highlighting_impl`) and `core/string/char_utils.h` (`is_symbol`/`is_digit`/`is_hex_digit`/`is_ascii_alphabet_char`) |
| `packages/textscene-core/src/nodes/2d/ui/tree/nativeSolver.ts` | `scene/gui/tree.cpp` (`Tree::_get_content_rect`, `Tree::_get_title_button_height`, `Tree::get_column_width`, `Tree::get_column_minimum_width`, restricted to the always-empty-of-items case a `.tscn` Tree is) |
| `packages/textscene-core/src/nodes/2d/ui/spinbox/nativeSolver.ts` | `scene/gui/spin_box.cpp` (`SpinBox::get_minimum_size`, `_compute_sizes`, `_get_widest_button_icon_width`, `_update_text`, `_update_buttons_state_for_current_value`), `scene/gui/range.h` (`Range`'s own `step` default), `core/math/math_funcs.cpp` (`Math::step_decimals`, `Math::range_step_decimals`), `core/string/ustring.cpp` (`String::num`'s trailing-zero trim) and `scene/theme/default_theme.cpp` (SpinBox's `buttons_width`/`field_and_buttons_separation` constants and `up`/`down` icon-modulate defaults) |
| `packages/textscene-core/src/nodes/2d/ui/itemlist/itemListDraw.ts` | `scene/gui/item_list.cpp` (`NOTIFICATION_DRAW`'s per-row label shaping at the draw width and its composition of each drawn row) |
| `packages/textscene-core/src/nodes/2d/ui/itemlist/itemListGeometry.ts` | `scene/gui/item_list.cpp` (`NOTIFICATION_DRAW`'s per-row icon and text placement, its `:1446-1459` row and column guide-line draw, and `_adjust_to_max_size`) |
| `packages/textscene-core/src/nodes/2d/ui/itemlist/itemListPack.ts` | `scene/gui/item_list.cpp` (`ItemList::force_update_list_size`'s per-item minimum size and its row packing loop) |
| `packages/textscene-core/src/nodes/2d/ui/itemlist/itemText.ts` | `scene/gui/item_list.cpp` (`_shape_text`, and the width each pass gives `text_buf->set_width()`) |
| `packages/textscene-core/src/nodes/2d/ui/itemlist/mirrorX.ts` | `scene/gui/item_list.cpp` (`NOTIFICATION_DRAW`'s RTL mirror of the icon rect and the wrapped text box) |
| `packages/textscene-core/src/nodes/2d/ui/itemlist/nativeSolver.ts` | `scene/gui/item_list.cpp` (`ItemList::force_update_list_size` and `ItemList::get_minimum_size`) |
| `packages/textscene-core/src/nodes/2d/ui/itemlist/labelDraw.ts` | `scene/resources/text_paragraph.cpp` (`TextParagraph::draw`'s per-line alignment shift) |
| `packages/textscene-core/src/nodes/2d/ui/itemlist/scrollBars.ts` | `scene/gui/item_list.cpp` (`NOTIFICATION_DRAW`'s scrollbar anchors and bottom scroll-hint draw) |
| `packages/textscene-core/src/nodes/2d/ui/shared/sliderSolver.ts` | `scene/gui/slider.cpp` (`Slider::get_minimum_size`, `_notification`'s `NOTIFICATION_DRAW` track/`grabber_area`/grabber/tick rect math, including its per-axis `int` truncation vs `Math::round` asymmetry) and `scene/theme/default_theme.cpp` (HSlider/VSlider's `slider`/`grabber_area` styleboxes and grabber/tick icon registration) |
| `packages/textscene-core/src/r3f/controls/native/styleBoxFlatGeometry.ts` | `scene/resources/style_box_flat.cpp` (`StyleBoxFlat::draw`, `draw_rounded_rectangle`, `adapt_values`, `set_inner_corner_radius`, `set_corner_scale`, including the anti-aliasing rings, `skew`, and the drop-shadow stage) |
| `packages/textscene-core/src/r3f/controls/native/text/lineDrawClip.ts` | `scene/resources/text_paragraph.cpp` (`TextParagraph::draw`'s `clip_l`/`clip_r`) and `servers/text/text_server.cpp` (`shaped_text_draw`'s glyph clip) |
| `packages/textscene-core/src/r3f/controls/native/text/paragraphLineShift.ts` | `scene/resources/text_paragraph.cpp` (`TextParagraph::draw`'s horizontal line shift) |
| `packages/textscene-core/src/r3f/controls/native/text/TextRunMesh.tsx` | `scene/gui/label.cpp` (`Label::_notification`'s `ofs.y += asc` baseline anchoring) and the TextServer paragraph convention `Button::_notification`'s `text_buf->draw` shares; `modules/text_server_adv/text_server_adv.cpp` (`FT_Outline_Transform`'s synthesized-italic shear pivot) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/internalControls.ts` | `scene/gui/graph_edit.cpp` (the `menu_panel`/`menu_hbox` constructor assembly, `NOTIFICATION_THEME_CHANGED`'s icons and panel box, the `set_show_*` setters and `GraphEdit::_update_zoom_label`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/minimap.ts` | `scene/gui/graph_edit.cpp` (`GraphEditMinimap::update_minimap`, `get_camera_rect`, `_get_render_size`, `_get_graph_size`, `_convert_from_graph_position`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/MinimapChrome.tsx` | `scene/gui/graph_edit.cpp` (`GraphEditMinimap::_minimap_draw`) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/scrollBars.ts` | `scene/gui/graph_edit.cpp` (`GraphEdit::_update_scrollbars`) and `scene/gui/scroll_bar.cpp` (grabber geometry) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/loadOrder.ts` | `scene/gui/graph_edit.cpp` (`GraphEdit::set_scroll_offset`, `set_zoom_custom`, `set_zoom_min`/`set_zoom_max` and the constructor's zoom bounds), `scene/gui/control.cpp` (`Control::_size_changed` out of tree) and `scene/resources/packed_scene.cpp` (`SceneState::instantiate`'s property order) |
| `packages/textscene-core/src/nodes/2d/ui/graphedit/minimapConnections.ts` | `scene/gui/graph_edit.cpp` (`GraphEdit::_draw_minimap_connection_line`) |
| `packages/textscene-core/src/godot/rendering/pixelSnap.ts` | `servers/rendering/renderer_canvas_cull.cpp` (`RendererCanvasCull::_cull_canvas_item`, the snapped origins), `servers/rendering/renderer_viewport.cpp` (`_canvas_get_transform`) and `scene/2d/parallax_2d.cpp` (`Parallax2D::_camera_moved`) |
| `packages/textscene-core/src/godot/rendering/canvasPolyline.ts` | `servers/rendering/renderer_canvas_cull.cpp` (`RendererCanvasCull::canvas_item_add_polyline`, `compute_polyline_segment_dir`, `compute_polyline_edge_offset_clamped`) |
| `packages/textscene-core/src/r3f/controls/native/text/bitmapTextPainter.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_font_draw_glyph`'s bitmap glyph rectangle, pen floor and fixed-size scale) |
| `packages/textscene-core/src/resources/formats/bmfont/parseDescriptor.ts` | `scene/resources/font.cpp` (`FontFile::_load_bitmap_font`'s text and binary descriptor reader and `_oem_to_unicode`) |
| `packages/textscene-core/src/resources/formats/bmfont/pageFill.ts` | `scene/resources/font.cpp` (`FontFile::_load_bitmap_font`'s page channel layouts and `_convert_*` page converters) |
| `packages/textscene-core/src/r3f/controls/native/text/hexCodeBox.ts` | `servers/text/text_server.cpp` (`TextServer::get_hex_code_box_size`, `TextServer::draw_hex_code_box`, `TextServer::_draw_hex_code_box_number`) |
| `packages/textscene-core/src/r3f/controls/native/text/textLayout.ts` | `scene/gui/label.cpp` (`Label::_shape`'s autowrap flag mapping, language and uppercase) and `servers/text/text_server.cpp` (`TextServer::shaped_text_get_line_breaks`'s width accumulation, safe-break bookkeeping and edge-space trimming) |
| `packages/textscene-core/src/r3f/controls/native/text/textOverrun.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_shaped_text_overrun_trim_to_width`) and `servers/text/text_server.cpp` (`TextServer::get_overrun_flags_from_behavior`, `shaped_text_draw`'s trim/ellipsis consumption) |
| `packages/textscene-core/src/r3f/controls/native/text/textJustify.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_shaped_text_fit_to_width`), `scene/gui/label.cpp` (`Label::_shape`'s choice of the lines to justify) and `scene/resources/3d/primitive_meshes.cpp` (`TextMesh`'s same choice) |
| `packages/textscene-core/src/r3f/controls/native/text/textTabStops.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_shaped_text_tab_align`) |
| `packages/textscene-core/src/r3f/controls/native/text/bidi.ts` | `modules/text_server_adv/text_server_adv.cpp` (`TextServerAdvanced::_shape_substr`'s per-line reorder, `_shaped_text_shape`'s paragraph direction and override ranges, `_is_locale_right_to_left`) |
| `packages/textscene-core/src/r3f/controls/native/text/scriptRuns.ts` | `modules/text_server_adv/script_iterator.cpp` (`ScriptIterator`: the script ranges, the paired-bracket stack and the emoji stretches) |
| `packages/textscene-core/src/godot/text/structuredText.ts` | `servers/text/text_server.cpp` (`TextServer::parse_structured_text`) and `scene/gui/control.cpp` (`Control::structured_text_parser`) |
| `packages/textscene-core/src/nodes/3d/label3d/glyphLayout.ts` | `scene/3d/label_3d.cpp` (`Label3D::_shape`'s per-line vertical origin for `VERTICAL_ALIGNMENT_*`) |
| `packages/textscene-core/src/godot/math/alignment.ts` | `scene/3d/label_3d.cpp` (`Label3D::_shape`'s horizontal line offset) and `scene/resources/3d/primitive_meshes.cpp` (`TextMesh::_generate_glyph_mesh_data`'s), with `FILL` falling through to `CENTER` |
| `packages/textscene-core/src/nodes/2d/ui/aspectratiocontainer/nativeSolver.ts` | `scene/gui/aspect_ratio_container.cpp` (`AspectRatioContainer::get_minimum_size` and `_notification`'s `NOTIFICATION_SORT_CHILDREN` ratio/stretch-mode/alignment math, including its proportional-TextureRect skip) and `scene/gui/container.cpp` (`Container::fit_child_in_rect`) |
| `packages/textscene-core/src/nodes/2d/ui/checkbutton/nativeSolver.ts` | `scene/gui/check_button.cpp` (`CheckButton::get_minimum_size`, `get_icon_size`, `_notification`'s `NOTIFICATION_DRAW` toggle placement and layout-direction icon/side selection) and `scene/theme/default_theme.cpp` (CheckButton's `checked`/`unchecked` icons, `h_separation`, `check_v_offset` and `cb_empty` margins) |
| `packages/textscene-core/src/nodes/2d/ui/flowcontainer/nativeSolver.ts` | `scene/gui/flow_container.cpp` (`FlowContainer::_resort`'s line-wrapping pass, per-line cross-axis fill, EXPAND stretch, `alignment`/`last_wrap_alignment`/`reverse_fill`, and `get_minimum_size`) and `scene/gui/container.cpp` (`Container::fit_child_in_rect`) |
| `packages/textscene-core/src/nodes/2d/ui/linkbutton/nativeSolver.ts` | `scene/gui/link_button.cpp` (`LinkButton::get_minimum_size` and `_notification`'s `NOTIFICATION_DRAW` underline position/thickness and per-state font colour), `scene/theme/default_theme.cpp` (LinkButton's `font_color`/`underline_spacing`) and `scene/theme/theme_db.cpp` (the fallback chain that leaves `font_disabled_color` unregistered) |
| `packages/textscene-core/src/nodes/2d/ui/ninepatchrect/nativeSolver.ts` | `scene/gui/nine_patch_rect.cpp` (`NinePatchRect::get_minimum_size`), `scene/main/canvas_item.h` and `scene/main/viewport.h` (the texture filter/repeat defaults a nine-patch samples under) |
| `packages/textscene-core/src/nodes/2d/ui/progressbar/nativeSolver.ts` | `scene/gui/progress_bar.cpp` (`ProgressBar::get_minimum_size`, `_notification`'s `NOTIFICATION_DRAW` background/fill windowing per `fill_mode` and the centred percentage label) and `scene/theme/default_theme.cpp` (ProgressBar's `background`/`fill` styleboxes and `font_color`/`font_outline_color`) |
| `packages/textscene-core/src/nodes/2d/ui/separator/separatorPlacement.ts` | `scene/gui/separator.cpp` (`Separator::_notification`'s `NOTIFICATION_DRAW` placement rect) and `scene/resources/style_box.cpp` (`StyleBox::get_minimum_size`) |
| `packages/textscene-core/src/resources/styles/stylebox/line.ts` | `scene/resources/style_box_line.h`/`.cpp` (`StyleBoxLine`'s fields and `get_style_margin`) and `scene/resources/style_box.cpp` (`StyleBox::get_margin`) |
| `packages/textscene-core/src/r3f/controls/native/styleBoxLineGeometry.ts` | `scene/resources/style_box_line.cpp` (`StyleBoxLine::draw`) |
| `packages/textscene-core/src/resources/styles/stylebox/texture.ts` | `scene/resources/style_box_texture.h`/`.cpp` (`StyleBoxTexture`'s fields, `get_style_margin`, and the rect/region/margin computation in `draw`) and `scene/resources/style_box.cpp` (`StyleBox::get_margin`) |
| `packages/textscene-core/src/r3f/controls/native/StyleBoxQuad.tsx` | `scene/resources/style_box_line.cpp` (`StyleBoxLine::draw`) and `scene/resources/style_box_texture.cpp` (`StyleBoxTexture::draw`'s `expand_margin` grow and `modulate_color` composition) |
| `packages/textscene-core/src/nodes/2d/ui/shared/scrollBarSolver.ts` | `scene/gui/scroll_bar.cpp` (`ScrollBar::get_minimum_size`, `get_area_size`, `get_grabber_size`, `get_grabber_offset` and `_notification`'s `NOTIFICATION_DRAW` track/grabber rects) |
| `packages/textscene-core/src/nodes/2d/ui/texturebutton/nativeSolver.ts` | `scene/gui/texture_button.cpp` (`TextureButton::get_minimum_size` and `_notification`'s `NOTIFICATION_DRAW` per-state texture selection and `stretch_mode` rect math, including its float arithmetic where TextureRect truncates) |
| `packages/textscene-core/src/nodes/2d/ui/textureprogressbar/nativeSolver.ts` | `scene/gui/texture_progress_bar.cpp` (`TextureProgressBar::get_minimum_size` and the `fill_mode`/`radial_*` setters' clamping) |
| `packages/textscene-core/src/nodes/2d/ui/textureprogressbar/linearFill.ts` | `scene/gui/texture_progress_bar.cpp` (`_notification`'s `NOTIFICATION_DRAW` linear `FILL_*` crop rects) |
| `packages/textscene-core/src/nodes/2d/ui/textureprogressbar/ninePatchProgress.ts` | `scene/gui/texture_progress_bar.cpp` (`draw_nine_patch_stretched`) and `scene/resources/texture.cpp` (the region a stretched progress patch samples) |
| `packages/textscene-core/src/nodes/2d/ui/textureprogressbar/radialFill.ts` | `scene/gui/texture_progress_bar.cpp` (`get_relative_center`, `draw_circular_progress` and its `radial_initial_angle`/`radial_fill_degrees` fan) and `core/math/math_funcs.h` (`Math::fposmod`) |
| `packages/textscene-core/src/resources/curves/curve/sample.ts` | `scene/resources/curve.cpp` (`Curve::sample`, `Curve::sample_local_nocheck`, `Curve::get_index`) and `core/math/math_funcs.h` (`Math::bezier_interpolate`) |
| `packages/textscene-core/src/resources/curves/curve/bakedSample.ts` | `scene/resources/curve.cpp` (`Curve::_bake`, `Curve::sample_baked`) |
| `packages/textscene-core/src/godot/math/dynamicBvh.ts` | `core/math/dynamic_bvh.cpp` and `dynamic_bvh.h` (the insertion of a leaf and the order of a full traversal, see the Bullet note below) |
| `packages/textscene-core/src/godot/rendering/lights/objectLights.ts` | `servers/rendering/renderer_scene_cull.cpp` (the score of a light and the 8 lights an object keeps) and `core/math/aabb.h` (`AABB::intersects`) |
| `packages/textscene-core/src/godot/math/randomPcg.ts` | `core/math/random_pcg.h` (`RandomPCG::seed`, `RandomPCG::randf`), `thirdparty/misc/pcg.cpp` (`pcg32_random_r`, `pcg32_srandom_r` — see the PCG note below) |
| `packages/textscene-core/src/nodes/shared/cpuparticles/godotRng.ts` | `scene/2d/cpu_particles_2d.cpp` and `scene/3d/cpu_particles_3d.cpp` (`idhash`, `rand_from_seed`) |
| `packages/textscene-core/src/nodes/2d/cpuparticles2d/simulate.ts` | `scene/2d/cpu_particles_2d.cpp` (`_particles_process`: the cycle bookkeeping, the restart branch and its emission shapes, the alive branch, the appearance pass, `_update_particle_data_buffer` with `SortLifetime`, and the `_update_internal` preprocess loop) and `core/math/color.cpp` (the YIQ-style hue-rotation basis) |
| `packages/textscene-core/src/nodes/3d/particles/cpuparticles3d/simulate.ts` | `scene/3d/cpu_particles_3d.cpp` (`_particles_process`, the emission shapes and `_update_particle_data_buffer`) |
| `packages/textscene-core/src/nodes/shared/cpuparticles/process.ts` | `scene/2d/cpu_particles_2d.cpp` and `scene/3d/cpu_particles_3d.cpp` (the `_update_internal` settle loop, the restart instant and the particle colour) |
| `packages/textscene-core/src/shaders/particles/particleProcessMaterialUniforms.ts` | `scene/resources/particle_process_material.cpp` (the uniforms of the generated shader) |
| `packages/textscene-core/src/shaders/particles/particleProcessMaterialStructs.ts` | `scene/resources/particle_process_material.cpp` (the generated shader's parameter structs, `calculate_initial_*_params` and `process_display_param`) |
| `packages/textscene-core/src/shaders/particles/particleProcessMaterialHelpers.ts` | `scene/resources/particle_process_material.cpp` (the generated shader's noise functions, `rand_from_seed` and `hash`) |
| `packages/textscene-core/src/shaders/particles/particleProcessMaterialPosition.ts` | `scene/resources/particle_process_material.cpp` (the generated shader's `calculate_initial_position`) |
| `packages/textscene-core/src/shaders/particles/particleProcessMaterialDisplacement.ts` | `scene/resources/particle_process_material.cpp` (the generated shader's `get_random_direction_from_spread` and the displacement functions) |
| `packages/textscene-core/src/shaders/particles/particleProcessMaterialStart.ts` | `scene/resources/particle_process_material.cpp` (the generated shader's `start()`) |
| `packages/textscene-core/src/shaders/particles/particleProcessMaterialProcess.ts` | `scene/resources/particle_process_material.cpp` (the generated shader's `process()`) |
| `packages/textscene-core/src/nodes/shared/gpuparticles/frames.ts` | `servers/rendering/renderer_rd/storage_rd/particles_storage.cpp` (`_particles_process` frame parameters) and `servers/rendering/renderer_rd/shaders/particles.glsl` (the restart test) |
| `packages/textscene-core/src/nodes/shared/gpuparticles/settle.ts` | `servers/rendering/renderer_rd/storage_rd/particles_storage.cpp` (`update_particles` settle loop) and `servers/rendering/renderer_rd/shaders/particles_copy.glsl` (the instance buffer rows) |
| `packages/textscene-core/src/nodes/shared/gpuparticles/instanceOrder.ts` | `servers/rendering/renderer_rd/shaders/particles_copy.glsl` (the order of the slots) and `servers/rendering/renderer_rd/storage_rd/particles_storage.cpp` (`particles_set_view_axis` lifetime split) |
| `packages/textscene-core/src/nodes/shared/gpuparticles/instanceAlign.ts` | `servers/rendering/renderer_rd/shaders/particles_copy.glsl` (the `transform_align` cases) |
| `packages/textscene-core/src/nodes/shared/cpuparticles/emissionPoints.ts` | `scene/2d/cpu_particles_2d.cpp` and `scene/3d/cpu_particles_3d.cpp` (the POINTS and DIRECTED_POINTS point pick, the normal turn and the point colour) and `core/math/math_funcs.h` (`Math::randf`) |
| `packages/textscene-core/src/godot/math/transform2d.ts` | `core/math/transform_2d.cpp` (`Transform2D::operator*`, `Transform2D::affine_inverse`, the `Transform2D(rot, scale, skew, pos)` constructor, `get_rotation`, `get_skew`, `get_scale`, `set_rotation`, `set_scale`, `looking_at` and `interpolate_with`) |
| `scripts/godot-ref/run.mjs` | `editor/plugins/node_3d_editor_plugin.cpp` (`Node3DEditor::_node_added` yield rule, `_load_default_preview_settings`, `_preview_settings_changed`, `Node3DEditorViewport::Cursor()`) |
| `packages/textscene-core/src/nodes/2d/ui/videostreamplayer/nativeSolver.ts` | `scene/gui/video_stream_player.cpp` (`VideoStreamPlayer::get_minimum_size`) |
| `packages/textscene-core/src/nodes/2d/ui/colorpickerbutton/Component.tsx` | `scene/gui/color_picker.cpp` (`ColorPickerButton::_notification`'s `NOTIFICATION_DRAW`: the swatch rect from the "normal" StyleBox's offset/minimum size, the unconditional checkerboard, and the overbright check) |
| `packages/textscene-core/src/nodes/2d/ui/shared/AlphaCheckerboardQuad.tsx` | `scene/gui/color_picker.cpp` (`draw_texture_rect(theme_cache.background_icon, r, true)`'s tile semantics, ported the same way `nodes/2d/ui/texturerect/Component.tsx`'s `STRETCH_TILE` branch already does) |
| `packages/textscene-core/src/nodes/2d/ui/shared/colorOverbright.ts` | `scene/gui/color_picker.cpp` (`is_color_overbright`) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/svGradient.ts` | `scene/gui/color_picker_shape.cpp` (`ColorPickerShape::draw_sv_square`'s two `draw_polygon` layers and the polygon of each `_value_slider_draw`), `scene/gui/color_mode.cpp` (the 2/3-stop polygons of `ColorModeHSV::slider_draw` and `ColorModeOKHSL::slider_draw`) and `scene/gui/color_picker.cpp` (the polygon of `_alpha_slider_draw`) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/gradientRaster.ts` | `scene/theme/default_theme.cpp` (the `color_hue` `GradientTexture2D`) and `scene/gui/color_mode.cpp` (the `GradientTexture2D` of an RGB, a Linear and the OKHSL H row) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/colorModes.ts` | `scene/gui/color_mode.cpp`/`.h` (every `ColorMode` subclass: `get_slider_value`/`get_slider_max`/`get_alpha_slider_max`/`get_alpha_slider_value`/`slider_draw`), `scene/gui/color_picker.cpp` (`_copy_color_to_normalized_and_intensity`, `_update_text_value`, `_alpha_slider_draw`, `is_color_valid_hex`/`_append_hex`) and `core/math/color.cpp`/`.h` (`Color::to_html`, `Color::srgb_to_linear`/`linear_to_srgb` in float) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/internalControls.ts` | `scene/gui/color_picker.cpp` (the constructor's Control tree, `internal_margin` to `perm_hb`, each node's properties, theme overrides and `draw` callbacks; `create_slider`, `_update_controls`, `_update_presets`, `_set_mode_popup_value`) and `scene/gui/color_picker_shape.cpp` (each shape's `_initialize_controls` and `update_theme`) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/draws/SampleDraw.tsx` | `scene/gui/color_picker.cpp` (`ColorPicker::_sample_draw`) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/draws/ChannelGradientDraw.tsx` | `scene/gui/color_mode.cpp` (every `ColorMode::slider_draw`) and `scene/gui/color_picker.cpp` (`_alpha_slider_draw`) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/GradientMesh.tsx` | `scene/gui/color_picker_shape.cpp`, `scene/gui/color_mode.cpp` and `scene/gui/color_picker.cpp` (the polygons the SV square and the sliders draw) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/shapeDrawing.ts` | `scene/gui/color_picker.cpp` (`_copy_normalized_to_hsv_okhsl`) and `scene/gui/color_picker_shape.cpp` (`draw_cursor`, `draw_circle_cursor`, the cursor clamp of the rectangles, the value sliders' line) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/shapeFragment.ts` | `scene/gui/color_picker_shape.cpp` (the `canvas_item` shader frame each shape's fill runs in) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/shapeFillProgram.ts` | `drivers/gles3/shaders/canvas.glsl` (how `COLOR` replaces the vertex colour and the canvas modulation follows) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/hsvRectangle.ts` | `scene/gui/color_picker_shape.cpp` (`ColorPickerShapeRectangle`: its draw functions, which use no shader) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/hsvWheel.ts` | `scene/gui/color_picker_shape.cpp` (`ColorPickerShapeWheel`: its shader's fragment body, copied verbatim, and its draw functions) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/vhsCircle.ts` | `scene/gui/color_picker_shape.cpp` (`ColorPickerShapeVHSCircle`: its shader's fragment body, copied verbatim, and its draw functions) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/okhslCircle.ts` | `scene/gui/color_picker_shape.cpp` (`ColorPickerShapeOKHSLCircle`: its shader's fragment body, copied verbatim, and its draw functions) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/okHsRectangle.ts` | `scene/gui/color_picker_shape.cpp` (`ColorPickerShapeOKHSRectangle`: its shader's fragment body, copied verbatim, and its draw functions) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/okHlRectangle.ts` | `scene/gui/color_picker_shape.cpp` (`ColorPickerShapeOKHLRectangle`: its shader's fragment body, copied verbatim, and its draw functions) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/pickerShapes.ts` | `scene/gui/color_picker.cpp` (the `add_shape` order of the constructor, `set_picker_shape`'s range check) |
| `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/ShapeControlDraw.tsx` | `scene/gui/color_picker_shape.cpp` (the draw order of the fill, the SV square, the cursors and the slider) |

### Reproduced values

Beyond the transcriptions above, property defaults, enum values, default colours and
editor constants are read from Godot source throughout the codebase and cited per file at
the point of use, for example `nodes/physics/shared/debugColor.ts`,
`resources/sky/decode.ts`, `resources/textures/gradienttexture2d/decode.ts`,
`resources/tileset/tilePlacement.ts` and `r3f/editorView/godotEditorCamera.ts`.

### Vendored theme icons

The native (WebGL) Control renderer's CheckBox, OptionButton, SplitContainer-family,
CheckButton, FoldableContainer, TextEdit/CodeEdit, TabBar and ColorPicker/
ColorPickerButton painters need the same indicator glyphs Godot's editor bakes into its
built-in dark theme. Rather than redraw approximations, `packages/textscene-core/src/godot/scene/defaultTheme/icons.ts`
embeds unmodified copies of the actual SVG files, base64-encoded as `data:` URLs, from
Godot 4.6.3's `scene/theme/icons/`. At theme scale 1 the previewer draws Godot's own ThorVG
raster of each icon instead: `packages/textscene-core/src/r3f/controls/native/themeIconRasters.generated.ts`
holds those rasters as PNG `data:` URLs, baked by `scripts/godot-theme-icons/bake-theme-icons.mjs`.

| File | Godot theme key (`scene/theme/default_theme.cpp`) |
|---|---|
| `scene/theme/icons/checked.svg` | `CheckBox` / `"checked"` |
| `scene/theme/icons/checked_disabled.svg` | `CheckBox` / `"checked_disabled"` |
| `scene/theme/icons/unchecked.svg` | `CheckBox` / `"unchecked"` |
| `scene/theme/icons/unchecked_disabled.svg` | `CheckBox` / `"unchecked_disabled"` |
| `scene/theme/icons/radio_checked.svg` | `CheckBox` / `"radio_checked"` |
| `scene/theme/icons/radio_checked_disabled.svg` | `CheckBox` / `"radio_checked_disabled"` |
| `scene/theme/icons/radio_unchecked.svg` | `CheckBox` / `"radio_unchecked"` |
| `scene/theme/icons/radio_unchecked_disabled.svg` | `CheckBox` / `"radio_unchecked_disabled"` |
| `scene/theme/icons/option_button_arrow.svg` | `OptionButton` / `"arrow"` |
| `scene/theme/icons/hsplitter.svg` | `HSplitContainer` / `"grabber"`, `SplitContainer` / `"h_grabber"` |
| `scene/theme/icons/vsplitter.svg` | `VSplitContainer` / `"grabber"`, `SplitContainer` / `"v_grabber"` |
| `scene/theme/icons/toggle_on.svg` | `CheckButton` / `"checked"` |
| `scene/theme/icons/toggle_on_disabled.svg` | `CheckButton` / `"checked_disabled"` |
| `scene/theme/icons/toggle_off.svg` | `CheckButton` / `"unchecked"` |
| `scene/theme/icons/toggle_off_disabled.svg` | `CheckButton` / `"unchecked_disabled"` |
| `scene/theme/icons/toggle_on_mirrored.svg` | `CheckButton` / `"checked_mirrored"` |
| `scene/theme/icons/toggle_on_disabled_mirrored.svg` | `CheckButton` / `"checked_disabled_mirrored"` |
| `scene/theme/icons/toggle_off_mirrored.svg` | `CheckButton` / `"unchecked_mirrored"` |
| `scene/theme/icons/toggle_off_disabled_mirrored.svg` | `CheckButton` / `"unchecked_disabled_mirrored"` |
| `scene/theme/icons/arrow_down.svg` | `FoldableContainer` / `"expanded_arrow"`, `CodeEdit` / `"can_fold"` |
| `scene/theme/icons/arrow_up.svg` | `FoldableContainer` / `"expanded_arrow_mirrored"` |
| `scene/theme/icons/arrow_right.svg` | `FoldableContainer` / `"folded_arrow"` |
| `scene/theme/icons/arrow_left.svg` | `FoldableContainer` / `"folded_arrow_mirrored"` |
| `scene/theme/icons/region_unfolded.svg` | `CodeEdit` / `"can_fold_code_region"` |
| `scene/theme/icons/text_edit_tab.svg` | `TextEdit` / `"tab"`, `CodeEdit` / `"tab"` |
| `scene/theme/icons/text_edit_space.svg` | `TextEdit` / `"space"`, `CodeEdit` / `"space"` |
| `scene/theme/icons/scroll_hint_vertical.svg` | `ScrollContainer` / `"scroll_hint_vertical"` |
| `scene/theme/icons/scroll_hint_horizontal.svg` | `ScrollContainer` / `"scroll_hint_horizontal"` |
| `scene/theme/icons/close.svg` | `TabBar` / `"close"` |
| `scene/theme/icons/scroll_button_right.svg` | `TabBar` / `"increment"` |
| `scene/theme/icons/scroll_button_left.svg` | `TabBar` / `"decrement"` |
| `scene/theme/icons/mini_checkerboard.svg` | `ColorPickerButton` / `"bg"`, `ColorPicker` / `"sample_bg"` |
| `scene/theme/icons/color_picker_overbright.svg` | `ColorPickerButton`/`ColorPicker` / `"overbright_indicator"` |
| `scene/theme/icons/color_picker_cursor.svg` | `ColorPicker` / `"picker_cursor"` |
| `scene/theme/icons/color_picker_cursor_bg.svg` | `ColorPicker` / `"picker_cursor_bg"` |
| `scene/theme/icons/picker_shape_rectangle.svg` | `ColorPicker` / `"shape_rect"` |
| `scene/theme/icons/picker_shape_rectangle_wheel.svg` | `ColorPicker` / `"shape_rect_wheel"` |
| `scene/theme/icons/picker_shape_circle.svg` | `ColorPicker` / `"shape_circle"` |

`packages/textscene-core/src/nodes/2d/ui/spinbox/icons.ts` embeds SpinBox's own pair the
same way, kept in its own slice rather than `themeIcons.ts` since that module is
orchestrator-owned:

| File | Godot theme key (`scene/theme/default_theme.cpp`) |
|---|---|
| `scene/theme/icons/value_up.svg` | `SpinBox` / `"up"` (also `"up_disabled"` — the same asset) |
| `scene/theme/icons/value_down.svg` | `SpinBox` / `"down"` (also `"down_disabled"` — the same asset) |

`packages/textscene-core/src/nodes/2d/ui/graphelement/graphIcons.ts` embeds GraphNode's/GraphFrame's `resizer`/`port` icon pair the same way, kept in its own slice for the same reason:

| File | Godot theme key (`scene/theme/default_theme.cpp`) |
|---|---|
| `scene/theme/icons/resizer_se.svg` | `GraphElement`/`GraphNode`/`GraphFrame` / `"resizer"` |
| `scene/theme/icons/graph_port.svg` | `GraphNode` / `"port"` |

`packages/textscene-core/src/nodes/2d/ui/lineedit/icons.ts` embeds LineEdit's own clear-button icon the same way, kept in its own slice for the same reason:

| File | Godot theme key (`scene/theme/default_theme.cpp`) |
|---|---|
| `scene/theme/icons/line_edit_clear.svg` | `LineEdit` / `"clear"` |

Each theme key is simply its SVG filename without extension (`default_theme_icons_builders.py`).
Licensed under the same Godot Engine MIT licence below.

### Bundled renderer templates

`packages/textscene-core/src/shaders/template/templateFiles.generated.ts` holds Godot 4.6.3's renderer
templates from `servers/rendering/renderer_rd/shaders/` and `drivers/gles3/shaders/`. The generator
removes comments and keeps Godot's line numbers. The notices from those comments appear below under
“Activision fast filter coefficients” and “Godot shader templates”. The repository holds no
copy: `scripts/godot-templates/templateFiles.mjs` renders the file, `scripts/godot-templates/install.mjs`
writes it at install from Godot's source, or on Cloudflare Pages from Godot's GitHub tree at the
release tag, and the shader package's bundle carries it.
`packages/textscene-core/src/shaders/template/modeTables.generated.ts` holds the mode tables those
templates read, generated from the renderer's C++ (`environment/sky.cpp` and the other shader
types). `scripts/godot-templates/run.mjs` writes it. Both files carry the Godot notice, and they are
Godot Engine files under the same MIT licence below.
`apps/textscene-three-godot-shaders/tests/compute/templates/fsrTemplateFiles.generated.mjs` holds the
FSR templates that the bundled file leaves out and the `thirdparty/amd-fsr/` and `thirdparty/amd-fsr2/`
files they include, without comments. Only the compute inventory's tests read it, and no package
carries it. `scripts/godot-templates/install.mjs` writes it beside the bundled file. The templates are
Godot Engine files under the MIT licence below. The AMD files are AMD FidelityFX Super Resolution 1 and 2:
Copyright (c) 2021-2023 Advanced Micro Devices, Inc., and Copyright (c) 2014 Michal Drobot for the float
approximations in `ffx_a.h`, each under the MIT licence.
`packages/textscene-core/src/shaders/template/areaLightTemplate.ts` holds Godot 4.7.2's area light
shader code (`area_lights_inc.glsl`, the area light parts of `scene_forward_lights_inc.glsl` and the
area loop of `forward_clustered/scene_forward_clustered.glsl`), which the 4.6.3 templates do not have.
It carries the Godot notice and is under the same MIT licence below.

### Vendored viewport icon

`packages/textscene-core/src/r3f/editorView/FreelookSpeedReadout/viewportSpeedIcon.ts` embeds an unmodified copy of `editor/icons/ViewportSpeed.svg`, the icon Godot 4.6.3's 3D editor draws under its freelook speed bar, base64-encoded the same way. It is a Godot Engine file under the same MIT licence below.

### Vendored node icons

`packages/textscene-core/src/r3f/nodeIcon/editorIcons.ts` embeds unmodified copies of the node icons Godot 4.6.3's 3D editor draws at the origin of a node, base64-encoded the same way. They are Godot Engine files under the same MIT licence below:

| File |
|---|
| `editor/icons/Gizmo3DSamplePlayer.svg` |
| `editor/icons/GizmoAudioListener3D.svg` |
| `editor/icons/GizmoCPUParticles3D.svg` |
| `editor/icons/GizmoCamera3D.svg` |
| `editor/icons/GizmoDecal.svg` |
| `editor/icons/GizmoDirectionalLight.svg` |
| `editor/icons/GizmoFogVolume.svg` |
| `editor/icons/GizmoGPUParticles3D.svg` |
| `editor/icons/GizmoLight.svg` |
| `editor/icons/GizmoLightmapGI.svg` |
| `editor/icons/GizmoLightmapProbe.svg` |
| `editor/icons/GizmoReflectionProbe.svg` |
| `editor/icons/GizmoSpotLight.svg` |
| `editor/icons/GizmoVoxelGI.svg` |

### Licence

```
Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
Copyright (c) 2001 Robert Penner (easing equations).

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## Open Sans font

<https://github.com/googlefonts/opensans>

Godot's default theme renders UI text with `OpenSans_SemiBold.woff2`
(`thirdparty/fonts/`). The native (WebGL) Control text painter needs a real font to
match Godot's line-breaking and line-pitch pixel-for-pixel (see
`packages/textscene-core/src/r3f/controls/native/text/openSansMetrics.ts`'s citations of
`modules/text_server_adv/text_server_adv.cpp` and `scene/theme/default_theme.cpp`), so it
vendors the identical font Godot ships rather than substituting a system or web font.

`packages/textscene-core/assets/fonts/OpenSans_SemiBold.woff2` is an unmodified copy of
Godot 4.6.3's vendored file. `scripts/fonts/bake-metrics.mjs` reads it at build time
(decompressing to a TTF in memory, since the metrics tool does not decompress real Brotli woff2
itself) and bakes the three committed artifacts
`openSansMetrics.ts` (font-wide scalar metrics and the kerning table),
`packages/textscene-core/src/r3f/controls/native/text/openSansFontBytes.ts` (the font's bytes as base64, whose outlines the canvas text painter draws) and
`packages/textscene-core/src/r3f/controls/native/text/openSansShaping.ts` (the font's shaping tables as base64url, which the layout shapes each run with).

`scenes/fixtures/fonts/open-sans-semibold-subset.ttf` is a TrueType subset of the same font: the space, `!`, the digits, the Latin letters and `é`. The TextMesh goldens and the tests that read glyph outlines use it.

`scenes/fixtures/fonts/open-sans-semibold-subset-hmtx.woff2` and `open-sans-semibold-subset-hmtx-plain-glyf.woff2` are that subset in WOFF2 with a transformed `hmtx`, the first with a transformed `glyf` and the second with a plain one. The tests of the WOFF2 `hmtx` rebuild use them.

`scenes/fixtures/fonts/open-sans-typo-metrics-subset.ttf` is that subset with the `OS/2` typographic ascender and descender changed to 1700 and -450, so they differ from `hhea`. The typo-metrics golden uses it.

`scenes/fixtures/fonts/open-sans-variable-subset.ttf` is a subset of the Open Sans variable font, with its `wght` and `wdth` axes and its `HVAR` table: the space, the printable ASCII characters and `é`. `open-sans-variable-subset-no-hvar.ttf` is the same subset with the `HVAR` table removed. The tests of variable-font advances and the `text-mesh-variable-advance` golden use them.

Per Godot's own `COPYRIGHT.txt` (`Files: thirdparty/fonts/OpenSans*.woff2`) and
`thirdparty/README.md`:

- Upstream: <https://github.com/googlefonts/opensans>
- Version: git `bd7e37632246368c60fdcbd374dbf9bad11969b6` (2023)
- Copyright: 2020, The Open Sans Project Authors
- Licence: SIL Open Font License, Version 1.1 (OFL-1.1)

```
Copyright 2020 The Open Sans Project Authors (https://github.com/googlefonts/opensans)

-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font
creation efforts of academic and linguistic communities, and to
provide a free and open framework in which fonts may be shared and
improved in partnership with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply to
any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software
components as distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to,
deleting, or substituting -- in part or in whole -- any of the
components of the Original Version, by changing formats or by porting
the Font Software to a new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed,
modify, redistribute, and sell modified and unmodified copies of the
Font Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components, in
Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the
corresponding Copyright Holder. This restriction only applies to the
primary font name as presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created using
the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

---

## Montserrat, Recursive, Cascadia Code and Carlito fonts

<https://github.com/JulietaUla/Montserrat>, <https://github.com/arrowtype/recursive> and <https://github.com/microsoft/cascadia-code>

The tests and goldens that read a font file's outlines use these fixture fonts:

- `scenes/fixtures/fonts/montserrat-extra-bold.otf`: Montserrat Extra Bold, an OpenType-CFF font. Copyright (c) 2011-2015, Julieta Ulanovsky.
- `scenes/fixtures/fonts/montserrat-semibold-subset.ttf`: a TrueType subset of Montserrat SemiBold. Copyright 2011 The Montserrat Project Authors (https://github.com/JulietaUla/Montserrat).
- `scenes/fixtures/fonts/recursive-vf-subset.woff2`: a subset of the Recursive variable font, as the Godot demo `gui/bidi_and_font_features` ships it. Copyright 2019 The Recursive Project Authors (github.com/arrowtype/recursive).
- `scenes/fixtures/fonts/cascadia-code-subset.ttf`: a subset of the Cascadia Code variable font, with its `wght` axis, its `gvar`, `cvar`, `avar` and `HVAR` tables and its hinting programs, and with a `post` table so that Chromium accepts it. Copyright (c) 2019 - Present, Microsoft Corporation, with Reserved Font Name 'Cascadia Code'.
- `scenes/fixtures/fonts/carlito-bold-arrows-subset.ttf`: a TrueType subset of Carlito Bold: the space, the letters of `go up down back` and the arrows `U+2190` to `U+2193`. The `control-font-arrows` golden uses it. Copyright 2013 The Carlito Project Authors (https://github.com/googlefonts/carlito).

Each is licensed under the SIL Open Font License, Version 1.1 (OFL-1.1), whose full text the Open Sans section above holds.

---

## Noto Sans font

<https://notofonts.github.io>

The tests and goldens of the auto-hinter read these fixture fonts:

- `scenes/fixtures/fonts/noto-sans-regular-subset.ttf`: a TrueType subset of Noto Sans Regular, which has no
  `fpgm` or `prep` table. Copyright 2015 Google Inc. All Rights Reserved.
- `scenes/fixtures/fonts/autofit-scripts-test.ttf`: the same subset with copies of its glyphs mapped to han,
  Oriya, Armenian and Arabic characters, renamed to the family "Autofit Scripts Test".

The bidi goldens read this fixture font:

- `scenes/fixtures/fonts/noto-sans-adlam-unjoined-subset.ttf`: the Adlam subset of Noto Sans Adlam Unjoined
  Regular, as the `@fontsource/noto-sans-adlam-unjoined` package ships it. Copyright 2022 The Noto Project
  Authors (github.com/notofonts/adlam).

Each is licensed under the SIL Open Font License, Version 1.1 (OFL-1.1), whose full text the Open Sans section
above holds.

---

## DejaVu Sans font

<https://dejavu-fonts.github.io>

`scenes/fixtures/fonts/dejavu-sans-subset-tricky.ttf` is a subset of DejaVu Sans with no `fpgm` or `prep` table,
renamed to the family "MingLiU Test" so that FreeType flags it as a tricky font. The tests of the tricky-font
check read it. Its `name` table holds the full licence.

`scenes/fixtures/fonts/dejavu-sans-bidi-subset.ttf` is a subset of DejaVu Sans with its Latin, digits,
punctuation, U+0130, U+2026, Hebrew and Arabic letters, and its `GSUB`, `GPOS` and hinting tables. The
bidirectional Label fixtures draw with it. Its `name` table holds the full licence.

`scenes/fixtures/fonts/dejavu-sans-numerals-subset.ttf` is a subset of DejaVu Sans with its Basic Latin, the
Arabic-Indic and Extended Arabic-Indic digits, their separators and U+200B. The numeral-system fixtures draw with
it. Its `name` table holds the full licence.

DejaVu Sans is Copyright (c) 2003 by Bitstream, Inc. All Rights Reserved. Bitstream Vera is a trademark of
Bitstream, Inc. Glyphs imported from Arev fonts are Copyright (c) 2006 by Tavmjong Bah. All Rights Reserved.
DejaVu changes are in the public domain. It is licensed under the Bitstream Vera Fonts licence and the Arev
Fonts licence, which allow a modified copy whose name contains neither "Bitstream", "Vera", "Tavmjong Bah" nor
"Arev":

> Permission is hereby granted, free of charge, to any person obtaining a copy of the fonts accompanying this
> license ("Fonts") and associated documentation files (the "Font Software"), to reproduce and distribute the
> Font Software, including without limitation the rights to use, copy, merge, publish, distribute, and/or sell
> copies of the Font Software, and to permit persons to whom the Font Software is furnished to do so, subject
> to the following conditions:
>
> The above copyright and trademark notices and this permission notice shall be included in all copies of one
> or more of the Font Software typefaces.
>
> The Font Software may be modified, altered, or added to, and in particular the designs of glyphs or
> characters in the Fonts may be modified and additional glyphs or characters may be added to the Fonts, only
> if the fonts are renamed to names not containing either the words "Bitstream" or the word "Vera".
>
> This License becomes null and void to the extent applicable to Fonts or Font Software that has been modified
> and is distributed under the "Bitstream Vera" names.
>
> The Font Software may be sold as part of a larger software package but no copy of one or more of the Font
> Software typefaces may be sold by itself.
>
> THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
> LIMITED TO ANY WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF
> COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL BITSTREAM OR THE GNOME FOUNDATION BE LIABLE
> FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR
> CONSEQUENTIAL DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF THE USE OR
> INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER DEALINGS IN THE FONT SOFTWARE.
>
> Except as contained in this notice, the names of Gnome, the Gnome Foundation, and Bitstream Inc., shall not
> be used in advertising or otherwise to promote the sale, use or other dealings in this Font Software without
> prior written authorization from the Gnome Foundation or Bitstream Inc., respectively.

The Arev Fonts licence has the same terms, with "Tavmjong Bah" and "Arev" in place of "Bitstream" and "Vera".

---

## Activision fast filter coefficients

`packages/textscene-core/src/godot/rendering/environment/skyFastFilterCoefficients.ts` reproduces levels 0 to 5 of
`low_quality_coeffs`, the tap table of the fast sky filter, because a Real-Time sky's reflections
and ambient light ARE that table's output.
`packages/textscene-core/src/godot/rendering/environment/skyFastFilterHighQualityCoefficients.ts` reproduces
levels 0 to 5 of `high_quality_coeffs`, the table that `fast_filter_high_quality` selects.
Godot vendors both tables as `thirdparty/misc/cubemap_coeffs.h`.
It is by Activision Publishing and is licensed MIT, separately from Godot's own MIT licence above.
The same notice applies to Godot's `effects/octmap_downsampler.glsl`, `effects/octmap_downsampler_raster.glsl`,
`effects/octmap_filter.glsl` and `effects/octmap_filter_raster.glsl` in
`packages/textscene-core/src/shaders/template/templateFiles.generated.ts`.

```
Copyright 2016 Activision Publishing, Inc.

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the "Software"),
to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the Software
is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## Godot shader templates

`packages/textscene-core/src/shaders/template/templateFiles.generated.ts` bundles the following
third-party code in Godot 4.6.3's shaders. Paths starting with `gles3/` refer to
`drivers/gles3/shaders/`. The other paths refer to `servers/rendering/renderer_rd/shaders/`.
The Activision notice above also applies to the octahedral map filters.

### Subpixel Morphological Antialiasing (SMAA)

`effects/smaa_blending.glsl`, `effects/smaa_edge_detection.glsl` and `effects/smaa_weight_calculation.glsl`
share this notice.

```
Copyright (C) 2013 Jorge Jimenez (jorge@iryoku.com)
Copyright (C) 2013 Jose I. Echevarria (joseignacioechevarria@gmail.com)
Copyright (C) 2013 Belen Masia (bmasia@unizar.es)
Copyright (C) 2013 Fernando Navarro (fernandn@microsoft.com)
Copyright (C) 2013 Diego Gutierrez (diegog@unizar.es)

Permission is hereby granted, free of charge, to any person obtaining a copy
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to
do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software. As clarification, there
is no requirement that the copyright notice and permission be included in
binary distributions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### AMD particle sorting

`effects/sort.glsl` credits the [GPUParticles11 shaders](https://github.com/GPUOpen-LibrariesAndSDKs/GPUParticles11/blob/master/gpuparticles11/src/Shaders).

```
Copyright (c) 2016 Advanced Micro Devices, Inc. All rights reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.  IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### Intel ASSAO and related screen-space effects

`effects/ss_effects_downsample.glsl`, `effects/ssao.glsl`, `effects/ssao_blur.glsl`,
`effects/ssao_importance_map.glsl`, `effects/ssao_interleave.glsl`, `effects/ssil.glsl`,
`effects/ssil_blur.glsl`, `effects/ssil_importance_map.glsl` and `effects/ssil_interleave.glsl`
credit filip.strugar@intel.com for the original and clayjohn for the conversion to Vulkan, Godot and SSIL.

```
Copyright (c) 2016, Intel Corporation
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to the following conditions:
The above copyright notice and this permission notice shall be included in all copies or substantial portions of
the Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Temporal anti-aliasing

`effects/taa_resolve.glsl` is based on
[Spartan Engine's TAA implementation](https://github.com/PanosK92/SpartanEngine/blob/a8338d0609b85dc32f3732a5c27fb4463816a3b9/Data/shaders/temporal_antialiasing.hlsl).
The shader credits Panos Karabelas, Joan Fons for the Vulkan and Godot port and Jakub Brzyski for dynamic variance.
Its history sampling uses TheRealMJP's
[Catmull-Rom filter](https://gist.github.com/TheRealMJP/c83b8c0f46b63f3a88a5986f4fa982b1)
under [this licence](https://gist.github.com/TheRealMJP/bc503b0b87b643d3505d41eab8b332ae).
Its history clipping is based on [Temporal Reprojection Anti-Aliasing](https://github.com/playdeadgames/temporal).

```
Copyright(c) 2016-2022 Panos Karabelas

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and / or sell
copies of the Software, and to permit persons to whom the Software is furnished
to do so, subject to the following conditions :

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### Tone mapping and FXAA 3.11

`effects/tonemap.glsl`, `effects/tonemap_mobile.glsl` and `gles3/tonemap_inc.glsl` adapt
[TheRealMJP's BakingLab ACES shader](https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl)
under the MIT licence. Godot also credits the
[allenwp tone mapping curve](https://allenwp.com/blog/2025/05/29/allenwp-tonemapping-curve/) and
[EaryChow's AgX implementation](https://github.com/EaryChow/AgX_LUT_Gen/blob/main/AgXBasesRGB.py).

`effects/tonemap.glsl` and `effects/tonemap_mobile.glsl` include Timothy Lottes' NVIDIA FXAA 3.11
as ported from [Simon Rodriguez's Rendu shader](https://github.com/kosua20/Rendu/blob/master/resources/common/shaders/screens/fxaa.frag).

```
MIT License

Copyright (c) 2017 Simon Rodriguez

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

```
Nvidia Original FXAA 3.11 License
----------------------------------------------------------------------------------
File:        es3-kepler\FXAA/FXAA3_11.h
SDK Version: v3.00
Email:       gameworks@nvidia.com
Site:        http://developer.nvidia.com/

Copyright (c) 2014-2015, NVIDIA CORPORATION. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:
 * Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
 * Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.
 * Neither the name of NVIDIA CORPORATION nor the names of its
   contributors may be used to endorse or promote products derived
   from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS ``AS IS'' AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL THE COPYRIGHT OWNER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY
OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

----------------------------------------------------------------------------------

                   NVIDIA FXAA 3.11 by TIMOTHY LOTTES

----------------------------------------------------------------------------------
```

### Additional shader credits

- `gles3/s4ao_inc.glsl`, `gles3/s4ao_mega_inc.glsl` and `gles3/s4ao_micro_inc.glsl` credit Jonathan Dummer (O1S) for S4AO (Stupid Simple Screen Space Ambient Occlusion).
- `gles3/effects/glow.glsl` credits Marius Bjørge's “Bandwidth-Efficient Rendering” (SIGGRAPH 2015) for dual filtering.
- The RGB dither comes from Iestyn's Portal 2 X360 dither, via [Alex Vlachos' VR presentation](https://alex.vlachos.com/graphics/Alex_Vlachos_Advanced_VR_Rendering_GDC2015.pdf) and [Shadertoy MslGR8](https://www.shadertoy.com/view/MslGR8).
- `effects/blur_raster.glsl` credits [Shadertoy mdsyDf](https://www.shadertoy.com/view/mdsyDf) and [Jorge Jimenez's post-processing presentation](http://www.iryoku.com/next-generation-post-processing-in-call-of-duty-advanced-warfare).
- `effects/bokeh_dof.glsl` and `effects/bokeh_dof_raster.glsl` credit [Shadertoy Xd3GDl](https://www.shadertoy.com/view/Xd3GDl) and [Tuxedo Labs' single-pass bokeh](https://tuxedolabs.blogspot.com/2018/05/bokeh-depth-of-field-in-single-pass.html).
- `effects/motion_vectors.glsl` credits [Shadertoy 3tdSDj](https://www.shadertoy.com/view/3tdSDj) for the distance to a line segment.
- `effects/screen_space_reflection.glsl` cites [FidelityFX SSSR](https://github.com/GPUOpen-Effects/FidelityFX-SSSR/blob/master/ffx-sssr/ffx_sssr.h) for hit validation.
- `oct_inc.glsl` credits [Timothy Lottes' octahedron code](https://gpuopen.com/learn/fetching-from-cubes-and-octahedrons/) and [Stubbesaurus](https://twitter.com/Stubbesaurus/status/937994790553227264).
- `forward_clustered/integrate_dfg.glsl` credits [Filament](https://github.com/google/filament/blob/main/libs/ibl/src/CubemapIBL.cpp#L856-L874) for the cloth BRDF, Estevez and Kulla (2017) and Neubelt and Pettineo (2013).
- `forward_clustered/scene_forward_clustered.glsl` credits Christopher Oat and Pedro V. Sander's [Ambient Aperture Lighting](https://advances.realtimerendering.com/s2006/Chapter8-Ambient_Aperture_Lighting.pdf).
- `scene_forward_lights_inc.glsl` credits [Earl Hammon, Jr.](https://www.gdcvault.com/play/1024478/PBR-Diffuse-Lighting-for-GGX) and [Filament](https://google.github.io/filament/Filament.html#lighting/occlusion/specularocclusion).

---

## Bullet Physics

<https://github.com/bulletphysics/bullet3>

`packages/textscene-core/src/godot/math/dynamicBvh.ts` ports Godot's `DynamicBVH`, which is based on
Bullet's `btDbvt` by Nathanael Presson. It is an altered version: it only inserts leaves and reads
their order.

```
Bullet Continuous Collision Detection and Physics Library
Copyright (c) 2003-2013 Erwin Coumans  http://bulletphysics.org

This software is provided 'as-is', without any express or implied warranty.
In no event will the authors be held liable for any damages arising from the use of this software.
Permission is granted to anyone to use this software for any purpose,
including commercial applications, and to alter it and redistribute it freely,
subject to the following restrictions:

1. The origin of this software must not be misrepresented; you must not claim that you wrote the original software. If you use this software in a product, an acknowledgment in the product documentation would be appreciated but is not required.
2. Altered source versions must be plainly marked as such, and must not be misrepresented as being the original software.
3. This notice may not be removed or altered from any source distribution.
```

---

## PCG random number generator

<https://www.pcg-random.org>

`packages/textscene-core/src/godot/math/randomPcg.ts` reproduces the minimal
PCG32 generator (`pcg32_random_r` / `pcg32_srandom_r`), because CPUParticles2D's particle
layout IS that generator's output and a statistically-equivalent substitute would put
every particle somewhere else. Godot vendors the same implementation under
`thirdparty/misc/pcg.cpp`; it is by Melissa O'Neill and is licensed Apache-2.0, separately
from Godot's own MIT licence above.

```
Copyright 2014 Melissa O'Neill <oneill@pcg-random.org>

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

---

## Grisu2

<https://florian.loitsch.com/publications>

`packages/textscene-core/src/godot/string/grisu2.ts` ports `grisu2::to_chars`, because Godot spells a
float with it in `String::num_scientific` and `var_to_str`, and its digits are not always the shortest.
Godot vendors it as `thirdparty/grisu2/grisu2.h`, adapted from JSON for Modern C++. It is by Florian
Loitsch and is licensed MIT, separately from Godot's own MIT licence above.

```
Copyright (c) 2009 Florian Loitsch

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## GNU C Library atan2f and acosf

<https://sourceware.org/glibc/>

`packages/textscene-core/src/godot/math/realAtan2.ts` ports `__ieee754_atan2f` and `__atanf`
(`sysdeps/ieee754/flt-32/e_atan2f.c` and `s_atanf.c` of glibc 2.39), because Godot hands a
`real_t` `atan2` to the C library, and a chain of bones that folds onto one line bends to the
side the last bit of that angle picks. `packages/textscene-core/src/godot/math/realAcos.ts` ports
`__ieee754_acosf` (`sysdeps/ieee754/flt-32/e_acosf.c` of glibc 2.39) for the same reason: Godot
hands a `real_t` `acos` to the C library. The three files carry the notice below, separately from
Godot's own MIT licence above.

```
Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

Developed at SunPro, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this
software is freely granted, provided that this notice
is preserved.
```

---

## Arm Optimized Routines sinf and cosf

<https://github.com/ARM-software/optimized-routines>

`packages/textscene-core/src/godot/math/realSin.ts` ports `sinf` and `cosf` (`math/sinf.c`,
`math/cosf.c`, `math/sincosf.h` and `math/sincosf_data.c`), because Godot hands a `real_t` `sin`
and `cos` to the C library, and glibc 2.39 runs these routines. They are by Arm Limited and are
licensed MIT OR Apache-2.0 WITH LLVM-exception. This project takes them under the MIT licence
below, separately from Godot's own MIT licence above.

```
MIT License

Copyright (c) 1999-2022, Arm Limited.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## bcdec block decoder

<https://github.com/iOrange/bcdec>

`packages/textscene-core/src/resources/textures/image/blocks/s3tc.ts`,
`packages/textscene-core/src/resources/textures/image/blocks/rgtc.ts` and
`packages/textscene-core/src/resources/textures/image/blocks/channels.ts` port the S3TC and RGTC
block decoders of bcdec, because Godot decodes a block-compressed `Image` with it when the GPU
cannot (`modules/bcdec/image_decompress_bcdec.cpp`). Godot vendors it as
`thirdparty/misc/bcdec.h`. It is by Sergii Kudlai and is licensed MIT, separately from Godot's
own MIT licence above.

```
Copyright (c) 2022 Sergii Kudlai

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## FreeType

<https://freetype.org>

`cffTables.ts`, `cffCharstring.ts`, `cffPathOperators.ts`, `cffArithmetic.ts`, `cffOperandStack.ts`,
`cffPen.ts`, `cffPredefined.ts`, `cffPrivateDict.ts`, `cffFixed.ts`, `cffBlues.ts`, `cffGlyphHints.ts`,
`cffHintEdge.ts`, `cffHintAdjust.ts`, `cffHintMap.ts`, `cffGlyphPath.ts`, `cffFontMatrix.ts`, `cffFontMatrixOperands.ts`, `cffReal.ts` and `sfntCff.ts`, all in
`packages/textscene-core/src/r3f/controls/native/text/`, port the CFF loader, the Adobe
charstring engine and its hinter of FreeType, because Godot reads the outlines of an OpenType-CFF font with it
(`modules/text_server_adv/text_server_adv.cpp`). Godot vendors it as `thirdparty/freetype`.

The files in `packages/textscene-core/src/r3f/controls/native/text/truetype/`, with `sfntGlyf.ts`,
`sfntGlyphMetrics.ts`, `glyphHinting.ts`, `trickyFont.ts`, `sfntFamilyName.ts`, `woff2Hmtx.ts` and the CORDIC
vector length in `ftVector.ts`, port FreeType's TrueType glyph loader, its v40 bytecode interpreter and its list of
tricky fonts (`src/truetype/ttgload.c`, `ttinterp.c` and `ttobjs.c`), its family name and metrics readers
(`src/sfnt/sfobjs.c`, `ttload.c` and `ttmtx.c`), its WOFF2 `hmtx` rebuild (`src/sfnt/sfwoff2.c`)
and `FT_Vector_Length` (`src/base/fttrigon.c`), because Godot hints and reads the outlines of a TrueType font
with them.

The files in `packages/textscene-core/src/r3f/controls/native/text/variation/` port FreeType's TrueType variation
tables (`src/truetype/ttgxvar.c`: `fvar`, `avar`, `gvar`, `cvar`, `HVAR`, `VVAR` and their item variation
stores) and its `GETVARIATION` instruction (`src/truetype/ttinterp.c`), because Godot draws a `FontVariation`
of a variable TrueType font with them.

The files in `packages/textscene-core/src/r3f/controls/native/text/autofit/` whose names start with `af`, with
`autoHinter.ts`, `ftHash.ts` and `sfntAutofitFace.ts`, port FreeType's auto-hinter (`src/autofit/`), its hash
table (`src/base/fthash.c`) and its style flags (`src/sfnt/sfobjs.c`), because Godot loads the outlines of a
TrueType font without hints of its own, or of a font with `force_autohinter` on, through it.

FreeType is by David Turner, Robert Wilhelm and Werner Lemberg, and the charstring engine is by Adobe. It is
licensed under the FreeType Project License, separately from Godot's own MIT licence above.

Portions of this software are copyright © 1996-2026 The FreeType Project (https://freetype.org).
All rights reserved.

```
                    The FreeType Project LICENSE
                    ----------------------------

                            2006-Jan-27

                    Copyright 1996-2002, 2006 by
          David Turner, Robert Wilhelm, and Werner Lemberg



Introduction
============

  The FreeType  Project is distributed in  several archive packages;
  some of them may contain, in addition to the FreeType font engine,
  various tools and  contributions which rely on, or  relate to, the
  FreeType Project.

  This  license applies  to all  files found  in such  packages, and
  which do not  fall under their own explicit  license.  The license
  affects  thus  the  FreeType   font  engine,  the  test  programs,
  documentation and makefiles, at the very least.

  This  license   was  inspired  by  the  BSD,   Artistic,  and  IJG
  (Independent JPEG  Group) licenses, which  all encourage inclusion
  and  use of  free  software in  commercial  and freeware  products
  alike.  As a consequence, its main points are that:

    o We don't promise that this software works. However, we will be
      interested in any kind of bug reports. (`as is' distribution)

    o You can  use this software for whatever you  want, in parts or
      full form, without having to pay us. (`royalty-free' usage)

    o You may not pretend that  you wrote this software.  If you use
      it, or  only parts of it,  in a program,  you must acknowledge
      somewhere  in  your  documentation  that  you  have  used  the
      FreeType code. (`credits')

  We  specifically  permit  and  encourage  the  inclusion  of  this
  software, with  or without modifications,  in commercial products.
  We  disclaim  all warranties  covering  The  FreeType Project  and
  assume no liability related to The FreeType Project.


  Finally,  many  people  asked  us  for  a  preferred  form  for  a
  credit/disclaimer to use in compliance with this license.  We thus
  encourage you to use the following text:

   """
    Portions of this software are copyright © <year> The FreeType
    Project (https://freetype.org).  All rights reserved.
   """

  Please replace <year> with the value from the FreeType version you
  actually use.


Legal Terms
===========

0. Definitions
--------------

  Throughout this license,  the terms `package', `FreeType Project',
  and  `FreeType  archive' refer  to  the  set  of files  originally
  distributed  by the  authors  (David Turner,  Robert Wilhelm,  and
  Werner Lemberg) as the `FreeType Project', be they named as alpha,
  beta or final release.

  `You' refers to  the licensee, or person using  the project, where
  `using' is a generic term including compiling the project's source
  code as  well as linking it  to form a  `program' or `executable'.
  This  program is  referred to  as  `a program  using the  FreeType
  engine'.

  This  license applies  to all  files distributed  in  the original
  FreeType  Project,   including  all  source   code,  binaries  and
  documentation,  unless  otherwise  stated   in  the  file  in  its
  original, unmodified form as  distributed in the original archive.
  If you are  unsure whether or not a particular  file is covered by
  this license, you must contact us to verify this.

  The FreeType  Project is copyright (C) 1996-2000  by David Turner,
  Robert Wilhelm, and Werner Lemberg.  All rights reserved except as
  specified below.

1. No Warranty
--------------

  THE FREETYPE PROJECT  IS PROVIDED `AS IS' WITHOUT  WARRANTY OF ANY
  KIND, EITHER  EXPRESS OR IMPLIED,  INCLUDING, BUT NOT  LIMITED TO,
  WARRANTIES  OF  MERCHANTABILITY   AND  FITNESS  FOR  A  PARTICULAR
  PURPOSE.  IN NO EVENT WILL ANY OF THE AUTHORS OR COPYRIGHT HOLDERS
  BE LIABLE  FOR ANY DAMAGES CAUSED  BY THE USE OR  THE INABILITY TO
  USE, OF THE FREETYPE PROJECT.

2. Redistribution
-----------------

  This  license  grants  a  worldwide, royalty-free,  perpetual  and
  irrevocable right  and license to use,  execute, perform, compile,
  display,  copy,   create  derivative  works   of,  distribute  and
  sublicense the  FreeType Project (in  both source and  object code
  forms)  and  derivative works  thereof  for  any  purpose; and  to
  authorize others  to exercise  some or all  of the  rights granted
  herein, subject to the following conditions:

    o Redistribution of  source code  must retain this  license file
      (`FTL.TXT') unaltered; any  additions, deletions or changes to
      the original  files must be clearly  indicated in accompanying
      documentation.   The  copyright   notices  of  the  unaltered,
      original  files must  be  preserved in  all  copies of  source
      files.

    o Redistribution in binary form must provide a  disclaimer  that
      states  that  the software is based in part of the work of the
      FreeType Team,  in  the  distribution  documentation.  We also
      encourage you to put an URL to the FreeType web page  in  your
      documentation, though this isn't mandatory.

  These conditions  apply to any  software derived from or  based on
  the FreeType Project,  not just the unmodified files.   If you use
  our work, you  must acknowledge us.  However, no  fee need be paid
  to us.

3. Advertising
--------------

  Neither the  FreeType authors and  contributors nor you  shall use
  the name of the  other for commercial, advertising, or promotional
  purposes without specific prior written permission.

  We suggest,  but do not require, that  you use one or  more of the
  following phrases to refer  to this software in your documentation
  or advertising  materials: `FreeType Project',  `FreeType Engine',
  `FreeType library', or `FreeType Distribution'.

  As  you have  not signed  this license,  you are  not  required to
  accept  it.   However,  as  the FreeType  Project  is  copyrighted
  material, only  this license, or  another one contracted  with the
  authors, grants you  the right to use, distribute,  and modify it.
  Therefore,  by  using,  distributing,  or modifying  the  FreeType
  Project, you indicate that you understand and accept all the terms
  of this license.

4. Contacts
-----------

  There are two mailing lists related to FreeType:

    o freetype@nongnu.org

      Discusses general use and applications of FreeType, as well as
      future and  wanted additions to the  library and distribution.
      If  you are looking  for support,  start in  this list  if you
      haven't found anything to help you in the documentation.

    o freetype-devel@nongnu.org

      Discusses bugs,  as well  as engine internals,  design issues,
      specific licenses, porting, etc.

  Our home page can be found at

    https://freetype.org


--- end of FTL.TXT ---
```

---

## Clipper2

<https://github.com/AngusJohnson/Clipper2>

The files below port the part of Clipper2 1.5.4 that unites closed polygons, because Godot merges the
collision polygons of neighbouring tiles with it (`Geometry2D::merge_many_polygons`,
`core/math/geometry_2d.cpp`). Godot vendors it as `thirdparty/clipper2/`. It is by Angus Johnson and is
licensed under the Boost Software License 1.0, separately from Godot's own MIT licence above.

- `packages/textscene-core/src/godot/math/clipper/cleanPaths.ts`
- `packages/textscene-core/src/godot/math/clipper/crossings.ts`
- `packages/textscene-core/src/godot/math/clipper/gridGeometry.ts`
- `packages/textscene-core/src/godot/math/clipper/horizontalJoins.ts`
- `packages/textscene-core/src/godot/math/clipper/localMinima.ts`
- `packages/textscene-core/src/godot/math/clipper/mergeManyPolygons.ts`
- `packages/textscene-core/src/godot/math/clipper/outline.ts`
- `packages/textscene-core/src/godot/math/clipper/outlineDrawing.ts`
- `packages/textscene-core/src/godot/math/clipper/simplifyPath.ts`
- `packages/textscene-core/src/godot/math/clipper/sweepEdge.ts`
- `packages/textscene-core/src/godot/math/clipper/unionSweep.ts`

```
Copyright (c) 2010-2025 Angus Johnson

Boost Software License - Version 1.0 - August 17th, 2003

Permission is hereby granted, free of charge, to any person or organization
obtaining a copy of the software and accompanying documentation covered by
this license (the "Software") to use, reproduce, display, distribute,
execute, and transmit the Software, and to prepare derivative works of the
Software, and to permit third-parties to whom the Software is furnished to
do so, all subject to the following:

The copyright notices in the Software and this entire statement, including
the above license grant, this restriction and the following disclaimer,
must be included in all copies of the Software, in whole or in part, and
all derivative works of the Software, unless such copies or derivative
works are solely in the form of machine-executable object code generated by
a source language processor.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. IN NO EVENT
SHALL THE COPYRIGHT HOLDERS OR ANYONE DISTRIBUTING THE SOFTWARE BE LIABLE
FOR ANY DAMAGES OR OTHER LIABILITY, WHETHER IN CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.
```

---

## ok_color

<https://bottosson.github.io/posts/colorpicker/>

The files below port Björn Ottosson's OKLab and OKHSL colour spaces, because Godot reads an OKHSL colour
(`core/math/color.cpp`), blends a gradient and draws the shapes of its colour picker with them. Godot
vendors them as `thirdparty/misc/ok_color.h` and `ok_color_shader.h`. They are licensed MIT, separately
from Godot's own MIT licence above.

- `packages/textscene-core/src/godot/math/okHsl.ts`
- `packages/textscene-core/src/godot/math/okLab.ts`
- `packages/textscene-core/src/nodes/2d/ui/colorpicker/shapes/okColorGlsl.ts`, copied verbatim

```
Copyright(c) 2021 Björn Ottosson

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files(the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and /or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions :
The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## polypartition

<https://github.com/ivanfratric/polypartition>

`packages/textscene-core/src/godot/math/polypartition.ts` ports `ConvexPartition_HM` of polypartition, with
the `RemoveHoles` and `Triangulate_EC` that it runs, because Godot cuts the merged collision polygons of
tiles (`core/math/geometry_2d.cpp`) and the glyphs of a `TextMesh`
(`scene/resources/3d/primitive_meshes.cpp`) with it. It also ports `Triangulate_OPT`, which only `TextMesh`
calls. Godot vendors polypartition as `thirdparty/misc/polypartition.cpp`. It is by Ivan Fratric and
contributors and is licensed MIT, separately from Godot's own MIT licence above.

```
Copyright (c) 2011-2021 Ivan Fratric and contributors.

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

---

## FastLZ

<https://github.com/ariya/FastLZ>

`packages/textscene-core/src/godot/io/compression/fastlz.ts` ports FastLZ's decompressor, because
Godot decompresses a binary resource saved in FastLZ mode, and `PackedByteArray.decompress` in FastLZ
mode, with it (`core/io/compression.cpp`). Godot vendors it as `thirdparty/misc/fastlz.c`. It is by Ariya
Hidayat and is licensed MIT, separately from Godot's own MIT licence above.

```
Copyright (C) 2005-2020 Ariya Hidayat <ariya.hidayat@gmail.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

---

## FastNoiseLite

<https://github.com/Auburn/FastNoiseLite>

The `fastnoise-lite` npm package (1.1.1) is the JavaScript port of FastNoiseLite, the noise library
Godot vendors as `thirdparty/misc/FastNoiseLite.h`. NoiseTexture2D and NoiseTexture3D draw their
noise with it. The package ships its licence as a comment in its source, which a bundler strips, so
a bundle that holds the package carries the notice here. It is by Jordan Peck and is licensed MIT,
separately from Godot's own MIT licence above.

```
MIT License

Copyright(c) 2023 Jordan Peck (jordan.me2@gmail.com)
Copyright(c) 2023 Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files(the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and / or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions :

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## HarfBuzz

<https://harfbuzz.github.io>

`openTypeLayout.ts`, `openTypeGlyphSets.ts` and `openTypeShaping.ts`, in
`packages/textscene-core/src/r3f/controls/native/text/autofit/`, port HarfBuzz's reading of the `GSUB` and
`GPOS` tables, its glyph closure and its default shaper, because FreeType's auto-hinter shapes its blue
characters and finds the glyphs of each style with HarfBuzz in Godot. `openTypeGdef.ts` in the same
directory ports its `GDEF` glyph properties and lookup flags, and `variation/instanceKerning.ts` ports its
pair kerning at a variable-font instance. Godot vendors it as `thirdparty/harfbuzz`. HarfBuzz is licensed under the "Old MIT" licence, separately from Godot's own MIT
licence above.

```
HarfBuzz is licensed under the so-called "Old MIT" license.  Details follow.
For parts of HarfBuzz that are licensed under different licenses see individual
files names COPYING in subdirectories where applicable.

Copyright © 2010-2022  Google, Inc.
Copyright © 2015-2020  Ebrahim Byagowi
Copyright © 2019,2020  Facebook, Inc.
Copyright © 2012,2015  Mozilla Foundation
Copyright © 2011  Codethink Limited
Copyright © 2008,2010  Nokia Corporation and/or its subsidiary(-ies)
Copyright © 2009  Keith Stribley
Copyright © 2011  Martin Hosken and SIL International
Copyright © 2007  Chris Wilson
Copyright © 2005,2006,2020,2021,2022,2023  Behdad Esfahbod
Copyright © 2004,2007,2008,2009,2010,2013,2021,2022,2023  Red Hat, Inc.
Copyright © 1998-2005  David Turner and Werner Lemberg
Copyright © 2016  Igalia S.L.
Copyright © 2022  Matthias Clasen
Copyright © 2018,2021  Khaled Hosny
Copyright © 2018,2019,2020  Adobe, Inc
Copyright © 2013-2015  Alexei Podtelezhnikov

For full copyright notices consult the individual files in the package.


Permission is hereby granted, without written agreement and without
license or royalty fees, to use, copy, modify, and distribute this
software and its documentation for any purpose, provided that the
above copyright notice and the following two paragraphs appear in
all copies of this software.

IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE TO ANY PARTY FOR
DIRECT, INDIRECT, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES
ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS DOCUMENTATION, EVEN
IF THE COPYRIGHT HOLDER HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH
DAMAGE.

THE COPYRIGHT HOLDER SPECIFICALLY DISCLAIMS ANY WARRANTIES, INCLUDING,
BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS FOR A PARTICULAR PURPOSE.  THE SOFTWARE PROVIDED HEREUNDER IS
ON AN "AS IS" BASIS, AND THE COPYRIGHT HOLDER HAS NO OBLIGATION TO
PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.
```

---

## Brotli decoder

<https://github.com/google/brotli>

The `brotli` npm package (2.1.0) is a JavaScript port of Google's Brotli decoder. The previewer
uses it to decompress the tables of a `.woff2` scene font. The package ships Google's licence as
a comment in its decoder files, which a bundler strips, so a bundle that holds the package carries
the notice here. The decoder is by Google and is licensed Apache-2.0, and the package is licensed
MIT, separately from Godot's own MIT licence above.

```
Copyright 2013 Google Inc. All Rights Reserved.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

---

## bidi-js

<https://github.com/lojjic/bidi-js>

The `bidi-js` npm package (1.1.0) implements the Unicode Bidirectional Algorithm. The previewer uses
it to put the glyphs of a right-to-left or mixed-direction text in visual order, as Godot's ICU does.
The package ships its licence beside its code, not in it, so a bundle that holds the package carries
the notice here. It is licensed MIT, separately from Godot's own MIT licence above.

```
Copyright (c) 2021 Jason Johnston

MIT License

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

---

## Godot demo projects (vendored test corpus)

<https://github.com/godotengine/godot-demo-projects>

`pnpm vendor:demos` fetches the visual categories of godot-demo-projects at a pinned commit
into `scenes/demos/` and `scenes/isometric/`, a breadth corpus for previewer QA. The repository
holds no copy, only the local changes under `scripts/vendor-godot-demos/`, and that folder's
README.md names the commit. `scripts/vendor-godot-demos/vendor.mjs` writes this attribution into
each corpus's README.md, so it carries the copyright line below. It is not derived source.

Code is MIT under the same copyright as Godot Engine above. **Per-demo asset licences
vary and are frequently CC-BY**. Each project keeps its own `README.md` with the specific
attribution, and the vendoring script keeps those files.

`scenes/fixtures/sky-volumetric-clouds/` holds a copy from the `3d/sky_shaders` demo, which names
no other asset licence: `clouds.gdshader` is `sky_volumetric_clouds.gdshader` with its weather
reads moved in front of a branch, `weather.webp` and `worlnoise.webp` are the demo's files, and
`perlworlnoise-32.png` is the demo's `perlworlnoise.png` reduced to 32 × 32 × 32 texels.
