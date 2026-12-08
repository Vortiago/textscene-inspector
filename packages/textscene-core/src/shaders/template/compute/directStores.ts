import { writtenNames } from '../../language/assignment.js';
import { block, declaration, flow, ifStatement, operator, variable } from '../../language/lowering/nodes.js';
import type { Expression, FunctionNode, Statement } from '../../language/shaderTree.js';
import { swizzled } from '../../language/swizzle.js';
import { everyExpression, everyStatement } from '../../language/treeWalk.js';
import { constantScalar } from '../constantValue.js';
import { constructed, glslCall, scalar } from './computeCalls.js';
import { COMPUTE_FRAGMENT } from './passNames.js';

/**
 * A store a fragment of the image draws: at the invocation's texel, moved by `offset` where it has
 * one, in the array layer `layer` where it names one.
 */
export interface DirectStore {
  readonly offset?: Expression;
  readonly layer?: number;
}

/** `address` as the invocation's texel, alone, in a constant layer, or plus an offset that reads no value of the invocation's. */
export function directStoreOf(address: Expression, main: FunctionNode): DirectStore | undefined {
  if (isInvocationTexel(address, main)) return {};
  const layer = layerOf(address, main);
  if (layer !== undefined) return { layer };
  if (address.kind !== 'operator' || address.op !== 'OP_ADD') return undefined;
  const [left, right] = address.operands as [Expression, Expression];
  if (isInvocationTexel(left, main) && isUniform(right, main)) return { offset: right };
  if (isInvocationTexel(right, main) && isUniform(left, main)) return { offset: left };
  return undefined;
}

/** `ivec2(gl_GlobalInvocationID.xy)`, through locals set once to it or to its `.xy`, and through `ivec2` of it. */
function isInvocationTexel(address: Expression, main: FunctionNode): boolean {
  if (address.kind === 'variable') return valueOf(address.name, main, isInvocationTexel);
  if (address.kind !== 'operator' || address.op !== 'OP_CONSTRUCT' || address.type !== 'ivec2') return false;
  if (address.operands.length !== 1) return false;
  const [value] = address.operands as [Expression];
  return value.type === 'ivec2' ? isInvocationTexel(value, main) : isInvocationXy(value, main);
}

/** The constant `n` of `ivec3(texel, n)` at the invocation's texel. */
function layerOf(address: Expression, main: FunctionNode): number | undefined {
  if (address.kind !== 'operator' || address.op !== 'OP_CONSTRUCT' || address.type !== 'ivec3')
    return undefined;
  if (address.operands.length !== 2) return undefined;
  const [texel, layer] = address.operands as [Expression, Expression];
  const index = constantScalar(layer, () => undefined);
  if (typeof index !== 'number') return undefined;
  const isTexel = texel.type === 'ivec2' ? isInvocationTexel(texel, main) : isInvocationXy(texel, main);
  return isTexel ? index : undefined;
}

function isInvocationXy(value: Expression, main: FunctionNode): boolean {
  if (value.kind === 'variable') return valueOf(value.name, main, isInvocationXy);
  return (
    value.kind === 'member' &&
    value.name === 'xy' &&
    value.owner.kind === 'variable' &&
    value.owner.name === 'gl_GlobalInvocationID'
  );
}

/** Whether `name` is a local that `main` declares once, never writes, and sets to a value `is` keeps. */
function valueOf(
  name: string,
  main: FunctionNode,
  is: (value: Expression, main: FunctionNode) => boolean
): boolean {
  if (writtenNames(main.body).has(name)) return false;
  const values = [...everyStatement(main.body)].flatMap((statement) =>
    statement.kind === 'declaration'
      ? statement.declarators.filter((declarator) => declarator.name === name).map(({ value }) => value)
      : []
  );
  return values.length === 1 && values[0] !== undefined && is(values[0], main);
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
