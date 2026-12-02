import { parsedShader, type ParsedShader, type ShaderOptions } from '../language/parseShader.js';
import { computePasses } from '../template/compute/computePasses.js';
import { emitComputePass, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { linkedProgram, type ProgramTemplate } from '../template/linkedProgram.js';
import { TreeMemo } from '../template/treeMemo.js';
import { GODOT_SAMPLING, type ProjectSampling } from '../uniforms/samplerState.js';
import type { TranspiledUniform } from '../uniforms/transpiledUniform.js';

const FOG_TEMPLATE: ProgramTemplate = {
  shaderType: 'fog',
  template: 'environment/volumetric_fog.glsl',
  defines: '',
  memo: new TreeMemo(),
};

/** A fog shader as the pass of one FogVolume's dispatch, which adds into the volume's three maps. */
export interface TranspiledFog {
  readonly draw: ComputeDraw;
  /** The maps the draw holds as the lanes of one texel, in lane order: `density_only_map` first. */
  readonly lanes: readonly string[];
  /** Each uniform of the material by name, which takes `set_shader_parameter`'s value. */
  readonly parameters: ReadonlyMap<string, TranspiledUniform>;
}

export interface FogOptions extends ShaderOptions {
  /** The project's texture filter settings, Godot's defaults when left out. */
  readonly sampling?: ProjectSampling;
}

/** The density pass of `source`, a shader of `shader_type fog`, preprocessed with `options`. */
export function transpileFog(source: string, options: FogOptions = {}): TranspiledFog {
  return transpileParsedFog(parsedShader(source, options), options.file ?? '', options.sampling);
}

/** The density pass of a parsed shader from `file`, for a caller that has read its tree already. */
export function transpileParsedFog(
  parsed: ParsedShader,
  file: string,
  sampling: ProjectSampling = GODOT_SAMPLING
): TranspiledFog {
  // A fog material's colours are linear (`fog.cpp:171`).
  const { linked, parameters, parameterValues } = linkedProgram(parsed, file, FOG_TEMPLATE, { sampling });
  const [pass, ...rest] = computePasses(linked('compute'));
  if (pass?.target.kind !== 'texel' || rest.length > 0)
    throw new Error(
      `expected the fog template to add into one target of lanes, got ${rest.length + 1} passes`
    );
  return {
    draw: emitComputePass(pass, new Map(parameterValues)),
    lanes: pass.target.images,
    parameters,
  };
}

/** Frees the program and the parameter textures of `fog`. */
export function disposeFog(fog: TranspiledFog): void {
  fog.draw.mesh.geometry.dispose();
  fog.draw.mesh.material.dispose();
  for (const parameter of fog.parameters.values()) parameter.dispose?.();
}
