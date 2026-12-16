import { IntType, UnsignedIntType } from 'three';
import { heldInVariable } from './heldInVariable.js';
import * as TSL from 'three/tsl';
import { Node as TslNode, type Node, type NodeBuilder, type TextureNode } from 'three/webgpu';
import { CubeArrayReadNode, type CubeArrayLevel } from './cubeArray.js';
import type { InstructionRow } from './instructionTable.generated.js';
import { gathered } from './textureGather.js';
import { levelCountOf, levelOfDetail } from './textureQueries.js';
import { arrayLayerSize, cubeArraySize, isArrayLayerRead, isWindowed, SizeNode } from './textureSize.js';
import { TextureBuiltNode } from './textureBuiltNode.js';
import { roundedLayer } from './textureLayer.js';
import { layerScaledRead } from './layerScaledReads.js';
import { swizzles } from './compositeParts.js';
import { textureKindOf } from './types.js';
import { storedDepthOf, storedDepthRead } from './storedDepthReads.js';
import { offsetRead } from './offsetReads.js';
import { FragmentOnlyNode } from './fragmentOnly.js';
import { readsViewportMipmapBias, viewportMipmapBiasNode } from '../uniforms/viewportMipmapBias.js';
import { isLuminanceVolume } from '../uniforms/srgbView.js';

/** A gradient of its own type: three builds every `textureGrad` gradient as `vec2` (`TextureNode.js:699`). */
class GradientNode extends TslNode {
  constructor(private readonly gradient: Node) {
    super();
  }

  override getNodeType(builder: NodeBuilder): string {
    return this.gradient.getNodeType(builder);
  }

  override build(builder: NodeBuilder): string | null {
    return this.gradient.build(builder, this.getNodeType(builder)) as string | null;
  }
}

/** The coordinate as three takes it, the layer of a 2D array, and the depth a shadow sampler compares. */
interface Coordinate {
  readonly uv: Node;
  readonly layer?: Node;
  readonly reference?: Node;
}

const isShadow2D = (sampler: string) => sampler === 'sampler2DShadow';

/** The last lane holds a 2D array's layer, or the depth a 2D shadow sampler compares. */
function coordinateOf(sampler: string, coordinate: Node): Coordinate {
  if (isShadow2D(sampler)) return { uv: swizzles(coordinate).xy, reference: swizzles(coordinate).z };
  if (textureKindOf(sampler) !== 'layers') return { uv: coordinate };
  return { uv: swizzles(coordinate).xy, layer: swizzles(coordinate).z };
}

const divided = (lanes: Node, divisor: Node) => TSL.div(lanes as never, divisor as never) as unknown as Node;

/** `textureProj`'s coordinate: the lanes before the last, divided by the last (`vec3` or `vec4`). */
function projected(sampler: string, coordinate: Node, type: string): Coordinate {
  const lane = swizzles(coordinate);
  const divisor = type === 'vec3' ? lane.z : lane.w;
  if (isShadow2D(sampler)) return { uv: divided(lane.xy, divisor), reference: divided(lane.z, divisor) };
  const isVolume = textureKindOf(sampler) === 'volume';
  return { uv: divided(isVolume ? lane.xyz : lane.xy, divisor) };
}

function sampled(texture: TextureNode, { uv, layer, reference }: Coordinate): TextureNode {
  const node = texture.sample(uv);
  if (reference !== undefined)
    return node.compare(storedReference(texture, uv, reference) as never) as unknown as TextureNode;
  return layer === undefined ? node : (node.depth(roundedLayer(layer) as never) as unknown as TextureNode);
}

function storedReference(texture: TextureNode, uv: Node, reference: Node): Node {
  return storedDepthOf(texture)?.storedReference(uv, reference) ?? reference;
}

function loaded(texture: TextureNode, { uv, layer }: Coordinate): TextureNode {
  const node = texture.load(uv);
  return layer === undefined ? node : (node.depth(layer as never) as unknown as TextureNode);
}

/** A sampling call over its texture, its coordinate, the arguments after them and its sampler type. */
type TextureCall = (
  texture: TextureNode,
  coordinate: Coordinate,
  rest: readonly Node[],
  sampler: string
) => Node;

const added = (a: Node, b: Node) => TSL.add(a as never, b as never) as unknown as Node;

/** `bias` plus the viewport's, for a read through a scene sampler (`material_storage.cpp:2481`). */
function biasOf(texture: TextureNode, bias: Node | undefined): Node | undefined {
  if (!readsViewportMipmapBias(texture)) return bias;
  return bias === undefined ? viewportMipmapBiasNode : added(bias, viewportMipmapBiasNode);
}

/** `level` raised by the viewport's bias, which a sampler adds to an explicit level too. */
function levelOf(texture: TextureNode, level: Node): Node {
  return readsViewportMipmapBias(texture) ? added(level, viewportMipmapBiasNode) : level;
}

/** A gradient scaled by `2 ^ bias`, which raises the level the read picks by the viewport's bias. */
function gradientOf(texture: TextureNode, gradient: Node): Node {
  if (!readsViewportMipmapBias(texture)) return gradient;
  return TSL.mul(gradient as never, TSL.exp2(viewportMipmapBiasNode as never)) as unknown as Node;
}

// GLSL ES 3.0 takes a bias in the fragment stage only, and a vertex read's implicit level is 0.
function biasedSample(texture: TextureNode, coordinate: Coordinate, bias: Node | undefined): Node {
  const node = sampled(texture, coordinate);
  const total = biasOf(texture, bias);
  if (total === undefined) return node;
  const biased = node.bias(total as never) as unknown as Node;
  if (bias !== undefined) return biased;
  return new FragmentOnlyNode(biased, node.level(total as never) as unknown as Node) as unknown as Node;
}

const CALLS: Readonly<Record<string, TextureCall>> = {
  texture: (texture, coordinate, [bias]) => biasedSample(texture, coordinate, bias),
  textureLod: (texture, coordinate, [level]) =>
    sampled(texture, coordinate).level(levelOf(texture, level!) as never) as unknown as Node,
  textureLodOffset: (texture, coordinate, [level, offset]) =>
    offsetRead(
      texture,
      (rowsOffset) =>
        sampled(texture, coordinate)
          .level(levelOf(texture, level!) as never)
          .offset(rowsOffset as never) as unknown as Node,
      offset!
    ),
  textureGrad: (texture, coordinate, [dx, dy]) => {
    const [x, y] = [dx!, dy!].map((gradient) => new GradientNode(gradientOf(texture, gradient)));
    return sampled(texture, coordinate).grad(x as never, y as never) as unknown as Node;
  },
  texelFetch: (texture, coordinate, [level]) =>
    loaded(texture, coordinate).level(level as never) as unknown as Node,
  textureGather: (texture, coordinate, [channel], sampler) =>
    gathered(sampler, sampled(texture, coordinate), coordinate.uv, channel),
};

/** The calls that read no texel, over the texture and the operand after it. */
const QUERIES: Readonly<Record<string, (texture: TextureNode, operand: Node, row: InstructionRow) => Node>> =
  {
    textureSize: (texture, level, row) => {
      if (isWindowed(texture)) return texture.windowSize(level);
      if (textureKindOf(row.args![0]!) === 'cubes') return cubeArraySize(texture, level);
      if (isArrayLayerRead(texture, row.returns!)) return arrayLayerSize(texture, level);
      return new SizeNode(texture, level, row.returns!) as unknown as Node;
    },
    textureQueryLevels: (texture) => levelCountOf(texture),
    textureQueryLod: (texture, coordinate, row) => levelOfDetail(row.args![0]!, texture, coordinate),
  };

/** Each `textureProj` call, by the call it divides the coordinate for. */
const PROJECTED: Readonly<Record<string, string>> = {
  textureProj: 'texture',
  textureProjLod: 'textureLod',
  textureProjGrad: 'textureGrad',
};

/** The texture functions the transpiler builds: a sampling call, a projected one or a query. */
export const isTextureFunction = (name: string) =>
  Object.hasOwn(CALLS, name) || Object.hasOwn(PROJECTED, name) || Object.hasOwn(QUERIES, name);

/** A sampler array element at a computed index: the element nodes, and the index that picks one. */
export class SamplerChoice {
  constructor(
    readonly elements: readonly TextureNode[],
    readonly index: Node
  ) {}
}

/** The node of texture function `name` of `row`: its first operand is the sampler's texture node. */
export function textureCall(name: string, row: InstructionRow, operands: readonly Node[]): Node {
  const [sampler, ...rest] = operands;
  const read = readerOf(name, row, rest);
  if (!(sampler instanceof SamplerChoice)) return read(sampler as TextureNode);
  const runs = runsOf(sampler.elements);
  return runs.length === sampler.elements.length
    ? eachElementPicked(sampler, read)
    : eachRunPicked(runs, sampler.index, read);
}

// Each element's call, picked by the index: GLSL ES 3.0 indexes a sampler array by a constant only.
function eachElementPicked({ elements, index }: SamplerChoice, read: (texture: TextureNode) => Node): Node {
  const calls = elements.map(read);
  return calls
    .slice(0, -1)
    .reduceRight<Node>(
      (picked, call, position) =>
        TSL.select(
          TSL.equal(index as never, TSL.int(position)),
          call as never,
          picked as never
        ) as unknown as Node,
      calls.at(-1)!
    );
}

/** The elements one node holds in a row, and the index past the last of them. */
interface ElementRun {
  readonly node: TextureNode;
  readonly end: number;
}

function runsOf(elements: readonly TextureNode[]): ElementRun[] {
  const runs: ElementRun[] = [];
  elements.forEach((node, index) => {
    if (runs.at(-1)?.node === node) runs[runs.length - 1] = { node, end: index + 1 };
    else runs.push({ node, end: index + 1 });
  });
  return runs;
}

/** One call for each run of elements bound to one node, picked by the range that holds the index. */
function eachRunPicked(runs: readonly ElementRun[], index: Node, read: (texture: TextureNode) => Node): Node {
  // A template indexes by a uint, which GLSL compares with no int.
  const position = TSL.int(index as never);
  return runs
    .slice(0, -1)
    .reduceRight<Node>(
      (picked, run) =>
        TSL.select(
          TSL.lessThan(position, TSL.int(run.end)),
          read(run.node) as never,
          picked as never
        ) as unknown as Node,
      read(runs.at(-1)!.node)
    );
}

/** The call over one texture, with the arguments after the sampler, which every element shares. */
function readerOf(name: string, row: InstructionRow, rest: readonly Node[]): (texture: TextureNode) => Node {
  const query = QUERIES[name];
  if (query) return (texture) => query(texture, rest[0]!, row);
  if (textureKindOf(row.args![0]!) === 'cubes') return cubeArrayReader(name, rest);
  return (texture) => {
    const call = asSamplerReads(sampledCall(name, row, [texture, ...rest]), row.returns!, texture);
    return isWindowed(texture) ? texture.wrappedCall(call) : call;
  };
}

// A derivative inside a branch of the composite is undefined, so the call takes its gradients first.
const CUBE_ARRAY_LEVELS: Readonly<
  Record<string, (direction: Node, rest: readonly Node[]) => CubeArrayLevel>
> = {
  texture: (direction, [bias]) => ({
    kind: 'implicit',
    dx: heldInVariable(TSL.dFdx(direction as never) as unknown as Node),
    dy: heldInVariable(TSL.dFdy(direction as never) as unknown as Node),
    bias,
  }),
  textureLod: (_, [level]) => ({ kind: 'explicit', level: level! }),
  textureGrad: (_, [dx, dy]) => ({ kind: 'gradients', dx: heldInVariable(dx!), dy: heldInVariable(dy!) }),
};

/** One coordinate and level for every element of a sampler array. */
function cubeArrayReader(
  name: string,
  [coordinate, ...rest]: readonly Node[]
): (texture: TextureNode) => Node {
  const held = heldInVariable(coordinate!);
  const level = CUBE_ARRAY_LEVELS[name]!(swizzles(held).xyz, rest);
  return (texture) => new CubeArrayReadNode(texture, held, level) as unknown as Node;
}

/** The filtered reads, which a layer scale and a stored depth fit, unlike a gather or a fetch. */
const FILTERED_CALLS: ReadonlySet<string> = new Set(['texture', 'textureLod', 'textureGrad']);

function sampledCall(name: string, row: InstructionRow, operands: readonly Node[]): Node {
  const [texture, coordinate, ...rest] = operands as [TextureNode, Node, ...Node[]];
  const [sampler, coordinateType] = row.args!;
  const projectedCall = PROJECTED[name];
  const placed =
    projectedCall === undefined
      ? coordinateOf(sampler!, coordinate)
      : projected(sampler!, coordinate, coordinateType!);
  const call = projectedCall ?? name;
  const isFiltered = FILTERED_CALLS.has(call);
  const stored = storedDepthOf(texture);
  // A stored depth filters its own texels, so the call's level, bias or gradients have nothing to pick.
  if (stored && isFiltered && placed.reference === undefined) return storedDepthRead(stored, placed.uv);
  const read = CALLS[call]!(texture, placed, rest, sampler!);
  if (textureKindOf(sampler!) === 'volume') return new VolumeRead(read, texture) as unknown as Node;
  return placed.layer && isFiltered ? layerScaledRead(texture, read, placed.layer) : read;
}

// texture_storage.cpp:1846-1852
class VolumeRead extends TslNode {
  constructor(
    private readonly read: Node,
    private readonly texture: TextureNode
  ) {
    super();
  }

  override getNodeType(builder: NodeBuilder): string {
    return isLuminanceVolume(this.texture.value) ? 'vec4' : this.read.getNodeType(builder);
  }

  override setup(): Node {
    if (!isLuminanceVolume(this.texture.value)) return this.read;
    const gray = TSL.float(this.read as never);
    return TSL.vec4(gray, gray, gray, 1) as unknown as Node;
  }
}

const INTEGER_TYPES: ReadonlySet<number> = new Set([IntType, UnsignedIntType]);

/** @perFrame */
const isInteger = (texture: TextureNode) => INTEGER_TYPES.has(texture.value.type);

/** An integer sampler over normalised or float texels reads their float bits, as Godot's driver does. */
// GL types an integer sampler apart, so the bound texture decides the read.
class IntegerReadNode extends TextureBuiltNode<boolean> {
  constructor(
    private readonly read: Node,
    private readonly returns: string,
    private readonly texture: TextureNode
  ) {
    super(returns);
  }

  protected override keyOf(): boolean {
    return isInteger(this.texture);
  }

  protected override composite(isIntegerTexture: boolean): Node {
    if (isIntegerTexture) return this.read;
    const bits = this.returns.startsWith('u') ? TSL.floatBitsToUint : TSL.floatBitsToInt;
    return bits(this.read as never) as unknown as Node;
  }
}

function asSamplerReads(node: Node, returns: string, texture: TextureNode): Node {
  if (!/^[iu]vec/.test(returns)) return node;
  return new IntegerReadNode(node, returns, texture) as unknown as Node;
}
