import type { CallNode, Expression, FunctionNode, VariableNode } from '../language/shaderTree.js';
import { everyExpression, everyExpressionIn, isCall } from '../language/treeWalk.js';
import { namedRow } from './glslRows.js';
import type { GlslShape } from './glslTypes.js';
import { columnOf, lanesOf, matrixOf, padded, vectorOf, zero } from './squareBuilders.js';
import { sideOf } from './squareShapes.js';
import type { TemplateDeclaration } from './templateTree.js';

/** Godot's templates name no function with this prefix. */
const PREFIX = 'textscene_squarePadded';

const nameOf = (shape: GlslShape) => `${PREFIX}${shape.columns}x${shape.rows}`;

/** `matrix` with its padding zero again, as a call: inline columns would copy `matrix` once per column. */
export function zeroPadded(matrix: Expression, shape: GlslShape): CallNode {
  const name = nameOf(shape);
  return {
    kind: 'operator',
    op: 'OP_CALL',
    row: namedRow('OP_CALL'),
    function: name,
    rname: name,
    qualifiers: ['in'],
    type: matrix.type,
    operands: [matrix],
    position: matrix.position,
  };
}

/** `declarations` after the padding function of each shape they call, so each call finds its function. */
export function withPaddingFunctions(declarations: readonly TemplateDeclaration[]): TemplateDeclaration[] {
  const shapes = new Map<string, GlslShape>();
  for (const expression of declaredExpressions(declarations))
    if (isCall(expression) && expression.function.startsWith(PREFIX))
      shapes.set(expression.function, shapeOfName(expression.function));
  return [...[...shapes.values()].map(paddingFunction), ...declarations];
}

function* declaredExpressions(declarations: readonly TemplateDeclaration[]): Generator<Expression> {
  for (const declaration of declarations) {
    if (declaration.kind === 'function') yield* everyExpressionIn(declaration.body);
    if (declaration.kind !== 'global') continue;
    for (const { value } of declaration.declarators) if (value) yield* everyExpression(value);
  }
}

function shapeOfName(name: string): GlslShape {
  const [columns, rows] = name.slice(PREFIX.length).split('x').map(Number) as [number, number];
  return { scalar: 'float', columns, rows };
}

function paddingFunction(shape: GlslShape): FunctionNode {
  const name = nameOf(shape);
  const side = sideOf(shape);
  const position = { file: '', line: 1, column: 1 };
  const matrix: VariableNode = { kind: 'variable', type: `mat${side}`, name: 'm', position };
  const columns = Array.from({ length: shape.columns }, (_, column) =>
    padded(lanesOf(columnOf(matrix, column), shape.rows), side)
  );
  const zeroColumn = vectorOf(side, [zero(matrix)]);
  const value = matrixOf(side, [
    ...columns,
    ...Array.from({ length: side - shape.columns }, () => zeroColumn),
  ]);
  return {
    kind: 'function',
    name,
    rname: name,
    returnType: matrix.type,
    arguments: [{ name: 'm', type: matrix.type, qualifier: 'in', position }],
    body: {
      kind: 'block',
      statements: [
        { kind: 'control flow', flow: 'FLOW_OP_RETURN', expressions: [value], blocks: [], position },
      ],
      position,
    },
    position,
  };
}
