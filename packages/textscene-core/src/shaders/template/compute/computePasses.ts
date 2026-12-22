import { groupedBy } from '@textscene/utils/byKey';
import { FreshNames } from '../../language/lowering/freshNames.js';
import { lowerFunction } from '../../language/lowering/lower.js';
import {
  assign,
  block,
  boolean,
  breakUnless,
  declaration,
  flow,
  ifStatement,
  loop,
  not,
  operator,
  variable,
} from '../../language/lowering/nodes.js';
import { rewriteFunction } from '../../language/lowering/rewrite.js';
import type { BlockNode, CallNode, Expression, FunctionNode, Statement } from '../../language/shaderTree.js';
import { someIn, everyStatement, isCall, withExpressionsMapped } from '../../language/treeWalk.js';
import { sumMain, summedMembersOf, withoutAdds } from './sumPasses.js';
import { constantScalar } from '../constantValue.js';
import type { TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import {
  asInt,
  asTexel,
  constructed,
  expressionKey,
  glslCall,
  imageOf,
  isStore,
  lane,
  scalar,
} from './computeCalls.js';
import { directStoreOf, movedByOffset, stageWritesOf, type StageWrites } from './directStores.js';
import { withFlatSharedArrays } from './flatSharedArrays.js';
import { withGroupCallsInlined } from './groupCalls.js';
import { COMPUTE_COLOR, COMPUTE_ENTRY, computeColorName } from './passNames.js';
import { writerTableGlobals } from './writerTiles.js';
import { ENTRY_WRITERS } from './entryFills.js';
import { soleStoringLocal } from './storingLocal.js';
import { withNormalizedStores } from './normalizedStores.js';
import { storesRunTogether } from './storesTogether.js';
import { elementMain, writtenBuffer, type ElementTarget } from './elementPasses.js';
import { COMPUTE_LAYER, mostStores, scatterMain } from './scatterPasses.js';
import { withBarrierLoopsUnrolled } from './barrierLoops.js';
import { withLaneImageLoads } from './laneLoads.js';
import { withReadOnlyImagesSampled, withStoredImageLoadsSampled } from './loadedImages.js';
import { groupTileMains, needsGroupTiles, tileImageName, type TileTarget } from './groupTiles.js';
import { withConstantTextureIndices } from './textureArrayIndex.js';
import { type TexelTarget } from './texelNames.js';
import { hasTexelImages, texelPass } from './texelPasses.js';
import {
  beforeBarrier,
  dependsOnGroup,
  sharedArraysOf,
  samplerGlobals,
  sharedTextureGlobals,
  sharedWriteOf,
  withoutBarriers,
  withoutSharedWrites,
  withSharedReads,
  type SharedArray,
} from './sharedArrays.js';
import { maxOf } from '../../../godot/math/extremes.js';

/** A fragment per image texel or shared array entry, or a point per invocation's `ordinal`th store. */
export type ComputeTarget =
  | ImageTarget
  | { readonly kind: 'shared'; readonly array: SharedArray }
  | ScatterTarget
  | ElementTarget
  | TexelTarget
  | TileTarget;

/** A fragment per texel of an image, of its array layer `layer` where it has one. */
export interface ImageTarget {
  readonly kind: 'image';
  readonly name: string;
  readonly layer?: number;
  /** The layers one pass stores together, each in a colour of its own, in place of `layer`. */
  readonly layers?: readonly number[];
  /** Whether a draw per layer stores the whole image, the layer drawn giving the invocation's `z`. */
  readonly isEachLayer?: boolean;
  /** Whether each invocation stores down its column, the layer drawn keeping the store at its `z`. */
  readonly isLayerOfStore?: boolean;
}

/** A point per invocation, or per group where only the invocation `local` of a group can store. */
export interface ScatterTarget {
  readonly kind: 'scatter';
  readonly images: readonly string[];
  readonly ordinal: number;
  readonly local?: number;
  /** Whether a store names its array layer, which a pass draws a layer at a time. */
  readonly isLayered?: boolean;
}

/**
 * The colours a pass draws: one per layer of a writer fill or of an image's layers drawn together.
 * @canonical The colours a compute render pass draws
 */
export function colorCountOf(target: ComputeTarget): number {
  if (target.kind === 'tile' && target.fill === 'writer') return target.layers!;
  return target.kind === 'image' ? (target.layers?.length ?? 1) : 1;
}

/** A render pass of a compute stage: the fragment at a texel of its target is the invocation storing it. */
export interface ComputePass {
  readonly target: ComputeTarget;
  /** The stage with that `main`. The pass gives `gl_GlobalInvocationID` from its texel. */
  readonly stage: TemplateStageNode;
  /** The stage's `local_size_x`, `_y` and `_z`, from which the pass gives the other ids. */
  readonly groupSize: readonly [number, number, number];
}

/**
 * The render passes of `stage`, a compute stage of a Godot template, in the order they draw.
 * @canonical Lower a compute stage of a Godot template to render passes
 */
export function computePasses(template: TemplateStageNode): ComputePass[] {
  if (template.stage !== 'compute')
    throw new Error(`expected a compute stage, got a ${template.stage} stage`);
  const stage = withImageLoadsSampled(withFlatSharedArrays(withGroupCallsInlined(template)));
  const source = withNormalizedStores(
    stage,
    withConstantTextureIndices(stage, withLevelZeroReads(mainOf(stage)))
  );
  const groupSize = groupSizeOf(stage);
  const buffer = writtenBuffer(stage);
  if (buffer) {
    const { target, main } = elementMain(stage, source, buffer);
    return [{ target, stage: withMain(stage, main), groupSize }];
  }
  if (hasTexelImages(source)) return [{ ...texelPass(stage, source), groupSize }];
  const lowered = lowerFunction(withBarrierLoopsUnrolled(source));
  const sums = summedMembersOf(lowered).flatMap((member) =>
    storingPasses(stage, sumMain(lowered, member), groupSize, () => 1)
  );
  if (sums.length > 0 && mostStores(source.body) === 0) return sums;
  const main = withoutAdds(lowered);
  const arrays = sharedArraysOf(stage);
  if (needsGroupTiles(main, arrays)) return [...groupTilePasses(stage, main, arrays, groupSize), ...sums];
  const fills = arrays.map((array): ComputePass => ({
    target: { kind: 'shared', array },
    stage: withMain(stage, fillMain(main, array, arrays, groupSize)),
    groupSize,
  }));
  const used = {
    ...main,
    body: withSharedReads(withoutSharedWrites(withoutBarriers(main.body), arrays), arrays),
  };
  const usedStage = withDeclarations(stage, sharedTextureGlobals(arrays, main.position));
  return [...fills, ...storingPasses(usedStage, used, groupSize, () => mostStores(source.body)), ...sums];
}

/** The passes of the stage's images: a fragment per texel when each store is the invocation's own. */
function storingPasses(
  stage: TemplateStageNode,
  main: FunctionNode,
  groupSize: readonly [number, number, number],
  storeCount: () => number
): ComputePass[] {
  const stores = [...everyStatement(main.body)].filter(isStore);
  if (stores.length === 0) throw new Error('expected an imageStore in the compute stage, found none');
  const images = [...new Set(stores.map(imageOf))];
  const direct = directImages(stores, main, stageWritesOf(stage));
  return direct
    ? directPasses(stage, main, direct, groupSize)
    : scatterPasses(stage, main, images, groupSize, storeCount());
}

/** A direct pass's image and layer, with the offset of every store into them from the invocation's texel. */
interface DirectImage {
  readonly target: ImageTarget;
  readonly offset?: Expression;
}

/** Each image's direct pass, or each layer's, when every store into it moves by the same offset. */
function directImages(
  stores: readonly CallNode[],
  main: FunctionNode,
  writes: StageWrites
): DirectImage[] | undefined {
  const images = new Map<string, DirectImage>();
  for (const store of stores) {
    const direct = directStoreOf(store.operands[1]!, main, writes);
    if (!direct) return undefined;
    const name = imageOf(store);
    const key = `${name}@${direct.layer ?? ''}`;
    const held = images.get(key);
    if (held && !isSameOffset(held.offset, direct.offset)) return undefined;
    const layer = direct.layer === undefined ? {} : { layer: direct.layer };
    const eachLayer = direct.isEachLayer ? { isEachLayer: true } : {};
    const ofStore = direct.isLayerOfStore ? { isLayerOfStore: true } : {};
    images.set(key, {
      target: { kind: 'image', name, ...layer, ...eachLayer, ...ofStore },
      offset: direct.offset,
    });
  }
  return withLayersTogether([...images.values()], stores, main);
}

/** An image's layers as one pass where their stores run together and move by the same offset. */
function withLayersTogether(
  images: readonly DirectImage[],
  stores: readonly CallNode[],
  main: FunctionNode
): DirectImage[] {
  const storesOf = groupedBy(stores, imageOf);
  return [...groupedBy(images, ({ target }) => target.name)].flatMap(([name, layers]) => {
    const [first] = layers;
    const canDrawTogether =
      layers.length > 1 &&
      layers.every(({ offset }) => isSameOffset(offset, first!.offset)) &&
      storesRunTogether(storesOf.get(name) ?? [], main.body);
    if (!canDrawTogether) return layers;
    const together = layers.map(({ target }) => target.layer!);
    return [{ target: { kind: 'image', name, layers: together }, offset: first!.offset }];
  });
}

const isSameOffset = (held: Expression | undefined, offset: Expression | undefined) =>
  (held && expressionKey(held)) === (offset && expressionKey(offset));

/** A pass per entry written in each barrier phase, into its group's tile, then the images. */
function groupTilePasses(
  stage: TemplateStageNode,
  main: FunctionNode,
  arrays: readonly SharedArray[],
  groupSize: readonly [number, number, number]
): ComputePass[] {
  const { fills, storing, writerTables, writerMajor } = groupTileMains(main, arrays, groupSize);
  const globals = [
    ...sharedTextureGlobals(arrays, main.position, writerMajor),
    ...writerTableGlobals(writerTables, main.position),
  ];
  const tiledStage = withDeclarations(stage, globals);
  const entryStage = withDeclarations(stage, [...globals, ...samplerGlobals([ENTRY_WRITERS], main.position)]);
  const fillPasses = fills.map(({ target, main: fill }): ComputePass => {
    const image = tileImageName(target.array.name);
    if (target.fill === 'entry') return { target, stage: withMain(entryStage, fill), groupSize };
    const drawn = target.fill ? storingEachInOrder(fill, image) : scatterMain(fill, [image], 0);
    return { target, stage: withMain(tiledStage, drawn), groupSize };
  });
  // A phase's stores read the tiles of the phases before it, so they draw before its own fills.
  const phases = maxOf(storing.map(({ phase }) => phase)) + 1;
  const storingOf = groupedBy(storing, ({ phase }) => phase);
  const fillsOf = groupedBy(fillPasses, ({ target }) => (target.kind === 'tile' ? target.phase : undefined));
  return Array.from({ length: phases }, (_, phase) => [
    ...(storingOf.get(phase) ?? []).flatMap(({ main: stores }) =>
      storingPasses(tiledStage, stores, groupSize, () => mostStores(stores.body))
    ),
    ...(fillsOf.get(phase) ?? []),
  ]).flat();
}

/** A pass for each image layer, each fragment the invocation that stores at its texel. */
function directPasses(
  stage: TemplateStageNode,
  main: FunctionNode,
  images: readonly DirectImage[],
  groupSize: readonly [number, number, number]
): ComputePass[] {
  return images.map(({ target, offset }) => ({
    target,
    stage: withMain(stage, storingMovedBy(main, target, offset, groupSize, stageWritesOf(stage))),
    groupSize,
  }));
}

function storingMovedBy(
  main: FunctionNode,
  image: Omit<ImageTarget, 'kind'>,
  offset: Expression | undefined,
  groupSize: readonly [number, number, number],
  writes: StageWrites
): FunctionNode {
  const storing = withinDispatch(storingInto(main, image, writes));
  return offset ? movedByOffset(storing, offset, groupSize) : storing;
}

/** `main` discarding a fragment past the dispatched invocations: a direct pass draws the whole image. */
function withinDispatch(main: FunctionNode): FunctionNode {
  const at = main.position;
  const dispatched = operator(
    'OP_MUL',
    [variable('gl_NumWorkGroups', 'uvec3', at), variable('gl_WorkGroupSize', 'uvec3', at)],
    at
  );
  const outside = glslCall(
    'any',
    [glslCall('greaterThanEqual', [variable('gl_GlobalInvocationID', 'uvec3', at), dispatched], at)],
    at
  );
  const discard = ifStatement(outside, [flow('FLOW_OP_DISCARD', [], [], at)], at);
  return { ...main, body: { ...main.body, statements: [discard, ...main.body.statements] } };
}

/** A pass for each store an invocation makes, counted on the template's own main, before lowering. */
function scatterPasses(
  stage: TemplateStageNode,
  main: FunctionNode,
  images: readonly string[],
  groupSize: readonly [number, number, number],
  storeCount: number
): ComputePass[] {
  const local = soleStoringLocal(main, groupSize);
  const isLayered = someIn(
    everyStatement(main.body),
    (statement) => isStore(statement) && statement.operands[1]!.type === 'ivec3'
  );
  return Array.from({ length: storeCount }, (_, ordinal) => ({
    target: {
      kind: 'scatter',
      images,
      ordinal,
      ...(local !== undefined && { local }),
      ...(isLayered && { isLayered }),
    },
    stage: withMain(stage, scatterMain(main, images, ordinal)),
    groupSize,
  }));
}

function mainOf(stage: TemplateStageNode): FunctionNode {
  const main = stage.declarations.find(
    (declaration): declaration is FunctionNode =>
      declaration.kind === 'function' && declaration.name === 'main'
  );
  if (!main) throw new Error('expected a main function in the compute stage');
  return main;
}

function withMain(stage: TemplateStageNode, main: FunctionNode): TemplateStageNode {
  const declarations = stage.declarations.map((part) =>
    part.kind === 'function' && part.name === 'main' ? main : part
  );
  return { ...stage, declarations };
}

/** `stage` with `globals` declared before its first function. */
function withDeclarations(
  stage: TemplateStageNode,
  globals: readonly TemplateDeclaration[]
): TemplateStageNode {
  if (globals.length === 0) return stage;
  const at = stage.declarations.findIndex((part) => part.kind === 'function');
  const declarations = [...stage.declarations.slice(0, at), ...globals, ...stage.declarations.slice(at)];
  return { ...stage, declarations };
}

/** `template` loading through textures, but for a texel pass, which holds its images' lanes itself. */
function withImageLoadsSampled(template: TemplateStageNode): TemplateStageNode {
  const stage = withReadOnlyImagesSampled(template);
  return hasTexelImages(mainOf(stage)) ? stage : withStoredImageLoadsSampled(withLaneImageLoads(stage));
}

/** A compute stage has no derivatives, so `texture` reads level 0 (GLSL 4.60, 8.9). */
function withLevelZeroReads(main: FunctionNode): FunctionNode {
  const body = withExpressionsMapped(main.body, (expression) => {
    if (!isCall(expression) || expression.function !== 'texture' || expression.operands.length !== 2)
      return expression;
    const level = scalar('float', 0, expression.position);
    return glslCall('textureLod', [...expression.operands, level], expression.position);
  });
  return { ...main, body };
}

/** Each `local_size_*` of the stage's `in` layouts, the last one winning, 1 where none names it. */
function groupSizeOf(stage: TemplateStageNode): [number, number, number] {
  const entries = stage.declarations.flatMap((part) =>
    part.kind === 'default layout' ? part.qualifiers.layout : []
  );
  const size = (name: string) => {
    const entry = entries.filter((candidate) => candidate.name === name).at(-1);
    const value = entry?.value && constantScalar(entry.value, () => undefined);
    return typeof value === 'number' ? value : 1;
  };
  return [size('local_size_x'), size('local_size_y'), size('local_size_z')];
}

/** `main` keeping a store into `image`'s layer in `compute_color`, discarding where none ran. */
function storingInto(
  main: FunctionNode,
  { name, layer, layers, isLayerOfStore }: Omit<ImageTarget, 'kind'>,
  writes: StageWrites
): FunctionNode {
  return storingWhere(main, (statement, keep) => {
    if (!isStore(statement) || imageOf(statement) !== name) return isStore(statement) ? [] : statement;
    if (isLayerOfStore) return keptInDrawnLayer(statement, keep);
    const stored = directStoreOf(statement.operands[1]!, main, writes)?.layer;
    if (layers) return keep(statement.operands[2]!, computeColorName(layers.indexOf(stored!)));
    return layer === undefined || stored === layer ? keep(statement.operands[2]!) : [];
  });
}

/** A store down a column, kept where its address names the layer drawn. */
function keptInDrawnLayer(store: CallNode, keep: (value: Expression) => Statement[]): Statement {
  const [, address, value] = store.operands as [Expression, Expression, Expression];
  const at = store.position;
  const layer = variable(COMPUTE_LAYER, 'int', at);
  return ifStatement(operator('OP_EQUAL', [lane(address, 'z'), layer], at), keep(value), at);
}

/** A writer fill's `main` with its `k`th store into `image` left in colour `k`, and other stores gone. */
function storingEachInOrder(main: FunctionNode, image: string): FunctionNode {
  let ordinal = 0;
  return rewriteFunction(main, (statement) => {
    if (!isStore(statement)) return statement;
    if (imageOf(statement) !== image) return [];
    const color = variable(computeColorName(ordinal++), 'vec4', statement.position);
    return assign(color, statement.operands[2]!);
  });
}

/** What a store becomes: `keep` of the value the fragment leaves, or the statement itself. */
type StoreRewrite = (
  statement: Statement,
  keep: (value: Expression, color?: string) => Statement[]
) => Statement | Statement[];

/** `main` with each store `rewrite` keeps left in `compute_color`, and a discard where none ran. */
function storingWhere(main: FunctionNode, rewrite: StoreRewrite): FunctionNode {
  const position = main.position;
  const stored = variable(new FreshNames(main).next('stored'), 'bool', position);
  const keep = (value: Expression, color = COMPUTE_COLOR) => [
    assign(variable(color, 'vec4', position), asColor(value)),
    assign(stored, boolean(true, position)),
  ];
  const rewritten = rewriteFunction(main, (statement) => rewrite(statement, keep));
  const discard = ifStatement(not(stored), [flow('FLOW_OP_DISCARD', [], [], position)], position);
  const statements = [
    declaration(stored.name, 'bool', boolean(false, position), position),
    ...rewritten.body.statements,
    discard,
  ];
  return { ...rewritten, body: { ...rewritten.body, statements } };
}

/** An integer store as `vec4`: exact below 2^24, and the integer target's output converts it back. */
const asColor = (value: Expression): Expression =>
  value.type === 'vec4' ? value : constructed('vec4', [value], value.position);

/** The fill of `array`: an entry's fragment runs one group up to the barrier and keeps its write. */
function fillMain(
  main: FunctionNode,
  array: SharedArray,
  arrays: readonly SharedArray[],
  groupSize: readonly [number, number, number]
): FunctionNode {
  const before = withoutStores({ ...main, body: beforeBarrier(main.body) });
  refuseGroupDependentWrites(before.body, array, arrays);
  const entry = variable(COMPUTE_ENTRY, 'int', main.position);
  const group = { ...before, body: overOneGroup(before.body, groupSize, new FreshNames(before)) };
  return storingWhere(group, (statement, keep) => {
    const write = sharedWriteOf(statement, arrays);
    if (!write) return statement;
    if (write.array !== array) return [];
    const isEntry = operator('OP_EQUAL', [asInt(write.index), entry], statement.position);
    return [ifStatement(isEntry, keep(asTexel(write.value)), statement.position)];
  });
}

/** `main` without its image stores, which the passes of the images draw. */
function withoutStores(main: FunctionNode): FunctionNode {
  return rewriteFunction(main, (statement) => (isStore(statement) ? [] : statement));
}

/** A fill draws one group, so an entry whose value or position differs by group has no one value. */
function refuseGroupDependentWrites(
  body: BlockNode,
  array: SharedArray,
  arrays: readonly SharedArray[]
): void {
  const visit = (inner: BlockNode, context: readonly Expression[]) => {
    for (const statement of inner.statements) {
      const write = sharedWriteOf(statement, arrays);
      if (write?.array === array && dependsOnGroup(body, write, context))
        throw new Error(
          `expected the shared array ${array.name} to fill the same in every group, at line ${statement.position.line}`
        );
      if (statement.kind === 'block') visit(statement, context);
      if (statement.kind === 'control flow')
        for (const nested of statement.blocks) visit(nested, [...context, ...statement.expressions]);
    }
  };
  visit(body, []);
}

/** `body` once for each invocation of a group, in the order of `gl_LocalInvocationIndex`. */
function overOneGroup(
  body: BlockNode,
  [x, y, z]: readonly [number, number, number],
  names: FreshNames
): BlockNode {
  const position = body.position;
  const uint = (value: number) => scalar('uint', value, position);
  const index = variable(names.next('invocation'), 'uint', position);
  const local = constructed(
    'uvec3',
    [
      operator('OP_MOD', [index, uint(x)], position),
      operator('OP_MOD', [operator('OP_DIV', [index, uint(x)], position), uint(y)], position),
      operator('OP_DIV', [index, uint(x * y)], position),
    ],
    position
  );
  const ids: Statement[] = [
    declaration('gl_LocalInvocationIndex', 'uint', index, position),
    declaration('gl_LocalInvocationID', 'uvec3', local, position),
    declaration(
      'gl_GlobalInvocationID',
      'uvec3',
      variable('gl_LocalInvocationID', 'uvec3', position),
      position
    ),
    declaration('gl_WorkGroupID', 'uvec3', constructed('uvec3', [uint(0)], position), position),
  ];
  const step = assign(index, operator('OP_ADD', [index, uint(1)], position));
  const invocations = operator('OP_LESS', [index, uint(x * y * z)], position);
  const each = loop(
    [breakUnless(invocations), block([...ids, ...body.statements], position), step],
    position
  );
  return block([declaration(index.name, 'uint', uint(0), position), each], position);
}
