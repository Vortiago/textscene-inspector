import { spendCompileWork } from '../../language/compileWork.js';
import { groupedBy } from '@textscene/utils/byKey';
import { writtenNames } from '../../language/assignment.js';
import { FreshNames } from '../../language/lowering/freshNames.js';
import {
  assign,
  block,
  boolean,
  declaration,
  ifStatement,
  operator,
  variable,
} from '../../language/lowering/nodes.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import type { BlockNode, Expression, FunctionNode, Statement } from '../../language/shaderTree.js';
import { swizzled } from '../../language/swizzle.js';
import {
  someIn,
  everyExpression,
  everyExpressionIn,
  everyStatement,
  isCall,
  statementExpressions,
  withExpressionsMapped,
} from '../../language/treeWalk.js';
import { rewriteFunction } from '../../language/lowering/rewrite.js';
import { asInt, asTexel, constructed, expressionKey, glslCall, isStore, scalar } from './computeCalls.js';
import { ENTRY_INDEX, entryFillMain, entryWritersOf } from './entryFills.js';
import { COMPUTE_GROUP_ROW } from './passNames.js';
import { writerStores, writerTexel, writerTilesOf, type WriterTiles } from './writerTiles.js';
import {
  beforeBarrier,
  containsBarrier,
  dependsOnGroup,
  entryAt,
  isBarrier,
  sharedArrayOf,
  sharedWriteOf,
  type SharedArray,
} from './sharedArrays.js';

/** A point per invocation writes its `ordinal`th entry of `array` in `phase` into its group's tile. */
export interface TileTarget {
  readonly kind: 'tile';
  readonly array: SharedArray;
  readonly phase: number;
  readonly ordinal: number;
  /** A fragment per invocation into a layer per write, or per entry as its writer. Without, a point. */
  readonly fill?: 'writer' | 'entry';
  /** The writes of an invocation, a layer each where the fill is writer-major. */
  readonly layers?: number;
  /** The writer of each entry, its local index times `layers` plus its write's ordinal, or -1. */
  readonly writers?: readonly number[];
}

/** The image a tile pass stores its entries into, which the host binds as the array's next texture. */
export const tileImageName = (name: string) => `compute_tile_${name}`;

/** The texels a group's tile of `array` takes: a square of the next power of two at or over its root. */
export function tileSize({ length }: SharedArray): { readonly width: number; readonly height: number } {
  const width = 2 ** Math.ceil(Math.log2(Math.sqrt(length)));
  return { width, height: Math.ceil(length / width) };
}

/** Whether the shared arrays need a tile per group: an entry differs by group, or phases exceed one. */
export function needsGroupTiles(main: FunctionNode, arrays: readonly SharedArray[]): boolean {
  if (arrays.length === 0) return false;
  const barriers = [...everyStatement(main.body)].filter(
    (statement) => statement.kind === 'operator' && isCall(statement) && statement.function === 'barrier'
  );
  if (barriers.length > 1) return true;
  // With one barrier, every write is before it, and a store's image is no place a local takes a value from.
  const body = beforeBarrier(withoutStores(main).body);
  return [...writesIn(body.statements, arrays)].some(({ write, context }) =>
    dependsOnGroup(body, write, context)
  );
}

function* writesIn(
  statements: readonly Statement[],
  arrays: readonly SharedArray[],
  context: readonly Expression[] = []
): Generator<{ write: NonNullable<ReturnType<typeof sharedWriteOf>>; context: readonly Expression[] }> {
  for (const statement of statements) {
    const write =
      sharedWriteOf(statement, arrays) ?? sharedWriteOf(withPlainWrite(statement, arrays), arrays);
    if (write) yield { write, context };
    if (statement.kind === 'block') yield* writesIn(statement.statements, arrays, context);
    if (statement.kind === 'control flow')
      for (const inner of statement.blocks)
        yield* writesIn(inner.statements, arrays, [...context, ...statement.expressions]);
  }
}

/** The statements between `main`'s barriers, each phase a run that every invocation ends before the next. */
function phasesOf(body: BlockNode): Statement[][] {
  const phases: Statement[][] = [[]];
  for (const statement of body.statements) {
    if (isBarrier(statement)) {
      if (phases.at(-1)!.length > 0) phases.push([]);
      continue;
    }
    if (containsBarrier(statement))
      throw new Error(
        `expected each barrier at the top of main, found one nested at line ${statement.position.line}`
      );
    phases.at(-1)!.push(statement);
  }
  return phases;
}

/** The fill passes' mains in draw order, and the main of each phase that stores the stage's images. */
export interface GroupTileMains {
  readonly fills: readonly { readonly target: TileTarget; readonly main: FunctionNode }[];
  /** In phase order. A phase's stores read the tiles the phases before it filled. */
  readonly storing: readonly { readonly phase: number; readonly main: FunctionNode }[];
  /** The writer-major arrays whose reads find each entry's writer in a table. */
  readonly writerTables: readonly string[];
  /** The writer-major arrays, each a layer per write of its writer. */
  readonly writerMajor: ReadonlySet<string>;
}

/** The entries of every phase's writer table together, past which a phase draws a fill per write instead. */
const WRITER_ENTRIES_AT_MOST = 2 ** 22;

/** `main`, lowered, as a fill main per entry written in each phase, and the storing main. */
export function groupTileMains(
  main: FunctionNode,
  arrays: readonly SharedArray[],
  groupSize: readonly [number, number, number]
): GroupTileMains {
  const phases = phasesOf(main.body);
  const layout: TileLayout = { arrays, writers: writerTilesByArray(phases, arrays, groupSize), groupSize };
  const fills: { target: TileTarget; main: FunctionNode }[] = [];
  const storing: { phase: number; main: FunctionNode }[] = [];
  let writerEntries = 0;
  for (const [phase, statements] of phases.entries()) {
    const before = withoutSharedStatements(phases.slice(0, phase).flat(), arrays, statements);
    const names = new FreshNames(main);
    const written = phaseWrites(statements, layout, names);
    const shared = [...written.locals, ...before, ...written.statements];
    if (hasStore(statements)) storing.push({ phase, main: { ...main, body: block(shared, main.position) } });
    const filled = withoutStores({ ...main, body: block(shared, main.position) }).body.statements;
    // Only the writer reads a write after the last barrier, from its own locals.
    if (phase === phases.length - 1) continue;
    const entriesOf = groupedBy(written.entries, (entry) => entry.array);
    for (const array of arrays) {
      spendCompileWork(1, main.position);
      const entries = entriesOf.get(array);
      if (!entries) continue;
      const target = { kind: 'tile', array, phase } as const;
      const tiles = layout.writers.get(array.name);
      if (tiles) {
        const image = variable(tileImageName(array.name), 'image2D', main.position);
        const values = entries.map(({ value }) => value);
        const body = block(writerStores(image, filled, values), main.position);
        const table = !tiles.places && { writers: tiles.writers };
        const fill = { fill: 'writer', layers: tiles.layers, ...table } as const;
        fills.push({ target: { ...target, ordinal: 0, ...fill }, main: { ...main, body } });
        continue;
      }
      const keys = entries.map(({ indexKey }) => indexKey);
      const hasRoom = writerEntries + array.length <= WRITER_ENTRIES_AT_MOST;
      const writers = hasRoom
        ? entryWritersOf([...before, ...statements], array, keys, groupSize)
        : undefined;
      if (writers) {
        writerEntries += writers.length;
        const previous = entryAt(array, tileTexel(array, variable(ENTRY_INDEX, 'int', main.position)));
        const fill = entryFillMain(main, filled, { array, entries, previous }, tileSize(array), groupSize);
        const entryFill = { fill: 'entry', layers: entries.length, writers } as const;
        fills.push({ target: { ...target, ordinal: 0, ...entryFill }, main: fill });
        continue;
      }
      entries.forEach((_, ordinal) => {
        const body = block([...filled, ...storesOf(entries, ordinal)], main.position);
        fills.push({ target: { ...target, ordinal }, main: { ...main, body } });
      });
    }
  }
  const tabled = [...layout.writers].flatMap(([name, tiles]) => (tiles.places ? [] : [name]));
  return { fills, storing, writerTables: tabled, writerMajor: new Set(layout.writers.keys()) };
}

/** `main` without its image stores: a fill draws a tile, and each image's own pass draws its stores. */
const withoutStores = (main: FunctionNode) =>
  rewriteFunction(main, (statement) => (isStore(statement) ? [] : statement));

const hasStore = (statements: readonly Statement[]) =>
  statements.some((statement) => someIn(everyStatement(block([statement], statement.position)), isStore));

/** The arrays of a stage, those laid out writer-major, and its group size. */
interface TileLayout {
  readonly arrays: readonly SharedArray[];
  readonly writers: ReadonlyMap<string, WriterTiles>;
  readonly groupSize: readonly [number, number, number];
}

function writerTilesByArray(
  phases: readonly Statement[][],
  arrays: readonly SharedArray[],
  groupSize: readonly [number, number, number]
): Map<string, WriterTiles> {
  return new Map(
    arrays.flatMap((array) => {
      const tiles = writerTilesOf(phases, array, groupSize);
      return tiles ? [[array.name, tiles] as const] : [];
    })
  );
}

/** An entry an invocation writes in a phase: locals keeping its last value, place and whether it ran. */
interface WrittenEntry {
  readonly array: SharedArray;
  /** The text of the index the entry's writes name. */
  readonly indexKey: string;
  readonly value: Expression & { kind: 'variable' };
  readonly index: Expression & { kind: 'variable' };
  readonly isWritten: Expression & { kind: 'variable' };
}

/** A phase's statements with each shared write kept in locals, an earlier write read back from them. */
function phaseWrites(statements: readonly Statement[], layout: TileLayout, names: FreshNames) {
  const arrays = layout.arrays;
  const entries: WrittenEntry[] = [];
  const byKey = new Map<string, WrittenEntry>();
  const rewrite = (statement: Statement): Statement[] => {
    const write = sharedWriteOf(withPlainWrite(statement, arrays), arrays);
    if (write) {
      const value = withTileReads(write.value, layout, byKey);
      const entry = entryOf(write.array, write.index, byKey, entries, names);
      return [
        assign(entry.value, value),
        assign(entry.index, asInt(withTileReads(write.index, layout, byKey))),
        assign(entry.isWritten, boolean(true, statement.position)),
      ];
    }
    if (statement.kind === 'block')
      return [{ ...statement, statements: statement.statements.flatMap(rewrite) }];
    if (statement.kind === 'control flow')
      return [
        {
          ...statement,
          expressions: statement.expressions.map((expression) => withTileReads(expression, layout, byKey)),
          blocks: statement.blocks.map((inner) => ({
            ...inner,
            statements: inner.statements.flatMap(rewrite),
          })),
        },
      ];
    return [withTileReads(statement, layout, byKey)];
  };
  const rewritten = statements.flatMap(rewrite);
  const locals = entries.flatMap(({ array, value, index, isWritten }) => [
    declaration(value.name, array.elementType, undefined, value.position),
    declaration(index.name, 'int', scalar('int', 0, index.position), index.position),
    declaration(isWritten.name, 'bool', boolean(false, isWritten.position), isWritten.position),
  ]);
  return { statements: rewritten, locals, entries };
}

/** The locals of the entry `index` of `array` names, the same for each write of the same text. */
function entryOf(
  array: SharedArray,
  index: Expression,
  byKey: Map<string, WrittenEntry>,
  entries: WrittenEntry[],
  names: FreshNames
): WrittenEntry {
  const key = keyOf(array, index);
  const known = byKey.get(key);
  if (known) return known;
  const position = index.position;
  const entry: WrittenEntry = {
    array,
    indexKey: expressionKey(index),
    value: variable(names.next(`${array.name}_entry`), array.elementType, position),
    index: variable(names.next(`${array.name}_index`), 'int', position),
    isWritten: variable(names.next(`${array.name}_written`), 'bool', position),
  };
  byKey.set(key, entry);
  entries.push(entry);
  return entry;
}

/** The same array and index text name the same entry, as an invocation's own write can be read back. */
const keyOf = (array: SharedArray, index: Expression) => `${array.name}[${expressionKey(index)}]`;

/** `statement` as a plain write when it is `array[index] op= value`: its target read, combined, assigned. */
function withPlainWrite(statement: Statement, arrays: readonly SharedArray[]): Statement {
  if (statement.kind !== 'operator' || !statement.op.startsWith('OP_ASSIGN_')) return statement;
  const [target, value] = statement.operands as [Expression, Expression];
  if (target.kind !== 'array element' || target.array.kind !== 'variable') return statement;
  if (!sharedArrayOf(target.array, arrays)) return statement;
  const combined = operator(statement.op.replace('OP_ASSIGN_', 'OP_'), [target, value], statement.position);
  return operator('OP_ASSIGN', [target, combined], statement.position);
}

/** The `ordinal`th entry stored into the array's tile, where the invocation wrote it. */
function storesOf(entries: readonly WrittenEntry[], ordinal: number): Statement[] {
  const { array, value, index, isWritten } = entries[ordinal]!;
  const position = value.position;
  const image = variable(tileImageName(array.name), 'image2D', position);
  const stored = glslCall('imageStore', [image, tileTexel(array, index), asTexel(value)], position);
  return [ifStatement(isWritten, [stored], position)];
}

/** `part` with each read of a shared array its entry in the group's tile, or a local the phase wrote. */
function withTileReads<Part extends Expression | Statement>(
  part: Part,
  { arrays, writers, groupSize }: TileLayout,
  written: ReadonlyMap<string, WrittenEntry>
): Part {
  const read = (expression: Expression): Expression => {
    if (expression.kind !== 'array element' || expression.array.kind !== 'variable') return expression;
    const array = sharedArrayOf(expression.array, arrays);
    if (!array) return expression;
    const own = written.get(keyOf(array, expression.index))?.value;
    if (own) return own;
    const tiles = writers.get(array.name);
    const texel = tiles
      ? writerTexel(array, tiles, asInt(expression.index), groupSize)
      : tileTexel(array, expression.index);
    return entryAt(array, texel);
  };
  const mapped = withExpressionsMapped(block([part as Statement], part.position), read).statements[0]!;
  return mapped as Part;
}

/** The texel of entry `index` in the tile of the invocation's group, laid out x first from the batch's. */
function tileTexel(array: SharedArray, index: Expression): Expression {
  const position = index.position;
  const { width, height } = tileSize(array);
  const int = (value: number) => scalar('int', value, position);
  const lane = (name: string, letter: string) =>
    constructed('int', [member(variable(name, 'uvec3', position), letter)], position);
  const entry = asInt(index);
  const dispatchRow = operator(
    'OP_ADD',
    [
      lane('gl_WorkGroupID', 'y'),
      operator('OP_MUL', [lane('gl_WorkGroupID', 'z'), lane('gl_NumWorkGroups', 'y')], position),
    ],
    position
  );
  const row = operator('OP_SUB', [dispatchRow, variable(COMPUTE_GROUP_ROW, 'int', position)], position);
  const x = operator(
    'OP_ADD',
    [
      operator('OP_MUL', [lane('gl_WorkGroupID', 'x'), int(width)], position),
      operator('OP_MOD', [entry, int(width)], position),
    ],
    position
  );
  const y = operator(
    'OP_ADD',
    [operator('OP_MUL', [row, int(height)], position), operator('OP_DIV', [entry, int(width)], position)],
    position
  );
  return constructed('ivec2', [x, y], position);
}

function member(owner: Expression, letters: string): Expression {
  const node = swizzled(owner, letters);
  if (typeof node === 'string') throw new Error(node);
  return node;
}

/** Drops shared array statements an earlier pass ran, and what only feeds on them; none may reach `later`. */
function withoutSharedStatements(
  statements: readonly Statement[],
  arrays: readonly SharedArray[],
  later: readonly Statement[]
): Statement[] {
  const dropped: Statement[] = [];
  const lost = new Set<string>();
  const sharedNames = new Set(arrays.map(({ name }) => name));
  const drop = (statement: Statement): Statement[] => {
    dropped.push(statement);
    for (const name of writtenNames(block([statement], statement.position))) lost.add(name);
    for (const inner of everyStatement(block([statement], statement.position)))
      if (inner.kind === 'declaration') for (const { name } of inner.declarators) lost.add(name);
    return [];
  };
  const keep = (statement: Statement): Statement[] => {
    if (statement.kind === 'block') return [{ ...statement, statements: statement.statements.flatMap(keep) }];
    // An earlier phase's store draws in that phase's own pass.
    if (isStore(statement)) return [];
    if (isFedByLost(statement, lost)) return drop(statement);
    if (statement.kind === 'control flow' && !touchesShared(statement.expressions, sharedNames))
      return [
        {
          ...statement,
          blocks: statement.blocks.map((inner) => ({ ...inner, statements: inner.statements.flatMap(keep) })),
        },
      ];
    if (touchesShared(statementExpressions(statement), sharedNames)) return drop(statement);
    return [statement];
  };
  const kept = statements.flatMap(keep);
  refuseLostLocals(dropped, arrays, [...kept, ...later]);
  return kept;
}

/** A statement that reads a dropped local and stores nothing, so it only carries the dropped value on. */
function isFedByLost(statement: Statement, lost: ReadonlySet<string>): boolean {
  if (lost.size === 0) return false;
  const whole = block([statement], statement.position);
  if (someIn(everyStatement(whole), isStore)) return false;
  return someIn(everyExpressionIn(whole), (part) => part.kind === 'variable' && lost.has(part.name));
}

function touchesShared(expressions: readonly Expression[], sharedNames: ReadonlySet<string>): boolean {
  return expressions.some((expression) =>
    someIn(everyExpression(expression), (part) => part.kind === 'variable' && sharedNames.has(part.name))
  );
}

/** A dropped statement may write only shared arrays and locals that nothing after it reads. */
function refuseLostLocals(
  dropped: readonly Statement[],
  arrays: readonly SharedArray[],
  after: readonly Statement[]
): void {
  const position: SourcePosition = dropped[0]?.position ?? { file: '', line: 0, column: 0 };
  const lost = writtenNames(block(dropped, position));
  for (const { name } of arrays) lost.delete(name);
  for (const statement of dropped)
    if (statement.kind === 'declaration') for (const { name } of statement.declarators) lost.add(name);
  const read = new Set<string>();
  for (const part of everyExpressionIn(block(after, position)))
    if (part.kind === 'variable') read.add(part.name);
  for (const name of lost)
    if (read.has(name))
      throw new Error(`expected ${name} to hold no shared array's value past its barrier phase`);
}
