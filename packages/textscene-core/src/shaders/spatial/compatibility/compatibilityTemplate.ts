import { sRGBTransferEOTF, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import {
  compatibilityFragCoord,
  compatibilityPointCoord,
  glClipFromCompatibility,
} from '../../template/compatibilityStage.js';
import { TreeMemo } from '../../template/treeMemo.js';
import type { Vec4 } from '../../tslTypes.js';
import { readDirectionalShadowAtlas } from '../directionalLights.js';
import { readEachDrawnRows } from '../multiMesh.js';
import type { SpatialTemplate } from '../spatialTemplate.js';
import { basePassFogDefines, declareFogSpecialisations } from './compatibilityFog.js';
import { INSTANCE_ROWS, instancedInputs } from './compatibilityInstances.js';
import { BLEND_SHAPES } from '../blendShapeVertex.js';
import { gles3BlendedAxis } from './compatibilityBlendShapes.js';
import { SCENE_GLES3_INSTANCING_DEFINES } from '../../../godot/rendering/rasterizerSceneGles3.js';
import { declareHeldLights, heldLightDefines } from './compatibilityLights.js';
import { declareRadianceMap, radianceMapDefines } from './compatibilityRadiance.js';
import {
  addedPassFold,
  declareDirectionalPasses,
  directionalPassColour,
  firstPassDefines,
  unfoldedPassColour,
} from './directionalPasses.js';
import {
  bindCompatibilityDraws,
  specialiseCompatibility,
  writeCompatibilityBindings,
} from './compatibilityBindings.js';

/** The base pass's specialisations (rasterizer_scene_gles3.cpp:3393-3449); counts gate the loops and fog. */
const BASE_PASS_DEFINES = ['BASE_PASS', 'DISABLE_REFLECTION_PROBE', 'DISABLE_LIGHTMAP']
  .map((name) => `#define ${name}\n`)
  .join('');

/** The template Compatibility draws a spatial shader with, as Godot's WebGL 2 build compiles it. */
export const COMPATIBILITY_TEMPLATE: SpatialTemplate = {
  // `mode_color` (`scene.glsl:4`), without APPLY_TONEMAPPING: the previewer's frame tone maps.
  colour: {
    shaderType: 'spatial',
    template: 'gles3/scene.glsl',
    defines: BASE_PASS_DEFINES,
    memo: new TreeMemo(),
    buffersApart: { textures: new Set([INSTANCE_ROWS, BLEND_SHAPES]) },
  },
  // `mode_depth` (`scene.glsl:6`).
  depthDefines: '#define MODE_RENDER_DEPTH\n',
  paraboloidDefines: null,
  normalRoughnessDefines: null,
  separateSpecularDefines: null,
  clip: {
    position: (vertex, clip, step) => glClipFromCompatibility(vertex, clip, step),
    fragCoord: compatibilityFragCoord,
    pointCoord: compatibilityPointCoord,
  },
  // GLES3 fills a colour uniform as stored (material_storage.cpp:776) and decodes ALBEDO (scene.glsl:2199).
  usesLinearColors: false,
  prepassThreshold: 'opaque_prepass_threshold',
  prepare(resources, options) {
    readDirectionalShadowAtlas(resources.textures, options.storedDepthRead!);
    declareDirectionalPasses(resources.uniforms);
    declareFogSpecialisations(resources.uniforms);
    declareRadianceMap(resources.textures, resources.uniforms);
    declareHeldLights(resources.uniforms);
  },
  colourDefines: (specialisations, pipeline) =>
    basePassFogDefines(specialisations) +
    radianceMapDefines(specialisations) +
    heldLightDefines(specialisations) +
    firstPassDefines(specialisations, pipeline.isUnshaded),
  bindDraws(resources, options) {
    bindCompatibilityDraws(resources.uniforms.byName, options);
    if (options.multiMeshRows) readEachDrawnRows(resources, options.multiMeshRows);
  },
  frameColour: (passes) => linearFrameColour(directionalPassColour(passes)),
  unfoldedPasses: {
    isUnfolded: (pipeline) => !pipeline.isUnshaded && addedPassFold(pipeline.blendMode) === undefined,
    colour: (passes) => {
      const colour = unfoldedPassColour(passes);
      return colour && linearFrameColour(colour);
    },
  },
  instancing: { defines: SCENE_GLES3_INSTANCING_DEFINES, inputs: instancedInputs },
  axisBlend: gles3BlendedAxis,
  bindings: {
    passBlocks: ['scene_data_block', 'DirectionalLights', 'DirectionalShadows', 'TonemapData'],
    write: writeCompatibilityBindings,
    specialise: specialiseCompatibility,
  },
};

/** The template writes sRGB colour (`scene.glsl:2561`), and the previewer's frame encodes once. */
function linearFrameColour(fragColour: Node): Node {
  const colour = fragColour as unknown as Vec4;
  const linear = sRGBTransferEOTF(colour.rgb) as unknown as Vec4;
  return vec4(linear.xyz, colour.a) as unknown as Node;
}
