import { describe, expect, it } from 'vitest';
import { printExpression } from '../language/printer.js';
import type { Expression, FunctionNode } from '../language/shaderTree.js';
import { glslShapeOf } from './glslTypes.js';
import { AT, variableOf } from './expressionNodes.testkit.js';
import { withPaddingFunctions, zeroPadded } from './squarePadding.js';
import type { GlobalNode, TemplateDeclaration } from './templateTree.js';

const shapeOf = (type: string) => {
  const shape = glslShapeOf(type);
  if (!shape) throw new Error(`expected a value type, got ${type}`);
  return shape;
};

const functionCalling = (name: string, ...calls: Expression[]): FunctionNode => ({
  kind: 'function',
  name,
  rname: name,
  returnType: 'void',
  arguments: [],
  body: { kind: 'block', statements: calls, position: AT },
  position: AT,
});

const squareOf = (type: string) => `mat${Math.max(shapeOf(type).columns, shapeOf(type).rows)}`;
const paddedCall = (type: string) => zeroPadded(variableOf('m', squareOf(type)), shapeOf(type));

const paddingFunctionsOf = (declarations: readonly TemplateDeclaration[]) =>
  withPaddingFunctions(declarations).filter(
    (declaration): declaration is FunctionNode =>
      declaration.kind === 'function' && declaration.name.startsWith('textscene_squarePadded')
  );

const returnedOf = (padding: FunctionNode) => {
  const statement = padding.body.statements[0];
  if (statement?.kind !== 'control flow') throw new Error(`expected a return, got ${statement?.kind}`);
  return printExpression(statement.expressions[0]!);
};

describe('zeroPadded', () => {
  it('calls the padding function of the shape with the matrix', () => {
    const call = paddedCall('mat2x3');
    expect(call.function).toBe('textscene_squarePadded2x3');
    expect(printExpression(call)).toBe('textscene_squarePadded2x3(m)');
  });

  it('gives the call the type of the matrix', () => {
    expect(paddedCall('mat3x2').type).toBe('mat3');
  });

  it('names each shape apart', () => {
    expect(paddedCall('mat2x3').function).not.toBe(paddedCall('mat3x2').function);
  });
});

describe('withPaddingFunctions', () => {
  it('puts the padding function of a called shape before the declarations', () => {
    const user = functionCalling('main', paddedCall('mat2x3'));
    const [padding] = paddingFunctionsOf([user]);
    expect(withPaddingFunctions([user])).toEqual([padding, user]);
    expect(padding).toMatchObject({ name: 'textscene_squarePadded2x3', returnType: 'mat3' });
  });

  it('keeps the columns of a matrix with more rows and zeroes the others', () => {
    const [padding] = paddingFunctionsOf([functionCalling('main', paddedCall('mat2x3'))]);
    expect(returnedOf(padding!)).toBe('mat3(m[0], m[1], vec3(0.0))');
  });

  it('keeps the rows of each column of a matrix with more columns and zeroes the others', () => {
    const [padding] = paddingFunctionsOf([functionCalling('main', paddedCall('mat3x2'))]);
    expect(returnedOf(padding!)).toBe(
      'mat3(vec3((m[0]).xy, 0.0), vec3((m[1]).xy, 0.0), vec3((m[2]).xy, 0.0))'
    );
  });

  it('makes one function for a shape that two calls name', () => {
    const user = functionCalling('main', paddedCall('mat2x3'), paddedCall('mat2x3'));
    expect(paddingFunctionsOf([user])).toHaveLength(1);
  });

  it('makes a function for each shape that is called', () => {
    const user = functionCalling('main', paddedCall('mat2x3'), paddedCall('mat3x2'));
    expect(paddingFunctionsOf([user]).map((padding) => padding.name)).toEqual([
      'textscene_squarePadded2x3',
      'textscene_squarePadded3x2',
    ]);
  });

  it('finds a call in the value of a global', () => {
    const global: GlobalNode = {
      kind: 'global',
      qualifiers: { layout: [], words: [] },
      type: 'mat3',
      declarators: [{ name: 'g', value: paddedCall('mat2x3'), position: AT }],
      position: AT,
    };
    expect(paddingFunctionsOf([global])).toHaveLength(1);
  });

  it('keeps the declarations when nothing calls a padding function', () => {
    const user = functionCalling('main', variableOf('v', 'vec3'));
    expect(withPaddingFunctions([user])).toEqual([user]);
  });

  it('keeps an empty list empty', () => {
    expect(withPaddingFunctions([])).toEqual([]);
  });
});
