import * as THREE from 'three';
import {
  int,
  ivec3,
  outputStruct,
  float,
  expression,
  positionGeometry,
  uint,
  uniform,
  uvec3,
  vec2,
  vec4,
  vertexIndex,
} from 'three/tsl';
import type { Node, TextureNode, UniformNode } from 'three/webgpu';
import { canEmitBuiltIn } from '../../language/emitBuiltIn.js';
import type { Value } from '../../language/emitValue.js';
import type { FunctionNode } from '../../language/shaderTree.js';
import { everyExpressionIn, isCall } from '../../language/treeWalk.js';
import { readAsStored } from '../../language/readAsStored.js';
import { BoundNodeMaterial } from '../../uniforms/boundMaterial.js';
import { templateVolumesOf, type ProgramSamplers } from '../../uniforms/programKey.js';
import type { TranspiledUniform } from '../../uniforms/transpiledUniform.js';
import type { LinkedProgram } from '../linkedProgram.js';
import {
  emitTemplateStage,
  programResources,
  type ProgramResources,
  type StageInputs,
  type WrittenBuiltIn,
} from '../emitTemplate.js';
import type { Stacked, Vec4 } from '../../tslTypes.js';
import type { RowBlock } from '../rowBlock.js';
import type { BuffersApart } from '../templateBuffers.js';
import type { TemplateUniform } from '../templateUniforms.js';
import { type ComputePass, type ComputeTarget } from './computePasses.js';
import { COMPUTE_COLOR, COMPUTE_ENTRY, COMPUTE_GROUP_ROW, computeColorName } from './passNames.js';
import { COMPUTE_TEXEL, type ElementTarget } from './elementPasses.js';
import { tileImageName, tileSize, type TileTarget } from './groupTiles.js';
import {
  COMPUTE_DISPATCH,
  COMPUTE_IMAGE_SIZE,
  COMPUTE_LAYERS_ACROSS,
  COMPUTE_OWN_TEXEL,
  COMPUTE_TEXEL_VALUE,
  type TexelTarget,
} from './texelNames.js';
import {
  COMPUTE_ATLAS_SIZE,
  COMPUTE_LAYER,
  COMPUTE_PLACE,
  COMPUTE_VALUE,
  computeOriginName,
  computeSizeName,
} from './scatterPasses.js';

/** A compute pass as one draw: a triangle over its target or a point per invocation, by name its inputs. */
export interface ComputeDraw {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  readonly target: ComputeTarget;
  /** The stage's `local_size_x`, `_y` and `_z`. */
  readonly groupSize: readonly [number, number, number];
  /** The template's uniforms by `instance.member`, `params.size`, and a scatter's by `compute_` names. */
  readonly uniforms: ReadonlyMap<string, TemplateUniform>;
  /** The template's textures by name: `source_octmap`, `compute_shared_samples`. */
  readonly textures: ReadonlyMap<string, TextureNode>;
  /** The template's buffers by instance name, each a row texture the host writes: `data`. */
  readonly buffers: ReadonlyMap<string, RowBlock>;
  /** A scatter's points for the invocations `x` by `y` by `z` of a dispatch: one point each. */
  readonly dispatch?: (extent: readonly [number, number, number]) => void;
}

/** Identify the same compute mode in a recording whether it uses a tiled or a single draw. */
export function namedComputeDraw(draw: ComputeDraw, path: string, defines: string, index = 0): ComputeDraw {
  const modes = [...defines.matchAll(/#define (\w+)/g)].map(([, name]) => name).join(' ');
  draw.mesh.name = path;
  draw.mesh.material.name = `${modes} pass ${index + 1}`.trimStart();
  return draw;
}

/** A call the emitter has no node for, which a draw of the program would only fail to link. */
export class UnemittedCallError extends Error {
  constructor(readonly call: string) {
    super(`a call to ${call}, which the WebGL2 passes do not emit`);
  }
}

/** Throws `UnemittedCallError` for the first built-in that `main` or a function it reaches calls. */
function checkCallsEmitted(pass: ComputePass): void {
  for (const declaration of reachedFunctions(pass))
    for (const expression of everyExpressionIn(declaration.body))
      if (
        isCall(expression) &&
        expression.row.id !== 'OP_CALL' &&
        !canEmitBuiltIn(expression.function, expression.row)
      )
        throw new UnemittedCallError(expression.function);
}

/** The functions `main` reaches, every overload of a called name among them: the emitter emits no other. */
function reachedFunctions(pass: ComputePass): FunctionNode[] {
  const functions = pass.stage.declarations.filter((declaration) => declaration.kind === 'function');
  const overloads = new Map<string, FunctionNode[]>();
  for (const declaration of functions) {
    const named = overloads.get(declaration.name);
    if (named) named.push(declaration);
    else overloads.set(declaration.name, [declaration]);
  }
  const reached = new Set(['main']);
  for (const name of reached)
    for (const declaration of overloads.get(name) ?? [])
      for (const expression of everyExpressionIn(declaration.body))
        if (isCall(expression) && expression.row.id === 'OP_CALL') reached.add(expression.function);
  return functions.filter((declaration) => reached.has(declaration.name));
}

/** Vulkan's least maxComputeWorkGroupCount: a pass covers its target until a caller dispatches. */
const GROUPS_AT_MOST = 65535;

/** A pass's own nodes read every texture: the caller gives none. */
const NO_TEXTURES: ReadonlyMap<string, TextureNode> = new Map();

/** The draw of `pass`: a fragment at each texel is its invocation, or a point is an invocation's store. */
export function emitComputePass(
  pass: ComputePass,
  bindings: StageInputs | Pick<LinkedProgram, 'parameters' | 'parameterValues'> = new Map(),
  buffersApart: BuffersApart = {},
  textures: ReadonlyMap<string, TextureNode> = NO_TEXTURES
): ComputeDraw {
  checkCallsEmitted(pass);
  const inputs = 'parameterValues' in bindings ? new Map(bindings.parameterValues) : bindings;
  const parameters = 'parameters' in bindings ? [...bindings.parameters.values()] : undefined;
  const target = pass.target;
  if (target.kind === 'scatter' || target.kind === 'element' || (target.kind === 'tile' && !target.fill))
    return emitScatterPass(pass, pointTargetOf(target, buffersApart), inputs, parameters);
  if (pass.target.kind === 'texel') return emitTexelPass(pass, pass.target, inputs, buffersApart, parameters);
  const resources = programResources({ buffersApart });
  for (const [name, node] of textures) resources.textures.set(name, node);
  const groups = resources.uniforms.plain('gl_NumWorkGroups', 'uvec3') as Node;
  const dispatched = resources.uniforms.byName.get('gl_NumWorkGroups') as { value: unknown };
  dispatched.value = new THREE.Vector3().setScalar(GROUPS_AT_MOST);
  const colors = writerColors(target);
  const layer = target.kind === 'image' && target.isEachLayer ? uniform(0, 'int') : undefined;
  const invocationLayer = target.kind === 'image' && target.isLayerOfStore ? undefined : layer;
  const layerInput: [string, Node][] = layer ? [[COMPUTE_LAYER, layer as unknown as Node]] : [];
  const groupRow = resources.uniforms.plain(COMPUTE_GROUP_ROW, 'int') as Node;
  const stage = emitTemplateStage(
    pass.stage,
    new Map([
      ...inputs,
      ...invocationIds(pass.groupSize, invocationLayer, batchRowsOf(target, pass.groupSize, groupRow)),
      ['gl_NumWorkGroups', groups],
      [COMPUTE_GROUP_ROW, groupRow],
      ...layerInput,
    ]),
    { name: COMPUTE_COLOR, type: 'vec4', beside: colors.map(({ written }) => written) },
    resources
  );
  for (const [name, texture] of resources.textures) if (!textures.has(name)) readAsStored(texture);
  const drawn =
    colors.length === 0 ? stage.result : outputStruct(stage.result, ...colors.map(({ held }) => held));
  return {
    mesh: passMesh(drawn as unknown as Node, parameters),
    target: pass.target,
    groupSize: pass.groupSize,
    uniforms: layer
      ? new Map([...resources.uniforms.byName, [COMPUTE_LAYER, layer as unknown as UniformNode<unknown>]])
      : resources.uniforms.byName,
    textures: resources.textures,
    buffers: resources.buffers.byName,
  };
}

/** The colours past the first of a writer fill or a pass of several layers, each its own target. */
function writerColors(target: ComputeTarget): { written: WrittenBuiltIn; held: Node }[] {
  return Array.from({ length: colorCountOf(target) - 1 }, (_, index) => {
    const held = vec4(0).toVar() as unknown as Node;
    const store = (value: Node) => ((held as unknown as Vec4).assign(value) as unknown as Stacked).toStack();
    const written = {
      name: computeColorName(index + 1),
      type: 'vec4',
      initial: vec4(0) as unknown as Node,
      store,
    };
    return { written, held };
  });
}

function colorCountOf(target: ComputeTarget): number {
  if (target.kind === 'tile' && target.fill === 'writer') return target.layers!;
  return target.kind === 'image' ? (target.layers?.length ?? 1) : 1;
}

/** A triangle over the target, its fragment the invocation of its texel. */
function emitTexelPass(
  pass: ComputePass,
  target: TexelTarget,
  given: StageInputs,
  buffersApart: BuffersApart,
  parameters?: readonly TranspiledUniform[]
): ComputeDraw {
  const resources = programResources({ buffersApart });
  const placing = (name: string, type: string) => resources.uniforms.plain(name, type) as Node;
  const node = (name: string) => inputs.get(name) as Node;
  const inputs = new Map<string, Value>([
    ...given,
    [COMPUTE_DISPATCH, placing(COMPUTE_DISPATCH, 'uvec3')],
    [COMPUTE_IMAGE_SIZE, placing(COMPUTE_IMAGE_SIZE, 'ivec3')],
    [COMPUTE_LAYERS_ACROSS, placing(COMPUTE_LAYERS_ACROSS, 'int')],
    [COMPUTE_GROUP_ROW, placing(COMPUTE_GROUP_ROW, 'int')],
  ]);
  inputs.set(COMPUTE_OWN_TEXEL, ownTexel(node));
  const stage = emitTemplateStage(
    pass.stage,
    inputs,
    { name: COMPUTE_TEXEL_VALUE, type: 'uvec4' },
    resources
  );
  for (const texture of resources.textures.values()) readAsStored(texture);
  return {
    mesh: passMesh(stage.result, parameters),
    target,
    groupSize: pass.groupSize,
    uniforms: resources.uniforms.byName,
    textures: resources.textures,
    buffers: resources.buffers.byName,
  };
}

/** Not three's `screenCoordinate`, which flips rows by a size uniform the pass would have to upload. */
const glFragCoord = expression('gl_FragCoord', 'vec4') as unknown as Vec4;

/** The image texel of the fragment: its place in the layer its atlas tile holds. */
function ownTexel(node: (name: string) => Node): Node {
  const column = int(glFragCoord.x);
  const row = int(glFragCoord.y);
  const size = ivec3(node(COMPUTE_IMAGE_SIZE) as unknown as ReturnType<typeof ivec3>);
  const across = int(node(COMPUTE_LAYERS_ACROSS) as unknown as ReturnType<typeof int>);
  const layer = row.div(size.y).mul(across).add(column.div(size.x));
  return ivec3(column.mod(size.x), row.mod(size.y), layer) as unknown as Node;
}

/** What a point target stores, the resources its program reads, and the uniforms that place its points. */
interface PointTarget {
  readonly valueType: 'vec4' | 'uvec4';
  readonly resources: ProgramResources;
  readonly uniforms: ReadonlyMap<string, TemplateUniform>;
}

function pointTargetOf(
  target: Extract<ComputeTarget, { kind: 'scatter' }> | ElementTarget | TileTarget,
  buffersApart: BuffersApart
): PointTarget {
  const vec2 = () => uniform(new THREE.Vector2()) as unknown as UniformNode<unknown>;
  if (target.kind === 'element')
    return {
      valueType: 'uvec4',
      resources: programResources({ buffersApart: { textures: new Set([target.buffer]) } }),
      uniforms: new Map([[COMPUTE_TEXEL, uniform(0, 'int') as unknown as UniformNode<unknown>]]),
    };
  const stored = target.kind === 'tile' ? [tileImageName(target.array.name)] : target.images;
  const images = stored.flatMap((_, index) => [
    [computeOriginName(index), vec2()] as const,
    [computeSizeName(index), vec2()] as const,
  ]);
  return { valueType: 'vec4', resources: programResources({ buffersApart }), uniforms: new Map(images) };
}

/** A point for each invocation, at the atlas texel of the store it keeps. */
function emitScatterPass(
  pass: ComputePass,
  { valueType, resources, uniforms: placing }: PointTarget,
  given: StageInputs,
  parameters?: readonly TranspiledUniform[]
): ComputeDraw {
  const dispatch = uniform(new THREE.Vector3(1, 1, 1)) as unknown as UniformNode<THREE.Vector3>;
  const scatter = new Map<string, TemplateUniform>([
    ...placing,
    ['compute_dispatch', dispatch as UniformNode<unknown>],
    [COMPUTE_GROUP_ROW, uniform(0, 'int') as unknown as UniformNode<unknown>],
    [COMPUTE_ATLAS_SIZE, uniform(new THREE.Vector2(1, 1)) as unknown as UniformNode<unknown>],
    [COMPUTE_LAYER, uniform(0, 'int') as unknown as UniformNode<unknown>],
  ]);
  const value = resources.varyings.of(valueType, COMPUTE_VALUE, true);
  const inputs = new Map<string, Value>([
    ...given,
    ...invocationIdsOf(pointId(pass, dispatch), pass.groupSize),
    ['gl_NumWorkGroups', groupsOf(dispatch, pass.groupSize)],
    ...[...scatter].map(([name, node]) => [name, node as unknown as Node] as const),
    [COMPUTE_VALUE, value],
  ]);
  const stage = emitTemplateStage(pass.stage, inputs, { name: COMPUTE_PLACE, type: 'vec4' }, resources);
  const uniforms = new Map([...resources.uniforms.byName, ...scatter]);
  const samplers =
    pass.target.kind === 'element'
      ? [...(parameters ?? []), templateVolumesOf(resources.textures)]
      : parameters;
  const mesh = pointsOf(stage.result, value, samplers);
  for (const texture of resources.textures.values()) readAsStored(texture);
  const perPoint = soleLocalOf(pass) === undefined ? 1 : pass.groupSize.reduce((a, b) => a * b);
  const dispatchTo = ([x, y, z]: readonly [number, number, number]) => {
    (dispatch.value as THREE.Vector3).set(x, y, z);
    mesh.geometry.setDrawRange(0, (x * y * z) / perPoint);
  };
  return {
    mesh,
    target: pass.target,
    groupSize: pass.groupSize,
    uniforms,
    textures: resources.textures,
    buffers: resources.buffers.byName,
    dispatch: dispatchTo,
  };
}

/** The dispatch's groups: a dispatch draws whole groups, so its invocations divide by the group size. */
function groupsOf(dispatch: UniformNode<THREE.Vector3>, [x, y, z]: readonly [number, number, number]): Node {
  return uvec3(dispatch as unknown as ReturnType<typeof uvec3>).div(
    uvec3(uint(x), uint(y), uint(z))
  ) as unknown as Node;
}

/** The one invocation of a group a scatter pass draws, where only it can store. */
const soleLocalOf = ({ target }: ComputePass) => (target.kind === 'scatter' ? target.local : undefined);

/** The global id of the point's invocation: every invocation, or the sole one of each group that stores. */
function pointId(pass: ComputePass, dispatch: UniformNode<THREE.Vector3>): Node {
  const local = soleLocalOf(pass);
  return local === undefined ? dispatchId(dispatch) : groupInvocationId(dispatch, pass.groupSize, local);
}

/** The global id of invocation `local` of the point's group, the groups counted x first. */
function groupInvocationId(
  dispatch: UniformNode<THREE.Vector3>,
  [x, y, z]: readonly [number, number, number],
  local: number
): Node {
  const size = uvec3(uint(x), uint(y), uint(z));
  const groups = uvec3(dispatch as unknown as ReturnType<typeof uvec3>).div(size);
  const index = uint(vertexIndex);
  const group = uvec3(
    index.mod(groups.x),
    index.div(groups.x).mod(groups.y),
    index.div(groups.x.mul(groups.y))
  );
  const localId = uvec3(uint(local % x), uint(Math.floor(local / x) % y), uint(Math.floor(local / (x * y))));
  return group.mul(size).add(localId) as unknown as Node;
}

/** The global id of the point's invocation, the dispatch's invocations counted x first, as Godot counts. */
function dispatchId(dispatch: UniformNode<THREE.Vector3>): Node {
  const extent = uvec3(dispatch as unknown as ReturnType<typeof uvec3>);
  const index = uint(vertexIndex);
  const across = index.mod(extent.x);
  const down = index.div(extent.x).mod(extent.y);
  return uvec3(across, down, index.div(extent.x.mul(extent.y))) as unknown as Node;
}

/** Points the dispatch sizes, placed from gl_VertexID alone: no vertex buffer grows with the dispatch. */
function pointsOf(
  place: Node,
  value: Node,
  parameters?: readonly ProgramSamplers[]
): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  const geometry = new THREE.BufferGeometry();
  // The stage places each point from its id, so `position` bounds nothing, and three would walk every point.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const material = new BoundNodeMaterial(undefined, parameters);
  material.vertexNode = place;
  material.fragmentNode = value;
  material.depthTest = false;
  material.depthWrite = false;
  const points = new THREE.Points(geometry, material as unknown as THREE.Material);
  points.frustumCulled = false;
  return points as unknown as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
}

/** The rows of a tile fill's target before its batch: the fill draws the batch's tiles only. */
function batchRowsOf(
  target: ComputeTarget,
  [, groupRows]: readonly [number, number, number],
  groupRow: Node
): Node | undefined {
  if (target.kind !== 'tile' || !target.fill) return undefined;
  const rowsPerGroup = target.fill === 'writer' ? groupRows : tileSize(target.array).height;
  return int(groupRow as unknown as ReturnType<typeof int>).mul(rowsPerGroup) as unknown as Node;
}

/** The texel's invocation ids, rows from a target's first as Godot counts them, `z` the layer drawn. */
function invocationIds(
  groupSize: readonly [number, number, number],
  layer?: Node,
  batchRows?: Node
): Map<string, Node> {
  const column = uint(glFragCoord.x);
  const fragmentRow = uint(glFragCoord.y);
  const row = batchRows
    ? fragmentRow.add(uint(batchRows as unknown as ReturnType<typeof uint>))
    : fragmentRow;
  const z = layer ? uint(layer as unknown as ReturnType<typeof uint>) : uint(0);
  const ids = invocationIdsOf(uvec3(column, row, z) as unknown as Node, groupSize);
  ids.set(COMPUTE_ENTRY, int(column) as unknown as Node);
  return ids;
}

/** The ids of the invocation `globalId` in groups of `x` by `y` by `z`. */
function invocationIdsOf(globalId: Node, [x, y, z]: readonly [number, number, number]): Map<string, Node> {
  const global = uvec3(globalId as unknown as ReturnType<typeof uvec3>);
  const size = uvec3(uint(x), uint(y), uint(z));
  const local = global.mod(size);
  const index = local.x.add(local.y.mul(uint(x))).add(local.z.mul(uint(x * y)));
  return new Map([
    ['gl_GlobalInvocationID', global as unknown as Node],
    ['gl_LocalInvocationID', local as unknown as Node],
    ['gl_WorkGroupID', global.div(size) as unknown as Node],
    ['gl_LocalInvocationIndex', index as unknown as Node],
    ['gl_WorkGroupSize', size as unknown as Node],
  ]);
}

/** The triangle that covers the target, drawn with `colour`. */
export function passMesh(
  colour: Node,
  parameters?: readonly TranspiledUniform[]
): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(FULL_SCREEN_TRIANGLE, 3));
  const material = new BoundNodeMaterial(undefined, parameters);
  material.vertexNode = vec4(triangleCorner(), 0, 1) as unknown as Node;
  material.fragmentNode = colour;
  material.depthTest = false;
  material.depthWrite = false;
  const mesh = new THREE.Mesh(geometry, material as unknown as THREE.Material);
  mesh.frustumCulled = false;
  return mesh;
}

const FULL_SCREEN_TRIANGLE = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);

/** Frees what a draw owns: three keeps its buffers and compiled program until each is disposed. */
export function disposeDraw({ mesh }: ComputeDraw): void {
  mesh.geometry.dispose();
  mesh.material.dispose();
}

/** Places the corners of `mesh` from its geometry, for a caller that swaps in a geometry of tiles. */
export function placeByGeometry(mesh: THREE.Mesh): void {
  const material = mesh.material as unknown as BoundNodeMaterial;
  material.vertexNode = vec4(positionGeometry.xy, 0, 1) as unknown as Node;
}

/** `FULL_SCREEN_TRIANGLE`'s corner from `gl_VertexID`: a program that reads no attribute replays. */
function triangleCorner() {
  const index = int(vertexIndex);
  const x = float(index.bitAnd(1).shiftLeft(2)).sub(1);
  const y = float(index.bitAnd(2).shiftLeft(1)).sub(1);
  return vec2(x, y);
}
