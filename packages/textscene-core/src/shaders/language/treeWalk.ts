import { spendCompileWork } from './compileWork.js';
import type {
  BlockNode,
  CallNode,
  ControlFlowNode,
  Expression,
  FunctionNode,
  ShaderNode,
  Statement,
  VariableNode,
} from './shaderTree.js';

/** Whether `statement` is the empty statement `;`. */
export const isEmpty = (statement: Statement): boolean =>
  statement.kind === 'operator' && statement.op === 'OP_EMPTY';

export const isReturn = (statement: Statement): statement is ControlFlowNode =>
  statement.kind === 'control flow' && statement.flow === 'FLOW_OP_RETURN';

/** The nodes Godot passes to an `out` or `inout` parameter (`shader_language.cpp:6408`). */
export const PLACE_KINDS: ReadonlySet<string> = new Set(['variable', 'array element', 'member', 'field']);

export const isCall = (expression: Expression): expression is CallNode =>
  expression.kind === 'operator' && expression.op === 'OP_CALL';

/** The element count of an array value, 0 for one value. */
export function arraySizeOf(expression: Expression): number {
  if (expression.kind === 'array construct') return expression.arraySize;
  if (
    expression.kind === 'variable' ||
    expression.kind === 'field' ||
    expression.kind === 'whole assign' ||
    expression.kind === 'array element'
  )
    return expression.arraySize ?? 0;
  if (expression.kind === 'operator') return expression.arraySize ?? 0;
  return 0;
}

/** The element count of an array of no size: the last member of a `buffer` block. */
export const RUNTIME_SIZED = Number.POSITIVE_INFINITY;

/** Whether the expression is an array value. */
export const hasArraySize = (expression: Expression): boolean => arraySizeOf(expression) > 0;

/**
 * The element count of an array the shader sizes, or nothing for one value and for an array of no size.
 * @canonical The element count of a GLSL array a shader sizes
 */
export function fixedArraySizeOf(expression: Expression): number | undefined {
  const size = arraySizeOf(expression);
  return size > 0 && size !== RUNTIME_SIZED ? size : undefined;
}

/** A type as Godot's messages name it: `float[3]` for 3 floats, `float[3][2]` for 3 of `float[2]`. */
export function typeName(type: string, arraySize: number): string {
  if (arraySize <= 0) return type;
  const bracket = type.indexOf('[');
  return bracket < 0
    ? `${type}[${arraySize}]`
    : `${type.slice(0, bracket)}[${arraySize}]${type.slice(bracket)}`;
}

const EMPTY: readonly never[] = [];

/** @canonical Search a shader walk up to and including its first match. */
export function someIn<T>(items: Iterable<T>, matches: (item: T) => boolean): boolean {
  for (const item of items) if (matches(item)) return true;
  return false;
}

/**
 * Visit each item in order. Copy the list only when an item changes.
 * @canonical Map a shader list while preserving unchanged parts.
 */
export function mappedParts<T>(parts: readonly T[], map: (part: T) => T): readonly T[] {
  let changed: T[] | undefined;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const next = map(part);
    if (!changed && next !== part) changed = parts.slice(0, i);
    changed?.push(next);
  }
  return changed ?? parts;
}

/** The expressions `expression` holds. */
export function subExpressions(expression: Expression): readonly Expression[] {
  switch (expression.kind) {
    case 'constant':
    case 'variable':
      return EMPTY;
    case 'member':
    case 'field':
      return [expression.owner];
    case 'operator':
      return expression.operands;
    case 'array element':
      return [expression.array, expression.index];
    case 'array construct':
      return expression.elements;
    case 'array length':
      return [expression.array];
    case 'whole assign':
      return [expression.target, expression.value];
  }
}

/** `expression` with each expression it holds replaced by `map` of it. */
export function withSubExpressions(
  expression: Expression,
  map: (part: Expression) => Expression
): Expression {
  switch (expression.kind) {
    case 'constant':
    case 'variable':
      return expression;
    case 'member':
    case 'field': {
      const owner = map(expression.owner);
      return owner === expression.owner ? expression : { ...expression, owner };
    }
    case 'operator': {
      const operands = mappedParts(expression.operands, map);
      return operands === expression.operands ? expression : { ...expression, operands };
    }
    case 'array element': {
      const array = map(expression.array);
      const index = map(expression.index);
      return array === expression.array && index === expression.index
        ? expression
        : { ...expression, array, index };
    }
    case 'array construct': {
      const elements = mappedParts(expression.elements, map);
      return elements === expression.elements ? expression : { ...expression, elements };
    }
    case 'array length': {
      const array = map(expression.array);
      return array === expression.array ? expression : { ...expression, array };
    }
    case 'whole assign': {
      const target = map(expression.target);
      const value = map(expression.value);
      return target === expression.target && value === expression.value
        ? expression
        : { ...expression, target, value };
    }
  }
}

/** The expressions a statement holds itself, outside its blocks. */
export function statementExpressions(statement: Statement): readonly Expression[] {
  switch (statement.kind) {
    case 'control flow':
      return statement.expressions;
    case 'declaration':
      return statement.declarators.flatMap((declarator) => (declarator.value ? [declarator.value] : []));
    case 'block':
    case 'slot':
      return EMPTY;
    default:
      return [statement];
  }
}

/** The blocks a statement holds: a block itself, or a flow's blocks. */
export function statementBlocks(statement: Statement): readonly BlockNode[] {
  if (statement.kind === 'block') return [statement];
  return statement.kind === 'control flow' ? statement.blocks : EMPTY;
}

/** Every statement of `block` and of the blocks inside it, each before the statements it holds. */
export function* everyStatement(block: BlockNode): Generator<Statement> {
  // Resume a block at its next sibling after visiting the inner blocks from left to right.
  const pending = [{ block, start: 0 }];
  while (pending.length) {
    const { block: current, start } = pending.pop()!;
    const { statements } = current;
    for (let i = start; i < statements.length; i++) {
      const statement = statements[i]!;
      spendCompileWork(1, statement.position);
      yield statement;
      const inner = statementBlocks(statement);
      if (!inner.length) continue;
      if (i + 1 < statements.length) pending.push({ block: current, start: i + 1 });
      for (let j = inner.length - 1; j >= 0; j--) pending.push({ block: inner[j]!, start: 0 });
      break;
    }
  }
}

/** Every expression of each statement of `block` and of the blocks inside it. */
export function* everyExpressionIn(block: BlockNode): Generator<Expression> {
  const pending: Expression[] = [];
  for (const statement of everyStatement(block))
    for (const expression of statementExpressions(statement)) yield* expressionsOf(expression, pending);
}

/** The name of each variable a function of `shader` reads that `keeps` keeps (`shader_compiler.cpp:914`). */
export function variablesRead(shader: ShaderNode, keeps: (variable: VariableNode) => boolean): Set<string> {
  const names = new Set<string>();
  for (const definition of shader.functions)
    for (const expression of everyExpressionIn(definition.body))
      if (expression.kind === 'variable' && keeps(expression)) names.add(expression.name);
  return names;
}

/**
 * The name of each built-in a function of `shader` reads or writes, in the order of the text.
 * @canonical The built-ins a shader names
 */
export function builtInsNamed(shader: ShaderNode): Set<string> {
  return variablesRead(shader, (variable) => variable.builtIn !== undefined);
}

/** Every expression of `expression`, itself first. */
export function everyExpression(expression: Expression): Generator<Expression> {
  return expressionsOf(expression, []);
}

function* expressionsOf(root: Expression, pending: Expression[]): Generator<Expression> {
  pending.push(root);
  while (pending.length) {
    const expression = pending.pop()!;
    spendCompileWork(1, expression.position);
    yield expression;
    const parts = subExpressions(expression);
    for (let i = parts.length - 1; i >= 0; i--) pending.push(parts[i]!);
  }
}

/** `block` with each expression of its statements replaced by `map` of it, the parts first. */
export function withExpressionsMapped(
  block: BlockNode,
  map: (expression: Expression) => Expression
): BlockNode {
  return mapBlock(block, map);
}

const NO_NAMES: ReadonlySet<string> = new Set();

type ScopedMap = (expression: Expression, hidden: ReadonlySet<string>) => Expression;

/**
 * Copy the parameter names and hide each local name after its initialiser until its block ends.
 * @canonical Map shader expressions with the names hidden by parameters and local declarations.
 */
export function mapScoped(block: BlockNode, parameters: Iterable<string>, map: ScopedMap): BlockNode {
  return mapBlock(block, map, new Set(parameters));
}

function mapBlock(block: BlockNode, map: ScopedMap, hidden?: Set<string>): BlockNode {
  const deep = (expression: Expression): Expression =>
    map(withSubExpressions(expression, deep), hidden ?? NO_NAMES);
  const statements = mappedParts(block.statements, (statement): Statement => {
    switch (statement.kind) {
      case 'block':
        return mapBlock(statement, map, hidden && new Set(hidden));
      case 'control flow': {
        const expressions = mappedParts(statement.expressions, deep);
        // A for loop shares the initialiser's scope with the condition, step and body.
        const shared = hidden && statement.flow === 'FLOW_OP_FOR' ? new Set(hidden) : undefined;
        const blocks = mappedParts(statement.blocks, (inner) =>
          mapBlock(inner, map, shared ?? (hidden && new Set(hidden)))
        );
        return expressions === statement.expressions && blocks === statement.blocks
          ? statement
          : { ...statement, expressions, blocks };
      }
      case 'declaration': {
        const declarators = mappedParts(statement.declarators, (declarator) => {
          const value = declarator.value && deep(declarator.value);
          hidden?.add(declarator.name);
          return value && value !== declarator.value ? { ...declarator, value } : declarator;
        });
        return declarators === statement.declarators ? statement : { ...statement, declarators };
      }
      case 'slot':
        return statement;
      default:
        return deep(statement);
    }
  });
  return statements === block.statements ? block : { ...block, statements };
}

/** GLSL folds a global `const` as it folds a local one, so a body declares the constants above it first. */
export function withConstantsFirst(shader: ShaderNode, definition: FunctionNode): BlockNode {
  const at = shader.order.findIndex(
    (entry) => entry.kind === 'function' && shader.functions[entry.index] === definition
  );
  const constants = shader.order
    .slice(0, at)
    .filter((entry) => entry.kind === 'constant')
    .map((entry) => shader.constants[entry.index]!);
  if (constants.length === 0) return definition.body;
  return { ...definition.body, statements: [...constants, ...definition.body.statements] };
}
