import { block, declaration, ifStatement, operator, variable } from '../../language/lowering/nodes.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import type { Expression, Scalar, Statement } from '../../language/shaderTree.js';
import type { GlobalNode } from '../templateTree.js';
import { swizzled } from '../../language/swizzle.js';
import { writtenNames, writtenTargets } from '../../language/assignment.js';
import { everyExpression, everyExpressionIn } from '../../language/treeWalk.js';
import { asTexel, constructed, expressionKey, glslCall, scalar } from './computeCalls.js';
import { remember, valueOf, withLocalIds } from './knownScalars.js';
import { COMPUTE_FRAGMENT } from './passNames.js';
import { samplerGlobals, sharedArrayOf, sharedWriteOf, type SharedArray } from './sharedArrays.js';

/** An array one phase fills a layer per write: entry `j` is write `writers[j] % layers` of its writer. */
export interface WriterTiles {
  readonly phase: number;
  readonly layers: number;
  readonly writers: readonly number[];
}

/** `array`'s writer tiles, when every entry has one writer that the local ids alone name. */
export function writerTilesOf(
  phases: readonly (readonly Statement[])[],
  array: SharedArray,
  [x, y, z]: readonly [number, number, number]
): WriterTiles | undefined {
  const writing = phases.flatMap((statements, phase) =>
    statements.some((statement) => writesArray(statement, array)) ? [phase] : []
  );
  if (writing.length !== 1) return undefined;
  const phase = writing[0]!;
  const earlier = phases.slice(0, phase).flat();
  if (earlier.some((statement) => entriesIn(statement, array).length > 0)) return undefined;
  const firsts = firstWrites(phases[phase]!, array);
  if (!firsts) return undefined;
  const statements = [...earlier, ...phases[phase]!];
  const writers = new Array<number>(array.length).fill(-1);
  for (let local = 0; local < x * y * z; local++) {
    const ids = [local % x, Math.floor(local / x) % y, Math.floor(local / (x * y))] as const;
    const entries = entriesWritten(statements, firsts, array, ids, local);
    if (!entries) return undefined;
    for (const [ordinal, entry] of entries.entries()) {
      if (writers[entry] !== -1) return undefined;
      writers[entry] = local * firsts.size + ordinal;
    }
  }
  return writers.includes(-1) ? undefined : { phase, layers: firsts.size, writers };
}

/** The unconditional writes that first name each entry, when no read or write names an entry before them. */
function firstWrites(statements: readonly Statement[], array: SharedArray): Set<Statement> | undefined {
  const keys = new Set<string>();
  const firsts = new Set<Statement>();
  const changed = writtenNames(block(statements, statements[0]!.position));
  for (const statement of statements) {
    const write = writeOf(statement, array);
    const key = write && expressionKey(write.index);
    const isFirst = key !== undefined && !keys.has(key);
    const named = isFirst
      ? [write!.index, write!.value].flatMap((part) => entriesIn(part, array))
      : entriesIn(statement, array);
    if (named.some((entry) => !keys.has(expressionKey(entry.index)))) return undefined;
    if (!isFirst) continue;
    if ([...everyExpression(write!.index)].some((part) => part.kind === 'variable' && changed.has(part.name)))
      return undefined;
    keys.add(key);
    firsts.add(statement);
  }
  return firsts;
}

/** The entries the invocation `local` first writes, in order, or nothing where one is unknown. */
function entriesWritten(
  statements: readonly Statement[],
  firsts: ReadonlySet<Statement>,
  array: SharedArray,
  ids: readonly [number, number, number],
  local: number
): number[] | undefined {
  const known = new Map<string, Scalar>();
  const entries: number[] = [];
  for (const statement of statements) {
    const resolved = withLocalIds(statement, ids, local);
    if (firsts.has(statement)) {
      const entry = valueOf(writeOf(resolved, array)!.index, known);
      if (typeof entry !== 'number' || entry < 0 || entry >= array.length) return undefined;
      entries.push(entry);
    }
    remember(resolved, known);
  }
  return entries;
}

function writeOf(statement: Statement, array: SharedArray) {
  const write = sharedWriteOf(statement, [array]);
  return write?.array === array ? write : undefined;
}

/** Whether `statement`, or one inside it, writes an entry of `array`. */
function writesArray(statement: Statement, array: SharedArray): boolean {
  return [...everyExpressionIn(block([statement], statement.position))].some((expression) =>
    writtenTargets(expression).some((target) => isEntryOf(target, array))
  );
}

/** Each entry of `array` that `part` reads or writes. */
function entriesIn(
  part: Statement | Expression,
  array: SharedArray
): (Expression & { kind: 'array element' })[] {
  return [...everyExpressionIn(block([part as Statement], part.position))].filter(
    (expression): expression is Expression & { kind: 'array element' } => isEntryOf(expression, array)
  );
}

const isEntryOf = (expression: Expression, array: SharedArray) =>
  expression.kind === 'array element' &&
  expression.array.kind === 'variable' &&
  sharedArrayOf(expression.array, [array]) !== undefined;

/** The texture a read of `array` finds each entry's writer in: its column and row in the group's tiles. */
export const writerTableName = (array: string) => `compute_writers_${array}`;

/** Texel `j` holds entry `j`'s writer: its column in its group, and its row in the layer `rows` high. */
export function writerPlaces(
  { layers, writers }: Pick<WriterTiles, 'layers' | 'writers'>,
  x: number,
  rows: number
): Float32Array {
  const places = new Float32Array(writers.length * 4);
  writers.forEach((writer, entry) => {
    const local = Math.floor(writer / layers);
    places[entry * 4] = local % x;
    places[entry * 4 + 1] = Math.floor(local / x) + (writer % layers) * rows;
  });
  return places;
}

/** The sampler of each writer-major array's table. */
export function writerTableGlobals(arrays: readonly string[], position: SourcePosition): GlobalNode[] {
  return samplerGlobals(arrays.map(writerTableName), position);
}

/** The layer of a writer-major tile the fragment draws, so the write of its invocation it keeps. */
const WRITER_LAYER = 'compute_writer_layer';

/** A writer fill: layer `i` runs its own copy of `statements`, so the compiler drops the other writes. */
export function writerLayers(
  image: Expression,
  statements: readonly Statement[],
  values: readonly Expression[],
  groupSize: readonly [number, number, number]
): Statement[] {
  const at = image.position;
  const layer = variable(WRITER_LAYER, 'int', at);
  const texel = constructed('ivec2', [lane(variable('gl_GlobalInvocationID', 'uvec3', at), 'xy')], at);
  return [
    declaration(layer.name, 'int', fragmentLayer(groupSize, at), at),
    ...values.map((value, ordinal) =>
      ifStatement(
        operator('OP_EQUAL', [layer, scalar('int', ordinal, at)], at),
        [block([...statements, glslCall('imageStore', [image, texel, asTexel(value)], at)], at)],
        at
      )
    ),
  ];
}

/** How far a writer fill's fragment lies from its invocation's texel: the first row of its layer. */
export function writerLayerOffset(
  groupSize: readonly [number, number, number],
  at: SourcePosition
): Expression {
  const layerStart = operator('OP_MUL', [fragmentLayer(groupSize, at), layerRows(groupSize, at)], at);
  return constructed('ivec2', [scalar('int', 0, at), layerStart], at);
}

function fragmentLayer(groupSize: readonly [number, number, number], at: SourcePosition): Expression {
  const row = constructed('int', [lane(variable(COMPUTE_FRAGMENT, 'uvec3', at), 'y')], at);
  return operator('OP_DIV', [row, layerRows(groupSize, at)], at);
}

/** A layer is one row of texels per row of invocations the dispatch runs. */
function layerRows([, y]: readonly [number, number, number], at: SourcePosition): Expression {
  const groups = constructed('int', [lane(variable('gl_NumWorkGroups', 'uvec3', at), 'y')], at);
  return operator('OP_MUL', [groups, scalar('int', y, at)], at);
}

/** The texel of entry `index` of `array`: its writer's, in the layer of its writer's write. */
export function writerTexel(
  array: SharedArray,
  index: Expression,
  [x, y]: readonly [number, number, number]
): Expression {
  const at = index.position;
  const table = variable(writerTableName(array.name), 'sampler2D', at);
  const entry = constructed('ivec2', [index, scalar('int', 0, at)], at);
  const place = glslCall('texelFetch', [table, entry, scalar('int', 0, at)], at);
  const group = lane(variable('gl_WorkGroupID', 'uvec3', at), 'xy');
  const size = constructed('ivec2', [scalar('int', x, at), scalar('int', y, at)], at);
  const origin = operator('OP_MUL', [constructed('ivec2', [group], at), size], at);
  return operator('OP_ADD', [origin, constructed('ivec2', [lane(place, 'xy')], at)], at);
}

function lane(value: Expression, letters: string): Expression {
  const picked = swizzled(value, letters);
  if (typeof picked === 'string') throw new Error(picked);
  return picked;
}
