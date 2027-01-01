import type { ShaderRefusal } from '../fault/shaderRefusal.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { shaderSamplers, type ShaderSampler } from '../uniforms/shaderSamplers.js';
import { transpileFog, type FogOptions, type TranspiledFog } from './transpileFog.js';

export type FogCompile =
  | { readonly fog: TranspiledFog; readonly samplers: Readonly<Record<string, ShaderSampler>> }
  | { readonly refusal: ShaderRefusal }
  /** A defect, which is no refusal of the text. */
  | { readonly failure: unknown };

/** The density pass of `code`, or why it draws none: the parse, the checks or the link refuse it. */
export function compileFog(code: string, options: FogOptions): FogCompile {
  try {
    const fog = transpileFog(code, options);
    const declarations = [...fog.parameters.values()].map((parameter) => parameter.declaration);
    return { fog, samplers: shaderSamplers(declarations, { usesLinearColors: true }) };
  } catch (error) {
    return error instanceof ShadingLanguageError ? { refusal: error } : { failure: error };
  }
}
