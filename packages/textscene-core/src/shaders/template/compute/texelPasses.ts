import { writtenNames } from '../../language/assignment.js';
import { lowerFunction } from '../../language/lowering/lower.js';
import {
  assign,
  block,
  declaration,
  ifStatement,
  operator,
  variable,
} from '../../language/lowering/nodes.js';
import { rewriteFunction } from '../../language/lowering/rewrite.js';
import { printExpression } from '../../language/printer.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import type {
  CallNode,
  Expression,
  FunctionNode,
  Statement,
  VariableNode,
} from '../../language/shaderTree.js';
import { swizzled } from '../../language/swizzle.js';
import {
  someIn,
  everyExpression,
  everyExpressionIn,
  everyStatement,
  isCall,
  withExpressionsMapped,
} from '../../language/treeWalk.js';
import type { GlobalNode, TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { constructed, glslCall, scalar } from './computeCalls.js';
import { atomicOperationOf } from '../glslBuiltIns.js';
import { hasLayout } from '../layoutEntries.js';
import {
  COMPUTE_BEFORE,
  COMPUTE_DISPATCH,
  COMPUTE_IMAGE_SIZE,
  COMPUTE_LAYERS_ACROSS,
  COMPUTE_OWN_TEXEL,
  COMPUTE_TEXEL_VALUE,
  type TexelTarget,
} from './texelNames.js';

const heldName = (image: string) => `compute_held_${image}`;

/** The image calls a texel pass lowers, and whether each writes. */
const IMAGE_CALLS: Readonly<Record<string, boolean>> = {
  imageLoad: false,
  imageStore: true,
  imageAtomicAdd: true,
  imageAtomicOr: true,
};

/** Whether `main` adds into an image, which only a texel pass lowers. */
export function hasTexelImages(main: FunctionNode): boolean {
  return someIn(
    everyExpressionIn(main.body),
    (part) => isImageCall(part) && atomicOperationOf(part.function)?.isImage === true
  );
}

/** The pass that holds the stage's `r32ui` images as the lanes of one texel, in name order. */
export function texelPass(
  stage: TemplateStageNode,
  main: FunctionNode
): { readonly target: TexelTarget; readonly stage: TemplateStageNode } {
  const calls = [...everyExpressionIn(main.body)].filter(isImageCall);
  const invocation = invocationTexel(main, calls.find((call) => IMAGE_CALLS[call.function])!.operands[1]!);
  checkAddresses(calls, invocation);
  const target: TexelTarget = { kind: 'texel', images: laneImages(stage, calls) };
  const before = uniformGlobal('usampler2D', COMPUTE_BEFORE, main.position);
  const held = heldMain(main, target, invocation);
  return { target, stage: withTexelGlobals(stage, [before], keepingTarget(held, target)) };
}

/** The declared `r32ui` images in name order, which must hold every image the stage reaches. */
function laneImages(stage: TemplateStageNode, calls: readonly CallNode[]): string[] {
  const lanes = declaredLanes(stage);
  if (lanes.length > 4) throw new Error(`expected at most four r32ui images, found ${lanes.join(', ')}`);
  const declared = new Set(lanes);
  const other = calls.map(imageName).find((image) => !declared.has(image));
  if (other) throw new Error(`expected every image of a texel pass to be r32ui, found ${other}`);
  return lanes;
}

/** The declared `r32ui` images in name order, the lane each one holds in a texel pass's atlas. */
export const declaredLanes = (stage: TemplateStageNode): string[] =>
  stage.declarations
    .filter((part) => part.kind === 'global' && hasLayout(part.qualifiers, 'r32ui'))
    .flatMap((part) => (part.kind === 'global' ? part.declarators.map(({ name }) => name) : []))
    .sort();

const isImageCall = (part: Expression): part is CallNode =>
  isCall(part) && Object.hasOwn(IMAGE_CALLS, part.function);

function imageName(call: CallNode): string {
  const image = call.operands[0]!;
  if (image.kind !== 'variable') throw new Error(`expected an image variable, got ${image.kind}`);
  return image.name;
}

/** The local that holds the invocation's texel, and what it adds to the id: `params.corner`. */
interface InvocationTexel {
  readonly name: string;
  readonly offset?: Expression;
}

/** The local from the invocation id that `address` reads, which must hold in its own scope. */
function invocationTexel(main: FunctionNode, address: Expression): InvocationTexel {
  const read = namesBehind(main, address);
  for (const statement of everyStatement(main.body)) {
    if (statement.kind !== 'declaration') continue;
    for (const { name, value } of statement.declarators) {
      const texel = read.has(name) && value ? idForm(name, value) : undefined;
      if (!texel) continue;
      if (isRewritten(main.body.statements, name))
        throw new Error(`expected the invocation's texel ${name} to hold, but it is written`);
      return texel;
    }
  }
  throw new Error(
    `expected the address ${printExpression(address)} to read a local of the invocation id, found none`
  );
}

/** The locals `expression` reads, and those their declarations read in turn: `fog_pos`, then `pos`. */
function namesBehind(main: FunctionNode, expression: Expression): Set<string> {
  const values = new Map<string, Expression>();
  for (const statement of everyStatement(main.body))
    if (statement.kind === 'declaration')
      for (const { name, value } of statement.declarators)
        if (value && !values.has(name)) values.set(name, value);
  const names = new Set<string>();
  const visit = (part: Expression) => {
    for (const read of everyExpression(part)) {
      if (read.kind !== 'variable' || names.has(read.name)) continue;
      names.add(read.name);
      const value = values.get(read.name);
      if (value) visit(value);
    }
  };
  visit(expression);
  return names;
}

function idForm(name: string, value: Expression): InvocationTexel | undefined {
  if (value.kind !== 'operator') return undefined;
  if (value.op === 'OP_ADD' && isInvocationId(value.operands[0]!))
    return { name, offset: value.operands[1]! };
  return isInvocationId(value) ? { name } : undefined;
}

/** Whether `value` is `ivec3(gl_GlobalInvocationID.xyz)`. */
function isInvocationId(value: Expression): boolean {
  if (value.kind !== 'operator' || value.op !== 'OP_CONSTRUCT' || value.operands.length !== 1) return false;
  const [id] = value.operands;
  return (
    id?.kind === 'member' &&
    id.name === 'xyz' &&
    id.owner.kind === 'variable' &&
    id.owner.name === 'gl_GlobalInvocationID'
  );
}

/** Whether a statement writes `name` in the scope that declares it, past any block that declares its own. */
function isRewritten(statements: readonly Statement[], name: string): boolean {
  for (const statement of statements) {
    if (statement.kind === 'declaration' && statement.declarators.some((each) => each.name === name))
      continue;
    if (statement.kind === 'block' || statement.kind === 'control flow') {
      const blocks = statement.kind === 'block' ? [statement] : statement.blocks;
      if (blocks.some((inner) => !declares(inner.statements, name) && isRewritten(inner.statements, name)))
        return true;
      continue;
    }
    if (writtenNames(block([statement], statement.position)).has(name)) return true;
  }
  return false;
}

const declares = (statements: readonly Statement[], name: string) =>
  statements.some(
    (statement) =>
      statement.kind === 'declaration' && statement.declarators.some((each) => each.name === name)
  );

/** Every image call reaches the invocation's own texel, the only texel its fragment holds. */
function checkAddresses(calls: readonly CallNode[], invocation: InvocationTexel): void {
  for (const call of calls) {
    const address = printExpression(call.operands[1]!);
    if (address !== invocation.name)
      throw new Error(
        `expected every ${call.function} of ${imageName(call)} at the invocation's texel ${invocation.name}, found ${address}`
      );
  }
}

export const uniformGlobal = (type: string, name: string, position: SourcePosition): GlobalNode => ({
  kind: 'global',
  qualifiers: { layout: [], words: ['uniform'] },
  type,
  declarators: [{ name, position }],
  position,
});

/** `main` run by the texel's invocation, each image held in a local. */
function heldMain(main: FunctionNode, target: TexelTarget, own: InvocationTexel): FunctionNode {
  const position = main.position;
  const texel = variable(COMPUTE_OWN_TEXEL, 'ivec3', position);
  const invocation = variable('compute_invocation', 'uvec3', position);
  const id = own.offset ? operator('OP_SUB', [texel, own.offset], position) : texel;
  const body = withExpressionsMapped(withImageCalls(main).body, (part) =>
    part.kind === 'variable' && part.name === 'gl_GlobalInvocationID'
      ? { ...invocation, position: part.position }
      : part
  );
  const dispatch = variable(COMPUTE_DISPATCH, 'uvec3', position);
  const isDispatched = glslCall('all', [glslCall('lessThan', [invocation, dispatch], position)], position);
  const statements = [
    declaration(invocation.name, 'uvec3', constructed('uvec3', [id], position), position),
    ...heldLoads(target, texel, position),
    ifStatement(isDispatched, body.statements, position),
  ];
  return lowerFunction({ ...main, body: block(statements, position) });
}

/** Each image loaded from its lane of the texture at `texel`, as `imageLoad` reads it. */
function heldLoads(target: TexelTarget, texel: Expression, position: SourcePosition): Statement[] {
  const fetched = glslCall(
    'texelFetch',
    [
      variable(COMPUTE_BEFORE, 'usampler2D', position),
      atlasTexel(texel, position),
      scalar('int', 0, position),
    ],
    position
  );
  const lanes = variable('compute_lanes', 'uvec4', position);
  const uint = (value: number) => scalar('uint', value, position);
  return [
    declaration(lanes.name, 'uvec4', fetched, position),
    ...target.images.map((image, lane) =>
      declaration(
        heldName(image),
        'uvec4',
        constructed('uvec4', [lanePick(lanes, lane), uint(0), uint(0), uint(1)], position),
        position
      )
    ),
  ];
}

export function lanePick(value: Expression, lane: number | string): Expression {
  const picked = swizzled(value, typeof lane === 'number' ? 'xyzw'[lane]! : lane);
  if (typeof picked === 'string') throw new Error(picked);
  return picked;
}

/** The atlas texel that holds image texel `texel`, its layer's tile placed across the atlas rows. */
export function atlasTexel(texel: Expression, position: SourcePosition): Expression {
  const size = variable(COMPUTE_IMAGE_SIZE, 'ivec3', position);
  const across = variable(COMPUTE_LAYERS_ACROSS, 'int', position);
  const layer = lanePick(texel, 'z');
  const column = operator('OP_MOD', [layer, across], position);
  const row = operator('OP_DIV', [layer, across], position);
  const tile = operator(
    'OP_MUL',
    [constructed('ivec2', [column, row], position), lanePick(size, 'xy')],
    position
  );
  return operator('OP_ADD', [lanePick(texel, 'xy'), tile], position);
}

/** `main` with each image call on its held local. */
function withImageCalls(main: FunctionNode): FunctionNode {
  const asStatements = rewriteFunction(main, (statement) =>
    statement.kind === 'operator' && isImageCall(statement) && IMAGE_CALLS[statement.function]
      ? [writeOf(statement)]
      : statement
  );
  const body = withExpressionsMapped(asStatements.body, (part) => {
    if (!isImageCall(part)) return part;
    if (part.function === 'imageLoad') return held(imageName(part), part.position);
    if (part.function === 'imageAtomicAdd') return addReturningBefore(part);
    throw new Error(`expected the value of ${part.function} unused, at line ${part.position.line}`);
  });
  return { ...main, body };
}

const held = (image: string, position: SourcePosition): VariableNode =>
  variable(heldName(image), 'uvec4', position);

/** A write whose value goes unused, as an update of the held local. */
function writeOf(call: CallNode): Statement {
  const position = call.position;
  const value = call.operands[2]!;
  const local = held(imageName(call), position);
  if (call.function === 'imageStore') return assign(local, value);
  const op = call.function === 'imageAtomicAdd' ? 'OP_ASSIGN_ADD' : 'OP_ASSIGN_BIT_OR';
  return operator(op, [lanePick(local, 0), value], position);
}

/** An add's value is the texel before it: the sum less the added value, exact in uint's wrapping. */
function addReturningBefore(call: CallNode): Expression {
  const value = call.operands[2]!;
  if (value.kind !== 'variable' && value.kind !== 'constant')
    throw new Error(
      `expected the added value of an imageAtomicAdd whose value is read to be a variable, at line ${call.position.line}`
    );
  const sum = operator(
    'OP_ASSIGN_ADD',
    [lanePick(held(imageName(call), call.position), 0), value],
    call.position
  );
  return operator('OP_SUB', [sum, value], call.position);
}

/** The held lanes of the texel in `compute_texel_value`. */
function keepingTarget(main: FunctionNode, target: TexelTarget): FunctionNode {
  const position = main.position;
  const lanes = [0, 1, 2, 3].map((lane) => {
    const image = target.images[lane];
    return image ? lanePick(held(image, position), 0) : scalar('uint', 0, position);
  });
  const value = variable(COMPUTE_TEXEL_VALUE, 'uvec4', position);
  const kept = assign(value, constructed('uvec4', lanes, position));
  return { ...main, body: block([...main.body.statements, kept], position) };
}

function withTexelGlobals(
  stage: TemplateStageNode,
  globals: readonly TemplateDeclaration[],
  main: FunctionNode
): TemplateStageNode {
  const at = stage.declarations.findIndex((part) => part.kind === 'function');
  const declarations = [...stage.declarations.slice(0, at), ...globals, ...stage.declarations.slice(at)].map(
    (part) => (part.kind === 'function' && part.name === 'main' ? main : part)
  );
  return { ...stage, declarations };
}
