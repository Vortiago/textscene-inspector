import { unquoteString } from '../../../parser/utils';
import type { ResourceKind } from '../../reading';

/** @canonical The cheap include check before reading a shader's files */
export function mayIncludeFile(code: string): boolean {
  return code.includes('#') && code.includes('"');
}

/** A preprocessor expression that can call a decoder must name decompress. */
export function mayDecompress(code: string): boolean {
  return code.includes('decompress');
}

/** The text of a Shader, from its `code` or from a `.gdshader` file, which loads as a Shader. */
export const SHADER_CODE: ResourceKind<string> = {
  name: 'ShaderCode',
  accepts: (type) => type === 'Shader',
  decode: ({ properties }) => shaderCodeOf(properties),
};

/** The code with Godot's string escapes decoded (`variant_parser.cpp:299-351`). */
export function shaderCodeOf(properties: Readonly<Record<string, string>>): string {
  return unquoteString(properties['code'] ?? '""');
}
