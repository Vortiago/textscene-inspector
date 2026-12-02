import { writtenNames } from '../../language/assignment.js';
import { lowerFunction } from '../../language/lowering/lower.js';
import {
  assign,
  block,
  boolean,
  declaration,
  flow,
  ifStatement,
  not,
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
  /**
   * Whether the pass reads its own images before it writes them, a load or an atomic: the host then
   * binds their texture as it stands before the pass, apart from the target. A pass that only
   * stores discards a fragment that stores nothing.
   */
  readonly readsItself: boolean;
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

/** Whether the invocation stored into `image`, held only for a target that does not read itself. */
const storedName = (image: string) => `compute_stored_${image}`;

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
  const invocation = invocationTexel(main, firstWrittenAddress(calls, written));
  checkWrittenAddresses(calls, written, invocation);
  const loaded = new Set(calls.filter((call) => call.function !== 'imageStore').map(imageName));
  const targets = targetsOf(
    written.map((name) => images.get(name)!),
    [...images.values()]
  ).map((target) => ({ ...target, readsItself: target.images.some((image) => loaded.has(image)) }));
  const heldImages = targets.flatMap((target) => target.images);
  const globals = targets.flatMap((target, index) =>
    target.readsItself ? [beforeTexture(target, index, main.position)] : []
  );
  const read = [...new Set(calls.map(imageName))].filter((name) => !heldImages.includes(name));
  const readGlobals = read.map((name) => imageTexture(images.get(name)!, main.position));
  const held = heldMain(main, targets, invocation, heldImages);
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

/** The local that holds the invocation's texel, and how the id gives it. */
interface InvocationTexel {
  readonly name: string;
  /** What the local adds to the id: `params.corner`. */
  readonly offset?: Expression;
  /** Whether the local takes only the id's `xy`, for a dispatch one invocation deep. */
  readonly isColumn: boolean;
}

/**
 * The local `main` declares from the invocation id that `address` reads: `ivec3(gl_GlobalInvocationID.xyz)`,
 * the same plus an offset, or `ivec3(gl_GlobalInvocationID.xy, 0)`. It must hold in its own scope.
 */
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

function firstWrittenAddress(calls: readonly CallNode[], written: readonly string[]): Expression {
  return calls.find((call) => written.includes(imageName(call)) && IMAGE_CALLS[call.function])!.operands[1]!;
}

function idForm(name: string, value: Expression): InvocationTexel | undefined {
  if (value.kind !== 'operator') return undefined;
  if (value.op === 'OP_ADD' && idLanes(value.operands[0]!) === 'xyz')
    return { name, offset: value.operands[1]!, isColumn: false };
  const lanes = idLanes(value);
  if (lanes === 'xyz') return { name, isColumn: false };
  return lanes === 'xy' ? { name, isColumn: true } : undefined;
}

/** `xyz` for `ivec3(gl_GlobalInvocationID.xyz)`, `xy` for `ivec3(gl_GlobalInvocationID.xy, 0)`. */
function idLanes(value: Expression): string | undefined {
  if (value.kind !== 'operator' || value.op !== 'OP_CONSTRUCT') return undefined;
  const [id, z] = value.operands;
  if (id?.kind !== 'member' || id.owner.kind !== 'variable' || id.owner.name !== 'gl_GlobalInvocationID')
    return undefined;
  if (id.name === 'xyz' && !z) return 'xyz';
  return id.name === 'xy' && z?.kind === 'constant' && z.values[0] === 0 ? 'xy' : undefined;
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

/** A written image is reached at the invocation's texel, or stored at another texel that its fragment keeps. */
function checkWrittenAddresses(
  calls: readonly CallNode[],
  written: readonly string[],
  invocation: InvocationTexel
): void {
  for (const call of calls) {
    const image = imageName(call);
    if (!written.includes(image) || call.function === 'imageStore') continue;
    const address = printExpression(call.operands[1]!);
    if (address !== invocation.name)
      throw new Error(
        `expected every ${call.function} of ${image} at the invocation's texel ${invocation.name}, found ${address}`
      );
  }
}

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
      targets.push({ kind: 'texel', images: [image.name], format: image.format, layout, readsItself: false });
    } else if (!targets.some((target) => target.format === 'r32ui'))
      targets.push({ kind: 'texel', images: lanes, format: 'r32ui', layout: 'atlas', readsItself: false });
  }
  return targets;
}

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
  own: InvocationTexel,
  written: readonly string[]
): FunctionNode {
  const position = main.position;
  const texel = variable(COMPUTE_OWN_TEXEL, 'ivec3', position);
  const invocation = variable('compute_invocation', 'uvec3', position);
  const loads = targets.flatMap((target, index) => heldLoads(target, index, texel, position));
  const stores = new Set(targets.filter((target) => !target.readsItself).flatMap((target) => target.images));
  const body = withExpressionsMapped(withImageCalls(main, written, stores, own).body, (part) =>
    part.kind === 'variable' && part.name === 'gl_GlobalInvocationID'
      ? { ...invocation, position: part.position }
      : part
  );
  const dispatch = variable(COMPUTE_DISPATCH, 'uvec3', position);
  const isDispatched = glslCall('all', [glslCall('lessThan', [invocation, dispatch], position)], position);
  const statements = [
    declaration(invocation.name, 'uvec3', invocationOf(texel, own), position),
    ...loads,
    ifStatement(isDispatched, body.statements, position),
  ];
  return lowerFunction({ ...main, body: block(statements, position) });
}

/** The id of the invocation whose texel `texel` is: less the offset, or the column of a one-deep dispatch. */
function invocationOf(texel: Expression, own: InvocationTexel): Expression {
  const position = texel.position;
  if (own.isColumn)
    return constructed(
      'uvec3',
      [constructed('uvec2', [lanePick(texel, 'xy')], position), scalar('uint', 0, position)],
      position
    );
  const id = own.offset ? operator('OP_SUB', [texel, own.offset], position) : texel;
  return constructed('uvec3', [id], position);
}

/** Each image of `target` loaded from its texture at `texel`, as `imageLoad` reads it. */
function heldLoads(
  target: TexelTarget,
  index: number,
  texel: Expression,
  position: SourcePosition
): Statement[] {
  if (!target.readsItself)
    return target.images.flatMap((image) => [
      declaration(heldName(image), heldType(target.format), undefined, position),
      declaration(storedName(image), 'bool', boolean(false, position), position),
    ]);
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

function lanePick(value: Expression, lane: number | string): Expression {
  const picked = swizzled(value, typeof lane === 'number' ? 'xyzw'[lane]! : lane);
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
function withImageCalls(
  main: FunctionNode,
  written: readonly string[],
  stores: ReadonlySet<string>,
  own: InvocationTexel
): FunctionNode {
  const asStatements = rewriteFunction(main, (statement) => {
    if (statement.kind !== 'operator' || !isImageCall(statement) || !IMAGE_CALLS[statement.function])
      return statement;
    return [keptWhereOwn(storing(statement, stores), statement, own)];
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

/** A store at another texel than the invocation's, kept by the fragment whose texel it is (`MODE_FOG`). */
function keptWhereOwn(write: Statement, call: CallNode, own: InvocationTexel): Statement {
  const address = call.operands[1]!;
  if (printExpression(address) === own.name) return write;
  const position = call.position;
  const texel = variable(COMPUTE_OWN_TEXEL, 'ivec3', position);
  const isOwn = glslCall('all', [glslCall('equal', [address, texel], position)], position);
  return ifStatement(isOwn, [write], position);
}

/** A write, and the mark that it ran for an image whose target keeps only what is stored. */
function storing(call: CallNode, stores: ReadonlySet<string>): Statement {
  const write = writeOf(call);
  const image = imageName(call);
  if (!stores.has(image)) return write;
  const position = call.position;
  return block(
    [write, assign(variable(storedName(image), 'bool', position), boolean(true, position))],
    position
  );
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

/**
 * The held images of `target` left in `compute_texel_value`, lanes in order. A target the pass
 * does not read keeps its texel by discarding where nothing stored to it.
 */
function keepingTarget(main: FunctionNode, target: TexelTarget): FunctionNode {
  const position = main.position;
  const unstored = target.readsItself ? [] : [discardUnless(target.images, position)];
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
  return { ...main, body: block([...main.body.statements, ...unstored, assign(value, kept)], position) };
}

function discardUnless(images: readonly string[], position: SourcePosition): Statement {
  const isStored = images
    .map((image): Expression => variable(storedName(image), 'bool', position))
    .reduce((either, next) => operator('OP_OR', [either, next], position));
  return ifStatement(not(isStored), [flow('FLOW_OP_DISCARD', [], [], position)], position);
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
