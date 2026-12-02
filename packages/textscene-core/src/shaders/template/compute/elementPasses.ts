import { printExpression } from '../../language/printer.js';
import { writtenNames, writtenTargets } from '../../language/assignment.js';
import { lowerFunction } from '../../language/lowering/lower.js';
import {
  assign,
  block,
  boolean,
  declaration,
  ifStatement,
  operator,
  variable,
} from '../../language/lowering/nodes.js';
import { swizzled } from '../../language/swizzle.js';
import type {
  ArrayElementNode,
  Expression,
  FieldNode,
  FunctionNode,
  Statement,
  StructNode,
} from '../../language/shaderTree.js';
import {
  everyExpression,
  everyExpressionIn,
  statementBlocks,
  statementExpressions,
  withExpressionsMapped,
} from '../../language/treeWalk.js';
import { blockLayout, columnStride, elementStride } from '../blockLayout.js';
import { glslShapeOf } from '../glslTypes.js';
import { namedRow } from '../glslRows.js';
import { ROW_TEXELS, TEXEL_WORDS } from '../rowStore.js';
import type { InterfaceBlockNode, TemplateStageNode } from '../templateTree.js';
import { constructed, glslCall, scalar } from './computeCalls.js';
import { COMPUTE_ATLAS_SIZE, COMPUTE_PLACE, COMPUTE_VALUE, OFF_TARGET } from './scatterPasses.js';

/** A storage buffer a stage writes in place: each invocation reads and writes one element of its array. */
export interface ElementBuffer {
  readonly name: string;
  /** The array of no size that ends the block, which holds the elements. */
  readonly array: string;
  readonly elementType: string;
  /** The texels of one element, in a row texture's texels of four words. */
  readonly texels: number;
  /** The texel the first element starts at, after the members before the array. */
  readonly firstTexel: number;
}

const BYTES_OF_TEXEL = TEXEL_WORDS * 4;

/** The buffer `stage` writes into, or nothing for a stage that writes no buffer. */
export function writtenBuffer(stage: TemplateStageNode): ElementBuffer | undefined {
  const blocks = stage.declarations.filter(
    (part): part is InterfaceBlockNode =>
      part.kind === 'interface block' && part.qualifiers.words.includes('buffer') && !!part.instanceName
  );
  const written = new Set<string>();
  for (const part of stage.declarations) {
    if (part.kind !== 'function') continue;
    for (const target of [...everyExpressionIn(part.body)].flatMap(writtenTargets))
      if (blocks.some((candidate) => candidate.instanceName === rootOf(target))) written.add(rootOf(target));
  }
  if (written.size === 0) return undefined;
  if (written.size > 1)
    throw new Error(`expected a stage to write one buffer, found ${[...written].join(', ')}`);
  return elementBuffer(
    blocks.find((candidate) => candidate.instanceName === [...written][0])!,
    stage
  );
}

function elementBuffer(buffer: InterfaceBlockNode, stage: TemplateStageNode): ElementBuffer {
  const members = buffer.members.flatMap((member) => (member.kind === 'block member' ? [member] : []));
  const last = members.at(-1);
  if (!last?.isRuntimeSized)
    throw new Error(`expected the buffer ${buffer.instanceName} to end in an array of no size`);
  const structOf = structLookup(stage);
  const placed = blockLayout(
    members.map((member) => (member === last ? { ...member, arraySize: 1 } : member)),
    'std430',
    structOf
  ).members.at(-1)!;
  const stride = elementStride(last.type, 'std430', structOf);
  if (stride % BYTES_OF_TEXEL !== 0 || placed.offset % BYTES_OF_TEXEL !== 0)
    throw new Error(`expected the elements of the buffer ${buffer.instanceName} to fill whole texels`);
  return {
    name: buffer.instanceName!,
    array: last.name,
    elementType: last.type,
    texels: stride / BYTES_OF_TEXEL,
    firstTexel: placed.offset / BYTES_OF_TEXEL,
  };
}

/** The uniform that names the texel of its element an element pass keeps on this draw. */
export const COMPUTE_TEXEL = 'compute_texel';

/** A point for each invocation at the texel of the element it writes that `COMPUTE_TEXEL` names. */
export interface ElementTarget {
  readonly kind: 'element';
  readonly buffer: string;
  readonly texels: number;
  readonly firstTexel: number;
}

/**
 * The `main` of the point pass of the element each invocation writes: the run of `main` with the element
 * held in a local, loaded where `main` first reaches it, and the words of the texel `COMPUTE_TEXEL` kept.
 */
export function elementMain(
  stage: TemplateStageNode,
  main: FunctionNode,
  buffer: ElementBuffer
): { readonly target: ElementTarget; readonly main: FunctionNode } {
  const { held, index } = heldElement(main, buffer);
  const element = variable(elementName(buffer), buffer.elementType, main.position);
  const structOf = structLookup(stage);
  const words = Array.from({ length: buffer.texels }, (_, texel) => texelWords(element, structOf, texel));
  return {
    target: { kind: 'element', buffer: buffer.name, texels: buffer.texels, firstTexel: buffer.firstTexel },
    main: keepingTexel(lowerFunction(held), buffer, index, words),
  };
}

const elementName = (buffer: ElementBuffer) => `${buffer.name}_element`;
const indexName = (buffer: ElementBuffer) => `${buffer.name}_index`;
const touchedName = (buffer: ElementBuffer) => `${buffer.name}_touched`;

/** `main` with each read and write of its own element of `buffer` on a local the element loads into. */
function heldElement(main: FunctionNode, buffer: ElementBuffer): { held: FunctionNode; index: Expression } {
  const index = ownIndex(main, buffer);
  const statements = main.body.statements;
  const first = statements.findIndex((statement) =>
    [...statementExpressionsDeep(statement)].some((part) => isOwnElement(part, buffer, index))
  );
  refuseLaterWrites(statements.slice(first), index, buffer);
  const position = main.position;
  const element = variable(elementName(buffer), buffer.elementType, position);
  const indexVariable = variable(indexName(buffer), index.type, position);
  const touched = variable(touchedName(buffer), 'bool', position);
  const own = statements[first]!.position;
  const load: Statement[] = [
    assign({ ...element, position: own }, ownElementOf(statements, buffer, index)),
    assign(indexVariable, index),
    assign(touched, boolean(true, own)),
  ];
  const kept = withExpressionsMapped(block(statements.slice(first), position), (part) =>
    isOwnElement(part, buffer, index) ? { ...element, position: part.position } : part
  );
  const body = block(
    [
      declaration(element.name, element.type, undefined, position),
      declaration(indexVariable.name, index.type, scalar(index.type, 0, position), position),
      declaration(touched.name, 'bool', boolean(false, position), position),
      ...statements.slice(0, first),
      ...load,
      ...kept.statements,
    ],
    position
  );
  return { held: { ...main, body }, index: indexVariable };
}

/** The index of every write into `buffer`'s array, which must be one element. */
function ownIndex(main: FunctionNode, buffer: ElementBuffer): Expression {
  const elements = [...everyExpressionIn(main.body)]
    .flatMap(writtenTargets)
    .filter((target) => rootOf(target) === buffer.name)
    .map((target) => writtenElement(target, buffer));
  const [first, ...rest] = elements;
  if (!first) throw new Error(`expected a write into the array of the buffer ${buffer.name}`);
  const other = rest.find((element) => printExpression(element.index) !== printExpression(first.index));
  if (other)
    throw new Error(
      `expected each write of the buffer ${buffer.name} into one element, found ${printExpression(first)} and ${printExpression(other)}`
    );
  return first.index;
}

/** The element of `buffer`'s array that `target` writes part of. */
function writtenElement(target: Expression, buffer: ElementBuffer): ArrayElementNode {
  for (let part: Expression | undefined = target; part; part = ownerOf(part))
    if (part.kind === 'array element' && isArrayOf(part.array, buffer)) return part;
  throw new Error(
    `expected a write of the buffer ${buffer.name} into an element of its array, found ${printExpression(target)}`
  );
}

function ownerOf(part: Expression): Expression | undefined {
  if (part.kind === 'field' || part.kind === 'member') return part.owner;
  if (part.kind === 'array element') return part.array;
  if (part.kind === 'operator' && part.op === 'OP_INDEX') return part.operands[0];
  return undefined;
}

function rootOf(target: Expression): string {
  const owner = ownerOf(target);
  if (owner) return rootOf(owner);
  return target.kind === 'variable' ? target.name : '';
}

const isArrayOf = (array: Expression, buffer: ElementBuffer): boolean =>
  array.kind === 'field' &&
  array.name === buffer.array &&
  array.owner.kind === 'variable' &&
  array.owner.name === buffer.name;

function isOwnElement(part: Expression, buffer: ElementBuffer, index: Expression): boolean {
  return (
    part.kind === 'array element' &&
    isArrayOf(part.array, buffer) &&
    printExpression(part.index) === printExpression(index)
  );
}

/** The first read of the element in `statements`, as the template wrote it. */
function ownElementOf(
  statements: readonly Statement[],
  buffer: ElementBuffer,
  index: Expression
): Expression {
  for (const statement of statements)
    for (const part of statementExpressionsDeep(statement))
      if (isOwnElement(part, buffer, index)) return part;
  throw new Error(`expected a read of the element of the buffer ${buffer.name}`);
}

function* statementExpressionsDeep(statement: Statement): Generator<Expression> {
  for (const expression of statementExpressions(statement)) yield* everyExpression(expression);
  for (const inner of statementBlocks(statement)) yield* everyExpressionIn(inner);
}

/** The element is loaded once, so no statement from its first read on may move its index. */
function refuseLaterWrites(statements: readonly Statement[], index: Expression, buffer: ElementBuffer): void {
  const names = new Set(
    [...everyExpression(index)].flatMap((part) => (part.kind === 'variable' ? [part.name] : []))
  );
  for (const statement of statements) {
    const moved = [...writtenNames(block([statement], statement.position))].find((name) => names.has(name));
    if (moved)
      throw new Error(
        `expected the index ${moved} of the element of ${buffer.name} to hold from its first read, at line ${statement.position.line}`
      );
  }
}

/** Lowered `main` that ends by keeping the words of the named texel of its element, or off the target if it held none. */
function keepingTexel(
  held: FunctionNode,
  buffer: ElementBuffer,
  index: Expression,
  words: readonly Expression[]
): FunctionNode {
  const position = held.position;
  const place = variable(COMPUTE_PLACE, 'vec4', position);
  const value = variable(COMPUTE_VALUE, 'uvec4', position);
  const touched = variable(touchedName(buffer), 'bool', position);
  const texel = variable(COMPUTE_TEXEL, 'int', position);
  const picks = words.map((word, at) =>
    ifStatement(
      operator('OP_EQUAL', [texel, scalar('int', at, position)], position),
      [assign(value, word)],
      position
    )
  );
  const kept = ifStatement(touched, [...picks, assign(place, texelPlace(index, buffer, texel))], position);
  return {
    ...held,
    body: block([assign(place, OFF_TARGET(position)), ...held.body.statements, kept], position),
  };
}

/** The clip position of the centre of texel `texel` of element `index`, in rows of `ROW_TEXELS` texels. */
function texelPlace(index: Expression, buffer: ElementBuffer, texel: Expression): Expression {
  const position = index.position;
  const int = (value: number) => scalar('int', value, position);
  const float = (value: number) => scalar('float', value, position);
  const at = operator(
    'OP_ADD',
    [
      operator('OP_MUL', [constructed('int', [index], position), int(buffer.texels)], position),
      operator('OP_ADD', [int(buffer.firstTexel), texel], position),
    ],
    position
  );
  const column = operator('OP_MOD', [at, int(ROW_TEXELS)], position);
  const row = operator('OP_DIV', [at, int(ROW_TEXELS)], position);
  const centre = operator('OP_ADD', [constructed('vec2', [column, row], position), float(0.5)], position);
  const atlas = variable(COMPUTE_ATLAS_SIZE, 'vec2', position);
  const clip = operator(
    'OP_SUB',
    [operator('OP_MUL', [operator('OP_DIV', [centre, atlas], position), float(2)], position), float(1)],
    position
  );
  return constructed('vec4', [clip, float(0), float(1)], position);
}

/** The four words of texel `texel` of `element`, a zero for padding, as std430 lays it out. */
function texelWords(
  element: Expression,
  structOf: (type: string) => StructNode | undefined,
  texel: number
): Expression {
  if (!structOf(element.type)) throw new Error(`expected a struct element, got ${element.type}`);
  const words = Array.from({ length: TEXEL_WORDS }, (_, word) => {
    const found = wordAt(element, element.type, undefined, texel * BYTES_OF_TEXEL + word * 4, structOf);
    return found ? asWord(found) : scalar('uint', 0, element.position);
  });
  return constructed('uvec4', words, element.position);
}

/** The scalar of `value` at byte `offset`, or nothing for padding. */
function wordAt(
  value: Expression,
  type: string,
  arraySize: number | undefined,
  offset: number,
  structOf: (type: string) => StructNode | undefined
): Expression | undefined {
  const position = value.position;
  if (arraySize !== undefined) {
    const stride = elementStride(type, 'std430', structOf);
    const index = Math.floor(offset / stride);
    if (index >= arraySize) return undefined;
    const item: ArrayElementNode = {
      kind: 'array element',
      type,
      array: value,
      index: scalar('int', index, position),
      position,
    };
    return wordAt(item, type, undefined, offset - index * stride, structOf);
  }
  const struct = structOf(type);
  if (struct) {
    const member = [...blockLayout(struct.members, 'std430', structOf).members]
      .reverse()
      .find((placed) => placed.offset <= offset);
    if (!member) return undefined;
    const field: FieldNode = {
      kind: 'field',
      type: member.type,
      owner: value,
      name: member.name,
      position,
      ...(member.arraySize !== undefined && { arraySize: member.arraySize }),
    };
    return wordAt(field, member.type, member.arraySize, offset - member.offset, structOf);
  }
  const shape = glslShapeOf(type);
  if (!shape) throw new Error(`expected a value type in a buffer element, got ${type}`);
  if (shape.columns > 1) {
    const stride = columnStride(shape.rows, 'std430');
    const column = Math.floor(offset / stride);
    if (column >= shape.columns) return undefined;
    const vectorType = `vec${shape.rows}`;
    const columnValue: Expression = {
      kind: 'operator',
      type: vectorType,
      op: 'OP_INDEX',
      row: namedRow('OP_INDEX'),
      operands: [value, scalar('int', column, position)],
      position,
    };
    return wordAt(columnValue, vectorType, undefined, offset - column * stride, structOf);
  }
  const lane = offset / 4;
  if (lane >= shape.rows) return undefined;
  if (shape.rows === 1) return value;
  const member = swizzled(value, 'xyzw'[lane]!);
  if (typeof member === 'string') throw new Error(member);
  return member;
}

/** A scalar as the word a buffer holds: a float's bits, an int's two's complement, a bool's 0 or 1. */
function asWord(value: Expression): Expression {
  if (value.type === 'uint') return value;
  if (value.type === 'float') return glslCall('floatBitsToUint', [value], value.position);
  return constructed('uint', [value], value.position);
}

function structLookup(stage: TemplateStageNode): (type: string) => StructNode | undefined {
  const structs = new Map(
    stage.declarations.flatMap((part) => (part.kind === 'struct' ? [[part.name, part] as const] : []))
  );
  return (type) => structs.get(type);
}
