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
import type { SpatialTemplate } from '../spatialTemplate.js';
import { declareFogSpecialisations, fogDefines } from './compatibilityFog.js';
import { declareDirectionalPasses, directionalPassColour, firstPassDefines } from './directionalPasses.js';
import {
  bindCompatibilityDraws,
  COMPATIBILITY_DRAW_HOOK,
  writeCompatibilityBindings,
} from './compatibilityBindings.js';

/** The base pass's specialisations (rasterizer_scene_gles3.cpp:3393-3449); counts gate the loops and fog. */
const BASE_PASS_DEFINES = [
  'BASE_PASS',
  'DISABLE_LIGHT_OMNI',
  'DISABLE_LIGHT_SPOT',
  'DISABLE_REFLECTION_PROBE',
  'DISABLE_LIGHTMAP',
]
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
  },
  // `mode_depth` (`scene.glsl:6`).
  depthDefines: '#define MODE_RENDER_DEPTH\n',
  clip: {
    position: (vertex, clip, step) => glClipFromCompatibility(vertex, clip, step),
    fragCoord: compatibilityFragCoord,
    pointCoord: compatibilityPointCoord,
  },
  prepassThreshold: 'opaque_prepass_threshold',
  prepare(resources, options) {
    readDirectionalShadowAtlas(resources.textures, options.storedDepthRead ?? 'fetched');
    declareDirectionalPasses(resources.uniforms);
    declareFogSpecialisations(resources.uniforms);
  },
  colourDefines: (specialisations, pipeline) =>
    fogDefines(specialisations) + firstPassDefines(specialisations, pipeline.isUnshaded),
  bindDraws: (resources, options) => bindCompatibilityDraws(resources.uniforms.byName, options),
  frameColour: (passes) => linearFrameColour(directionalPassColour(passes)),
  bindings: {
    write: writeCompatibilityBindings,
    specialise: () => undefined,
    drawHook: COMPATIBILITY_DRAW_HOOK,
  },
};

/** The template writes sRGB colour (`scene.glsl:2561`), and the previewer's frame encodes once. */
function linearFrameColour(fragColour: Node): Node {
  const colour = fragColour as unknown as Vec4;
  const linear = sRGBTransferEOTF(colour.rgb) as unknown as Vec4;
  return vec4(linear.xyz, colour.a) as unknown as Node;
}
