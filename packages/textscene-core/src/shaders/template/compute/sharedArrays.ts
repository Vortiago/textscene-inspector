import { perObject } from '@textscene/utils/perObject';
import { variable } from '../../language/lowering/nodes.js';
import { swizzled } from '../../language/swizzle.js';
import { rootName, writtenTargets } from '../../language/assignment.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import type { BlockNode, Expression, Statement } from '../../language/shaderTree.js';
import {
  someIn,
  everyExpression,
  isCall,
  statementBlocks,
  statementExpressions,
  withSubExpressions,
} from '../../language/treeWalk.js';
import type { GlobalNode, TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { BARRIER_CALLS, constructed, glslCall, scalar } from './computeCalls.js';

/** A `shared` array of a compute stage, which a pass of its own fills as a texture one texel an entry. */
export interface SharedArray {
  readonly name: string;
  readonly elementType: string;
  readonly length: number;
}

/** Whether `part` declares variables a work group shares. */
export const isSharedGlobal = (part: TemplateDeclaration): part is GlobalNode =>
  part.kind === 'global' && part.qualifiers.words.includes('shared');

/**
 * The names of every `shared` variable of `stage`.
 *
 * @canonical The shared variables of a compute stage
 */
export const sharedNamesOf = (stage: TemplateStageNode): Set<string> =>
  new Set(
    stage.declarations.filter(isSharedGlobal).flatMap((part) => part.declarators.map(({ name }) => name))
  );

/** The texture a pass after the fill reads a shared array from. */
export const sharedTextureName = (name: string) => `compute_shared_${name}`;

/** The lanes of a texel an element type of up to four floats takes. */
const FLOAT_LANES: ReadonlyMap<string, string> = new Map([
  ['float', 'x'],
  ['vec2', 'xy'],
  ['vec3', 'xyz'],
  ['vec4', 'xyzw'],
]);

/** Each `shared` array of `stage`, or a refusal for one a texel cannot hold. */
export function sharedArraysOf(stage: TemplateStageNode): SharedArray[] {
  return stage.declarations.flatMap((part) => {
    if (!isSharedGlobal(part)) return [];
    return part.declarators.map(({ name, arraySize }) => {
      if (!arraySize)
        throw new Error(`expected an array for the shared variable ${name}, found one ${part.type}`);
      if (!FLOAT_LANES.has(part.type))
        throw new Error(`expected a shared array of float vectors, found ${part.type} ${name}[${arraySize}]`);
      return { name, elementType: part.type, length: arraySize };
    });
  });
}

/** The samplers a stage reads its shared arrays from after their fill, a layer per write in `layered`. */
export function sharedTextureGlobals(
  arrays: readonly SharedArray[],
  position: SourcePosition,
  layered: ReadonlySet<string> = new Set()
): GlobalNode[] {
  return arrays.map(({ name }) =>
    samplerGlobal(sharedTextureName(name), layered.has(name) ? 'sampler2DArray' : 'sampler2D', position)
  );
}

/** A `uniform sampler2D` for each of `names`. */
export function samplerGlobals(names: readonly string[], position: SourcePosition): GlobalNode[] {
  return names.map((name) => samplerGlobal(name, 'sampler2D', position));
}

function samplerGlobal(name: string, type: string, position: SourcePosition): GlobalNode {
  return {
    kind: 'global',
    qualifiers: { layout: [], words: ['uniform'] },
    type,
    declarators: [{ name, position }],
    position,
  };
}

const arraysByName = perObject(
  (arrays: readonly SharedArray[]) => new Map(arrays.map((array) => [array.name, array]))
);

/** The shared array `array`, a variable, names, or nothing. */
export function sharedArrayOf(array: Expression & { kind: 'variable' }, arrays: readonly SharedArray[]) {
  return arraysByName(arrays).get(array.name);
}

/** The shared array an assignment statement writes an element of, or nothing. */
export function sharedWriteOf(statement: Statement, arrays: readonly SharedArray[]): SharedWrite | undefined {
  if (statement.kind !== 'operator' || statement.op !== 'OP_ASSIGN') return undefined;
  const [target, value] = statement.operands as [Expression, Expression];
  if (target.kind !== 'array element' || target.array.kind !== 'variable') return undefined;
  const array = sharedArrayOf(target.array, arrays);
  return array && { array, index: target.index, value };
}

export interface SharedWrite {
  readonly array: SharedArray;
  readonly index: Expression;
  readonly value: Expression;
}

export const isBarrier = (statement: Statement) =>
  statement.kind === 'operator' && isCall(statement) && BARRIER_CALLS.has(statement.function);

export const containsBarrier = (statement: Statement): boolean =>
  isBarrier(statement) || statementBlocks(statement).some((inner) => inner.statements.some(containsBarrier));

/** `body` without its barriers. */
export function withoutBarriers(body: BlockNode): BlockNode {
  const statements = body.statements
    .filter((statement) => !isBarrier(statement))
    .map(withInnerBlocks(withoutBarriers));
  return { ...body, statements };
}

/** The statements of `body` before its barrier: a statement that holds it keeps its part before it. */
export function beforeBarrier(body: BlockNode): BlockNode {
  const statements: Statement[] = [];
  for (const statement of body.statements) {
    if (isBarrier(statement)) break;
    if (!containsBarrier(statement)) {
      statements.push(statement);
      continue;
    }
    if (statement.kind === 'control flow' && statement.flow !== 'FLOW_OP_IF')
      throw new Error(
        `expected a barrier outside every loop, found one in a loop at line ${statement.position.line}`
      );
    statements.push(
      withInnerBlocks((inner) => (inner.statements.some(containsBarrier) ? beforeBarrier(inner) : inner))(
        statement
      )
    );
    break;
  }
  return { ...body, statements };
}

const withInnerBlocks =
  (map: (inner: BlockNode) => BlockNode) =>
  (statement: Statement): Statement => {
    if (statement.kind === 'block') return map(statement);
    if (statement.kind !== 'control flow') return statement;
    return { ...statement, blocks: statement.blocks.map(map) };
  };

/** `body` with each read of a shared array an element of its texture. */
export function withSharedReads(body: BlockNode, arrays: readonly SharedArray[]): BlockNode {
  const read = (expression: Expression): Expression => {
    const mapped = withSubExpressions(expression, read);
    if (mapped.kind !== 'array element' || mapped.array.kind !== 'variable') return mapped;
    const array = sharedArrayOf(mapped.array, arrays);
    return array ? texelOf(array, mapped.index, mapped.position) : mapped;
  };
  const statement = (part: Statement): Statement => {
    if (part.kind === 'block') return withSharedReads(part, arrays);
    if (part.kind === 'control flow')
      return {
        ...part,
        expressions: part.expressions.map(read),
        blocks: part.blocks.map((inner) => withSharedReads(inner, arrays)),
      };
    if (part.kind === 'declaration')
      return {
        ...part,
        declarators: part.declarators.map((d) => (d.value ? { ...d, value: read(d.value) } : d)),
      };
    if (part.kind === 'slot') return part;
    return read(part);
  };
  return { ...body, statements: body.statements.map(statement) };
}

/** `body` without its writes into shared arrays, which their texture holds already. */
export function withoutSharedWrites(body: BlockNode, arrays: readonly SharedArray[]): BlockNode {
  const statements = body.statements
    .filter((statement) => !sharedWriteOf(statement, arrays))
    .map(withInnerBlocks((inner) => withoutSharedWrites(inner, arrays)));
  return { ...body, statements };
}

function texelOf(array: SharedArray, index: Expression, position: SourcePosition): Expression {
  const column = index.type === 'int' ? index : constructed('int', [index], position);
  return entryAt(array, constructed('ivec2', [column, scalar('int', 0, position)], position));
}

/** The entry of `array` its texture holds at `texel`, as its element type: an `ivec3` reads a layer. */
export function entryAt(array: SharedArray, texel: Expression): Expression {
  const position = texel.position;
  const sampler = texel.type === 'ivec3' ? 'sampler2DArray' : 'sampler2D';
  const texture = variable(sharedTextureName(array.name), sampler, position);
  const fetched = glslCall('texelFetch', [texture, texel, scalar('int', 0, position)], position);
  const lanes = FLOAT_LANES.get(array.elementType)!;
  if (lanes === 'xyzw') return fetched;
  const member = swizzled(fetched, lanes);
  if (typeof member === 'string') throw new Error(member);
  return member;
}

/** Whether the value or position of `write`, or a branch it stands in, reads an id that differs by group. */
export function dependsOnGroup(body: BlockNode, write: SharedWrite, context: readonly Expression[]): boolean {
  const tainted = groupTainted(body);
  return [write.index, write.value, ...context].some((expression) => readsAny(expression, tainted));
}

function readsAny(expression: Expression, names: ReadonlySet<string>): boolean {
  return someIn(everyExpression(expression), (part) => part.kind === 'variable' && names.has(part.name));
}

/** The ids that differ from one group to the next, and every local a value or a branch of them reaches. */
const GROUP_IDS = ['gl_GlobalInvocationID', 'gl_WorkGroupID'];

/** Built once per body: `dependsOnGroup` runs for each shared write of it. */
const groupTainted = perObject((body: BlockNode) => reachedFrom(GROUP_IDS, new GroupFlows(body).flows));

/** The names `flows` reaches from `starts`, in one walk along its edges. */
function reachedFrom(starts: readonly string[], flows: ReadonlyMap<string, readonly string[]>): Set<string> {
  const reached = new Set(starts);
  const pending = [...starts];
  while (pending.length)
    // eslint-disable-next-line work/nested-loop-spends-work -- `reached` lets each name in once, so the walk takes each edge once.
    for (const next of flows.get(pending.pop()!) ?? [])
      if (!reached.has(next)) {
        reached.add(next);
        pending.push(next);
      }
  return reached;
}

/** Each name to the names its values and branches write. A branch node is `#` and a number. */
class GroupFlows {
  readonly flows = new Map<string, string[]>();
  private branches = 0;

  constructor(body: BlockNode) {
    this.walk(body, undefined);
  }

  private walk(block: BlockNode, branch: string | undefined): void {
    for (const statement of block.statements) {
      if (statement.kind === 'declaration')
        for (const { name, value } of statement.declarators) this.write(name, value, branch);
      for (const expression of statementExpressions(statement))
        for (const target of writtenTargets(expression)) this.write(rootName(target), expression, branch);
      const inner = this.branchOf(statement, branch);
      for (const nested of statementBlocks(statement)) this.walk(nested, inner);
    }
  }

  private write(name: string, value: Expression | undefined, branch: string | undefined): void {
    if (branch) this.flow(branch, name);
    if (value) for (const read of namesRead(value)) this.flow(read, name);
  }

  private branchOf(statement: Statement, outer: string | undefined): string | undefined {
    if (statement.kind !== 'control flow' || statement.expressions.length === 0) return outer;
    const branch = `#${this.branches++}`;
    if (outer) this.flow(outer, branch);
    for (const expression of statement.expressions)
      for (const read of namesRead(expression)) this.flow(read, branch);
    return branch;
  }

  private flow(from: string, to: string): void {
    const targets = this.flows.get(from);
    if (targets) targets.push(to);
    else this.flows.set(from, [to]);
  }
}

function* namesRead(expression: Expression): Generator<string> {
  for (const part of everyExpression(expression)) if (part.kind === 'variable') yield part.name;
}
