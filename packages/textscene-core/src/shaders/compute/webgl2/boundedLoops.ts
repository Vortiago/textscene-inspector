import { writtenNames } from '../../language/assignment.js';
import type { BlockNode, ControlFlowNode, Expression, Statement } from '../../language/shaderTree.js';
import { everyStatement } from '../../language/treeWalk.js';
import type { ComputeProgram } from '../computeProgram.js';

/** The comparisons that end a loop whose counter steps towards the constant: `+1` for `<`, `-1` for `>`. */
const TOWARDS: Readonly<Record<string, 1 | -1>> = {
  OP_LESS: 1,
  OP_LESS_EQUAL: 1,
  OP_GREATER: -1,
  OP_GREATER_EQUAL: -1,
};

const isConstant = (expression: Expression | undefined) => expression?.kind === 'constant';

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

/** A `for` in the form of GLSL ES 1.00 appendix A, section 4, whose integer counter moves to its bound. */
function isBoundedFor(loop: ControlFlowNode): boolean {
  const [init, conditions, updates, body] = loop.blocks as readonly BlockNode[];
  const declaration = init?.statements[0];
  if (init?.statements.length !== 1 || declaration?.kind !== 'declaration') return false;
  const [declarator, ...others] = declaration.declarators;
  if (!declarator || others.length > 0 || !isConstant(declarator.value)) return false;
  const counter = declarator.name;
  if (conditions?.statements.length !== 1 || updates?.statements.length !== 1) return false;
  const condition = conditions.statements[0] as Expression;
  const step = stepOf(updates.statements[0] as Expression, counter);
  if (condition.kind !== 'operator' || step === undefined) return false;
  const [compared, bound] = condition.operands;
  if (!isCounter(compared, counter) || bound?.kind !== 'constant') return false;
  if (TOWARDS[condition.op] !== Math.sign(step)) return false;
  if (!endsWithoutWrap(String(declaration.type), Number(bound.values[0]), step)) return false;
  return !writtenNames(body!).has(counter);
}

const isUnboundedLoop = (statement: Statement): boolean =>
  statement.kind === 'control flow' &&
  (statement.flow === 'FLOW_OP_WHILE' ||
    statement.flow === 'FLOW_OP_DO' ||
    (statement.flow === 'FLOW_OP_FOR' && !isBoundedFor(statement)));

/** The first loop of `program` that no constant bounds, which a draw could run without end. */
export function unboundedLoopOf(program: ComputeProgram): ControlFlowNode | undefined {
  for (const declaration of program.stage.declarations) {
    if (declaration.kind !== 'function') continue;
    for (const statement of everyStatement(declaration.body))
      if (isUnboundedLoop(statement)) return statement as ControlFlowNode;
  }
  return undefined;
}
