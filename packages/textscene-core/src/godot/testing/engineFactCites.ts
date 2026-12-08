/** `file:NAME` of each constant a slice declares with a Godot cite that is not an engine value, and why. */
export const NOT_ENGINE_VALUES: Readonly<Record<string, string>> = {
  'linter/validators/intSlot.ts:INT_SLOT_CITE':
    'the constant is a cite string for a diagnostic, not an engine value',
  'r3f/controls/native/text/strike/png.ts:USER_SIZE_MAX': 'the cite is libpng, which Godot only links',
  'r3f/controls/native/text/svg/contentBox/contentBox.ts:MAX_DEPTH':
    'the cite is ThorVG, which Godot only links',
  'r3f/godotIndirectSpecular.ts:THREE_ENVIRONMENT_DFG':
    "three.js shader text, kept to show where Godot's refraction departs from it",
  'nodes/2d/ui/colorpicker/shapes/okColorGlsl.ts:OK_COLOR_GLSL': 'shader code the renderer runs, not a value',
  'nodes/2d/ui/colorpicker/shapes/shapeFragment.ts:TAU_GLSL': 'shader code the renderer runs, not a value',
  'nodes/2d/ui/graphedit/MinimapChrome.tsx:MINIMAP_PIECES':
    'a name the previewer chose, not one Godot spells',
  'nodes/2d/ui/graphedit/internalControls.ts:GRAPH_EDIT_TOP_LAYER':
    'a name the previewer chose, not one Godot spells',
  'nodes/2d/ui/scrollcontainer/internalBackPieces.ts:SCROLL_HINT_TOP_LEFT':
    'a name the previewer chose, not one Godot spells',
  'nodes/2d/ui/shared/ScrollChrome.tsx:SCROLL_CHROME_PIECES':
    'a name the previewer chose, not one Godot spells',
  'nodes/2d/ui/shared/countWalk.ts:MAX_WALKED_ELEMENTS':
    'a previewer ceiling that cites Godot only for contrast',
  'nodes/windows/popupmenu/menuItems.ts:CHECKED_ICON_KEYS':
    'a name the previewer chose, not one Godot spells',
  'r3f/NodeDispatcher.tsx:GLB_OBJECTS': 'a name the previewer chose, not one Godot spells',
  'r3f/areaLight/areaLightChunk.ts:AREA_LIGHT': 'shader code the renderer runs, not a value',
  'r3f/areaLight/areaTextureFetch.ts:AREA_LIGHT_ATLAS_UNIFORM':
    'a name the previewer chose, not one Godot spells',
  'r3f/canvasGroup/clipMask.ts:MASK_GLSL': 'shader code the renderer runs, not a value',
  'r3f/canvasGroup/groupRegion.ts:REGION_PAD': 'a previewer choice: Godot clear margin 5 plus one texel',
  'r3f/fog/volumetricFogShaders.ts:FOG_COPY_FRAGMENT': 'shader code the renderer runs, not a value',
  'r3f/godotClearcoat.ts:CLEARCOAT_BRDF': 'shader code the renderer runs, not a value',
  'r3f/godotClearcoat.ts:CLEARCOAT_RADIANCE': 'shader code the renderer runs, not a value',
  'r3f/godotIndirectSpecular.ts:GODOT_INDIRECT_SPECULAR_FUNCTION':
    'shader code the renderer runs, not a value',
  'r3f/godotIndirectSpecular.ts:OCCLUSION_DISABLED_DEFINE':
    'a name the previewer chose, not one Godot spells',
  'r3f/godotLightFunction.ts:ANISOTROPY_SIGN': 'shader code the renderer runs, not a value',
  'r3f/godotLightFunction.ts:DIFFUSE_NL': 'shader code the renderer runs, not a value',
  'r3f/godotLightFunction.ts:GODOT_ALPHAS': 'shader code the renderer runs, not a value',
  'r3f/godotLightFunction.ts:NORMAL_DERIVATIVES': 'shader code the renderer runs, not a value',
  'r3f/godotLightFunction.ts:SPECULAR_BRDF': 'shader code the renderer runs, not a value',
  'r3f/henyeyGreenstein.ts:HENYEY_GREENSTEIN_GLSL': 'shader code the renderer runs, not a value',
  'r3f/lighting2d/lightPassLayers.ts:LIGHT_PASS_LAYER':
    'a previewer three.js layer; cite is for draw order only',
  'r3f/lighting2d/lightQuadShaders.ts:COOKIE_TAP': 'shader code the renderer runs, not a value',
  'r3f/lighting2d/lightSequence.ts:UNLISTED_LIGHT_SEQUENCE': 'a previewer ranking ceiling',
  'r3f/lighting2d/normalMappedLighting.ts:VERTEX_INJECTION': 'shader code the renderer runs, not a value',
  'r3f/lighting2d/shadowMap/shadowShader.ts:SHADOWED_LIGHT_GLSL':
    'shader code the renderer runs, not a value',
  'r3f/lighting2d/shadowMap/shadowShader.ts:SHADOW_TAPS': 'shader code the renderer runs, not a value',
  'r3f/materials/godotAlphaAntialiasing.ts:EDGE_FUNCTIONS': 'shader code the renderer runs, not a value',
  'r3f/materials/godotAlphaAntialiasing.ts:EDGE_RAMP': 'shader code the renderer runs, not a value',
  'r3f/materials/godotAlphaHash.ts:GODOT_HASH_THRESHOLD': 'shader code the renderer runs, not a value',
  'r3f/materials/godotAmbientOcclusion.ts:OCCLUSION_MIX': 'a name the previewer chose, not one Godot spells',
  'r3f/materials/godotTriplanar.ts:GODOT_FRAME': 'shader code the renderer runs, not a value',
  'r3f/materials/godotTriplanar.ts:NORMAL_MATRIX': 'shader code the renderer runs, not a value',
  'r3f/materials/godotVertexColor.ts:SRGB_DECODE': 'shader code the renderer runs, not a value',
  'r3f/positionalShadow/atlasDepthMaterials.ts:CASTER_BIAS_OFFSET':
    'shader code the renderer runs, not a value',
  'r3f/positionalShadow/paraboloidUv.ts:OMNI_SLOT_GLSL': 'shader code the renderer runs, not a value',
  'r3f/positionalShadow/paraboloidUv.ts:PARABOLOID_UV_GLSL': 'shader code the renderer runs, not a value',
  'r3f/refraction/godotRefraction.ts:MATERIAL_ROUGHNESS': 'a name the previewer chose, not one Godot spells',
  'r3f/screenSpaceReflection/ssrShaders.ts:HIZ_FRAGMENT': 'shader code the renderer runs, not a value',
  'r3f/screenSpaceReflection/ssrShaders.ts:STORED_ROUGHNESS': 'shader code the renderer runs, not a value',
  'r3f/sky/skyProjection.ts:GODOT_SKY_VIEW_RAY': 'shader code the renderer runs, not a value',
  'r3f/surfaceBillboard.ts:KEPT_SCALE': 'shader code the renderer runs, not a value',
  'r3f/webglLimits.ts:MAX_TEXTURE_EXTENT': 'a previewer WebGL limit; Godot asks the device',
  'resources/environment/godotCompositor.ts:DITHER_GLSL': 'shader code the renderer runs, not a value',
  'resources/environment/godotCompositor.ts:FRAME_EXPOSURE':
    'a name the previewer chose, not one Godot spells',
  'resources/environment/godotGlowPyramid.ts:GLOW_TEXTURE_SIZE_UNIFORM':
    'a name the previewer chose, not one Godot spells',
  'resources/environment/godotLuminance.ts:LUMINANCE_MIN_UNIFORM':
    'a name the previewer chose, not one Godot spells',
  'resources/environment/godotToneMapping.ts:NON_NEGATIVE_GLSL': 'shader code the renderer runs, not a value',
  'resources/sky/cubemapFilterShader.ts:FRAGMENT_SHADER': 'shader code the renderer runs, not a value',
  'resources/sky/cubemapFilterShader.ts:VERTEX_SHADER': 'shader code the renderer runs, not a value',
  'resources/sky/skyLayerShaders.ts:OCTMAP_GLSL': 'shader code the renderer runs, not a value',
  'resources/textures/texture2d/dpiSizeAtLoad.ts:LENGTH_UNITS':
    'the cite is ThorVG (tvgSvgLoader.cpp), which Godot only links',
  'shaders/canvas/canvasItemMaterialShader.ts:PARTICLES_ANIMATION':
    'shader code the renderer runs, not a value',
  'shaders/canvas/canvasTextureFlips.ts:FLIP_WORD':
    'the spare Godot member the previewer chose to carry a flip, not a value Godot sets',
  'shaders/canvas/transpileCanvas.ts:CANVAS_VARIANTS':
    "array mixes Godot's variants with the previewer's own 'attributes_lines'",
  'shaders/language/instructionTable.generated.ts:FRAGMENT_ONLY_FUNCTIONS':
    'a generated table that scripts/godot-shader-language/renderTable.mjs writes beside the instruction table',
  'shaders/spatial/packedSpecialisation.ts:COLOR_PASS_LIGHTMAP':
    'a name the previewer chose, not one Godot spells',
  'shaders/template/ppScanner.ts:PUNCTUATORS': 'cite is glslang, which Godot only links',
};
