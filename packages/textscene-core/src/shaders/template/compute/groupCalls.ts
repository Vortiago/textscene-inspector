import { spendCompileWork } from '../../language/compileWork.js';
import { FreshNames } from '../../language/lowering/freshNames.js';
import { assign, declaration, variable } from '../../language/lowering/nodes.js';
import { rewriteBlock, rewriteFunction, type StatementRewrite } from '../../language/lowering/rewrite.js';
import type { BlockNode, CallNode, Expression, FunctionNode, Statement } from '../../language/shaderTree.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import {
  everyExpression,
  everyStatement,
  isCall,
  isReturn,
  statementExpressions,
  subExpressions,
  withSubExpressions,
} from '../../language/treeWalk.js';
import { rootName, writtenNames, writtenTargets } from '../../language/assignment.js';
import { atomicOperationOf } from '../glslBuiltIns.js';
import type { TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { BARRIER_CALLS, isStore } from './computeCalls.js';

/** The invocation ids a pass may redeclare in `main`, which a call reads only once spliced there. */
const INVOCATION_IDS: ReadonlySet<string> = new Set([
  'gl_GlobalInvocationID',
  'gl_LocalInvocationID',
  'gl_WorkGroupID',
  'gl_LocalInvocationIndex',
]);

/** `stage` with each call that stores, touches group state or reads an invocation id spliced into `main`. */
export function withGroupCallsInlined(stage: TemplateStageNode): TemplateStageNode {
  const functions = stage.declarations.filter((part): part is FunctionNode => part.kind === 'function');
  const spliced = groupFunctions(stage, functions);
  if (spliced.size === 0) return stage;
  const main = functions.find((definition) => definition.name === 'main');
  if (main) refuseHiddenGlobals(main, spliced);
  const written = new WrittenNames(new Map(functions.map((definition) => [definition.name, definition])));
  const declarations = stage.declarations.flatMap((part): TemplateDeclaration[] => {
    if (part.kind !== 'function') return [part];
    if (spliced.has(part.name)) return [];
    return part.name === 'main' ? [spliceCalls(part, spliced, written)] : [part];
  });
  return { ...stage, declarations };
}

/** A spliced body reads its globals in `main`'s scope, so refuse a local of `main` that hides one. */
function refuseHiddenGlobals(main: FunctionNode, spliced: ReadonlyMap<string, FunctionNode>): void {
  const locals = declaredNames(main);
  for (const definition of spliced.values()) {
    const declared = declaredNames(definition);
    for (const statement of everyStatement(definition.body))
      for (const expression of statementExpressions(statement))
        for (const part of everyExpression(expression))
          if (
            part.kind === 'variable' &&
            locals.has(part.name) &&
            !declared.has(part.name) &&
            !INVOCATION_IDS.has(part.name)
          )
            throw new Error(
              `expected no local ${part.name} in main, which hides the global ${part.name} that ${definition.rname} reads, to splice it into main`
            );
  }
}

/** The arguments and locals `definition` declares. */
function declaredNames(definition: FunctionNode): Set<string> {
  const names = new Set(definition.arguments.map(({ name }) => name));
  for (const statement of everyStatement(definition.body))
    if (statement.kind === 'declaration') for (const { name } of statement.declarators) names.add(name);
  return names;
}

/** The functions other than `main` that reach a store, a barrier, a shared array or an id, by name. */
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
  const byName = new Map(functions.map((definition) => [definition.name, definition]));
  const callers = new Map<string, string[]>();
  const pending: string[] = [];
  for (const definition of functions)
    if (definition.name !== 'main' && reachesDirectly(definition, shared, callers))
      pending.push(definition.name);
  // One walk back along the call edges, so a chain of n helpers costs n steps, not n passes.
  const group = new Map<string, FunctionNode>();
  while (pending.length) {
    const name = pending.pop()!;
    if (group.has(name)) continue;
    group.set(name, byName.get(name)!);
    pending.push(...(callers.get(name) ?? []));
  }
  return group;
}

/** Whether `definition` stores, waits, or reads shared memory or an id; records its calls in `callers`. */
function reachesDirectly(
  definition: FunctionNode,
  shared: ReadonlySet<string>,
  callers: Map<string, string[]>
): boolean {
  let isDirect = false;
  for (const statement of everyStatement(definition.body)) {
    if (isStore(statement)) isDirect = true;
    for (const expression of statementExpressions(statement))
      for (const part of everyExpression(expression)) {
        if (part.kind === 'variable' && (shared.has(part.name) || INVOCATION_IDS.has(part.name)))
          isDirect = true;
        else if (isCall(part) && BARRIER_CALLS.has(part.function)) isDirect = true;
        else if (isCall(part)) callersOf(callers, part.function).push(definition.name);
      }
  }
  return isDirect;
}

function callersOf(callers: Map<string, string[]>, callee: string): string[] {
  const found = callers.get(callee);
  if (found) return found;
  const created: string[] = [];
  callers.set(callee, created);
  return created;
}

/** `main` with every spliced call replaced by its body, in the order the calls run. */
function spliceCalls(
  main: FunctionNode,
  spliced: ReadonlyMap<string, FunctionNode>,
  written: WrittenNames
): FunctionNode {
  return new Splicer(main, spliced, written).spliced();
}

/** The names each function writes, itself or through the functions it calls, found once each. */
class WrittenNames {
  private readonly found = new Map<string, ReadonlySet<string>>();

  constructor(private readonly functions: ReadonlyMap<string, FunctionNode>) {}

  of(name: string): ReadonlySet<string> {
    const known = this.found.get(name);
    if (known) return known;
    const definition = this.functions.get(name);
    const names = definition ? this.writtenBy(definition.body) : new Set<string>();
    this.found.set(name, names);
    return names;
  }

  private writtenBy(body: BlockNode): Set<string> {
    const names = writtenNames(body);
    for (const statement of everyStatement(body))
      for (const expression of statementExpressions(statement))
        for (const part of everyExpression(expression)) {
          if (!isCall(part)) continue;
          if (writesMemory(part)) names.add(rootName(part.operands[0]!));
          for (const callee of this.of(part.function)) names.add(callee);
        }
    return names;
  }
}

/** The step at which an expression first reads each variable, counted in the order its parts run. */
class ReadSteps {
  private readonly firstAt = new Map<string, number>();
  steps = 0;

  record(name: string): void {
    if (!this.firstAt.has(name)) this.firstAt.set(name, this.steps);
    this.steps++;
  }

  readsBefore(name: string, step: number): boolean {
    const at = this.firstAt.get(name);
    return at !== undefined && at < step;
  }
}

/** Splices the calls of one `main`: each statement is rebuilt once, however many calls it makes. */
class Splicer {
  private readonly names: FreshNames;
  private readonly statementCounts = new Map<FunctionNode, number>();

  constructor(
    private readonly main: FunctionNode,
    private readonly functions: ReadonlyMap<string, FunctionNode>,
    private readonly written: WrittenNames
  ) {
    this.names = new FreshNames(main);
  }

  spliced(): FunctionNode {
    return rewriteFunction(this.main, this.splice);
  }

  private readonly splice: StatementRewrite = (statement) => {
    const first = this.firstCall(statement);
    if (!first) return statement;
    // Each declarator runs before the next, so a later one's splice follows the ones before it.
    if (statement.kind === 'declaration' && statement.declarators.length > 1)
      return statement.declarators.flatMap((declarator) =>
        this.splice({ ...statement, declarators: [declarator] })
      );
    if (statement.kind === 'control flow')
      throw new Error(
        `expected the call of ${first.rname} at line ${first.position.line} outside a condition, to splice it into main`
      );
    for (const expression of statementExpressions(statement)) {
      this.refuseReordered(expression, true, false);
      this.refuseStaleReads(expression, new ReadSteps());
    }
    const before: Statement[] = [];
    if (this.isVoidCall(statement)) {
      const operands = statement.operands.map((operand) => this.lifted(operand, before));
      return [...before, ...this.voidSplice(statement, operands)];
    }
    const rebuilt = withStatementExpressions(statement, (expression) => this.lifted(expression, before));
    return [...before, rebuilt];
  };

  /** A splice runs a call first, so refuse one that && or ?: may skip, or that a write beside it precedes. */
  private refuseReordered(expression: Expression, isTop: boolean, isSkippable: boolean): void {
    const isSpliced = isCall(expression) && this.functions.has(expression.function);
    if (isSpliced && isSkippable)
      throw new Error(
        `expected the call of ${expression.rname} outside &&, || or ?:, to splice it into main`
      );
    if (!isSpliced && !isTop && writesOrCalls(expression))
      throw new Error(`expected no write or call beside a spliced call at line ${expression.position.line}`);
    const parts = subExpressions(expression);
    const skipsFrom = skippedOperandsFrom(expression);
    for (let index = 0; index < parts.length; index++)
      this.refuseReordered(parts[index]!, false, isSkippable || index >= skipsFrom);
  }

  /** A splice runs a call before the parts left of it, so refuse a read there of a name the call writes. */
  private refuseStaleReads(expression: Expression, reads: ReadSteps): void {
    if (isPlainAssignment(expression)) {
      this.refuseStaleReadsInPlace(subExpressions(expression)[0]!, reads);
      this.refuseStaleReads(subExpressions(expression)[1]!, reads);
      return;
    }
    const start = reads.steps;
    for (const part of subExpressions(expression)) this.refuseStaleReads(part, reads);
    if (expression.kind === 'variable') reads.record(expression.name);
    if (!isCall(expression) || !this.functions.has(expression.function)) return;
    const operandWrites = writtenTargets(expression).map(rootName);
    for (const name of [...this.written.of(expression.function), ...operandWrites])
      if (reads.readsBefore(name, start))
        throw new Error(
          `expected no read of ${name} before the call of ${expression.rname}, which writes it, to splice it into main`
        );
  }

  /** The reads of a place an assignment writes: its indices, not the variable at its root. */
  private refuseStaleReadsInPlace(place: Expression, reads: ReadSteps): void {
    if (place.kind === 'variable') return;
    const parts = subExpressions(place);
    this.refuseStaleReadsInPlace(parts[0]!, reads);
    for (const part of parts.slice(1)) this.refuseStaleReads(part, reads);
  }

  /** Whether `statement` is a call of a spliced void function, whose operands may call others. */
  private isVoidCall(statement: Statement): statement is CallNode {
    if (statement.kind !== 'operator' || !isCall(statement)) return false;
    return this.functions.get(statement.function)?.returnType === 'void';
  }

  /** The first call of a spliced function after its operands, which therefore call none. */
  private firstCall(statement: Statement): CallNode | undefined {
    for (const expression of statementExpressions(statement)) {
      const call = this.firstAfterOperands(expression);
      if (call) return call;
    }
    return undefined;
  }

  private firstAfterOperands(expression: Expression): CallNode | undefined {
    for (const part of subExpressions(expression)) {
      const call = this.firstAfterOperands(part);
      if (call) return call;
    }
    return isCall(expression) && this.functions.has(expression.function) ? expression : undefined;
  }

  /** `expression` reading each spliced call's result from a local, the calls' bodies added to `before`. */
  private lifted(expression: Expression, before: Statement[]): Expression {
    const rebuilt = withSubExpressions(expression, (part) => this.lifted(part, before));
    if (!isCall(rebuilt) || !this.functions.has(rebuilt.function)) return rebuilt;
    const definition = this.functions.get(rebuilt.function)!;
    if (definition.returnType === 'void')
      throw new Error(`expected the void call of ${definition.rname} as a statement`);
    const at = rebuilt.position;
    this.count(definition);
    const renamed = withFreshLocals(definition, this.names);
    const result = variable(this.names.next(definition.rname), definition.returnType, at);
    before.push(
      declaration(result.name, result.type, undefined, at),
      ...parametersOf(renamed, definition, rebuilt.operands, at),
      ...this.spliceAll(bodyWithoutReturn(renamed, definition, (value) => assign(result, value)))
    );
    return result;
  }

  private voidSplice(call: CallNode, operands: readonly Expression[]): Statement[] {
    const definition = this.functions.get(call.function)!;
    this.count(definition);
    const renamed = withFreshLocals(definition, this.names);
    return [
      ...parametersOf(renamed, definition, operands, call.position),
      ...this.spliceAll(bodyWithoutReturn(renamed, definition)),
    ];
  }

  /** Spends the statements a splice of `definition` adds, before it builds them. */
  private count(definition: FunctionNode): void {
    let added = this.statementCounts.get(definition);
    if (added === undefined) {
      added = [...everyStatement(definition.body)].length;
      this.statementCounts.set(definition, added);
    }
    spendCompileWork(added, definition.position);
  }

  /** A spliced body's statements, with the calls they make spliced too. */
  private spliceAll(statements: Statement[]): readonly Statement[] {
    return rewriteBlock({ ...this.main.body, statements }, this.splice).statements;
  }
}

const writesOrCalls = (expression: Expression) =>
  writtenTargets(expression).length > 0 ||
  (isCall(expression) && (expression.row.id === 'OP_CALL' || writesMemory(expression)));

/** Whether `call` writes the image or memory at its first operand, which its qualifier, `in`, hides. */
const writesMemory = (call: CallNode): boolean =>
  call.function === 'imageStore' || atomicOperationOf(call.function) !== undefined;

const isPlainAssignment = (expression: Expression): boolean =>
  expression.kind === 'whole assign' || (expression.kind === 'operator' && expression.op === 'OP_ASSIGN');

/** The first operand of `expression` that may not run: the right of `&&` or `||`, the branches of `?:`. */
function skippedOperandsFrom(expression: Expression): number {
  if (expression.kind !== 'operator') return Infinity;
  if (expression.op === 'OP_AND' || expression.op === 'OP_OR' || expression.op === 'OP_SELECT_IF') return 1;
  return Infinity;
}

/** The locals that take a spliced call's operands, one for each parameter of `renamed`. */
function parametersOf(
  renamed: FunctionNode,
  definition: FunctionNode,
  operands: readonly Expression[],
  at: SourcePosition
): Statement[] {
  return renamed.arguments.map(({ name, type, qualifier }, index) => {
    if (qualifier !== 'in')
      throw new Error(
        `expected only in parameters of ${definition.rname}, to splice it, found ${qualifier} ${name}`
      );
    return declaration(name, type, operands[index], at);
  });
}

/** `statement` with each expression it holds, outside its blocks, replaced by `map` of it. */
function withStatementExpressions(
  statement: Statement,
  map: (expression: Expression) => Expression
): Statement {
  if (statement.kind === 'declaration')
    return {
      ...statement,
      declarators: statement.declarators.map((part) =>
        part.value ? { ...part, value: map(part.value) } : part
      ),
    };
  if (statement.kind === 'block' || statement.kind === 'slot' || statement.kind === 'control flow')
    return statement;
  return map(statement);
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
  for (const statement of everyStatement({ ...definition.body, statements })) {
    if (isReturn(statement))
      throw new Error(
        `expected ${source.rname} to return only at its end, to splice it into main, found a return at line ${statement.position.line}`
      );
  }
  return statements;
}

/** `definition` with every parameter and declaration renamed, so a splice shadows nothing in `main`. */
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
