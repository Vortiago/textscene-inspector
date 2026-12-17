import { perObject } from '@textscene/utils/perObject';
import { writtenNames } from '../../language/assignment.js';
import { block, declaration, flow, ifStatement, operator, variable } from '../../language/lowering/nodes.js';
import type { Expression, FunctionNode, Statement } from '../../language/shaderTree.js';
import type { TemplateStageNode } from '../templateTree.js';
import { someIn, everyExpression, isCall } from '../../language/treeWalk.js';
import { constantScalar } from '../constantValue.js';
import { constructed, expressionKey, glslCall, lane, scalar } from './computeCalls.js';
import { mainIndexOf } from './mainIndex.js';
import { COMPUTE_FRAGMENT } from './passNames.js';

/** A store a fragment draws: at the invocation's texel, moved by any `offset`, in any array `layer`. */
export interface DirectStore {
  readonly offset?: Expression;
  readonly layer?: number;
  /** Whether the store is at the invocation's voxel, so a draw per layer covers the image. */
  readonly isEachLayer?: boolean;
  /** Whether the store is down the invocation's column, in the layer its own `z` names. */
  readonly isLayerOfStore?: boolean;
}

/** The functions a stage defines and the names any of them writes: either can differ between invocations. */
export interface StageWrites {
  readonly functions: ReadonlySet<string>;
  readonly written: ReadonlySet<string>;
}

export const stageWritesOf = perObject((stage: TemplateStageNode): StageWrites => {
  const functions = stage.declarations.filter(
    (declaration): declaration is FunctionNode => declaration.kind === 'function'
  );
  return {
    functions: new Set(functions.map(({ name }) => name)),
    written: new Set(functions.flatMap(({ body }) => [...writtenNames(body)])),
  };
});

/** `address` as the invocation's texel: alone, in a constant layer, or plus an invocation-free offset. */
export function directStoreOf(
  address: Expression,
  main: FunctionNode,
  writes: StageWrites
): DirectStore | undefined {
  const reading = { main, store: address };
  if (isInvocationTexel(address, reading)) return {};
  if (isInvocationVoxel(address, reading)) return { isEachLayer: true };
  const layer = layerOf(address, reading);
  if (layer !== undefined) return { layer };
  if (isInvocationColumn(address, reading)) return { isEachLayer: true, isLayerOfStore: true };
  if (address.kind !== 'operator' || address.op !== 'OP_ADD') return undefined;
  const [left, right] = address.operands as [Expression, Expression];
  if (isInvocationTexel(left, reading) && isUniform(right, main, writes)) return { offset: right };
  if (isInvocationTexel(right, reading) && isUniform(left, main, writes)) return { offset: left };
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

/** `ivec3(gl_GlobalInvocationID)` or `ivec3(gl_GlobalInvocationID.xyz)`, through locals that hold it. */
function isInvocationVoxel(address: Expression, reading: StoreReading): boolean {
  if (address.kind === 'variable') return valueOf(address.name, reading, isInvocationVoxel);
  if (address.kind !== 'operator' || address.op !== 'OP_CONSTRUCT' || address.operands.length !== 1)
    return false;
  if (address.type !== 'ivec3') return false;
  const [value] = address.operands as [Expression];
  const id = value.kind === 'member' && value.name === 'xyz' ? value.owner : value;
  return id.kind === 'variable' && id.name === 'gl_GlobalInvocationID';
}

/** `ivec3(texel, z)` at the invocation's texel, as volumetric_fog_process.glsl:707-727 stores. */
function isInvocationColumn(address: Expression, reading: StoreReading): boolean {
  if (address.type !== 'ivec3') return false;
  if (address.kind === 'variable') return valueOf(address.name, reading, isInvocationColumn);
  if (address.kind === 'operator' && address.op === 'OP_ADD') {
    const [left, right] = address.operands as [Expression, Expression];
    return (
      (isInvocationColumn(left, reading) && isDepthOnly(right)) ||
      (isDepthOnly(left) && isInvocationColumn(right, reading))
    );
  }
  if (address.kind !== 'operator' || address.op !== 'OP_CONSTRUCT') return false;
  return isTexelOf(address.operands.slice(0, -1), reading);
}

/** `ivec3(0, 0, z)`, which moves an address down its column alone. */
function isDepthOnly(value: Expression): boolean {
  if (value.kind !== 'operator' || value.op !== 'OP_CONSTRUCT' || value.operands.length !== 3) return false;
  return value.operands.slice(0, 2).every((lane) => constantScalar(lane, () => undefined) === 0);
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

/** Whether `name` is a local of a block around the store, its value one `is` keeps at the store. */
function valueOf(
  name: string,
  reading: StoreReading,
  is: (value: Expression, reading: StoreReading) => boolean
): boolean {
  const index = mainIndexOf(reading.main);
  if (index.isWrittenBefore(name, reading.store)) return false;
  const values = index.valuesAround(name, reading.store);
  return values.length === 1 && values[0] !== undefined && is(values[0], reading);
}

/** The built-ins every invocation of a dispatch shares. */
const DISPATCH_BUILT_INS: ReadonlySet<string> = new Set(['gl_NumWorkGroups', 'gl_WorkGroupSize']);

/** A value every invocation shares: it calls no function of the stage and reads nothing one writes. */
function isUniform(value: Expression, main: FunctionNode, writes: StageWrites): boolean {
  const { own } = mainIndexOf(main);
  const isShared = (name: string) =>
    !own.has(name) && !writes.written.has(name) && (!name.startsWith('gl_') || DISPATCH_BUILT_INS.has(name));
  return !someIn(
    everyExpression(value),
    (part) =>
      (part.kind === 'variable' && !isShared(part.name)) ||
      (isCall(part) && writes.functions.has(part.function))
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
