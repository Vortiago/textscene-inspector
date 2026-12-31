import type { ShaderRefusal } from '../fault/shaderRefusal.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { shaderSamplers, type ShaderSampler } from '../uniforms/shaderSamplers.js';
import { buildCanvasItem, type CanvasItemOptions } from './transpileCanvas.js';

export type CanvasCompile =
  | (ReturnType<typeof buildCanvasItem> & { readonly samplers: Readonly<Record<string, ShaderSampler>> })
  | { readonly refusal: ShaderRefusal }
  /** A defect, which is no refusal of the text. */
  | { readonly failure: unknown };

/** The material of `code`, or why it draws none: the parse, the checks or the link refuse it. */
export function compileCanvas(code: string, options: CanvasItemOptions): CanvasCompile {
  const { usesLinearColors = false } = options;
  try {
    const built = buildCanvasItem(code, options);
    const declarations = [...built.item.parameters.values()].map((parameter) => parameter.declaration);
    return { ...built, samplers: shaderSamplers(declarations, { usesLinearColors }) };
  } catch (error) {
    return error instanceof ShadingLanguageError ? { refusal: error } : { failure: error };
  }
}
