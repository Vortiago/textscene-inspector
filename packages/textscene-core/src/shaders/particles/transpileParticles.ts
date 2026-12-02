import type * as THREE from 'three';
import { parsedShader, type ParsedShader, type ShaderOptions } from '../language/parseShader.js';
import { computePasses } from '../template/compute/computePasses.js';
import type { ElementTarget } from '../template/compute/elementPasses.js';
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

/** Without a sub-emitter these push constants are false, so no pass holds an atomic, which WebGL 2 lacks. */
const WITHOUT_SUB_EMITTER: ReadonlyMap<string, boolean> = new Map([
  ['params.sub_emitter_mode', false],
  ['params.can_emit', false],
]);

/** A process shader as the point pass of one step, drawn once for each texel of a particle. */
export interface TranspiledParticles {
  readonly draw: ComputeDraw;
  /** Points every draw at the row texture of the process that steps next. */
  readonly bindRows: (rows: THREE.Texture) => void;
  /** Where each particle's element lies in the row texture the draw writes. */
  readonly element: ElementTarget;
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
  const [pass] = computePasses(stage);
  if (pass?.target.kind !== 'element')
    throw new Error(
      `expected the particles template to write its own particle, got a ${pass?.target.kind} pass`
    );
  const draw = emitComputePass(pass, new Map(parameterValues));
  return {
    draw,
    bindRows: rowBinding(draw, pass.target),
    element: pass.target,
    frameWords: structWords(structLayout(stage, 'FrameParams')),
    parameters,
    particleLayout: particleLayoutOf(structLayout(stage, 'ParticleData')),
  };
}

// One read for the draw, pointed at the next process: a read added each step would run at every later draw.
function rowBinding(draw: ComputeDraw, element: ElementTarget): (rows: THREE.Texture) => void {
  let bound: THREE.Texture | null = null;
  draw.buffers.get(element.buffer)!.readEachDraw(() => bound as THREE.DataTexture | null);
  return (rows) => {
    bound = rows;
  };
}

function particleLayoutOf(layout: Layout): ParticleLayout {
  return { stride: layout.size / 4, offsets: wordOffsets(layout) };
}

/** Frees the programs, the row textures and the parameter textures of `particles`. */
export function disposeParticles(particles: TranspiledParticles): void {
  const { mesh, buffers } = particles.draw;
  mesh.geometry.dispose();
  mesh.material.dispose();
  for (const buffer of buffers.values()) buffer.texture.dispose();
  for (const parameter of particles.parameters.values()) parameter.dispose?.();
}
