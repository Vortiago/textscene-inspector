/** `file:NAME` of each constant a slice declares with a Godot cite that is not an engine value, and why. */
export const NOT_ENGINE_VALUES: Readonly<Record<string, string>> = {
  'linter/validators/intSlot.ts:INT_SLOT_CITE':
    'the constant is a cite string for a diagnostic, not an engine value',
  'r3f/controls/native/text/strike/png.ts:USER_SIZE_MAX': 'the cite is libpng, which Godot only links',
  'r3f/controls/native/text/svg/contentBox/contentBox.ts:MAX_DEPTH':
    'the cite is ThorVG, which Godot only links',
  'r3f/storedNormal/storedNormalChunk.ts:STORED_NORMAL_FUNCTIONS':
    "shader text that ports Godot's octahedral functions, not an engine value",
  'r3f/refraction/refractionScreen.ts:SCREEN_UNIFORM':
    "the name of the previewer's own uniform: the cite names the Godot uniform it stands for",
  'r3f/godotIndirectSpecular.ts:THREE_ENVIRONMENT_DFG':
    "three.js shader text, kept to show where Godot's refraction departs from it",
  'nodes/2d/ui/colorpicker/shapes/hsvWheel.ts:WHEEL_FRAGMENT': 'shader code the renderer runs, not a value',
  'nodes/2d/ui/colorpicker/shapes/okColorGlsl.ts:OK_COLOR_GLSL': 'shader code the renderer runs, not a value',
  'nodes/2d/ui/colorpicker/shapes/okHlRectangle.ts:OK_HL_RECTANGLE_FRAGMENT':
    'shader code the renderer runs, not a value',
  'nodes/2d/ui/colorpicker/shapes/okHsRectangle.ts:OK_HS_RECTANGLE_FRAGMENT':
    'shader code the renderer runs, not a value',
  'nodes/2d/ui/colorpicker/shapes/okhslCircle.ts:OKHSL_CIRCLE_FRAGMENT':
    'shader code the renderer runs, not a value',
  'nodes/2d/ui/colorpicker/shapes/shapeFragment.ts:TAU_GLSL': 'shader code the renderer runs, not a value',
  'nodes/2d/ui/colorpicker/shapes/vhsCircle.ts:VHS_CIRCLE_FRAGMENT':
    'shader code the renderer runs, not a value',
  'nodes/2d/ui/control/linterParser.ts:NODE_PATH_ARRAY_REFUSALS':
    'the constant is a cite string for a diagnostic, not an engine value',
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
  'r3f/areaLight/areaLightAtlas.ts:NO_AREA_TEXTURE':
    "an object of the previewer's own state shape, not one Godot spells",
  'r3f/areaLight/areaLightChunk.ts:AREA_LIGHT': 'shader code the renderer runs, not a value',
  'r3f/canvasGroup/clipMask.ts:MASK_GLSL': 'shader code the renderer runs, not a value',
  'r3f/controls/native/text/autofit/afFace.ts:GlyphStyle': 'the cite is FreeType, which Godot only links',
  'r3f/controls/native/text/truetype/ttRounding.ts:RoundState':
    'the cite is FreeType, which Godot only links',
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
  'r3f/lighting2d/lightQuadShaders.ts:COOKIE_TAP': 'shader code the renderer runs, not a value',
  'r3f/lighting2d/normalMappedLighting.ts:VERTEX_INJECTION': 'shader code the renderer runs, not a value',
  'r3f/lighting2d/shadowMap/shadowShader.ts:POLAR_LOOKUP': 'shader code the renderer runs, not a value',
  'r3f/lighting2d/shadowMap/shadowShader.ts:SHADOWED_LIGHT_GLSL':
    'shader code the renderer runs, not a value',
  'r3f/lighting2d/shadowMap/shadowShader.ts:SHADOW_TAPS': 'shader code the renderer runs, not a value',
  'r3f/materials/godotAlphaAntialiasing.ts:EDGE_FUNCTIONS': 'shader code the renderer runs, not a value',
  'r3f/materials/godotAlphaAntialiasing.ts:EDGE_RAMP': 'shader code the renderer runs, not a value',
  'r3f/materials/godotAlphaHash.ts:GODOT_HASH_THRESHOLD': 'shader code the renderer runs, not a value',
  'r3f/materials/godotAmbientOcclusion.ts:OCCLUSION_MIX': 'a name the previewer chose, not one Godot spells',
  'r3f/materials/godotMipmapBias.ts:biasUniform':
    'a three.js uniform the previewer binds, not a value Godot holds',
  'r3f/materials/godotTriplanar.ts:GODOT_FRAME': 'shader code the renderer runs, not a value',
  'r3f/materials/godotTriplanar.ts:NORMAL_MATRIX': 'shader code the renderer runs, not a value',
  'r3f/materials/godotVertexColor.ts:SRGB_DECODE': 'shader code the renderer runs, not a value',
  'r3f/positionalShadow/atlasDepthMaterials.ts:CASTER_BIAS_OFFSET':
    'shader code the renderer runs, not a value',
  'r3f/positionalShadow/paraboloidUv.ts:OMNI_SLOT_GLSL': 'shader code the renderer runs, not a value',
  'r3f/positionalShadow/paraboloidUv.ts:PARABOLOID_UV_GLSL': 'shader code the renderer runs, not a value',
  'r3f/refraction/godotRefraction.ts:MATERIAL_ROUGHNESS': 'a name the previewer chose, not one Godot spells',
  'r3f/screenSpaceAmbientOcclusion/ssaoUniforms.ts:SSAO_FOLD':
    'the component order of a uniform the previewer packs, not one Godot spells',
  'r3f/storedNormal/storedNormalChunk.ts:STORED_NORMAL_EDITS': 'shader code the renderer runs, not a value',
  'shaders/effects/reflection/generateReflection.ts:ODD_DEFINES':
    'the defines of each shader variant, not an engine value',
  'shaders/effects/screenSpaceDepth/downsampleDepth.ts:DOWNSAMPLE_DEFINES':
    'the defines of each shader variant, not an engine value',
  'r3f/sky/skyProjection.ts:GODOT_SKY_VIEW_RAY': 'shader code the renderer runs, not a value',
  'r3f/surfaceBillboard.ts:KEPT_SCALE': 'shader code the renderer runs, not a value',
  'shaders/shadows/directional/directionalShadowRow.ts:FADES_NOTHING':
    'a previewer ceiling that cites Godot only for contrast',
  'r3f/webglLimits.ts:MAX_TEXTURE_EXTENT': 'a previewer WebGL limit; Godot asks the device',
  'shaders/effects/bokehDof.ts:MODES': 'the defines of each shader variant, not an engine value',
  'shaders/effects/luminance.ts:REDUCE_DEFINES': 'the defines of each shader variant, not an engine value',
  'resources/sky/cubemapFilterShader.ts:FRAGMENT_SHADER': 'shader code the renderer runs, not a value',
  'resources/sky/cubemapFilterShader.ts:VERTEX_SHADER': 'shader code the renderer runs, not a value',
  'resources/sky/skyLayerShaders.ts:OCTMAP_GLSL': 'shader code the renderer runs, not a value',
  'resources/textures/texture2d/dpiSizeAtLoad.ts:LENGTH_UNITS':
    'the cite is ThorVG (tvgSvgLoader.cpp), which Godot only links',
  'shaders/canvas/canvasItemMaterialShader.ts:PARTICLES_ANIMATION':
    'shader code the renderer runs, not a value',
  'shaders/canvas/canvasTexture.ts:GODOT_CANVAS_TEXTURE_STATE':
    'a name the previewer chose, not one Godot spells',
  'shaders/canvas/canvasTextureFlips.ts:FLIP_WORD':
    'the spare Godot member the previewer chose to carry a flip, not a value Godot sets',
  'shaders/canvas/transpileCanvas.ts:CANVAS_VARIANT_DEFINES': 'shader code the renderer runs, not a value',
  'shaders/language/instructionTable.generated.ts:FRAGMENT_ONLY_FUNCTIONS':
    'a generated table that scripts/godot-shader-language/renderTable.mjs writes beside the instruction table',
  'shaders/language/instructionTable.generated.ts:SHADER_MODES':
    'a generated table that scripts/godot-shader-language/renderTable.mjs writes beside the instruction table',
  'shaders/language/instructionTable.generated.ts:TOKEN_NAMES':
    'a generated table that scripts/godot-shader-language/renderTable.mjs writes beside the instruction table',
  'shaders/language/outArguments.ts:READ_PLACES': 'a previewer exception that cites Godot only for contrast',
  'shaders/sky/skyResolutionPasses.ts:PASSES':
    'a table the previewer built that cites Godot only for where an idea comes from',
  'shaders/spatial/lightmaps.ts:NO_GI': "an object of the previewer's own state shape, not one Godot spells",
  'shaders/spatial/packedSpecialisation.ts:COLOR_PASS_LIGHTMAP':
    'a name the previewer chose, not one Godot spells',
  'shaders/spatial/spatialBindings.ts:BACK_BUFFER_OF':
    'a table the previewer built that cites Godot only for where an idea comes from',
  'shaders/template/ppScanner.ts:PUNCTUATORS': 'cite is glslang, which Godot only links',
  'shaders/template/templateText.ts:PCF_TAPS_AS_LOOP': 'shader code the renderer runs, not a value',
  'shaders/uniforms/samplerTextures.ts:FLAT_DEFAULTS':
    'a table the previewer built that cites Godot only for where an idea comes from',
};
