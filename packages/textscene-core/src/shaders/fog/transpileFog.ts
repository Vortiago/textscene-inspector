import { parsedShader, type ShaderOptions } from '../language/parseShader.js';
import { computePasses } from '../template/compute/computePasses.js';
import { emitComputePass, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { linkedProgram, type ProgramTemplate } from '../template/linkedProgram.js';
import { TreeMemo } from '../template/treeMemo.js';
import { builtInsNamed } from '../language/treeWalk.js';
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
  /** Whether the shader reads `TIME`, which redraws the fog every frame (`fog.cpp:788`). */
  readonly usesTime: boolean;
}

export interface FogOptions extends ShaderOptions {
  /** The project's texture filter settings, Godot's defaults when left out. */
  readonly sampling?: ProjectSampling;
}

/** The density pass of `source`, a shader of `shader_type fog`, preprocessed with `options`. */
export function transpileFog(source: string, options: FogOptions = {}): TranspiledFog {
  const parsed = parsedShader(source, options);
  const { linked, parameters, parameterValues } = linkedProgram(parsed, options.file ?? '', FOG_TEMPLATE, {
    sampling: options.sampling ?? GODOT_SAMPLING,
  });
  const [pass, ...rest] = computePasses(linked('compute'));
  if (pass?.target.kind !== 'texel' || rest.length > 0)
    throw new Error(
      `expected the fog template to add into one target of lanes, got ${rest.length + 1} passes`
    );
  return {
    draw: emitComputePass(pass, new Map(parameterValues)),
    lanes: pass.target.images,
    parameters,
    usesTime: builtInsNamed(parsed.tree).has('TIME'),
  };
}

/** Frees the program and the parameter textures of `fog`. */
export function disposeFog(fog: TranspiledFog): void {
  fog.draw.mesh.geometry.dispose();
  fog.draw.mesh.material.dispose();
  for (const parameter of fog.parameters.values()) parameter.dispose?.();
}
