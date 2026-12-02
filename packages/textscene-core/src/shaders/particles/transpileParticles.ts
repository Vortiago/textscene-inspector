import { parsedShader, type ParsedShader, type ShaderOptions } from '../language/parseShader.js';
import { computePasses } from '../template/compute/computePasses.js';
import { emitComputePass, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { withHeldMembers } from '../template/compute/heldMembers.js';
import { linkedProgram, type ProgramTemplate } from '../template/linkedProgram.js';
import { TreeMemo } from '../template/treeMemo.js';
import type { Layout } from '../template/blockLayout.js';
import type { TranspiledUniform } from '../uniforms/transpiledUniform.js';
import { structLayout, structWords, wordOffsets, type MemberValues } from './structWords.js';
import { GODOT_SAMPLING, type ProjectSampling } from '../uniforms/samplerState.js';

const PARTICLES_TEMPLATE: ProgramTemplate = {
  shaderType: 'particles',
  template: 'particles.glsl',
  defines: '',
  memo: new TreeMemo(),
};

/**
 * The push constants a particle system without a sub-emitter holds false (`particles_storage.cpp:1130-1155`):
 * the passes then hold no atomic, which WebGL 2 has no form of.
 */
const WITHOUT_SUB_EMITTER: ReadonlyMap<string, boolean> = new Map([
  ['params.sub_emitter_mode', false],
  ['params.can_emit', false],
]);

/** A process shader as the render passes of one step: a point pass for each texel of a particle. */
export interface TranspiledParticles {
  readonly draws: readonly ComputeDraw[];
  /** The words of one `FrameParams` of `frame_history`, as the template lays it out. */
  readonly frameWords: (frame: MemberValues) => Uint32Array;
  /** Each uniform of the material by name, which takes `set_shader_parameter`'s value in every pass. */
  readonly parameters: ReadonlyMap<string, TranspiledUniform>;
  readonly particleLayout: ParticleLayout;
}

/** Where `ParticleData` places each member, in words, and the words of one particle. */
export interface ParticleLayout {
  readonly stride: number;
  readonly offsets: ReadonlyMap<string, number>;
}

export interface ParticlesOptions extends ShaderOptions {
  /** The project's texture filter settings, Godot's defaults when left out. */
  readonly sampling?: ProjectSampling;
}

/** The step of `source`, a shader of `shader_type particles`, preprocessed with `options`. */
export function transpileParticles(source: string, options: ParticlesOptions = {}): TranspiledParticles {
  return transpileParsedParticles(parsedShader(source, options), options.file ?? '', options.sampling);
}

/** The step of a parsed shader from `file`, for a caller that has read its tree already. */
export function transpileParsedParticles(
  parsed: ParsedShader,
  file: string,
  sampling: ProjectSampling = GODOT_SAMPLING
): TranspiledParticles {
  const { linked, parameters, parameterValues } = linkedProgram(parsed, file, PARTICLES_TEMPLATE, {
    sampling,
  });
  const stage = withHeldMembers(linked('compute'), WITHOUT_SUB_EMITTER);
  const inputs = new Map(parameterValues);
  return {
    draws: computePasses(stage).map((pass) => emitComputePass(pass, inputs)),
    frameWords: structWords(structLayout(stage, 'FrameParams')),
    parameters,
    particleLayout: particleLayoutOf(structLayout(stage, 'ParticleData')),
  };
}

function particleLayoutOf(layout: Layout): ParticleLayout {
  return { stride: layout.size / 4, offsets: wordOffsets(layout) };
}

/** Frees the programs, the row textures and the parameter textures of `particles`. */
export function disposeParticles(particles: TranspiledParticles): void {
  for (const { mesh, buffers } of particles.draws) {
    mesh.geometry.dispose();
    mesh.material.dispose();
    for (const buffer of buffers.values()) buffer.texture.dispose();
  }
  for (const parameter of particles.parameters.values()) parameter.dispose?.();
}
