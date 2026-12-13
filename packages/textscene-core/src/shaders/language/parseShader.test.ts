import { describe, expect, it } from 'vitest';
import { parsedShader, shaderCode, shaderSource } from './parseShader.js';
import { ShadingLanguageError } from './shadingLanguageError.js';

const SPATIAL = 'shader_type spatial;\n';

describe('shaderCode', () => {
  it('preprocesses the text', () => {
    expect(shaderCode('#define K 2.0\nK')).toBe('\n 2.0 ');
  });

  it('gives a text the preprocessor refuses as it is', () => {
    expect(shaderCode('#nope\nx')).toBe('#nope\nx');
  });
});

describe('parsedShader', () => {
  it('shares syntax when several materials read the same expanded text', () => {
    const source = SPATIAL + 'uniform float bands = 7.0;';
    const first = parsedShader(source);
    parsedShader('shader_type canvas_item;');
    expect(parsedShader(source).tree).toBe(first.tree);
    expect(parsedShader(SPATIAL + 'uniform float bands = 6.0;').tree.uniforms[0]!.defaultValue).toEqual([6]);
  });

  it('reads the current include each time, including deletion and recovery', () => {
    const source = SPATIAL + '#include "bands.gdshaderinc"';
    let code: string | undefined = 'uniform float bands = 7.0;';
    const options = {
      file: 'res://wave.gdshader',
      readInclude: (path: string) => (code === undefined ? undefined : { path, code }),
    };
    const first = parsedShader(source, options);
    expect(parsedShader(source, options).tree).toBe(first.tree);
    code = 'uniform float bands = 8.0;';
    expect(parsedShader(source, options).tree.uniforms[0]!.defaultValue).toEqual([8]);
    code = undefined;
    expect(() => parsedShader(source, options)).toThrow(ShadingLanguageError);
    code = 'uniform float bands = 7.0;';
    expect(parsedShader(source, options).tree.uniforms[0]!.defaultValue).toEqual([7]);
  });

  it('keeps file positions and the renderer and context limits of the current request', () => {
    const source = SPATIAL + 'varying vec4 v[20];';
    const options = { file: 'a.gdshader', renderingMethod: 'gl_compatibility', glVaryings: 20 };
    expect(parsedShader(source, options).tree.headPosition?.file).toBe('a.gdshader');
    const other = { ...options, file: 'b.gdshader' };
    expect(parsedShader(source, other).tree.headPosition?.file).toBe('b.gdshader');
    expect(() => parsedShader(source, { ...other, glVaryings: 19 })).toThrow(/Too many varyings/);
    expect(() => parsedShader(source, { ...other, renderingMethod: 'forward_plus' })).toThrow(
      /Too many varyings/
    );
  });

  it('gives the preprocessed text beside its tree', () => {
    const { code, tree } = parsedShader(`#define TYPE spatial\nshader_type TYPE;`);
    expect([code, tree.shaderType]).toEqual(['\nshader_type  spatial ;', 'spatial']);
  });

  it('releases old edits and skips retaining a large parse', () => {
    const source = SPATIAL + 'uniform int revision = 1;';
    const first = parsedShader(source);
    for (let version = 2; version <= 20; version++) {
      parsedShader(SPATIAL + `uniform int revision = ${version};`);
    }
    expect(parsedShader(source).tree).not.toBe(first.tree);
    const large = SPATIAL + '\n'.repeat(20_000) + 'uniform int revision = 1;';
    expect(parsedShader(large).tree).not.toBe(parsedShader(large).tree);
  });

  it('reads an include through the reader it is given', () => {
    const readInclude = (path: string) => ({ path, code: 'shader_type spatial;' });
    expect(parsedShader('#include "a.gdshaderinc"', { file: 'res://s.gdshader', readInclude }).code).toBe(
      '@@>res://a.gdshaderinc\nshader_type spatial;\n@@<res://a.gdshaderinc\n'
    );
  });

  it('lets the compiler refuse the first # of a text the preprocessor refuses', () => {
    expect(() => parsedShader(`${SPATIAL}#nope`)).toThrow(ShadingLanguageError);
  });

  it('throws the parser error of a text it cannot parse', () => {
    expect(() => parsedShader('shader_type')).toThrow(ShadingLanguageError);
  });

  it('names the file in the positions', () => {
    expect(() => parsedShader('shader_type', { file: 'res://s.gdshader' })).toThrow(/^res:\/\/s\.gdshader:/);
  });

  it('parses an empty text to a tree with no shader type and no functions', () => {
    const { tree } = parsedShader('');
    expect([tree.shaderType, tree.functions]).toEqual([undefined, []]);
  });
});

describe('shaderSource', () => {
  it('gives the preprocessed text with its file, which a translator fault names', () => {
    expect(shaderSource(parsedShader(`#define K 2.0\n${SPATIAL}`), 'res://tint.gdshader')).toEqual({
      text: `\n${SPATIAL}`,
      file: 'res://tint.gdshader',
    });
  });
});
