import { rootName, writtenTargets } from '../../language/assignment.js';
import { binaryLane, convertedLane } from '../../language/glslangArithmetic.js';
import type { Expression, Scalar, Statement } from '../../language/shaderTree.js';
import { shapeOf, type ScalarKind } from '../../language/types.js';
import { statementExpressions, withExpressionsMapped, withSubExpressions } from '../../language/treeWalk.js';
import { block } from '../../language/lowering/nodes.js';
import { scalar } from './computeCalls.js';
import { constantScalar } from '../constantValue.js';

/** Records the constant lanes `statement` gives a variable, and forgets those it changes some other way. */
export function remember(statement: Statement, known: Map<string, Scalar>): void {
  if (statement.kind === 'declaration') {
    for (const { name, value, arraySize } of statement.declarators)
      setOrForget(known, name, value && arraySize === undefined ? lanesOf(value, known) : undefined);
    return;
  }
  for (const expression of statementExpressions(statement))
    for (const target of writtenTargets(expression)) {
      const isPlainStatement = statement.kind === 'operator' && expression === statement;
      const isWhole = target.kind === 'variable' && isPlainStatement;
      const assigned = isWhole ? assignedValue(statement, known) : undefined;
      setOrForget(known, rootName(target), assigned === undefined ? undefined : [assigned]);
    }
}

/** Sets `name`'s lanes, one lane as the name itself, or forgets them all where `lanes` is unknown. */
function setOrForget(known: Map<string, Scalar>, name: string, lanes: readonly Scalar[] | undefined): void {
  forget(known, name);
  if (lanes?.length === 1) known.set(name, lanes[0]!);
  else lanes?.forEach((lane, index) => known.set(laneKey(name, index), lane));
}

function forget(known: Map<string, Scalar>, name: string): void {
  known.delete(name);
  for (let index = 0; index < 4; index++) known.delete(laneKey(name, index));
}

const LETTERS = ['xyzw', 'rgba', 'stpq'] as const;

const laneKey = (name: string, index: number) => `${name}.${'xyzw'[index]}`;

const laneIndex = (letter: string) => LETTERS.map((set) => set.indexOf(letter)).find((index) => index >= 0)!;

/** The value `target op= value` leaves in its target, when both sides are known. */
function assignedValue(
  statement: Statement & { kind: 'operator' },
  known: Map<string, Scalar>
): Scalar | undefined {
  const [target, value] = statement.operands as [Expression, Expression | undefined];
  if (!value) return undefined;
  const right = valueOf(value, known);
  if (right === undefined) return undefined;
  if (statement.op === 'OP_ASSIGN') return right;
  const left = valueOf(target, known);
  const binary = binaryLane(statement.op.replace('OP_ASSIGN_', 'OP_'), target.type as ScalarKind);
  return left === undefined || !binary ? undefined : binary(left, right);
}

/** The value of `expression` with each known variable read as its constant. */
export function valueOf(expression: Expression, known: ReadonlyMap<string, Scalar>): Scalar | undefined {
  const substituted = withSubExpressions(expression, function substitute(part): Expression {
    if (part.kind === 'variable' && known.has(part.name))
      return { kind: 'constant', type: part.type, values: [known.get(part.name)!], position: part.position };
    const lanes = part.kind === 'member' && part.name.length === 1 ? lanesOf(part, known) : undefined;
    if (lanes) return { kind: 'constant', type: part.type, values: lanes, position: part.position };
    return withSubExpressions(part, substitute);
  });
  if (substituted.kind === 'variable' && known.has(substituted.name)) return known.get(substituted.name);
  return constantScalar(substituted, () => undefined);
}

/** Each lane of `expression` where all are known: a constant, known variable, swizzle or constructor. */
function lanesOf(expression: Expression, known: ReadonlyMap<string, Scalar>): Scalar[] | undefined {
  const lanes = shapeOf(expression.type)?.lanes;
  if (lanes === undefined) return undefined;
  if (expression.kind === 'member') {
    const owner = lanesOf(expression.owner, known);
    return owner && [...expression.name].map((letter) => owner[laneIndex(letter)]!);
  }
  if (lanes === 1) {
    const value = valueOf(expression, known);
    return value === undefined ? undefined : [value];
  }
  if (expression.kind === 'constant') return [...expression.values];
  if (expression.kind === 'variable') {
    const values = Array.from({ length: lanes }, (_, index) => known.get(laneKey(expression.name, index)));
    return values.includes(undefined) ? undefined : (values as Scalar[]);
  }
  if (expression.kind === 'operator' && expression.op === 'OP_CONSTRUCT')
    return constructedLanes(expression, known);
  return undefined;
}

/** A vector constructor's lanes, each operand's converted to the vector's scalar, when they fill it. */
function constructedLanes(
  construction: Expression & { kind: 'operator' },
  known: ReadonlyMap<string, Scalar>
): Scalar[] | undefined {
  const shape = shapeOf(construction.type)!;
  const lanes: Scalar[] = [];
  for (const operand of construction.operands) {
    const values = lanesOf(operand, known);
    const from = shapeOf(operand.type)?.scalar;
    if (!values || !from) return undefined;
    lanes.push(...values.map((value) => convertedLane(value, from, shape.scalar)));
  }
  if (lanes.length === 1) return Array.from({ length: shape.lanes }, () => lanes[0]!);
  return lanes.length === shape.lanes ? lanes : undefined;
}

/** `statement` with the local ids of the invocation `local` of a group as constants. */
export function withLocalIds(
  statement: Statement,
  ids: readonly [number, number, number],
  local: number
): Statement {
  const constant = (part: Expression) => (value: number) => scalar('uint', value, part.position);
  const mapped = withExpressionsMapped(block([statement], statement.position), (part) => {
    if (part.kind === 'variable' && part.name === 'gl_LocalInvocationIndex') return constant(part)(local);
    if (
      part.kind === 'member' &&
      part.owner.kind === 'variable' &&
      part.owner.name === 'gl_LocalInvocationID'
    ) {
      const values = [...part.name].map((letter) => ids[laneIndex(letter)]!);
      return { kind: 'constant', type: part.type, values, position: part.position };
    }
    return part;
  });
  return mapped.statements[0]!;
}
