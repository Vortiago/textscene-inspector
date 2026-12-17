import type {
  BlockNode,
  Expression,
  FunctionNode,
  OperatorNode,
  Statement,
  StructMember,
} from '../language/shaderTree.js';
import { withSubExpressions } from '../language/treeWalk.js';
import { squareArithmetic } from './squareArithmetic.js';
import { squareAssignment, squareStep } from './squareAssignments.js';
import { squareCall } from './squareCalls.js';
import { isShortColumn, squareIndex } from './squareColumns.js';
import { squareConstant, squareConstruction } from './squareConstruction.js';
import { squareOperator } from './squareOperator.js';
import { withPaddingFunctions } from './squarePadding.js';
import { nonSquareShape, sideOf, squareType } from './squareShapes.js';
import type { TemplateDeclaration, TemplateStageNode } from './templateTree.js';

/** TSL has no `mat3x4`: a zero-padded square keeps its zeros through each product, sum and transpose. */
export function withSquareMatrices(stage: TemplateStageNode): TemplateStageNode {
  return { ...stage, declarations: withPaddingFunctions(stage.declarations.map(squareDeclaration)) };
}

function squareDeclaration(declaration: TemplateDeclaration): TemplateDeclaration {
  switch (declaration.kind) {
    case 'struct':
      return { ...declaration, members: declaration.members.map(squareMember) };
    case 'interface block':
      return {
        ...declaration,
        members: declaration.members.map((member) =>
          member.kind === 'slot' ? member : squareMember(member)
        ),
      };
    case 'global':
      return {
        ...declaration,
        type: squareType(declaration.type),
        declarators: declaration.declarators.map((declarator) =>
          declarator.value ? { ...declarator, value: squareExpression(declarator.value) } : declarator
        ),
      };
    case 'prototype':
      return { ...declaration, function: squareSignature(declaration.function) };
    case 'function':
      return { ...squareSignature(declaration), body: squareBlock(declaration.body) };
    default:
      return declaration;
  }
}

const squareMember = <Member extends StructMember>(member: Member): Member => ({
  ...member,
  type: squareType(member.type),
});

function squareSignature<Signature extends Omit<FunctionNode, 'body' | 'kind'>>(
  signature: Signature
): Signature {
  return {
    ...signature,
    returnType: squareType(signature.returnType),
    arguments: signature.arguments.map(squareMember),
  };
}

function squareBlock(block: BlockNode): BlockNode {
  return { ...block, statements: block.statements.map(squareStatement) };
}

function squareStatement(statement: Statement): Statement {
  switch (statement.kind) {
    case 'block':
      return squareBlock(statement);
    case 'control flow':
      return {
        ...statement,
        expressions: statement.expressions.map(squareExpression),
        blocks: statement.blocks.map(squareBlock),
      };
    case 'declaration':
      return {
        ...statement,
        type: squareType(statement.type),
        declarators: statement.declarators.map((declarator) =>
          declarator.value ? { ...declarator, value: squareExpression(declarator.value) } : declarator
        ),
      };
    case 'slot':
      return statement;
    default:
      return squareExpression(statement);
  }
}

/** The parts are squared first, and the original's types say where the lanes go. */
function squareExpression(expression: Expression): Expression {
  const parts = squareParts(expression);
  if (parts.kind === 'constant') return squareConstant(parts);
  if (parts.kind !== 'operator') return { ...parts, type: squareType(parts.type) } as Expression;
  return squareOperation(expression as OperatorNode, parts);
}

function squareOperation(original: OperatorNode, parts: OperatorNode): Expression {
  switch (original.op) {
    case 'OP_INDEX':
      return squareIndex(original, parts);
    case 'OP_ADD':
    case 'OP_SUB':
    case 'OP_MUL':
    case 'OP_DIV':
      return squareArithmetic(original, parts);
    case 'OP_CONSTRUCT':
      return squareConstruction(original, parts);
    case 'OP_CALL':
      return squareCall(original, parts);
    case 'OP_INCREMENT':
    case 'OP_DECREMENT':
    case 'OP_POST_INCREMENT':
    case 'OP_POST_DECREMENT':
      return squareStep(original, parts);
    default:
      return original.op.startsWith('OP_ASSIGN')
        ? squareAssignment(original, parts)
        : squareOperator(original, parts);
  }
}

/** The sub-expressions squared, the one a lane or a write reaches into at the width of its square. */
function squareParts(expression: Expression): Expression {
  const reached = reachedInto(expression);
  return withSubExpressions(expression, (part) =>
    part === reached && isShortColumn(part) ? squareWholeColumn(part) : squareExpression(part)
  );
}

/** The operand that a swizzle, an index or an assignment reads or writes into. */
function reachedInto(parent: Expression): Expression | undefined {
  if (parent.kind === 'member') return parent.owner;
  if (parent.kind !== 'operator') return undefined;
  return parent.op === 'OP_INDEX' || parent.op.startsWith('OP_ASSIGN') ? parent.operands[0] : undefined;
}

function squareWholeColumn(column: OperatorNode): Expression {
  const squared = withSubExpressions(column, squareExpression) as OperatorNode;
  return { ...squared, type: `vec${sideOf(nonSquareShape(column.operands[0]!.type)!)}` };
}
