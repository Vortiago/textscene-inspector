import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from './parseTemplate.js';
import { preprocess } from './preprocess.js';
import { printTemplateStage } from './printTemplate.js';
import { withSquareMatrices } from './squareMatrices.js';
import type { GlobalNode } from './templateTree.js';
import { variantLines } from './variant.js';
import type { Expression } from '../language/shaderTree.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

/** The printed lines of `text` after the rewrite, without the defines Godot adds to every variant. */
function squared(text: string): string {
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  const stage = parseTemplateStage('fragment', preprocess(variantLines(lines, NO_DEFINES)));
  return printTemplateStage(withSquareMatrices(stage))
    .split('\n')
    .filter((line) => line.trim() !== '')
    .join('\n');
}

const inMain = (body: string) => squared(`void main() {\n${body}\n}`);

/** The global `F` of `value` after the rewrite, `value` being a node the parser does not make. */
function squaredConstant(value: object): unknown {
  const lines = [{ text: 'mat2x3 F = mat2x3(1.0);', file: 't.glsl', line: 1 }];
  const stage = parseTemplateStage('fragment', preprocess(variantLines(lines, NO_DEFINES)));
  const [global] = stage.declarations as [GlobalNode];
  const declarator = {
    ...global.declarators[0]!,
    value: { ...value, position: global.position } as Expression,
  };
  const held = withSquareMatrices({ ...stage, declarations: [{ ...global, declarators: [declarator] }] });
  return (held.declarations[0] as GlobalNode).declarators[0]!.value;
}

describe('withSquareMatrices', () => {
  it('holds a mat3x4 struct member as a mat4', () => {
    expect(squared('struct S {\n\tmat3x4 m;\n};')).toContain('\tmat4 m;');
  });

  it('holds a mat3x4 parameter and local as a mat4', () => {
    const printed = squared('void f(in mat3x4 m) {\n\tmat3x4 n = m;\n}');
    expect(printed).toContain('void f(in mat4 m)');
    expect(printed).toContain('mat4 n = m;');
  });

  it('gives a mat3x4 times a vec3 the vec3 with a zero lane, which the zero column takes', () => {
    expect(inMain('mat3x4 m;\nvec3 v;\nvec4 r = m * v;')).toContain('vec4 r = (m * vec4(v, 0.0));');
  });

  it('keeps the rows of a mat4x3 times a vec4, as its zero row gives a fourth lane of zero', () => {
    expect(inMain('mat4x3 m;\nvec4 v;\nvec3 r = m * v;')).toContain('vec3 r = (m * v).xyz;');
  });

  it('gives a vec4 times a mat3x4 the three lanes of its three columns', () => {
    expect(inMain('mat3x4 m;\nvec4 v;\nvec3 r = v * m;')).toContain('vec3 r = (v * m).xyz;');
  });

  it('gives a mat4x3 times a mat3x4 the upper-left mat3 of the product of their squares', () => {
    expect(inMain('mat4x3 a;\nmat3x4 b;\nmat3 r = a * b;')).toContain('mat3 r = mat3((a * b));');
  });

  it('reads a column of a mat4x3 as its three rows', () => {
    expect(inMain('mat4x3 m;\nvec3 c = m[1];')).toContain('vec3 c = (m[1]).xyz;');
  });

  it('builds a mat3x4 of columns with a zero column after them', () => {
    expect(inMain('vec4 a;\nmat3x4 m = mat3x4(a, a, a);')).toContain('mat4 m = mat4(a, a, a, vec4(0.0));');
  });

  it('fills a mat4 of a mat3x4 from the identity where the mat3x4 has no column', () => {
    expect(inMain('mat3x4 t;\nmat4 m = mat4(t);')).toContain('vec4(0.0, 0.0, 0.0, 1.0))');
  });

  it('fills a mat3x4 of a mat3 from the identity where the mat3 has no row', () => {
    expect(inMain('mat3 t;\nmat3x4 m = mat3x4(t);')).toContain('vec4((t[0]).x, (t[0]).y, (t[0]).z, 0.0)');
  });

  it('builds a mat4x3 of columns, each with a zero row', () => {
    expect(inMain('vec3 a;\nmat4x3 m = mat4x3(a, a, a, a);')).toContain(
      'mat4 m = mat4(vec4(a, 0.0), vec4(a, 0.0), vec4(a, 0.0), vec4(a, 0.0));'
    );
  });

  it('puts one scalar on the diagonal of a mat2x3 and zeros elsewhere', () => {
    expect(inMain('float s;\nmat2x3 m = mat2x3(s);')).toContain(
      'mat3 m = mat3(vec3(s, 0.0, 0.0), vec3(0.0, s, 0.0), vec3(0.0));'
    );
  });

  it('puts one scalar on the diagonal of a mat4x3 as far as it has rows', () => {
    expect(inMain('float s;\nmat4x3 m = mat4x3(s);')).toContain(
      'mat4 m = mat4(vec4(s, 0.0, 0.0, 0.0), vec4(0.0, s, 0.0, 0.0), vec4(0.0, 0.0, s, 0.0), vec4(0.0));'
    );
  });

  it('fills the columns of a mat2x3 from six scalars in order', () => {
    expect(inMain('mat2x3 m = mat2x3(1.0, 2.0, 3.0, 4.0, 5.0, 6.0);')).toContain(
      'mat3 m = mat3(vec3(1.0, 2.0, 3.0), vec3(4.0, 5.0, 6.0), vec3(0.0));'
    );
  });

  it('fills a column from a vector and then scalars', () => {
    expect(inMain('vec3 a;\nfloat b;\nmat2x3 m = mat2x3(a, b, b, b);')).toContain(
      'mat3 m = mat3(a, vec3(b, b, b), vec3(0.0));'
    );
  });

  it('splits a vector over the columns it fills', () => {
    expect(inMain('vec4 v;\nvec2 w;\nmat3x2 m = mat3x2(v, w);')).toContain(
      'mat3 m = mat3(vec3(v.xy, 0.0), vec3(v.zw, 0.0), vec3(w, 0.0));'
    );
  });

  it('drops the lanes of the last argument that the matrix has no place for', () => {
    expect(inMain('vec4 a;\nvec4 b;\nmat2x3 m = mat2x3(a, b);')).toContain(
      'mat3 m = mat3(a.xyz, vec3(a.w, b.xy), vec3(0.0));'
    );
  });

  it('lays a constant of a mat2x3 out as the lanes of its mat3', () => {
    const constant = { kind: 'constant', type: 'mat2x3', values: [1, 2, 3, 4, 5, 6] };
    expect(squaredConstant(constant)).toMatchObject({
      type: 'mat3',
      values: [1, 2, 3, 4, 5, 6, 0, 0, 0],
    });
  });

  it('lays a constant of a mat3x2 out with a zero row in each column', () => {
    const constant = { kind: 'constant', type: 'mat3x2', values: [1, 2, 3, 4, 5, 6] };
    expect(squaredConstant(constant)).toMatchObject({
      type: 'mat3',
      values: [1, 2, 0, 3, 4, 0, 5, 6, 0],
    });
  });

  it('squares the value of a global constant', () => {
    expect(squared('const mat2x3 F = mat2x3(2.0);')).toContain(
      'const mat3 F = mat3(vec3(2.0, 0.0, 0.0), vec3(0.0, 2.0, 0.0), vec3(0.0));'
    );
  });

  it.each(['m + 1.0', 'm - 1.0', '1.0 - m', 'm * s', 's * m', 'm / s', 'm / m'])(
    'zeroes the padding of %s, which it can make non-zero',
    (expression) => {
      const printed = inMain(`mat2x3 m;\nfloat s;\nmat2x3 r = ${expression};`);
      expect(printed).toContain(`mat3 r = textscene_squarePadded2x3((${expression}));`);
    }
  );

  it('zeroes the padding row of each column of a mat3x2 in its padding function', () => {
    expect(inMain('mat3x2 m;\nfloat s;\nmat3x2 r = m / s;')).toContain(
      'mat3 textscene_squarePadded3x2(in mat3 m) {\n\treturn mat3(vec3((m[0]).xy, 0.0), vec3((m[1]).xy, 0.0), vec3((m[2]).xy, 0.0));'
    );
  });

  it('pads a chain of operations once for each, not once for each column', () => {
    expect(inMain('mat4x3 m;\nmat4x3 r = ((m * 2.0) * 3.0) * 4.0;')).toContain(
      'mat4 r = textscene_squarePadded4x3((textscene_squarePadded4x3((textscene_squarePadded4x3((m * 2.0)) * 3.0)) * 4.0));'
    );
  });

  it('leaves the sum, difference and negation of two matrices as they are', () => {
    const printed = inMain('mat2x3 m;\nmat2x3 a = m + m;\nmat2x3 b = m - m;\nmat2x3 c = -m;');
    expect(printed).toContain('mat3 a = (m + m);');
    expect(printed).toContain('mat3 b = (m - m);');
    expect(printed).toContain('mat3 c = -(m);');
  });

  it.each([
    ['m += 1.0', 'm + 1.0'],
    ['m -= 1.0', 'm - 1.0'],
    ['m *= s', 'm * s'],
    ['m /= s', 'm / s'],
    ['m /= m', 'm / m'],
  ])('assigns %s with its padding zeroed again', (statement, value) => {
    const printed = inMain(`mat2x3 m;\nfloat s;\n${statement};`);
    expect(printed).toContain(`(m = textscene_squarePadded2x3((${value})));`);
  });

  it('leaves a compound sum of two matrices as it is', () => {
    expect(inMain('mat2x3 m;\nm += m;')).toContain('(m += m);');
  });

  it('multiplies a mat2x3 by a mat2 as two mat3, and pads the product, which an infinity can fill', () => {
    expect(inMain('mat2x3 m;\nmat2 n;\nmat2x3 r = m * n;')).toContain(
      'mat3 r = textscene_squarePadded2x3((m * mat3(n)));'
    );
  });

  it('assigns a product into a mat2x3 as the product of two mat3', () => {
    expect(inMain('mat2x3 m;\nmat2 n;\nm *= n;')).toContain(
      '(m = textscene_squarePadded2x3((m * mat3(n))));'
    );
  });

  it('refuses an increment of a non-square matrix, whose zeros it would break', () => {
    expect(() => inMain('mat2x3 m;\nm++;')).toThrow(
      'expected a ++ or -- of a vector or a square matrix, got mat2x3'
    );
  });

  it('transposes the square of a mat2x3, whose zeros stay zeros', () => {
    expect(inMain('mat2x3 m;\nmat3x2 t = transpose(m);')).toContain('mat3 t = transpose(m);');
  });

  it('multiplies two mat3x2 component by component', () => {
    expect(inMain('mat3x2 a;\nmat3x2 b;\nmat3x2 r = matrixCompMult(a, b);')).toContain(
      'mat3 r = matrixCompMult(a, b);'
    );
  });

  it('builds an outer product of its columns, so an infinite lane puts no NaN in the padding', () => {
    const printed = inMain('vec3 c;\nvec2 r;\nmat2x3 m = outerProduct(c, r);');
    expect(printed).not.toContain('outerProduct');
    expect(printed).toContain('(c * r.x)');
    expect(printed).toContain('(c * r.y)');
  });

  it('refuses to repeat an operand that writes, such as a call of a template function', () => {
    expect(() =>
      squared('float next() {\n\treturn 1.0;\n}\nvoid main() {\n\tmat2x3 m = mat2x3(next());\n}')
    ).toThrow('evaluates next() more than once');
  });

  it('repeats a call of ldexp, which only reads its exponent', () => {
    expect(inMain('int e;\nfloat x;\nmat2x3 m = mat2x3(ldexp(x, e));')).toContain(
      'mat3 m = mat3(vec3(ldexp(x, e), 0.0, 0.0), vec3(0.0, ldexp(x, e), 0.0), vec3(0.0));'
    );
  });

  it('refuses a compound assignment whose target index writes', () => {
    expect(() => inMain('mat2x3 m[2];\nint i = 0;\nm[i++] += 1.0;')).toThrow('more than once');
  });

  it('leaves a call of a function of the template to its squared types', () => {
    const printed = squared(
      'mat2x3 twice(mat2x3 m) {\n\treturn m;\n}\nvoid main() {\n\tmat2x3 m;\n\ttwice(m);\n}'
    );
    expect(printed).toContain('mat3 twice(in mat3 m)');
  });

  it('writes a column of a mat3x2 as a vec3 with a zero lane', () => {
    expect(inMain('mat3x2 m;\nvec2 v;\nm[1] = v;')).toContain('(m[1] = vec3(v, 0.0));');
  });

  it('adds to a column of a mat3x2 in its rows and pads the sum', () => {
    expect(inMain('mat3x2 m;\nvec2 v;\nm[1] += v;')).toContain('(m[1] = vec3(((m[1]).xy + v), 0.0));');
  });

  it('scales a column of a mat3x2 in its rows and pads the product', () => {
    expect(inMain('mat3x2 m;\nm[1] *= 2.0;')).toContain('(m[1] = vec3(((m[1]).xy * 2.0), 0.0));');
  });

  it('writes a column of a mat2x3 as it is', () => {
    expect(inMain('mat2x3 m;\nvec3 v;\nm[1] = v;')).toContain('(m[1] = v);');
  });

  it('reads and writes a lane of a column of a mat3x2 through the whole column', () => {
    const printed = inMain('mat3x2 m;\nm[1][0] = 2.0;\nfloat x = m[1][0];\nm[2].y = x;');
    expect(printed).toContain('((m[1])[0] = 2.0);');
    expect(printed).toContain('float x = (m[1])[0];');
    expect(printed).toContain('((m[2]).y = x);');
  });

  it('compares two mat2x3 as two mat3', () => {
    expect(inMain('mat2x3 a;\nbool same = a == a;')).toContain('bool same = (a == a);');
  });
});
