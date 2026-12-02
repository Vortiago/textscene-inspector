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
  everyExpression,
  everyExpressionIn,
  everyStatement,
  isCall,
  withExpressionsMapped,
} from '../../language/treeWalk.js';
import type { GlobalNode, TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { constructed, glslCall, scalar } from './computeCalls.js';

/**
 * A pass over the texels of one target: the fragment at a texel runs the invocation whose own
 * texel it is, and leaves the images it holds there. Integer 3D images lie in a 2D atlas of their
 * layers, as no read filters them, so one draw covers every layer. A float 3D image is drawn layer
 * by layer, as a later program samples it with a filter.
 */
export interface TexelTarget {
  readonly kind: 'texel';
  /** The images the target holds, one a lane when they are `r32ui`, else the one image. */
  readonly images: readonly string[];
  readonly format: string;
  readonly layout: 'atlas' | 'layers';
}

/** The texel a texel pass draws, an `ivec3` the emitter gives from the fragment and its layer. */
export const COMPUTE_OWN_TEXEL = 'compute_own_texel';

/** The invocations of the dispatch in each axis, rounded up to whole groups as Godot dispatches them. */
export const COMPUTE_DISPATCH = 'compute_dispatch';

/** The variable a texel pass's `main` leaves the texel's value in. */
export const COMPUTE_TEXEL_VALUE = 'compute_texel_value';

/** The size of every image of a texel pass, and the layers an atlas row holds. */
export const COMPUTE_IMAGE_SIZE = 'compute_image_size';
export const COMPUTE_LAYERS_ACROSS = 'compute_layers_across';

/** The texture that holds target `index`'s images as they stand before the pass. */
export const computeBeforeName = (index: number) => `compute_before_${index}`;

/** The texture of a read-only image, which the pass reads at any texel. */
export const computeImageName = (image: string) => `compute_image_${image}`;

const heldName = (image: string) => `compute_held_${image}`;

/** The image calls a texel pass lowers, and whether each writes. */
const IMAGE_CALLS: Readonly<Record<string, boolean>> = {
  imageLoad: false,
  imageStore: true,
  imageAtomicAdd: true,
  imageAtomicOr: true,
};

interface ImageDeclaration {
  readonly name: string;
  readonly type: string;
  readonly format: string;
}

/** Whether `stage` writes a 3D image or adds into an image, which only texel passes lower. */
export function hasTexelImages(stage: TemplateStageNode, main: FunctionNode): boolean {
  const images = imageDeclarations(stage);
  return [...everyExpressionIn(main.body)].some(
    (part) =>
      isImageCall(part) &&
      IMAGE_CALLS[part.function] &&
      (part.function.startsWith('imageAtomic') || images.get(imageName(part))?.type.endsWith('3D'))
  );
}

/** A pass for each target of the images `main` writes, in the order `main` first writes them. */
export function texelPasses(
  stage: TemplateStageNode,
  main: FunctionNode
): { readonly target: TexelTarget; readonly stage: TemplateStageNode }[] {
  const images = imageDeclarations(stage);
  const calls = [...everyExpressionIn(main.body)].filter(isImageCall);
  const written = [...new Set(calls.filter((call) => IMAGE_CALLS[call.function]).map(imageName))];
  const address = ownAddress(main, calls, written);
  const targets = targetsOf(
    written.map((name) => images.get(name)!),
    [...images.values()]
  );
  const heldImages = targets.flatMap((target) => target.images);
  const offset = offsetOf(main, address);
  const globals = targets.map((target, index) => beforeTexture(target, index, main.position));
  const read = [...new Set(calls.map(imageName))].filter((name) => !heldImages.includes(name));
  const readGlobals = read.map((name) => imageTexture(images.get(name)!, main.position));
  const held = heldMain(main, targets, offset, heldImages);
  return targets.map((target) => ({
    target,
    stage: withTexelGlobals(stage, [...globals, ...readGlobals], keepingTarget(held, target)),
  }));
}

function imageDeclarations(stage: TemplateStageNode): Map<string, ImageDeclaration> {
  const images = new Map<string, ImageDeclaration>();
  for (const part of stage.declarations) {
    if (part.kind !== 'global' || !/^[iu]?image/.test(part.type)) continue;
    const format = part.qualifiers.layout.find((entry) => !entry.value && /\d/.test(entry.name))?.name;
    for (const { name } of part.declarators)
      images.set(name, { name, type: part.type, format: format ?? '' });
  }
  return images;
}

const isImageCall = (part: Expression): part is CallNode =>
  isCall(part) && Object.hasOwn(IMAGE_CALLS, part.function);

function imageName(call: CallNode): string {
  const image = call.operands[0]!;
  if (image.kind !== 'variable') throw new Error(`expected an image variable, got ${image.kind}`);
  return image.name;
}

/** The one address every access of a written image takes, which must hold from its declaration on. */
function ownAddress(main: FunctionNode, calls: readonly CallNode[], written: readonly string[]): Expression {
  let first: CallNode | undefined;
  for (const call of calls) {
    if (!written.includes(imageName(call))) continue;
    first ??= call;
    const [a, b] = [first.operands[1]!, call.operands[1]!].map(printExpression);
    if (a !== b)
      throw new Error(`expected every access of ${imageName(call)} at one address, found ${a} and ${b}`);
  }
  const address = first!.operands[1]!;
  const moved = [...writtenNames(main.body)].find((name) => namesIn(address).has(name));
  if (moved)
    throw new Error(`expected the address ${printExpression(address)} to hold, but ${moved} is written`);
  return address;
}

const namesIn = (expression: Expression): Set<string> =>
  new Set([...everyExpression(expression)].flatMap((part) => (part.kind === 'variable' ? [part.name] : [])));

/**
 * The targets of the written images. Every `r32ui` image the stage declares shares one target as a
 * lane, in name order, so each stage that touches the maps reads the same lanes. Any other image has
 * a target of its own.
 */
function targetsOf(
  written: readonly ImageDeclaration[],
  declared: readonly ImageDeclaration[]
): TexelTarget[] {
  const lanes = declared
    .filter((image) => image.format === 'r32ui')
    .map((image) => image.name)
    .sort();
  if (lanes.length > 4) throw new Error(`expected at most four r32ui images, found ${lanes.join(', ')}`);
  const targets: TexelTarget[] = [];
  for (const image of written) {
    if (image.format !== 'r32ui') {
      const layout = image.type.startsWith('image') ? 'layers' : 'atlas';
      targets.push({ kind: 'texel', images: [image.name], format: image.format, layout });
    } else if (!targets.some((target) => target.format === 'r32ui'))
      targets.push({ kind: 'texel', images: lanes, format: 'r32ui', layout: 'atlas' });
  }
  return targets;
}

/** What the address adds to the invocation id: `params.corner` in `ivec3(gl_GlobalInvocationID.xyz) + params.corner`. */
function offsetOf(main: FunctionNode, address: Expression): Expression | undefined {
  const value = address.kind === 'variable' ? declaredValue(main, address.name) : address;
  if (value && isInvocationId(value)) return undefined;
  if (value?.kind === 'operator' && value.op === 'OP_ADD' && isInvocationId(value.operands[0]!))
    return value.operands[1]!;
  throw new Error(
    `expected the address ${printExpression(address)} to be the invocation id and an offset, found ${value ? printExpression(value) : 'no value'}`
  );
}

function declaredValue(main: FunctionNode, name: string): Expression | undefined {
  for (const statement of everyStatement(main.body))
    if (statement.kind === 'declaration')
      for (const declarator of statement.declarators) if (declarator.name === name) return declarator.value;
  return undefined;
}

const isInvocationId = (value: Expression): boolean =>
  value.kind === 'operator' &&
  value.op === 'OP_CONSTRUCT' &&
  value.operands.length === 1 &&
  value.operands[0]!.kind === 'member' &&
  value.operands[0]!.owner.kind === 'variable' &&
  value.operands[0]!.owner.name === 'gl_GlobalInvocationID';

/** The texture of target `index`, an atlas of an integer image's layers or a float image's own 3D texture. */
function beforeTexture(target: TexelTarget, index: number, position: SourcePosition): GlobalNode {
  const type = target.layout === 'atlas' ? 'usampler2D' : 'sampler3D';
  return samplerGlobal(type, computeBeforeName(index), position);
}

function imageTexture(image: ImageDeclaration, position: SourcePosition): GlobalNode {
  const prefix = image.type.startsWith('u') ? 'u' : '';
  const type = image.type.startsWith('u') ? 'usampler2D' : `${prefix}sampler3D`;
  return samplerGlobal(type, computeImageName(image.name), position);
}

const samplerGlobal = (type: string, name: string, position: SourcePosition): GlobalNode => ({
  kind: 'global',
  qualifiers: { layout: [], words: ['uniform'] },
  type,
  declarators: [{ name, position }],
  position,
});

const heldType = (format: string) => (format === 'r32ui' ? 'uvec4' : 'vec4');

/**
 * `main` run by the texel's invocation, with each written image held in a local loaded from its
 * target before the pass. A load reads the local, a store sets it, and an atomic updates it.
 */
function heldMain(
  main: FunctionNode,
  targets: readonly TexelTarget[],
  offset: Expression | undefined,
  written: readonly string[]
): FunctionNode {
  const position = main.position;
  const texel = variable(COMPUTE_OWN_TEXEL, 'ivec3', position);
  const invocation = variable('compute_invocation', 'uvec3', position);
  const id = constructed('uvec3', [offset ? operator('OP_SUB', [texel, offset], position) : texel], position);
  const loads = targets.flatMap((target, index) => heldLoads(target, index, texel, position));
  const body = withExpressionsMapped(withImageCalls(main, written).body, (part) =>
    part.kind === 'variable' && part.name === 'gl_GlobalInvocationID'
      ? { ...invocation, position: part.position }
      : part
  );
  const dispatch = variable(COMPUTE_DISPATCH, 'uvec3', position);
  const isDispatched = glslCall('all', [glslCall('lessThan', [invocation, dispatch], position)], position);
  const statements = [
    declaration(invocation.name, 'uvec3', id, position),
    ...loads,
    ifStatement(isDispatched, body.statements, position),
  ];
  return lowerFunction({ ...main, body: block(statements, position) });
}

/** Each image of `target` loaded from its texture at `texel`, as `imageLoad` reads it. */
function heldLoads(
  target: TexelTarget,
  index: number,
  texel: Expression,
  position: SourcePosition
): Statement[] {
  const fetched = texelOf(target, index, texel, position);
  if (target.format !== 'r32ui') return [declaration(heldName(target.images[0]!), 'vec4', fetched, position)];
  const lanes = `compute_lanes_${index}`;
  const read = variable(lanes, 'uvec4', position);
  const uint = (value: number) => scalar('uint', value, position);
  return [
    declaration(lanes, 'uvec4', fetched, position),
    ...target.images.map((image, lane) =>
      declaration(
        heldName(image),
        'uvec4',
        constructed('uvec4', [lanePick(read, lane), uint(0), uint(0), uint(1)], position),
        position
      )
    ),
  ];
}

function lanePick(value: Expression, lane: number): Expression {
  const picked = swizzled(value, 'xyzw'[lane]!);
  if (typeof picked === 'string') throw new Error(picked);
  return picked;
}

/** The texel of target `index` at `texel`: in the atlas, layer `z` lies across rows of `compute_layers_across`. */
function texelOf(
  target: TexelTarget,
  index: number,
  texel: Expression,
  position: SourcePosition
): Expression {
  const level = scalar('int', 0, position);
  if (target.layout === 'layers')
    return glslCall(
      'texelFetch',
      [variable(computeBeforeName(index), 'sampler3D', position), texel, level],
      position
    );
  return glslCall(
    'texelFetch',
    [variable(computeBeforeName(index), 'usampler2D', position), atlasTexel(texel, position), level],
    position
  );
}

function atlasTexel(texel: Expression, position: SourcePosition): Expression {
  const size = variable(COMPUTE_IMAGE_SIZE, 'ivec3', position);
  const across = variable(COMPUTE_LAYERS_ACROSS, 'int', position);
  const lane = (owner: Expression, letters: string) => {
    const picked = swizzled(owner, letters);
    if (typeof picked === 'string') throw new Error(picked);
    return picked;
  };
  const layer = lane(texel, 'z');
  const column = operator('OP_MOD', [layer, across], position);
  const row = operator('OP_DIV', [layer, across], position);
  const tile = operator(
    'OP_MUL',
    [constructed('ivec2', [column, row], position), lane(size, 'xy')],
    position
  );
  return operator('OP_ADD', [lane(texel, 'xy'), tile], position);
}

/** `main` with each call on a written image on its held local, and a read-only image read from its texture. */
function withImageCalls(main: FunctionNode, written: readonly string[]): FunctionNode {
  const asStatements = rewriteFunction(main, (statement) => {
    if (statement.kind !== 'operator' || !isImageCall(statement) || !IMAGE_CALLS[statement.function])
      return statement;
    return [writeOf(statement)];
  });
  const body = withExpressionsMapped(asStatements.body, (part) => {
    if (!isImageCall(part)) return part;
    const image = imageName(part);
    if (!written.includes(image)) return readOf(part);
    if (part.function === 'imageLoad') return held(image, part.type, part.position);
    if (part.function === 'imageAtomicAdd') return addReturningBefore(part);
    throw new Error(`expected the value of ${part.function} unused, at line ${part.position.line}`);
  });
  return { ...main, body };
}

function held(image: string, type: string, position: SourcePosition): VariableNode {
  return variable(heldName(image), type === 'uvec4' ? 'uvec4' : 'vec4', position);
}

/** A write whose value goes unused, as an update of the held local. */
function writeOf(call: CallNode): Statement {
  const position = call.position;
  const value = call.operands[2]!;
  if (call.function === 'imageStore') return assign(held(imageName(call), value.type, position), value);
  const local = held(imageName(call), 'uvec4', position);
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
    [lanePick(held(imageName(call), 'uvec4', call.position), 0), value],
    call.position
  );
  return operator('OP_SUB', [sum, value], call.position);
}

/** `imageLoad` of a read-only image, a fetch of its texture. */
function readOf(call: CallNode): Expression {
  const position = call.position;
  const image = imageName(call);
  const texture = variable(
    computeImageName(image),
    call.type.startsWith('u') ? 'usampler2D' : 'sampler3D',
    position
  );
  return glslCall('texelFetch', [texture, call.operands[1]!, scalar('int', 0, position)], position);
}

/** The held images of `target` left in `compute_texel_value`, lanes in order. */
function keepingTarget(main: FunctionNode, target: TexelTarget): FunctionNode {
  const position = main.position;
  const isLanes = target.format === 'r32ui';
  const value = variable(COMPUTE_TEXEL_VALUE, heldType(target.format), position);
  const kept = isLanes
    ? constructed(
        'uvec4',
        [0, 1, 2, 3].map((lane) =>
          lane < target.images.length
            ? lanePick(variable(heldName(target.images[lane]!), 'uvec4', position), 0)
            : scalar('uint', 0, position)
        ),
        position
      )
    : variable(heldName(target.images[0]!), 'vec4', position);
  return { ...main, body: block([...main.body.statements, assign(value, kept)], position) };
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
