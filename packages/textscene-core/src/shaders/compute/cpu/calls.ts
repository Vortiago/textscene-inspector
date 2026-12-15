import type { CallNode, Expression, OperatorNode } from '../../language/shaderTree.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { isOpaqueType } from '../../template/glslTypes.js';
import { isMultisampleType } from '../../language/types.js';
import {
  BUILT_IN_OUTPUTS,
  builtIn,
  builtInWithOutputs,
  type BuiltIn,
  type BuiltInWithOutputs,
} from './builtInFunctions.js';
import type { ExpressionCompiler } from './expressions.js';
import { invalidAccess, type Frame } from './frame.js';
import type { BoundImage } from './images.js';
import { laneStorer, storedLane, type Value } from './lanes.js';
import { shapeOf } from './operators.js';
import type { Evaluate } from './places.js';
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

const atomicName = (name: string) =>
  /^(?:(image)Atomic|atomic)(Add|Min|Max|And|Or|Xor|Exchange|CompSwap)$/.exec(name);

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
  const atomic = atomicName(name);
  if (atomic)
    return atomic[1]
      ? imageAtomic(node, ATOMICS[atomic[2]!]!, compiler)
      : memoryAtomic(node, ATOMICS[atomic[2]!]!, compiler);
  if (name === 'imageLoad' || name === 'imageStore' || name === 'imageSize') return imageCall(node, compiler);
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
  return applied(
    run,
    operands.map((operand) => compiler.expression(operand))
  );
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

function outputCall(node: CallNode, run: BuiltInWithOutputs, compiler: ExpressionCompiler): Evaluate {
  const inCount = node.operands.length - BUILT_IN_OUTPUTS[node.function]!;
  const [first, second] = node.operands.slice(0, inCount).map((operand) => compiler.expression(operand));
  const outs = node.operands.slice(inCount).map((operand) => outputWriter(operand, compiler));
  const results = second
    ? (frame: Frame) => run(first!(frame), second(frame))
    : (frame: Frame) => (run as (a: Value) => readonly Value[])(first!(frame));
  return (frame) => {
    const values = results(frame);
    for (let index = 0; index < outs.length; index++) outs[index]!(frame, values[index + 1]!);
    return values[0]!;
  };
}

/** An out argument takes the value in its own type: `frexp` into a `uint` stores the exponent's bits. */
function outputWriter(
  operand: Expression,
  compiler: ExpressionCompiler
): (frame: Frame, value: Value) => void {
  const place = compiler.place(operand);
  const store = laneStorer(shapeOf(operand.type).scalar);
  const converted = (value: Value): Value =>
    Array.isArray(value) ? value.map(converted) : store(value as number);
  return (frame, value) => place.write(frame, converted(value));
}

/** Each invocation runs alone between waits, so a read and a write of one place are one atomic step. */
function memoryAtomic(node: CallNode, update: Atomic, compiler: ExpressionCompiler): Evaluate {
  const [target, ...rest] = node.operands;
  const place = compiler.place(target!);
  const [operand, extra] = rest.map((value) => compiler.expression(value));
  const round = laneStorer(shapeOf(node.type).scalar);
  // Written by `apply` and read once `modify` returns: the operands run no atomic of this call.
  let old = 0;
  const apply = (current: Value, frame: Frame) => {
    old = current as number;
    return round(update(old, operand!(frame) as number, extra?.(frame) as number));
  };
  return (frame) => {
    place.modify(frame, apply);
    return old;
  };
}

/** The bound image an image or texture function reads, from its first argument. */
function imageOperand(operand: Expression, compiler: ExpressionCompiler): (frame: Frame) => BoundImage {
  if (!isCombinedSampler(operand)) return boundImageOf(operand, compiler);
  const texture = boundImageOf(operand.operands[0]!, compiler);
  const sampler = resourceOf(operand.operands[1]!, 'sampler', compiler);
  return (frame) => texture(frame).sampledWith(frame.run.samplers[sampler]!);
}

/** An image or texture variable, or an element of an array of them; an element past the end is empty. */
function boundImageOf(operand: Expression, compiler: ExpressionCompiler): (frame: Frame) => BoundImage {
  if (operand.kind !== 'array element') {
    const resource = resourceOf(operand, 'image', compiler);
    return (frame) => frame.run.images[resource]![0]!;
  }
  const resource = resourceOf(operand.array, 'image', compiler);
  const index = compiler.expression(operand.index);
  return (frame) => {
    const elements = frame.run.images[resource]!;
    const element = elements[index(frame) as number];
    if (element) return element;
    invalidAccess(frame, operand.position);
    return elements[0]!.empty;
  };
}

/** `sampler2D(texture, sampler)`: a texture and a sampler bound apart, read as one. */
const isCombinedSampler = (operand: Expression): operand is OperatorNode =>
  operand.kind === 'operator' && operand.op === 'OP_CONSTRUCT' && operand.operands.length === 2;

function resourceOf(operand: Expression, kind: 'image' | 'sampler', compiler: ExpressionCompiler): number {
  const binding = operand.kind === 'variable' ? compiler.binding(operand.name, operand.position) : undefined;
  if (binding?.kind !== kind)
    throw new ComputeRefusal(
      'unsupported',
      `expected a bound ${kind === 'image' ? 'image or texture' : 'sampler'} variable`,
      operand.position
    );
  return binding.resource;
}

/** `int`, `ivec2` or `ivec3` coordinates as x, y and z; a layer or a cube face is z. */
function texelOf(coordinate: Value): [number, number, number] {
  const lanes = Array.isArray(coordinate) ? (coordinate as number[]) : [coordinate as number];
  return [lanes[0]!, lanes[1] ?? 0, lanes[2] ?? 0];
}

function imageCall(node: CallNode, compiler: ExpressionCompiler): Evaluate {
  const image = imageOperand(node.operands[0]!, compiler);
  if (node.function === 'imageSize') return imageSize(node.operands[0]!.type, image);
  const coordinate = compiler.expression(node.operands[1]!);
  if (node.function === 'imageLoad') {
    const { scalar } = shapeOf(node.type);
    return (frame) => {
      const bound = image(frame);
      const [x, y, z] = texelOf(coordinate(frame));
      if (!bound.contains(x, y, z)) return outside(frame, node, [0, 0, 0, 0]);
      return bound.load(x, y, z).map((lane) => storedLane(scalar, lane));
    };
  }
  const data = compiler.expression(node.operands[2]!);
  return (frame) => {
    const bound = image(frame);
    const [x, y, z] = texelOf(coordinate(frame));
    if (!bound.contains(x, y, z)) return outside(frame, node, 0);
    bound.store(x, y, z, data(frame) as number[]);
    return 0;
  };
}

function outside(frame: Frame, node: CallNode, value: Value): Value {
  invalidAccess(frame, node.position);
  return value;
}

/** The size an image type reports: one lane per axis, a layer count as the last. */
function imageSize(type: string, image: (frame: Frame) => BoundImage): Evaluate {
  const axes = type.endsWith('1D')
    ? 1
    : ['2D', '2DMS', 'Cube', '1DArray'].some((suffix) => type.endsWith(suffix))
      ? 2
      : 3;
  return (frame) => {
    const { width, height, depth } = image(frame);
    const size = [width, height, depth].slice(0, axes);
    return axes === 1 ? size[0]! : size;
  };
}

function imageAtomic(node: CallNode, update: Atomic, compiler: ExpressionCompiler): Evaluate {
  const image = imageOperand(node.operands[0]!, compiler);
  const coordinate = compiler.expression(node.operands[1]!);
  const values = node.operands.slice(2).map((operand) => compiler.expression(operand));
  const { scalar } = shapeOf(node.type);
  return (frame) => {
    const bound = image(frame);
    const [x, y, z] = texelOf(coordinate(frame));
    if (!bound.contains(x, y, z)) return outside(frame, node, 0);
    const old = storedLane(scalar, bound.load(x, y, z)[0]!);
    const [operand, extra] = values.map((value) => value(frame) as number);
    bound.store(x, y, z, [storedLane(scalar, update(old, operand!, extra!))]);
    return old;
  };
}

function textureCall(node: CallNode, compiler: ExpressionCompiler): Evaluate {
  const image = imageOperand(node.operands[0]!, compiler);
  if (node.function === 'textureSize') {
    const size = imageSize(node.operands[0]!.type.replace('sampler', 'image'), image);
    const lod = unusedOperand(node.operands[1], compiler);
    return (frame) => (lod(frame), size(frame));
  }
  if (node.function === 'textureSamples') return (frame) => image(frame).samples;
  if (node.function === 'texelFetch')
    return isMultisampleType(node.operands[0]!.type)
      ? multisampleFetch(node, image, compiler)
      : texelFetch(node, image, compiler);
  const coordinate = compiler.expression(node.operands[1]!);
  const { scalar } = shapeOf(node.type);
  const isLayered = node.operands[0]!.type.endsWith('Array');
  if (node.function === 'textureGather') {
    const component = node.operands[2] ? compiler.expression(node.operands[2]) : () => 0;
    return (frame) =>
      gathered(image(frame), coordinate(frame), isLayered, component(frame) as number).map((lane) =>
        storedLane(scalar, lane)
      );
  }
  const lodOrBias = unusedOperand(node.operands[2], compiler);
  const offset = node.function === 'textureLodOffset' ? compiler.expression(node.operands[3]!) : () => [];
  return (frame) => {
    const bound = image(frame);
    const at = coordinate(frame);
    lodOrBias(frame);
    return sampled(bound, at, isLayered, offset(frame) as number[]).map((lane) => storedLane(scalar, lane));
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
  const coordinate = compiler.expression(node.operands[1]!);
  const sample = compiler.expression(node.operands[2]!);
  const { scalar } = shapeOf(node.type);
  return (frame) => {
    const bound = image(frame);
    const [x, y, z] = texelOf(coordinate(frame));
    const index = sample(frame) as number;
    if (!bound.contains(x, y, z, index)) return outside(frame, node, [0, 0, 0, 0]);
    return bound.load(x, y, z, index).map((lane) => storedLane(scalar, lane));
  };
}

function texelFetch(
  node: CallNode,
  image: (frame: Frame) => BoundImage,
  compiler: ExpressionCompiler
): Evaluate {
  const coordinate = compiler.expression(node.operands[1]!);
  const lod = compiler.expression(node.operands[2]!);
  const { scalar } = shapeOf(node.type);
  return (frame) => {
    const bound = image(frame);
    // A host binds the first mip level only; a read of another level has no texels.
    if ((lod(frame) as number) !== 0) return outside(frame, node, [0, 0, 0, 0]);
    const [x, y, z] = texelOf(coordinate(frame));
    if (!bound.contains(x, y, z)) return outside(frame, node, [0, 0, 0, 0]);
    return bound.load(x, y, z).map((lane) => storedLane(scalar, lane));
  };
}
