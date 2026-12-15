import type { CallNode, Expression } from '../../language/shaderTree.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { BUILT_IN_OUTPUTS, builtIn, builtInWithOutputs } from './builtInFunctions.js';
import type { ExpressionCompiler } from './expressions.js';
import { invalidAccess, type Frame } from './frame.js';
import type { BoundImage } from './images.js';
import { storedLane, type Value } from './lanes.js';
import { shapeOf } from './operators.js';
import type { Evaluate } from './places.js';
import { sampled } from './sampling.js';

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
  if (/^(texture|texelFetch|textureLod|textureSize)$/.test(name)) return textureCall(node, compiler);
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
  const args = operands.map((operand) => compiler.expression(operand));
  return (frame) => run(args.map((arg) => arg(frame)));
}

function outputCall(
  node: CallNode,
  run: (args: readonly Value[]) => readonly Value[],
  compiler: ExpressionCompiler
): Evaluate {
  const inCount = node.operands.length - BUILT_IN_OUTPUTS[node.function]!;
  const ins = node.operands.slice(0, inCount).map((operand) => compiler.expression(operand));
  const outs = node.operands.slice(inCount).map((operand) => compiler.place(operand));
  return (frame) => {
    const [result, ...written] = run(ins.map((arg) => arg(frame)));
    outs.forEach((place, index) => place.write(frame, written[index]!));
    return result!;
  };
}

/** Each invocation runs alone between waits, so a read and a write of one place are one atomic step. */
function memoryAtomic(node: CallNode, update: Atomic, compiler: ExpressionCompiler): Evaluate {
  const [target, ...rest] = node.operands;
  const place = compiler.place(target!);
  const values = rest.map((operand) => compiler.expression(operand));
  const { scalar } = shapeOf(node.type);
  return (frame) => {
    const ref = place.locate(frame);
    const old = ref.get() as number;
    const [operand, extra] = values.map((value) => value(frame) as number);
    ref.set(storedLane(scalar, update(old, operand!, extra!)));
    return old;
  };
}

/** The bound image an image or texture function reads, from its first argument. */
function imageOperand(operand: Expression, compiler: ExpressionCompiler): (frame: Frame) => BoundImage {
  if (operand.kind !== 'variable')
    throw new ComputeRefusal('unsupported', 'expected an image or a texture variable', operand.position);
  const binding = compiler.binding(operand.name, operand.position);
  if (binding.kind !== 'image')
    throw new ComputeRefusal(
      'unsupported',
      `expected ${operand.name} to be a bound image or texture`,
      operand.position
    );
  const { resource } = binding;
  return (frame) => frame.run.images[resource]!;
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
    : ['2D', 'Cube', '1DArray'].some((suffix) => type.endsWith(suffix))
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
  if (node.function === 'textureSize')
    return imageSize(node.operands[0]!.type.replace('sampler', 'image'), image);
  const coordinate = compiler.expression(node.operands[1]!);
  const { scalar } = shapeOf(node.type);
  const isFetch = node.function === 'texelFetch';
  const isLayered = node.operands[0]!.type.endsWith('Array');
  const lod = node.function === 'texture' ? undefined : compiler.expression(node.operands[2]!);
  return (frame) => {
    const bound = image(frame);
    // A host binds the first mip level only; a read of another level has no texels.
    if (lod && (lod(frame) as number) > 0 && isFetch) return outside(frame, node, [0, 0, 0, 0]);
    if (!isFetch) return sampled(bound, coordinate(frame), isLayered).map((lane) => storedLane(scalar, lane));
    const [x, y, z] = texelOf(coordinate(frame));
    if (!bound.contains(x, y, z)) return outside(frame, node, [0, 0, 0, 0]);
    return bound.load(x, y, z).map((lane) => storedLane(scalar, lane));
  };
}
