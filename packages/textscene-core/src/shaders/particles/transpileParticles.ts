import type * as THREE from 'three';
import { parsedShader, type ParsedShader, type ShaderOptions } from '../language/parseShader.js';
import { computePasses, type ComputePass } from '../template/compute/computePasses.js';
import type { ElementTarget } from '../template/compute/elementPasses.js';
import { emitComputePass, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { withHeldMembers } from '../template/compute/heldMembers.js';
import {
  linkedProgram,
  linkedStages,
  type LinkedProgram,
  type ProgramTemplate,
} from '../template/linkedProgram.js';
import { TreeMemo } from '../template/treeMemo.js';
import type { Layout } from '../template/blockLayout.js';
import type { TemplateStageNode } from '../template/templateTree.js';
import type { TranspiledUniform } from '../uniforms/transpiledUniform.js';
import { structLayout, structWords, wordOffsets, type StructWords } from './structWords.js';
import { GODOT_SAMPLING, type ProjectSampling } from '../uniforms/samplerState.js';
import { PARTICLES_EMISSION_TEMPLATE, PARTICLES_STEP_TEMPLATE } from '../template/loweredTemplates.js';
import { readsEmitResult } from './emitResultReads.js';
import type { GlobalParameters } from '../uniforms/globalParameters.js';
import { rendererOf } from '../preprocessor/renderingMethod.js';

const particlesTemplate = (template: string): ProgramTemplate => ({
  shaderType: 'particles',
  template,
  defines: '',
  memo: new TreeMemo(),
});

const STEP_TEMPLATE = particlesTemplate(PARTICLES_STEP_TEMPLATE);
const EMISSION_TEMPLATE = particlesTemplate(PARTICLES_EMISSION_TEMPLATE);

/** Which side of a sub-emitter pairing an emitter stands on: Godot's `can_emit` and `sub_emitter_mode`. */
export interface EmissionRoles {
  /** It has a sub-emitter, which takes its emissions. */
  readonly isParent: boolean;
  /** It is the sub-emitter of another emitter. */
  readonly isSubEmitter: boolean;
}

const NO_ROLES: EmissionRoles = { isParent: false, isSubEmitter: false };

/** A push constant an emitter's roles keep false, so its pass holds no statement that reads it. */
function heldPush({ isParent, isSubEmitter }: EmissionRoles): ReadonlyMap<string, boolean> {
  return new Map([
    ...(isSubEmitter ? [] : [['params.sub_emitter_mode', false] as const]),
    ...(isParent ? [] : [['params.can_emit', false] as const]),
  ]);
}

/** A process shader as the point pass of one step, drawn once for each texel of a particle. */
export interface TranspiledParticles {
  readonly draw: ComputeDraw;
  /** Points every draw at the row texture of the process that steps next. */
  readonly bindRows: (rows: THREE.Texture) => void;
  /** Where each particle's element lies in the row texture the draw writes. */
  readonly element: ElementTarget;
  /** The words of one `FrameParams` of `frame_history`, as the template lays it out. */
  readonly frameWords: StructWords;
  /** Each uniform of the material by name, which takes `set_shader_parameter`'s value in every pass. */
  readonly parameters: ReadonlyMap<string, TranspiledUniform>;
  readonly particleLayout: ParticleLayout;
  /** Where `ParticleEmission` places each member: an element of a sub-emitter's source buffer. */
  readonly emissionLayout: ParticleLayout;
  /** The pass whose element holds a particle's emission, for a parent of a sub-emitter; else null. */
  readonly emissionCapture: ComputeDraw | null;
  /** Points the emission capture at the rows it reads, as `bindRows` does for the step. */
  readonly bindCaptureRows: (rows: THREE.Texture) => void;
  /** Whether the shader reads an answer of `emit_subparticle`, so each step needs its capture first. */
  readonly readsEmitResult: boolean;
  readonly usesLinearColors: boolean;
}

/** Where `ParticleData` places each member, in words, and the words of one particle. */
export interface ParticleLayout {
  readonly stride: number;
  readonly offsets: ReadonlyMap<string, number>;
}

export interface ParticlesOptions extends ShaderOptions {
  /** The project's texture filter settings, Godot's defaults when left out. */
  readonly sampling?: ProjectSampling;
  /** Neither side of a sub-emitter pairing when left out. */
  readonly roles?: EmissionRoles;
  /** The global parameters a `global uniform` reads, the default buffer's when left out. */
  readonly globals?: GlobalParameters;
}

/** The step of `source`, a shader of `shader_type particles`, preprocessed with `options`. */
export function transpileParticles(source: string, options: ParticlesOptions = {}): TranspiledParticles {
  return transpileParsedParticles(parsedShader(source, options), options.file ?? '', options);
}

/** The step of a parsed shader from `file`, for a caller that has read its tree already. */
export function transpileParsedParticles(
  parsed: ParsedShader,
  file: string,
  {
    sampling = GODOT_SAMPLING,
    roles = NO_ROLES,
    globals,
    renderingMethod = 'forward_plus',
  }: Pick<ParticlesOptions, 'sampling' | 'roles' | 'globals' | 'renderingMethod'> = {}
): TranspiledParticles {
  // drivers/gles3/storage/material_storage.cpp:717 `update_uniform_buffer`
  const usesLinearColors = rendererOf(renderingMethod) !== 'gl_compatibility';
  const program = linkedProgram(parsed, file, STEP_TEMPLATE, {
    sampling,
    globals,
    usesLinearColors,
  });
  const stage = withHeldMembers(program.linked('compute'), heldPush(roles));
  const pass = elementPassOf(stage);
  const draw = emitComputePass(pass, program);
  const capture = roles.isParent ? emissionCaptureOf(parsed, file, roles, program) : null;
  return {
    draw,
    bindRows: rowBinding(draw, pass.target),
    element: pass.target,
    frameWords: structWords(stage, 'FrameParams'),
    parameters: program.parameters,
    particleLayout: particleLayoutOf(structLayout(stage, 'ParticleData')),
    emissionLayout: particleLayoutOf(structLayout(stage, 'ParticleEmission')),
    emissionCapture: capture,
    bindCaptureRows: capture ? rowBinding(capture, pass.target) : () => undefined,
    readsEmitResult: readsEmitResult(parsed.tree),
    usesLinearColors,
  };
}

function elementPassOf(stage: TemplateStageNode): ComputePass & { readonly target: ElementTarget } {
  const [pass] = computePasses(stage);
  if (pass?.target.kind !== 'element')
    throw new Error(
      `expected the particles template to write its own particle, got a ${pass?.target.kind} pass`
    );
  return pass as ComputePass & { readonly target: ElementTarget };
}

// The step's parameter values feed the capture, so `setParameterValues` on the step reaches both.
function emissionCaptureOf(
  parsed: ParsedShader,
  file: string,
  roles: EmissionRoles,
  program: LinkedProgram
): ComputeDraw {
  const linked = linkedStages(parsed, file, EMISSION_TEMPLATE);
  const pass = elementPassOf(withHeldMembers(linked('compute'), heldPush(roles)));
  return emitComputePass(pass, program);
}

// One read for the draw, pointed at the next process: a read added each step would run at every later draw.
function rowBinding(draw: ComputeDraw, element: ElementTarget): (rows: THREE.Texture) => void {
  let bound: THREE.Texture | null = null;
  draw.buffers.get(element.buffer)!.readEachDraw(() => bound);
  return (rows) => {
    bound = rows;
  };
}

function particleLayoutOf(layout: Layout): ParticleLayout {
  return { stride: layout.size / 4, offsets: wordOffsets(layout) };
}

/** Frees the programs, the row textures and the parameter textures of `particles`. */
export function disposeParticles(particles: TranspiledParticles): void {
  for (const draw of [particles.draw, particles.emissionCapture]) if (draw) disposeDraw(draw);
  for (const parameter of particles.parameters.values()) parameter.dispose?.();
}

function disposeDraw({ mesh, buffers }: ComputeDraw): void {
  mesh.geometry.dispose();
  mesh.material.dispose();
  for (const buffer of buffers.values()) buffer.texture.dispose();
}
