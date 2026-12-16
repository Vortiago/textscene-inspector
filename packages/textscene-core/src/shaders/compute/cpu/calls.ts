import type { CallNode, Expression, OperatorNode } from '../../language/shaderTree.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { writtenArguments } from '../../language/outArguments.js';
import { isMultisampleType, opaqueTypeInfo } from '../../language/types.js';
import { isOpaqueType } from '../../template/glslTypes.js';
import { atomicOperationOf } from '../../template/glslBuiltIns.js';
import { builtIn, builtInWithOutputs, type BuiltIn, type BuiltInWithOutputs } from './builtInFunctions.js';
import type { ExpressionCompiler } from './expressions.js';
import { invalidAccess, type Frame } from './frame.js';
import { CUBE_FACES, type BoundImage, type SamplerSettings } from './images.js';
import { laneStorer, type Value } from './lanes.js';
import { shapeOf } from './operators.js';
import type { Evaluate } from './places.js';
import type { Binding } from './scope.js';
import { gatheredCube, sampledCube } from './cubeSampling.js';
import { gathered, sampled } from './sampling.js';

/** The calls that make a workgroup wait: the statement compiler steps every invocation to them. */
export const isBarrier = (name: string): boolean => name === 'barrier';

/** Each invocation runs alone until it waits, so its writes are visible by then: these order nothing more. */
const MEMORY_BARRIERS = new Set([
  'memoryBarrier',
  'memoryBarrierShared',
  'memoryBarrierBuffer',
  'memoryBarrierImage',
  'memoryBarrierAtomicCounter',
  'groupMemoryBarrier',
]);

type Atomic = (old: number, operand: number, extra: number) => number;

/** The new value of each atomic, from the old one; its call returns the old one (GLSL 4.60, 8.11). */
const ATOMICS: Readonly<Record<string, Atomic>> = {
  Add: (old, value) => old + value,
  Min: (old, value) => Math.min(old, value),
  Max: (old, value) => Math.max(old, value),
  And: (old, value) => old & value,
  Or: (old, value) => old | value,
  Xor: (old, value) => old ^ value,
  Exchange: (_old, value) => value,
  CompSwap: (old, compare, value) => (old === compare ? value : old),
};

const IMAGE_FUNCTIONS = new Set(['imageLoad', 'imageStore', 'imageSize', 'imageSamples']);

const TEXTURE_FUNCTIONS = new Set([
  'texture',
  'textureLod',
  'textureLodOffset',
  'textureGather',
  'texelFetch',
  'textureSize',
  'textureSamples',
]);

/** A call of a built-in function, an atomic, an image or a texture function. */
export function compileBuiltInCall(node: CallNode, compiler: ExpressionCompiler): Evaluate {
  const { function: name, operands, position } = node;
  if (MEMORY_BARRIERS.has(name)) return () => 0;
  const atomic = atomicOperationOf(name);
  if (atomic) {
    const update = ATOMICS[atomic.operation]!;
    return atomic.isImage ? imageAtomic(node, update, compiler) : memoryAtomic(node, update, compiler);
  }
  if (IMAGE_FUNCTIONS.has(name)) return imageCall(node, compiler);
  if (TEXTURE_FUNCTIONS.has(name)) return textureCall(node, compiler);
  const opaque = operands.find((operand) => isOpaqueType(operand.type));
  if (opaque)
    throw new ComputeRefusal(
      'unsupported',
      `expected a texture or image function this port runs, found ${name}(${opaque.type}, ...)`,
      position
    );
  const argTypes = operands.map((operand) => operand.type);
  const withOutputs = builtInWithOutputs(name, argTypes);
  if (withOutputs) return outputCall(node, withOutputs, compiler);
  const run = builtIn(name, argTypes, node.type);
  if (!run)
    throw new ComputeRefusal(
      'unsupported',
      `expected a built-in this port runs, found ${name}(${argTypes.join(', ')})`,
      position
    );
  return applied(run, compiler.operands(operands));
}

/** The built-in on its arguments, one closure for each count so a call builds no argument list. */
function applied(run: BuiltIn, args: readonly Evaluate[]): Evaluate {
  const [a, b, c, d] = args;
  switch (args.length) {
    case 1:
      return (frame) => (run as (a: Value) => Value)(a!(frame));
    case 2:
      return (frame) => (run as (a: Value, b: Value) => Value)(a!(frame), b!(frame));
    case 3:
      return (frame) => (run as (a: Value, b: Value, c: Value) => Value)(a!(frame), b!(frame), c!(frame));
    default:
      return (frame) => run(a!(frame), b!(frame), c!(frame), d!(frame));
  }
}

/** The arguments `out` parameters take are the places the built-in writes, whichever their position. */
function outputCall(node: CallNode, run: BuiltInWithOutputs, compiler: ExpressionCompiler): Evaluate {
  const outputIndexes = writtenArguments(node.function);
  const inputs = node.operands.filter((_, index) => !outputIndexes.has(index));
  const [first, second] = compiler.operands(inputs);
  const outs = [...outputIndexes].map((index) => outputBinder(node.operands[index]!, compiler));
  const results = second
    ? (frame: Frame) => run(first!(frame), second(frame))
    : (frame: Frame) => (run as (a: Value) => readonly Value[])(first!(frame));
  return (frame) => {
    const values = results(frame);
    // Every out place is found before any is written: a write cannot move another out place.
    const bound = outs.map((bind) => bind(frame));
    for (let index = 0; index < bound.length; index++) bound[index]!(values[index + 1]!);
    return values[0]!;
  };
}

/** An out argument takes the value in its own type: `frexp` into a `uint` stores the exponent's bits. */
function outputBinder(
  operand: Expression,
  compiler: ExpressionCompiler
): (frame: Frame) => (value: Value) => void {
  const place = compiler.place(operand);
  const store = laneStorer(shapeOf(operand.type).scalar);
  const converted = (value: Value): Value =>
    Array.isArray(value) ? value.map(converted) : store(value as number);
  return (frame) => {
    const bound = place.bind(frame);
    return (value) => bound.write(converted(value));
  };
}

/** Each invocation runs alone between waits, so a read and a write of one place are one atomic step. */
function memoryAtomic(node: CallNode, update: Atomic, compiler: ExpressionCompiler): Evaluate {
  const [target, ...rest] = node.operands;
  const place = compiler.place(target!);
  const [operand, extra] = compiler.operands(rest);
  const round = laneStorer(shapeOf(node.type).scalar);
  return (frame) => {
    const bound = place.bind(frame);
    const operandValue = operand!(frame) as number;
    const extraValue = extra?.(frame) as number;
    const old = bound.read() as number;
    bound.write(round(update(old, operandValue, extraValue)));
    return old;
  };
}

/** The bound image an image or texture function reads, from its first argument. */
function imageOperand(operand: Expression, compiler: ExpressionCompiler): (frame: Frame) => BoundImage {
  if (!isCombinedSampler(operand)) return boundImageOf(operand, compiler);
  const texture = boundImageOf(operand.operands[0]!, compiler);
  const sampler = bindingOf(operand.operands[1]!, 'sampler', compiler).resource;
  // The last pairing is kept: a dispatch binds one texture and one sampler to a call.
  let lastTexture: BoundImage | undefined;
  let lastSampler: SamplerSettings | undefined;
  let lastPairing: BoundImage;
  return (frame) => {
    const bound = texture(frame);
    const settings = frame.run.samplers[sampler]!;
    if (bound !== lastTexture || settings !== lastSampler) {
      lastTexture = bound;
      lastSampler = settings;
      lastPairing = bound.sampledWith(settings);
    }
    return lastPairing;
  };
}

/** An image or texture variable, or an element of an array of them; an element past the end is empty. */
function boundImageOf(operand: Expression, compiler: ExpressionCompiler): (frame: Frame) => BoundImage {
  if (operand.kind === 'array element') {
    const { resource } = bindingOf(operand.array, 'image', compiler);
    return boundElement(resource, compiler.expression(operand.index), operand.position);
  }
  const { resource, elementSlot } = bindingOf(operand, 'image', compiler);
  if (elementSlot === undefined) return (frame) => frame.run.images[resource]![0]!;
  return boundElement(resource, (frame) => frame.locals[elementSlot]!, operand.position);
}

function boundElement(
  resource: number,
  index: Evaluate,
  position: SourcePosition
): (frame: Frame) => BoundImage {
  return (frame) => {
    const elements = frame.run.images[resource]!;
    const element = elements[index(frame) as number];
    if (element) return element;
    invalidAccess(frame, position);
    return elements[0]!.empty;
  };
}

/** `sampler2D(texture, sampler)`: a texture and a sampler bound apart, read as one. */
const isCombinedSampler = (operand: Expression): operand is OperatorNode =>
  operand.kind === 'operator' && operand.op === 'OP_CONSTRUCT' && operand.operands.length === 2;

function bindingOf<Kind extends 'image' | 'sampler'>(
  operand: Expression,
  kind: Kind,
  compiler: ExpressionCompiler
): Extract<Binding, { kind: Kind }> {
  const binding = operand.kind === 'variable' ? compiler.binding(operand.name, operand.position) : undefined;
  if (binding?.kind !== kind)
    throw new ComputeRefusal(
      'unsupported',
      `expected a bound ${kind === 'image' ? 'image or texture' : 'sampler'} variable`,
      operand.position
    );
  return binding as Extract<Binding, { kind: Kind }>;
}

/** `int`, `ivec2` or `ivec3` coordinates as x, y and z; a layer or a cube face is z. */
const texelX = (coordinate: Value): number =>
  Array.isArray(coordinate) ? (coordinate[0] as number) : (coordinate as number);
const texelY = (coordinate: Value): number =>
  Array.isArray(coordinate) ? ((coordinate[1] as number | undefined) ?? 0) : 0;
const texelZ = (coordinate: Value): number =>
  Array.isArray(coordinate) ? ((coordinate[2] as number | undefined) ?? 0) : 0;

/** How a coordinate names a texel's x, y and z: a 1D array's layer is its second lane, held as z. */
interface TexelAxes {
  readonly x: (coordinate: Value) => number;
  readonly y: (coordinate: Value) => number;
  readonly z: (coordinate: Value) => number;
}

const LANE_AXES: TexelAxes = { x: texelX, y: texelY, z: texelZ };
const LINE_LAYER_AXES: TexelAxes = { x: texelX, y: () => 0, z: texelY };

function texelAxesOf(type: string): TexelAxes {
  const info = opaqueTypeInfo(type);
  return info?.texture === '1D' && info.isArrayed ? LINE_LAYER_AXES : LANE_AXES;
}

const ZERO_TEXEL: readonly number[] = [0, 0, 0, 0];

/** The texel's lanes as a lane of `scalar` holds each: the one pass that reads and rounds them. */
function loadTexel(
  bound: BoundImage,
  at: Value,
  store: (value: number) => number,
  sample = 0,
  { x, y, z }: TexelAxes = LANE_AXES
): number[] {
  const texel = bound.load(x(at), y(at), z(at), sample);
  for (let channel = 0; channel < 4; channel++) texel[channel] = store(texel[channel]!);
  return texel;
}

/** An image function; a multisample image takes a sample index after the coordinate. */
function imageCall(node: CallNode, compiler: ExpressionCompiler): Evaluate {
  const type = node.operands[0]!.type;
  const image = imageOperand(node.operands[0]!, compiler);
  if (node.function === 'imageSize') {
    const size = sizeOf(type);
    return (frame) => size(image(frame));
  }
  if (node.function === 'imageSamples') return (frame) => image(frame).samples;
  const axes = texelAxesOf(type);
  const { x, y, z } = axes;
  const [coordinate, sample, data] = texelOperands(node, compiler);
  if (node.function === 'imageLoad') {
    const store = laneStorer(shapeOf(node.type).scalar);
    return (frame) => {
      const bound = image(frame);
      const at = coordinate(frame);
      const index = sample(frame) as number;
      if (!bound.contains(x(at), y(at), z(at), index)) return outside(frame, node, [...ZERO_TEXEL]);
      return loadTexel(bound, at, store, index, axes);
    };
  }
  return (frame) => {
    const bound = image(frame);
    const at = coordinate(frame);
    const index = sample(frame) as number;
    const texel = data!(frame) as number[];
    if (!bound.contains(x(at), y(at), z(at), index)) return outside(frame, node, 0);
    bound.store(x(at), y(at), z(at), texel, index);
    return 0;
  };
}

/** The coordinate, the sample index (0 for one sample) and the rest of an image call's operands. */
function texelOperands(node: CallNode, compiler: ExpressionCompiler): [Evaluate, Evaluate, ...Evaluate[]] {
  const [coordinate, ...rest] = compiler.operands(node.operands.slice(1));
  if (isMultisampleType(node.operands[0]!.type)) return [coordinate!, ...(rest as [Evaluate, ...Evaluate[]])];
  return [coordinate!, () => 0, ...rest];
}

function outside(frame: Frame, node: CallNode, value: Value): Value {
  invalidAccess(frame, node.position);
  return value;
}

/** The size an image or texture type reports: one lane per axis, a layer count as the last. */
function sizeOf(type: string): (bound: BoundImage) => Value {
  const info = opaqueTypeInfo(type);
  if (info?.isArrayed && info.texture === '1D') return ({ width, depth }) => [width, depth];
  if (info?.isArrayed && info.texture === 'Cube')
    return ({ width, height, depth }) => [width, height, depth / CUBE_FACES];
  switch (info?.dimensions) {
    case 1:
      return ({ width }) => width;
    case 2:
      return ({ width, height }) => [width, height];
    case 3:
      return ({ width, height, depth }) => [width, height, depth];
    default:
      throw new Error(`expected an image or texture type, got ${type}`);
  }
}

function imageAtomic(node: CallNode, update: Atomic, compiler: ExpressionCompiler): Evaluate {
  const image = imageOperand(node.operands[0]!, compiler);
  const axes = texelAxesOf(node.operands[0]!.type);
  const [coordinate, sample, operand, extra] = texelOperands(node, compiler);
  const store = laneStorer(shapeOf(node.type).scalar);
  return (frame) => {
    const bound = image(frame);
    const at = coordinate(frame);
    const index = sample(frame) as number;
    const operandValue = operand!(frame) as number;
    const extraValue = extra?.(frame) as number;
    const [x, y, z] = [axes.x(at), axes.y(at), axes.z(at)];
    if (!bound.contains(x, y, z, index)) return outside(frame, node, 0);
    const old = loadTexel(bound, at, store, index, axes)[0]!;
    bound.store(x, y, z, [store(update(old, operandValue, extraValue))], index);
    return old;
  };
}

function textureCall(node: CallNode, compiler: ExpressionCompiler): Evaluate {
  const image = imageOperand(node.operands[0]!, compiler);
  const info = opaqueTypeInfo(node.operands[0]!.type)!;
  if (node.function === 'textureSize') {
    const size = sizeOf(node.operands[0]!.type);
    const lod = unusedOperand(node.operands[1], compiler);
    return (frame) => {
      const bound = image(frame);
      lod(frame);
      return size(bound);
    };
  }
  if (node.function === 'textureSamples') return (frame) => image(frame).samples;
  if (node.function === 'texelFetch')
    return info.isMultisample ? multisampleFetch(node, image, compiler) : texelFetch(node, image, compiler);
  const [coordinate, third, fourth] = compiler.operands(node.operands.slice(1));
  const store = laneStorer(shapeOf(node.type).scalar);
  const isCube = info.texture === 'Cube';
  if (node.function === 'textureGather') {
    const component = third ?? (() => 0);
    const gather = isCube ? gatheredCube : gathered;
    return (frame) =>
      gather(image(frame), coordinate!(frame), info.isArrayed, component(frame) as number).map(store);
  }
  const lodOrBias = third ?? (() => 0);
  if (isCube)
    return (frame) => {
      const bound = image(frame);
      const at = coordinate!(frame);
      lodOrBias(frame);
      return sampledCube(bound, at, info.isArrayed).map(store);
    };
  const offset = node.function === 'textureLodOffset' ? fourth! : () => [];
  return (frame) => {
    const bound = image(frame);
    const at = coordinate!(frame);
    lodOrBias(frame);
    return sampled(bound, at, info.isArrayed, offset(frame) as number[]).map(store);
  };
}

/** An operand a host's single mip level makes no use of, still run for its side effects. */
function unusedOperand(operand: Expression | undefined, compiler: ExpressionCompiler): Evaluate {
  return operand ? compiler.expression(operand) : () => 0;
}

/** A sample past the texture's count reads zero, as a texel past its edge does. */
function multisampleFetch(
  node: CallNode,
  image: (frame: Frame) => BoundImage,
  compiler: ExpressionCompiler
): Evaluate {
  const [coordinate, sample] = compiler.operands(node.operands.slice(1));
  const store = laneStorer(shapeOf(node.type).scalar);
  return (frame) => {
    const bound = image(frame);
    const at = coordinate!(frame);
    const index = sample!(frame) as number;
    if (!bound.contains(texelX(at), texelY(at), texelZ(at), index))
      return outside(frame, node, [...ZERO_TEXEL]);
    return loadTexel(bound, at, store, index);
  };
}

function texelFetch(
  node: CallNode,
  image: (frame: Frame) => BoundImage,
  compiler: ExpressionCompiler
): Evaluate {
  const [coordinate, lod] = compiler.operands(node.operands.slice(1));
  const store = laneStorer(shapeOf(node.type).scalar);
  return (frame) => {
    const bound = image(frame);
    const at = coordinate!(frame);
    // A host binds the first mip level only; a read of another level has no texels.
    const level = lod!(frame) as number;
    if (level !== 0 || !bound.contains(texelX(at), texelY(at), texelZ(at)))
      return outside(frame, node, [...ZERO_TEXEL]);
    return loadTexel(bound, at, store);
  };
}
