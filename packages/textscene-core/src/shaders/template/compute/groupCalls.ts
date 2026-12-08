import { FreshNames } from '../../language/lowering/freshNames.js';
import { assign, declaration, variable } from '../../language/lowering/nodes.js';
import { rewriteFunction } from '../../language/lowering/rewrite.js';
import type { BlockNode, CallNode, Expression, FunctionNode, Statement } from '../../language/shaderTree.js';
import {
  everyExpression,
  everyStatement,
  isCall,
  isReturn,
  statementExpressions,
  withSubExpressions,
} from '../../language/treeWalk.js';
import type { TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { BARRIER_CALLS, isStore } from './computeCalls.js';

/**
 * `stage` with each call of a function that stores an image, touches a shared array or waits at a
 * barrier spliced into `main`, so the passes see every store and barrier where `main` runs it.
 */
export function withGroupCallsInlined(stage: TemplateStageNode): TemplateStageNode {
  const functions = stage.declarations.filter((part): part is FunctionNode => part.kind === 'function');
  const spliced = groupFunctions(stage, functions);
  if (spliced.size === 0) return stage;
  const declarations = stage.declarations.flatMap((part): TemplateDeclaration[] => {
    if (part.kind !== 'function') return [part];
    if (spliced.has(part.name)) return [];
    return part.name === 'main' ? [spliceCalls(part, spliced)] : [part];
  });
  return { ...stage, declarations };
}

/** The functions other than `main` that reach a store, a barrier or a shared array, by name. */
function groupFunctions(
  stage: TemplateStageNode,
  functions: readonly FunctionNode[]
): Map<string, FunctionNode> {
  const shared = new Set(
    stage.declarations.flatMap((part) =>
      part.kind === 'global' && part.qualifiers.words.includes('shared')
        ? part.declarators.map(({ name }) => name)
        : []
    )
  );
  const group = new Map<string, FunctionNode>();
  const reaches = (definition: FunctionNode) =>
    [...everyStatement(definition.body)].some(
      (statement) =>
        isStore(statement) ||
        statementExpressions(statement).some((expression) =>
          [...everyExpression(expression)].some(
            (part) =>
              (part.kind === 'variable' && shared.has(part.name)) ||
              (isCall(part) && (BARRIER_CALLS.has(part.function) || group.has(part.function)))
          )
        )
    );
  for (let grew = true; grew;) {
    grew = false;
    for (const definition of functions)
      if (definition.name !== 'main' && !group.has(definition.name) && reaches(definition)) {
        group.set(definition.name, definition);
        grew = true;
      }
  }
  return group;
}

function spliceCalls(main: FunctionNode, spliced: ReadonlyMap<string, FunctionNode>): FunctionNode {
  const names = new FreshNames(main);
  let current = main;
  for (;;) {
    let isSpliced = false;
    current = rewriteFunction(current, (statement) => {
      const call = innermostCall(statement, spliced);
      if (!call) return statement;
      isSpliced = true;
      return splicedStatements(statement, call, spliced.get(call.function)!, names);
    });
    if (!isSpliced) return current;
  }
}

/** A call in `statement` of a spliced function whose operands call none. */
function innermostCall(
  statement: Statement,
  spliced: ReadonlyMap<string, FunctionNode>
): CallNode | undefined {
  const calls = statementExpressions(statement)
    .flatMap((expression) => [...everyExpression(expression)])
    .filter((part): part is CallNode => isCall(part) && spliced.has(part.function));
  return calls.find((call) =>
    call.operands.every((operand) => !calls.some((other) => contains(operand, other)))
  );
}

const contains = (expression: Expression, part: Expression) =>
  [...everyExpression(expression)].includes(part);

/** The statements `statement` becomes: the call's body, then `statement` reading the call's result. */
function splicedStatements(
  statement: Statement,
  call: CallNode,
  definition: FunctionNode,
  names: FreshNames
): Statement[] {
  if (statement.kind === 'control flow')
    throw new Error(
      `expected the call of ${definition.rname} at line ${call.position.line} outside a condition, to splice it into main`
    );
  const renamed = withFreshLocals(definition, names);
  const at = call.position;
  const parameters = renamed.arguments.map(({ name, type, qualifier }, index) => {
    if (qualifier !== 'in')
      throw new Error(
        `expected only in parameters of ${definition.rname}, to splice it, found ${qualifier} ${name}`
      );
    return declaration(name, type, call.operands[index], at);
  });
  if (definition.returnType === 'void') {
    if (statement !== call) throw new Error(`expected the void call of ${definition.rname} as a statement`);
    return [...parameters, ...bodyWithoutReturn(renamed, definition)];
  }
  const result = variable(names.next(definition.rname), definition.returnType, at);
  const body = bodyWithoutReturn(renamed, definition, (value) => assign(result, value));
  return [
    declaration(result.name, result.type, undefined, at),
    ...parameters,
    ...body,
    withCallRead(statement, call, result),
  ];
}

/** The body's statements, its last return set through `keep`. Any other return cannot end a splice. */
function bodyWithoutReturn(
  definition: FunctionNode,
  source: FunctionNode,
  keep?: (value: Expression) => Statement
): Statement[] {
  const statements = [...definition.body.statements];
  const last = statements.at(-1);
  if (last && isReturn(last)) {
    statements.pop();
    if (keep && last.expressions[0]) statements.push(keep(last.expressions[0]));
  }
  const early = statements
    .flatMap((statement) => [...everyStatement({ ...definition.body, statements: [statement] })])
    .find(isReturn);
  if (early)
    throw new Error(
      `expected ${source.rname} to return only at its end, to splice it into main, found a return at line ${early.position.line}`
    );
  return statements;
}

/** `definition` with each parameter and each declaration named afresh, so a splice shadows nothing of `main`'s. */
function withFreshLocals(definition: FunctionNode, names: FreshNames): FunctionNode {
  const scope = new Map(definition.arguments.map(({ name }) => [name, names.next(name)]));
  const parameters = definition.arguments.map((argument) => ({
    ...argument,
    name: scope.get(argument.name)!,
  }));
  return { ...definition, arguments: parameters, body: renamedBlock(definition.body, scope, names) };
}

/** `block` with its reads named by `scope`, each declaration a fresh name seen to the end of its block. */
function renamedBlock(block: BlockNode, outer: ReadonlyMap<string, string>, names: FreshNames): BlockNode {
  const scope = new Map(outer);
  return {
    ...block,
    statements: block.statements.map((statement) => renamedStatement(statement, scope, names)),
  };
}

function renamedStatement(statement: Statement, scope: Map<string, string>, names: FreshNames): Statement {
  const read = (expression: Expression) => renamedReads(expression, scope);
  switch (statement.kind) {
    case 'declaration':
      return {
        ...statement,
        declarators: statement.declarators.map((part) => {
          const value = part.value && read(part.value);
          const name = names.next(part.name);
          scope.set(part.name, name);
          return { ...part, name, ...(value ? { value } : {}) };
        }),
      };
    case 'block':
      return renamedBlock(statement, scope, names);
    case 'control flow': {
      // A `for` declares in its first block what its later blocks read, so its blocks share one scope.
      const inner = new Map(scope);
      const expressions = statement.expressions.map(read);
      const blocks = statement.blocks.map((part) => ({
        ...part,
        statements: part.statements.map((nested) => renamedStatement(nested, inner, names)),
      }));
      return { ...statement, expressions, blocks };
    }
    case 'slot':
      return statement;
    default:
      return read(statement);
  }
}

function renamedReads(expression: Expression, scope: ReadonlyMap<string, string>): Expression {
  const renamed = withSubExpressions(expression, (part) => renamedReads(part, scope));
  return renamed.kind === 'variable' && scope.has(renamed.name)
    ? { ...renamed, name: scope.get(renamed.name)! }
    : renamed;
}

/** `statement` with `call` read from `result`. */
function withCallRead(statement: Statement, call: CallNode, result: Expression): Statement {
  const replace = (expression: Expression): Expression =>
    expression === call ? result : withSubExpressions(expression, replace);
  if (statement.kind === 'declaration')
    return {
      ...statement,
      declarators: statement.declarators.map((part) =>
        part.value ? { ...part, value: replace(part.value) } : part
      ),
    };
  if (statement.kind === 'block' || statement.kind === 'slot' || statement.kind === 'control flow')
    throw new Error(
      `expected an expression or a declaration to read ${call.rname}, found a ${statement.kind}`
    );
  return replace(statement);
}
