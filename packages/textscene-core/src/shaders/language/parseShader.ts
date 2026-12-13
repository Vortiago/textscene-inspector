import { preprocess, type PreprocessOptions } from '../preprocessor/preprocessor.js';
import { PreprocessorError } from '../preprocessor/preprocessorError.js';
import { parse } from './parse.js';
import type { ShaderSource } from '../fault/translatorFault.js';
import type { ShaderNode } from './shaderTree.js';
import { tokenize } from './tokenizer.js';

export interface ShaderOptions extends PreprocessOptions {
  /** The varying slots of the GL context, which the compatibility renderer reads: see `glVaryingSlots`. */
  readonly glVaryings?: number;
}

export interface ParsedShader {
  /** The preprocessed text, which the tree's positions count in. */
  readonly code: string;
  readonly tree: ShaderNode;
}

interface ParsedText {
  readonly file: string;
  readonly method: ShaderOptions['renderingMethod'];
  readonly slots: number | undefined;
  readonly tree: ShaderNode;
}

// Nearby surfaces often use one text. Bound how much syntax an edit can leave behind.
const KEPT_TEXTS = 8;
const KEPT_LENGTH = 16 * 1024;
const syntaxByCode = new Map<string, ParsedText>();

// A refused text goes to the compiler as it is, which refuses its first `#` (shader.cpp:91).
export function shaderCode(source: string, options: ShaderOptions = {}): string {
  try {
    return preprocess(source, options);
  } catch (error) {
    if (error instanceof PreprocessorError) return source;
    throw error;
  }
}

/** Re-read includes on every request. Only the immutable tree of the expanded text can be shared. */
export function parsedShader(source: string, options: ShaderOptions = {}): ParsedShader {
  const code = shaderCode(source, options);
  const { file = '', renderingMethod: method, glVaryings: slots } = options;
  const previous = syntaxByCode.get(code);
  if (previous && previous.file === file && previous.method === method && previous.slots === slots)
    return { code, tree: previous.tree };
  const tree = parse(tokenize(code, file), method, slots);
  if (code.length + file.length <= KEPT_LENGTH) {
    syntaxByCode.set(code, { file, method, slots, tree });
    if (syntaxByCode.size > KEPT_TEXTS) syntaxByCode.delete(syntaxByCode.keys().next().value!);
  }
  return { code, tree };
}

/** The text a parse read, as a transpiled material names it in a translator fault. */
export const shaderSource = ({ code }: ParsedShader, file: string): ShaderSource => ({ text: code, file });
