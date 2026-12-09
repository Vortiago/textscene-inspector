import { parsedShader, type ShaderOptions } from '../language/parseShader.js';
import { computePasses } from '../template/compute/computePasses.js';
import { emitComputePass, placeByGeometry, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { linkedProgram, type ProgramTemplate } from '../template/linkedProgram.js';
import { TreeMemo } from '../template/treeMemo.js';
import { builtInsNamed } from '../language/treeWalk.js';
import { GODOT_SAMPLING, type ProjectSampling } from '../uniforms/samplerState.js';
import type { TranspiledUniform } from '../uniforms/transpiledUniform.js';
import type { GlobalParameters } from '../uniforms/globalParameters.js';

/** The maps in lane order, which the light pass reads as `x`, `y` and `z`. */
const FOG_MAPS = ['density_only_map', 'emissive_only_map', 'light_only_map'];

const FOG_TEMPLATE: ProgramTemplate = {
  shaderType: 'fog',
  template: 'environment/volumetric_fog.glsl',
  defines: '',
  memo: new TreeMemo(),
};

/** A fog shader as the pass of one FogVolume's dispatch, which adds into the volume's three maps. */
export interface TranspiledFog {
  readonly draw: ComputeDraw;
  /** The invocations of a group in each axis, which a dispatch runs whole. */
  readonly groupSize: readonly [number, number, number];
  /** Each uniform of the material by name, which takes `set_shader_parameter`'s value. */
  readonly parameters: ReadonlyMap<string, TranspiledUniform>;
  /** Whether the shader reads `TIME`, which redraws the fog every frame (`fog.cpp:788`). */
  readonly usesTime: boolean;
}

export interface FogOptions extends ShaderOptions {
  /** The project's texture filter settings, Godot's defaults when left out. */
  readonly sampling?: ProjectSampling;
  /** The global parameters a `global uniform` reads, the default buffer's when left out. */
  readonly globals?: GlobalParameters;
}

/** The density pass of `source`, a shader of `shader_type fog`, preprocessed with `options`. */
export function transpileFog(source: string, options: FogOptions = {}): TranspiledFog {
  const parsed = parsedShader(source, options);
  const { linked, parameters, parameterValues } = linkedProgram(parsed, options.file ?? '', FOG_TEMPLATE, {
    sampling: options.sampling ?? GODOT_SAMPLING,
    globals: options.globals,
  });
  const [pass, ...rest] = computePasses(linked('compute'));
  if (pass?.target.kind !== 'texel' || rest.length > 0)
    throw new Error(
      `expected the fog template to add into one target of lanes, got ${rest.length + 1} passes`
    );
  if (pass.target.images.join() !== FOG_MAPS.join())
    throw new Error(`expected the lanes ${FOG_MAPS.join(', ')}, got ${pass.target.images.join(', ')}`);
  const draw = emitComputePass(pass, new Map(parameterValues));
  // `FogDensityMaps` draws the pass over the quads of a volume's tiles alone.
  placeByGeometry(draw.mesh);
  return {
    draw,
    groupSize: pass.groupSize,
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
