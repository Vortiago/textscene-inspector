import type { EnumValue } from '../classdb/enumNames.js';
import { stripEdges } from '../string/string.js';
/**
 * The shader language's reading of a shader's type, which picks the shader's mode
 * (`servers/rendering/shader_language.cpp:11223-11302`, `scene/resources/shader.cpp:111-123`).
 */

/** `Shader::Mode` (`scene/resources/shader.h:45-51`), the values `VisualShader.mode` stores. */
export const ShaderMode = {
  SPATIAL: 0,
  CANVAS_ITEM: 1,
  PARTICLES: 2,
  SKY: 3,
  FOG: 4,
} as const;

/** The mode each `shader_type` names. Any other type runs spatial (`scene/resources/shader.cpp:113-123`). */
const SHADER_MODE_BY_TYPE: ReadonlyMap<string, EnumValue<typeof ShaderMode>> = new Map([
  ['canvas_item', ShaderMode.CANVAS_ITEM],
  ['particles', ShaderMode.PARTICLES],
  ['sky', ShaderMode.SKY],
  ['fog', ShaderMode.FOG],
]);

/** Characters at or below a space end an identifier (`shader_language.cpp:11279`). */
const LAST_SEPARATOR_CODE = 32;

/**
 * Where the first identifier starts, past the leading comments and whitespace. A comment that runs
 * to the end of the code gives 0, the start of the code (`shader_language.cpp:11223-11268`).
 */
function firstIdentifierIndex(code: string): number {
  let index = 0;
  for (;;) {
    if (code.startsWith('//', index)) {
      const end = code.indexOf('\n', index + 2);
      if (end < 0) return 0;
      index = end + 1;
    } else if (code.startsWith('/*', index)) {
      const end = code.indexOf('*/', index + 2);
      if (end < 0) return 0;
      index = end + 2;
    } else if (index < code.length && ' \t\r\n'.includes(code[index]!)) {
      index++;
    } else {
      return index;
    }
  }
}

/**
 * The type `shader_type <type>;` names at the start of `code`, or `''` where the code opens with
 * anything else (`ShaderLanguage::get_shader_type`, `shader_language.cpp:11270-11302`).
 */
function shaderTypeOf(code: string): string {
  let isReadingType = false;
  let identifier = '';
  for (let i = firstIdentifierIndex(code); i < code.length; i++) {
    const char = code[i]!;
    if (char === ';') break;
    if (char.charCodeAt(0) > LAST_SEPARATOR_CODE) {
      identifier += char;
    } else if (identifier !== '') {
      if (isReadingType) return identifier;
      if (identifier !== 'shader_type') return '';
      isReadingType = true;
      identifier = '';
    }
  }
  return isReadingType ? identifier : '';
}

/** A preprocessor directive's line: `#` with only space before it (`shader_preprocessor.cpp:1302-1308`). */
const DIRECTIVE_LINE = /^[ \t]*#.*$/gm;

/**
 * The mode a Shader with `code` runs in. Godot reads the type after the preprocessor
 * (`scene/resources/shader.cpp:91-111`), whose output keeps no directive line. This drops those
 * lines but expands no macro or include, so a type an include or a macro writes reads as spatial.
 */
export function shaderModeOf(code: string): EnumValue<typeof ShaderMode> {
  return SHADER_MODE_BY_TYPE.get(shaderTypeOf(code.replace(DIRECTIVE_LINE, ''))) ?? ShaderMode.SPATIAL;
}

const RENDERER_DEFINES = new Set([
  'CURRENT_RENDERER',
  'RENDERER_COMPATIBILITY',
  'RENDERER_MOBILE',
  'RENDERER_FORWARD_PLUS',
]);
// Tokenizer::get_identifier uses is_whitespace (char_utils.h:121), also recognizing U+200B.
const DIRECTIVE =
  /^#(define|undef|pragma)[\p{White_Space}\u200b]+([A-Za-z_]\w*)(?=[\p{White_Space}\u200b(),;]|$)([^\n]*)$/u;
const FUNCTION_PARAMETERS =
  /^\([\p{White_Space}\u200b]*[A-Za-z_]\w*(?:[ \t]*,[\p{White_Space}\u200b]*[A-Za-z_]\w*)*[ \t]*\)/u;

// shader.cpp:54-59 allocates a handle only when the shader preprocessor leaves code.
export function shaderHasRid(code: string): boolean {
  let invalidComment = false;
  const stripped = code.replace(
    /"[^"]*"?|\/\/[^\n]*|\/\*([\s\S]*?)(\*\/|$)|\*\//g,
    (token, body: string | undefined, end: string | undefined) => {
      if (token.startsWith('"')) return token;
      if (token.startsWith('//')) return '';
      if (end !== '*/') invalidComment = true;
      return body?.replace(/[^\n]+/g, '') ?? '';
    }
  );
  if (invalidComment) return true;
  if (!stripped.startsWith('#')) return stripped.length > 0;

  // shader_preprocessor.cpp:1283-1293 emits a consumed directive newline on the next token.
  const line = stripped.replace(/\\\n/g, '').replace(/\n$/, '');
  const directive = DIRECTIVE.exec(line);
  if (!directive || line.includes('\n')) return true;
  const [, kind, label, tail] = directive;
  if (kind === 'pragma') return label !== 'disable_preprocessor' || stripEdges(tail!) !== '';
  if (RENDERER_DEFINES.has(label!)) return true;
  if (kind === 'undef') return stripEdges(tail!) !== '';

  let body = tail!;
  if (body.startsWith('(')) {
    const parameters = FUNCTION_PARAMETERS.exec(body);
    if (!parameters) return true;
    body = body.slice(parameters[0].length);
  }
  const replacement = stripEdges(body);
  return replacement.startsWith('##') || replacement.endsWith('##');
}

/** Godot matches no built-in overload of more arguments (`shader_language.cpp:3627`). */
export const SHADER_MAX_BUILTIN_ARGUMENTS = 4;

/** Longest first, from the character switch of `_get_token` (`shader_language.cpp:412-708`). */
export const SHADER_SYMBOLS: readonly (readonly [string, string])[] = [
  ['<<=', 'TK_OP_ASSIGN_SHIFT_LEFT'],
  ['>>=', 'TK_OP_ASSIGN_SHIFT_RIGHT'],
  ['/=', 'TK_OP_ASSIGN_DIV'],
  ['==', 'TK_OP_EQUAL'],
  ['<=', 'TK_OP_LESS_EQUAL'],
  ['<<', 'TK_OP_SHIFT_LEFT'],
  ['>=', 'TK_OP_GREATER_EQUAL'],
  ['>>', 'TK_OP_SHIFT_RIGHT'],
  ['!=', 'TK_OP_NOT_EQUAL'],
  ['^=', 'TK_OP_ASSIGN_BIT_XOR'],
  ['&=', 'TK_OP_ASSIGN_BIT_AND'],
  ['&&', 'TK_OP_AND'],
  ['|=', 'TK_OP_ASSIGN_BIT_OR'],
  ['||', 'TK_OP_OR'],
  ['*=', 'TK_OP_ASSIGN_MUL'],
  ['+=', 'TK_OP_ASSIGN_ADD'],
  ['++', 'TK_OP_INCREMENT'],
  ['-=', 'TK_OP_ASSIGN_SUB'],
  ['--', 'TK_OP_DECREMENT'],
  ['%=', 'TK_OP_ASSIGN_MOD'],
  ['/', 'TK_OP_DIV'],
  ['=', 'TK_OP_ASSIGN'],
  ['<', 'TK_OP_LESS'],
  ['>', 'TK_OP_GREATER'],
  ['!', 'TK_OP_NOT'],
  ['{', 'TK_CURLY_BRACKET_OPEN'],
  ['}', 'TK_CURLY_BRACKET_CLOSE'],
  ['[', 'TK_BRACKET_OPEN'],
  [']', 'TK_BRACKET_CLOSE'],
  ['(', 'TK_PARENTHESIS_OPEN'],
  [')', 'TK_PARENTHESIS_CLOSE'],
  [',', 'TK_COMMA'],
  [';', 'TK_SEMICOLON'],
  ['?', 'TK_QUESTION'],
  [':', 'TK_COLON'],
  ['^', 'TK_OP_BIT_XOR'],
  ['~', 'TK_OP_BIT_INVERT'],
  ['&', 'TK_OP_BIT_AND'],
  ['|', 'TK_OP_BIT_OR'],
  ['*', 'TK_OP_MUL'],
  ['+', 'TK_OP_ADD'],
  ['-', 'TK_OP_SUB'],
  ['%', 'TK_OP_MOD'],
];

/** Godot warns past this block size (`shader_language.cpp:9220`). */
export const SHADER_UNIFORM_BLOCK_BYTES_AT_MOST = 65536;

/** The built-in whose texture calls Godot's compiler writes as octmap reads (`shader_compiler.cpp:1320`). */
export const SHADER_BUILTIN_RADIANCE = 'RADIANCE';

/** The 51st pass fails even when it expands nothing (`shader_preprocessor.cpp:1019`). */
export const SHADER_PREPROCESSOR_PASSES_AT_MOST = 50;

/** The deepest include (`shader_preprocessor.cpp:752`). */
export const SHADER_PREPROCESSOR_INCLUDE_DEPTH_AT_MOST = 25;

/** The value of each `RENDERER_*` define the preprocessor sets (`shader_preprocessor.cpp:1353`). */
export const SHADER_PREPROCESSOR_RENDERERS = {
  gl_compatibility: '0',
  mobile: '1',
  forward_plus: '2',
} as const;

/** A `bvec`'s flags, from the hint string of `uniform_to_property_info` (`shader_language.cpp:4880`). */
export const SHADER_LANGUAGE_BVEC_FLAGS: Readonly<Record<string, number>> = { bvec2: 1, bvec3: 2, bvec4: 3 };
