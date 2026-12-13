import type * as THREE from 'three';
import { canvasLightsPerRender } from '../godot/rendering/rendering.js';
import { glVaryingSlots } from './glVaryingSlots.js';
import type { ShaderDecoders } from './preprocessor/decoders.js';
import type { PreprocessOptions } from './preprocessor/preprocessor.js';
import { rendererOf, type RenderingMethod } from './preprocessor/renderingMethod.js';

/** The options of the renderer that every shader of its project parses with. */
export interface RendererShaderOptions {
  /** `forward_plus` when left out. */
  readonly renderingMethod?: RenderingMethod;
  /** The varying slots of the GL context, which only `gl_compatibility` reads. */
  readonly glVaryings?: number;
  /** The lights the context's uniform blocks hold in a canvas render: see `canvasLightsPerRender`. */
  readonly canvasLights?: number;
}

/** The renderer's options and the decoders a shader's `#if` may decompress with. */
export interface ProjectShaderOptions
  extends RendererShaderOptions, Pick<PreprocessOptions, 'file' | 'readInclude'> {
  readonly decoders: ShaderDecoders;
}

/** Godot's GLES3 driver reads its varying and uniform block limits from the context. */
export function rendererShaderOptions(
  renderer: THREE.WebGLRenderer,
  renderingMethod: RenderingMethod
): RendererShaderOptions {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const canvasLights = contextCanvasLights(gl);
  if (rendererOf(renderingMethod) !== 'gl_compatibility') return { renderingMethod, canvasLights };
  return { renderingMethod, canvasLights, glVaryings: glVaryingSlots(gl) };
}

/**
 * The lights a canvas render of `gl` takes, by the size of its uniform blocks: `canvasLightsPerRender`.
 * @notPerFrame a canvas layer reads it once, as its light block is made
 */
export function contextCanvasLights(gl: WebGL2RenderingContext): number {
  return canvasLightsPerRender(gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) as number);
}
