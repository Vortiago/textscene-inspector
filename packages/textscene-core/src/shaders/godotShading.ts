import type * as THREE from 'three';
import { rendererShaderOptions, type RendererShaderOptions } from './rendererShaderOptions.js';
import { installNodesHandler, type NodeOutput } from './nodesHandler.js';
import { installGodotOpaqueOrder } from './pipeline/opaqueOrder.js';
import { installListRepeats } from './pipeline/repeats/listRepeats.js';
import { installGodotTransparentOrder } from './pipeline/transparentOrder.js';
import { drawRepeatsThroughSources } from './pipeline/repeats/repeatedDraw.js';
import { installDebugReplacementDraw } from './pipeline/debugReplacementDraw.js';
import { installGodotPolygonMode } from './pipeline/polygonMode.js';
import { installGodotRowFaces } from './pipeline/godotRows.js';
import { installDrawScopes } from './pipeline/drawScopes.js';
import { installShadowPass } from './shadows/shadowPass.js';
import type { RenderingMethod } from './preprocessor/renderingMethod.js';
import { transpileSky, type SkyOptions, type TranspiledSky } from './sky/transpileSky.js';
import { transpileSpatial, type SpatialOptions, type TranspiledSpatial } from './spatial/transpileSpatial.js';

export interface GodotShadingOptions {
  /** What a node material writes, `display` when left out. */
  readonly output?: NodeOutput;
  /** The project's `rendering/renderer/rendering_method`, `forward_plus` when left out. */
  readonly renderingMethod?: RenderingMethod;
}

/** A shader's own options: its file, includes and decoders. The renderer gives the rest. */
type OwnOptions<Options> = Omit<Options, keyof RendererShaderOptions>;

export interface GodotShading {
  /** The material of a shader of `shader_type spatial`. */
  spatial(source: string, options?: OwnOptions<SpatialOptions>): TranspiledSpatial;
  /** The draws of a shader of `shader_type sky`. */
  sky(source: string, options?: OwnOptions<SkyOptions>): TranspiledSky;
}

/** Gives `renderer` Godot's draw hooks: nodes, order, repeats, polygon and debug modes, faces and shadows. */
export function installGodotShading(
  renderer: THREE.WebGLRenderer,
  { output, renderingMethod = 'forward_plus' }: GodotShadingOptions = {}
): GodotShading {
  installNodesHandler(renderer, output);
  installGodotOpaqueOrder(renderer);
  installGodotTransparentOrder(renderer);
  installListRepeats(renderer);
  drawRepeatsThroughSources(renderer);
  installGodotPolygonMode(renderer);
  installDebugReplacementDraw(renderer);
  installGodotRowFaces(renderer);
  installDrawScopes(renderer);
  installShadowPass(renderer);
  const shaderOptions = rendererShaderOptions(renderer, renderingMethod);
  return {
    spatial: (source, options) => transpileSpatial(source, { ...options, ...shaderOptions }),
    sky: (source, options) => transpileSky(source, { ...options, ...shaderOptions }),
  };
}
