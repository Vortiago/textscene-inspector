import type { ShaderRefusal } from '../fault/shaderRefusal.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { shaderSamplers, type ShaderSampler } from '../uniforms/shaderSamplers.js';
import { transpileParticles, type ParticlesOptions, type TranspiledParticles } from './transpileParticles.js';

export type ParticlesCompile =
  | { readonly particles: TranspiledParticles; readonly samplers: Readonly<Record<string, ShaderSampler>> }
  | { readonly refusal: ShaderRefusal }
  /** A defect, which is no refusal of the text. */
  | { readonly failure: unknown };

/** The step of `code`, or why it steps none: the parse, the checks or the link refuse it. */
export function compileParticles(code: string, options: ParticlesOptions): ParticlesCompile {
  try {
    const particles = transpileParticles(code, options);
    const declarations = [...particles.parameters.values()].map((parameter) => parameter.declaration);
    return { particles, samplers: shaderSamplers(declarations, { usesLinearColors: true }) };
  } catch (error) {
    return error instanceof ShadingLanguageError ? { refusal: error } : { failure: error };
  }
}
