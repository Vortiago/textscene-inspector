import { writtenNames } from '../../language/assignment.js';
import {
  assign,
  block,
  declaration,
  flow,
  ifStatement,
  operator,
  variable,
} from '../../language/lowering/nodes.js';
import type { Expression, FunctionNode, Scalar, Statement } from '../../language/shaderTree.js';
import { swizzled } from '../../language/swizzle.js';
import { everyExpression, statementBlocks } from '../../language/treeWalk.js';
import { asTexel, constructed, expressionKey, glslCall, scalar } from './computeCalls.js';
import { remember, valueOf, withLocalIds } from './knownScalars.js';
import { COMPUTE_COLOR } from './passNames.js';
import { sharedArrayOf, type SharedArray } from './sharedArrays.js';

/** The texture an entry fill finds each entry's writer in: its local index, and its write's ordinal. */
export const ENTRY_WRITERS = 'compute_entry_writers';

/** The entry of the group's tile an entry fill's fragment draws. */
export const ENTRY_INDEX = 'compute_tile_entry';

/**
 * Each entry's writer in a group, its local index times `keys.length` plus its key's ordinal, or -1.
 * A condition on a write does not count, as the fill keeps the old entry where the write does not run.
 */
export function entryWritersOf(
  statements: readonly Statement[],
  array: SharedArray,
  keys: readonly string[],
  [x, y, z]: readonly [number, number, number]
): number[] | undefined {
  const changed = writtenNames(block(statements, statements[0]!.position));
  const writers = new Array<number>(array.length).fill(-1);
  for (let local = 0; local < x * y * z; local++) {
    const ids = [local % x, Math.floor(local / x) % y, Math.floor(local / (x * y))] as const;
    const writes = writesOf(statements, { array, keys, changed }, ids, local);
    if (!writes) return undefined;
    for (const [entry, ordinal] of writes) {
      const writer = local * keys.length + ordinal;
      if (writers[entry] !== -1 && writers[entry] !== writer) return undefined;
      writers[entry] = writer;
    }
  }
  return writers;
}

/** What a phase writes: the array, its keys in ordinal order, and the locals the phase changes. */
interface PhaseKeys {
  readonly array: SharedArray;
  readonly keys: readonly string[];
  readonly changed: ReadonlySet<string>;
}

/** The entry and key ordinal of each write the invocation `local` can run, or nothing where one is unknown. */
function writesOf(
  statements: readonly Statement[],
  { array, keys, changed }: PhaseKeys,
  ids: readonly [number, number, number],
  local: number
): [number, number][] | undefined {
  const writes: [number, number][] = [];
  const isEntryKnown = (index: Expression, known: ReadonlyMap<string, Scalar>) => {
    const ordinal = keys.indexOf(expressionKey(index));
    if (ordinal < 0 || readsAny(index, changed)) return false;
    const entry = valueOf(withLocalIds(index as Statement, ids, local) as Expression, known);
    if (typeof entry !== 'number' || entry < 0 || entry >= array.length) return false;
    writes.push([entry, ordinal]);
    return true;
  };
  const visit = (part: readonly Statement[], known: Map<string, Scalar>): boolean => {
    for (const statement of part) {
      const index = writtenIndex(statement, array);
      if (index && !isEntryKnown(index, known)) return false;
      const blocks = statementBlocks(statement);
      for (const inner of blocks) if (!visit(inner.statements, new Map(known))) return false;
      if (blocks.length === 0) remember(withLocalIds(statement, ids, local), known);
      else for (const name of writtenNames(block([statement], statement.position))) known.delete(name);
    }
    return true;
  };
  return visit(statements, new Map()) ? writes : undefined;
}

/** The index `statement` writes `array` at, plainly or combined with its old value. */
function writtenIndex(statement: Statement, array: SharedArray): Expression | undefined {
  if (statement.kind !== 'operator' || !statement.op.startsWith('OP_ASSIGN')) return undefined;
  const target = statement.operands[0]!;
  if (target.kind !== 'array element' || target.array.kind !== 'variable') return undefined;
  return sharedArrayOf(target.array, [array]) ? target.index : undefined;
}

const readsAny = (expression: Expression, names: ReadonlySet<string>) =>
  [...everyExpression(expression)].some((part) => part.kind === 'variable' && names.has(part.name));

/** The written entry of one key: its value, and whether the invocation wrote it. */
export interface KeyedEntry {
  readonly value: Expression;
  readonly isWritten: Expression;
}

/**
 * `statements` run by the fragment at an entry of a group's tile, as the invocation that
 * writes it: the fragment keeps that write, or the entry's old value, `previous`, where none ran.
 */
export function entryFillMain(
  main: FunctionNode,
  statements: readonly Statement[],
  { array, entries, previous }: { array: SharedArray; entries: readonly KeyedEntry[]; previous: Expression },
  tile: { readonly width: number; readonly height: number },
  [x, y, z]: readonly [number, number, number]
): FunctionNode {
  const at = main.position;
  const uint = (value: number) => scalar('uint', value, at);
  const fragment = variable('compute_fragment', 'uvec3', at);
  const entry = variable(ENTRY_INDEX, 'int', at);
  const place = variable('compute_tile', 'uvec2', at);
  const writer = variable('compute_writer', 'vec4', at);
  const localIndex = variable('compute_local', 'uint', at);
  const ordinal = variable('compute_ordinal', 'int', at);
  const xy = lane(fragment, 'xy');
  const column = constructed('int', [operator('OP_MOD', [lane(fragment, 'x'), uint(tile.width)], at)], at);
  const row = constructed('int', [operator('OP_MOD', [lane(fragment, 'y'), uint(tile.height)], at)], at);
  const writerAt = glslCall(
    'texelFetch',
    [
      variable(ENTRY_WRITERS, 'sampler2D', at),
      constructed('ivec2', [entry, scalar('int', 0, at)], at),
      scalar('int', 0, at),
    ],
    at
  );
  const groups = lane(variable('gl_NumWorkGroups', 'uvec3', at), 'y');
  const groupId = constructed(
    'uvec3',
    [
      lane(place, 'x'),
      operator('OP_MOD', [lane(place, 'y'), groups], at),
      operator('OP_DIV', [lane(place, 'y'), groups], at),
    ],
    at
  );
  const localId = constructed(
    'uvec3',
    [
      operator('OP_MOD', [localIndex, uint(x)], at),
      operator('OP_MOD', [operator('OP_DIV', [localIndex, uint(x)], at), uint(y)], at),
      operator('OP_DIV', [localIndex, uint(x * y)], at),
    ],
    at
  );
  const size = constructed('uvec3', [uint(x), uint(y), uint(z)], at);
  const groupVariable = variable('gl_WorkGroupID', 'uvec3', at);
  const localVariable = variable('gl_LocalInvocationID', 'uvec3', at);
  const global = operator('OP_ADD', [operator('OP_MUL', [groupVariable, size], at), localVariable], at);
  const color = variable(COMPUTE_COLOR, 'vec4', at);
  const kept = entries.map(({ value, isWritten }, index) => {
    const isOrdinal = operator('OP_EQUAL', [ordinal, scalar('int', index, at)], at);
    return ifStatement(operator('OP_AND', [isOrdinal, isWritten], at), [assign(color, asTexel(value))], at);
  });
  const ids = [
    declaration(groupVariable.name, 'uvec3', groupId, at),
    declaration(localVariable.name, 'uvec3', localId, at),
    declaration('gl_LocalInvocationIndex', 'uint', localIndex, at),
    declaration('gl_GlobalInvocationID', 'uvec3', global, at),
  ];
  const body = [
    declaration(fragment.name, 'uvec3', variable('gl_GlobalInvocationID', 'uvec3', at), at),
    declaration(
      entry.name,
      'int',
      operator('OP_ADD', [operator('OP_MUL', [row, scalar('int', tile.width, at)], at), column], at),
      at
    ),
    ifStatement(
      operator('OP_GREATER_EQUAL', [entry, scalar('int', array.length, at)], at),
      [flow('FLOW_OP_DISCARD', [], [], at)],
      at
    ),
    declaration(
      place.name,
      'uvec2',
      operator('OP_DIV', [xy, constructed('uvec2', [uint(tile.width), uint(tile.height)], at)], at),
      at
    ),
    declaration(writer.name, 'vec4', writerAt, at),
    declaration(
      localIndex.name,
      'uint',
      constructed('uint', [glslCall('max', [lane(writer, 'x'), scalar('float', 0, at)], at)], at),
      at
    ),
    declaration(ordinal.name, 'int', constructed('int', [lane(writer, 'y')], at), at),
    block([...ids, ...statements, assign(color, asTexel(previous)), ...kept], at),
  ];
  return { ...main, body: block(body, at) };
}

function lane(value: Expression, letters: string): Expression {
  const picked = swizzled(value, letters);
  if (typeof picked === 'string') throw new Error(picked);
  return picked;
}
