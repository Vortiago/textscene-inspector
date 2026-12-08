import { rootName, writtenTargets } from '../../language/assignment.js';
import { block, declaration, flow, ifStatement, operator, variable } from '../../language/lowering/nodes.js';
import type { BlockNode, Expression, FunctionNode, Statement } from '../../language/shaderTree.js';
import { swizzled } from '../../language/swizzle.js';
import {
  everyExpression,
  everyStatement,
  statementBlocks,
  statementExpressions,
} from '../../language/treeWalk.js';
import { isLoop } from './barrierLoops.js';
import { constantScalar } from '../constantValue.js';
import { constructed, expressionKey, glslCall, scalar } from './computeCalls.js';
import { COMPUTE_FRAGMENT } from './passNames.js';

/** A store a fragment draws: at the invocation's texel, moved by any `offset`, in any array `layer`. */
export interface DirectStore {
  readonly offset?: Expression;
  readonly layer?: number;
}

/** `address` as the invocation's texel: alone, in a constant layer, or plus an invocation-free offset. */
export function directStoreOf(address: Expression, main: FunctionNode): DirectStore | undefined {
  const reading = { main, store: address };
  if (isInvocationTexel(address, reading)) return {};
  const layer = layerOf(address, reading);
  if (layer !== undefined) return { layer };
  if (address.kind !== 'operator' || address.op !== 'OP_ADD') return undefined;
  const [left, right] = address.operands as [Expression, Expression];
  if (isInvocationTexel(left, reading) && isUniform(right, main)) return { offset: right };
  if (isInvocationTexel(right, reading) && isUniform(left, main)) return { offset: left };
  return undefined;
}

/** The `main` a store's address is read in, and that address, which a local holds its first value until. */
interface StoreReading {
  readonly main: FunctionNode;
  readonly store: Expression;
}

/** `ivec2(gl_GlobalInvocationID)` or its `.xy`, through locals that hold it and `ivec2` or `uvec2` of it. */
function isInvocationTexel(address: Expression, reading: StoreReading): boolean {
  if (address.kind === 'variable') return valueOf(address.name, reading, isInvocationTexel);
  if (address.kind !== 'operator' || address.op !== 'OP_CONSTRUCT' || address.operands.length !== 1)
    return false;
  if (address.type !== 'ivec2' && address.type !== 'uvec2') return false;
  const [value] = address.operands as [Expression];
  if (value.type === 'ivec2' || value.type === 'uvec2')
    return isInvocationTexel(value, reading) || isInvocationXy(value, reading);
  return value.kind === 'variable' && value.name === 'gl_GlobalInvocationID';
}

/** The constant `n` of `ivec3(texel, n)` or `ivec3(texel.x, texel.y, n)` at the invocation's texel. */
function layerOf(address: Expression, reading: StoreReading): number | undefined {
  if (address.kind !== 'operator' || address.op !== 'OP_CONSTRUCT' || address.type !== 'ivec3')
    return undefined;
  const layer = address.operands.at(-1)!;
  const index = constantScalar(layer, () => undefined);
  if (typeof index !== 'number') return undefined;
  return isTexelOf(address.operands.slice(0, -1), reading) ? index : undefined;
}

/** Whether `lanes` are the invocation's texel whole, or its `.x` and `.y` in turn. */
function isTexelOf(lanes: readonly Expression[], reading: StoreReading): boolean {
  if (lanes.length === 1) {
    const [texel] = lanes as [Expression];
    return texel.type === 'ivec2' ? isInvocationTexel(texel, reading) : isInvocationXy(texel, reading);
  }
  if (lanes.length !== 2) return false;
  const [x, y] = lanes as [Expression, Expression];
  if (x.kind !== 'member' || y.kind !== 'member' || x.name !== 'x' || y.name !== 'y') return false;
  if (expressionKey(x.owner) !== expressionKey(y.owner)) return false;
  return isInvocationTexel(x.owner, reading) || isInvocationXy(x.owner, reading);
}

function isInvocationXy(value: Expression, reading: StoreReading): boolean {
  if (value.kind === 'variable') return valueOf(value.name, reading, isInvocationXy);
  return (
    value.kind === 'member' &&
    value.name === 'xy' &&
    value.owner.kind === 'variable' &&
    value.owner.name === 'gl_GlobalInvocationID'
  );
}

/** Whether `name` is a local that `main` declares once, to a value `is` keeps, and holds at the store. */
function valueOf(
  name: string,
  reading: StoreReading,
  is: (value: Expression, reading: StoreReading) => boolean
): boolean {
  if (isWrittenBefore(name, reading)) return false;
  const values = [...everyStatement(reading.main.body)].flatMap((statement) =>
    statement.kind === 'declaration'
      ? statement.declarators.filter((declarator) => declarator.name === name).map(({ value }) => value)
      : []
  );
  return values.length === 1 && values[0] !== undefined && is(values[0], reading);
}

/** Whether `name` may be written before the store reads it: earlier in `main`, or in a loop that repeats it. */
function isWrittenBefore(name: string, { main, store }: StoreReading): boolean {
  const statements = [...everyStatement(main.body)];
  const at = statements.findIndex((statement) => holds(statement, store));
  const before = at < 0 || isInLoop(main.body, store) ? statements : statements.slice(0, at);
  return before.some((statement) =>
    statementExpressions(statement).some((value) =>
      [...everyExpression(value)].some((part) =>
        writtenTargets(part).some((target) => rootName(target) === name)
      )
    )
  );
}

const holds = (statement: Statement, part: Expression) =>
  statementExpressions(statement).some((value) => [...everyExpression(value)].includes(part));

function isInLoop(block: BlockNode, part: Expression, isLooped = false): boolean {
  return block.statements.some((statement) => {
    const looped = isLooped || (statement.kind === 'control flow' && isLoop(statement));
    if (holds(statement, part)) return looped;
    return statementBlocks(statement).some((inner) => isInLoop(inner, part, looped));
  });
}

/** The built-ins every invocation of a dispatch shares. */
const DISPATCH_BUILT_INS: ReadonlySet<string> = new Set(['gl_NumWorkGroups', 'gl_WorkGroupSize']);

/** A value every invocation of the dispatch shares: it reads no local, parameter or own built-in. */
function isUniform(value: Expression, main: FunctionNode): boolean {
  const own = new Set([...main.arguments.map(({ name }) => name), ...declaredNames(main)]);
  const isShared = (name: string) =>
    !own.has(name) && (!name.startsWith('gl_') || DISPATCH_BUILT_INS.has(name));
  return [...everyExpression(value)].every((part) => part.kind !== 'variable' || isShared(part.name));
}

function declaredNames(main: FunctionNode): string[] {
  return [...everyStatement(main.body)].flatMap((statement) =>
    statement.kind === 'declaration' ? statement.declarators.map(({ name }) => name) : []
  );
}

/** `main` as the fragment its store lands on, moved by `offset`. A fragment no store lands on discards. */
export function movedByOffset(
  main: FunctionNode,
  offset: Expression,
  [x, y, z]: readonly [number, number, number]
): FunctionNode {
  const at = main.position;
  const uint = (value: number) => scalar('uint', value, at);
  const fragment = variable(COMPUTE_FRAGMENT, 'uvec3', at);
  const invocation = variable('compute_invocation', 'ivec2', at);
  const global = variable('gl_GlobalInvocationID', 'uvec3', at);
  const size = constructed('uvec3', [uint(x), uint(y), uint(z)], at);
  const local = variable('gl_LocalInvocationID', 'uvec3', at);
  const moved = operator('OP_SUB', [constructed('ivec2', [lane(fragment, 'xy')], at), offset], at);
  const ids: Statement[] = [
    declaration(
      global.name,
      'uvec3',
      constructed('uvec3', [constructed('uvec2', [invocation], at), lane(fragment, 'z')], at),
      at
    ),
    declaration(local.name, 'uvec3', operator('OP_MOD', [global, size], at), at),
    declaration('gl_WorkGroupID', 'uvec3', operator('OP_DIV', [global, size], at), at),
    declaration('gl_LocalInvocationIndex', 'uint', localIndex(local, x, y), at),
  ];
  const statements = [
    declaration(fragment.name, 'uvec3', variable('gl_GlobalInvocationID', 'uvec3', at), at),
    declaration(invocation.name, 'ivec2', moved, at),
    ifStatement(isOutsideDispatch(invocation, x, y), [flow('FLOW_OP_DISCARD', [], [], at)], at),
    block([...ids, ...main.body.statements], at),
  ];
  return { ...main, body: block(statements, at) };
}

/** Whether `invocation` lies before the first texel or past the last the dispatch's groups cover. */
function isOutsideDispatch(invocation: Expression, x: number, y: number): Expression {
  const at = invocation.position;
  const groups = lane(variable('gl_NumWorkGroups', 'uvec3', at), 'xy');
  const groupSize = constructed('uvec2', [scalar('uint', x, at), scalar('uint', y, at)], at);
  const extent = constructed('ivec2', [operator('OP_MUL', [groups, groupSize], at)], at);
  const zero = constructed('ivec2', [scalar('int', 0, at)], at);
  const before = glslCall('any', [glslCall('lessThan', [invocation, zero], at)], at);
  const past = glslCall('any', [glslCall('greaterThanEqual', [invocation, extent], at)], at);
  return operator('OP_OR', [before, past], at);
}

function localIndex(local: Expression, x: number, y: number): Expression {
  const at = local.position;
  const uint = (value: number) => scalar('uint', value, at);
  const row = operator('OP_MUL', [lane(local, 'y'), uint(x)], at);
  const layer = operator('OP_MUL', [lane(local, 'z'), uint(x * y)], at);
  return operator('OP_ADD', [operator('OP_ADD', [lane(local, 'x'), row], at), layer], at);
}

function lane(value: Expression, letters: string): Expression {
  const picked = swizzled(value, letters);
  if (typeof picked === 'string') throw new Error(picked);
  return picked;
}
