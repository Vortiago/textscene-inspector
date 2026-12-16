import { writtenNames } from '../../language/assignment.js';
import type {
  BlockNode,
  ControlFlowNode,
  Expression,
  FunctionNode,
  Statement,
} from '../../language/shaderTree.js';
import { everyExpression, isCall, statementBlocks, statementExpressions } from '../../language/treeWalk.js';
import type { ComputeProgram } from '../computeProgram.js';
import { statementWork } from '../statementWork.js';

/** The comparisons that end a loop whose counter steps towards the constant: `+1` for `<`, `-1` for `>`. */
const TOWARDS: Readonly<Record<string, 1 | -1>> = {
  OP_LESS: 1,
  OP_LESS_EQUAL: 1,
  OP_GREATER: -1,
  OP_GREATER_EQUAL: -1,
};

const isCounter = (expression: Expression | undefined, counter: string) =>
  expression?.kind === 'variable' && expression.name === counter;

/** The range of each counter type a draw steps without wrapping; a float step can round to nothing. */
const COUNTER_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  int: [-(2 ** 31), 2 ** 31 - 1],
  uint: [0, 2 ** 32 - 1],
};

/** How far a `for` update moves its counter: `i++` is 1, `--i` is -1, `i -= 2` is -2, or nothing. */
function stepOf(update: Expression, counter: string): number | undefined {
  if (update.kind !== 'operator' || !isCounter(update.operands[0], counter)) return undefined;
  if (update.op === 'OP_INCREMENT' || update.op === 'OP_POST_INCREMENT') return 1;
  if (update.op === 'OP_DECREMENT' || update.op === 'OP_POST_DECREMENT') return -1;
  const step = update.operands[1];
  if (step?.kind !== 'constant' || (update.op !== 'OP_ASSIGN_ADD' && update.op !== 'OP_ASSIGN_SUB'))
    return undefined;
  const value = Number(step.values[0]);
  if (!(value > 0)) return undefined;
  return update.op === 'OP_ASSIGN_ADD' ? value : -value;
}

/** Whether a counter of `type` that steps by `step` past `bound` stays in its range, so it cannot wrap. */
function endsWithoutWrap(type: string, bound: number, step: number): boolean {
  const range = COUNTER_RANGES[type];
  if (!range) return false;
  return step > 0 ? bound + step <= range[1] : bound + step >= range[0];
}

/** The trips of a `for` in the form of GLSL ES 1.00 appendix A, section 4, or nothing for another loop. */
function tripsOf(loop: ControlFlowNode): number | undefined {
  if (loop.flow !== 'FLOW_OP_FOR') return undefined;
  const [init, conditions, updates, body] = loop.blocks as readonly BlockNode[];
  const declaration = init?.statements[0];
  if (init?.statements.length !== 1 || declaration?.kind !== 'declaration') return undefined;
  const [declarator, ...others] = declaration.declarators;
  const start = declarator?.value;
  if (!declarator || others.length > 0 || start?.kind !== 'constant') return undefined;
  const counter = declarator.name;
  if (conditions?.statements.length !== 1 || updates?.statements.length !== 1) return undefined;
  const condition = conditions.statements[0] as Expression;
  const step = stepOf(updates.statements[0] as Expression, counter);
  if (condition.kind !== 'operator' || step === undefined) return undefined;
  const [compared, bound] = condition.operands;
  if (!isCounter(compared, counter) || bound?.kind !== 'constant') return undefined;
  if (TOWARDS[condition.op] !== Math.sign(step)) return undefined;
  const end = Number(bound.values[0]);
  if (!endsWithoutWrap(String(declaration.type), end, step) || writtenNames(body!).has(counter))
    return undefined;
  const isInclusive = condition.op === 'OP_LESS_EQUAL' || condition.op === 'OP_GREATER_EQUAL';
  const span = (end - Number(start.values[0])) / step;
  return Math.max(0, isInclusive ? Math.floor(span) + 1 : Math.ceil(span));
}

/** A draw has no step limit or abort: a program past this many loop trips per invocation runs on the CPU. */
export const DRAW_TRIPS_AT_MOST = 2 ** 16;

/** Counts the loop trips an invocation runs, and `ownWork` of each statement each run: trips multiply. */
class LoopTrips {
  private readonly costs = new Map<string, number>();
  private readonly functions: ReadonlyMap<string, FunctionNode>;
  /** Written by `blockTrips` at the first loop whose trips take its block past the limit. */
  found: ControlFlowNode | undefined;
  /** The loop `statementTrips` counted last, which a block past the limit names. */
  private lastLoop: ControlFlowNode | undefined;

  constructor(
    program: ComputeProgram,
    private readonly ownWork: (statement: Statement) => number = () => 0
  ) {
    const functions = program.stage.declarations.filter(
      (part): part is FunctionNode => part.kind === 'function'
    );
    this.functions = new Map(functions.map((definition) => [definition.name, definition]));
  }

  functionNames(): Iterable<string> {
    return this.functions.keys();
  }

  /** GLSL has no recursion, so each function's trips are found once from its callees'. */
  functionTrips(name: string): number {
    const known = this.costs.get(name);
    if (known !== undefined) return known;
    const definition = this.functions.get(name);
    const trips = definition ? this.blockTrips(definition.body) : 0;
    this.costs.set(name, trips);
    return trips;
  }

  private blockTrips(block: BlockNode): number {
    let total = 0;
    for (const statement of block.statements) {
      total += this.statementTrips(statement);
      if (total > DRAW_TRIPS_AT_MOST) this.found ??= this.lastLoop;
    }
    return total;
  }

  private statementTrips(statement: Statement): number {
    let inner = this.ownWork(statement);
    for (const expression of statementExpressions(statement))
      for (const part of everyExpression(expression))
        if (isCall(part)) inner += this.functionTrips(part.function);
    for (const block of statementBlocks(statement)) inner += this.blockTrips(block);
    if (statement.kind !== 'control flow' || !LOOPS.has(statement.flow)) return inner;
    this.lastLoop = statement;
    return (tripsOf(statement) ?? Number.POSITIVE_INFINITY) * (1 + inner);
  }
}

const LOOPS: ReadonlySet<string> = new Set(['FLOW_OP_FOR', 'FLOW_OP_WHILE', 'FLOW_OP_DO']);

/** The first loop of `program` that no constant bounds within `DRAW_TRIPS_AT_MOST` trips an invocation. */
export function unboundedLoopOf(program: ComputeProgram): ControlFlowNode | undefined {
  const walk = new LoopTrips(program);
  for (const name of walk.functionNames()) walk.functionTrips(name);
  return walk.found;
}

/** The work an invocation of `main` runs, each loop trip and statement part, once no loop is unbounded. */
export const mainWork = (program: ComputeProgram): number =>
  new LoopTrips(program, statementWork).functionTrips('main');
