import type { Expression, MemberNode } from '../../language/shaderTree.js';
import { swizzleLanes } from '../../language/swizzle.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import { glslShapeOf } from '../../template/glslTypes.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { invalidAccess, type Frame } from './frame.js';
import type { Value } from './lanes.js';
import { byteSize, type MemoryType } from './memory.js';
import type { Binding } from './scope.js';
import { cloned, zeroValue, type StructOf } from './values.js';

/** An expression compiled to a function of the frame. */
export type Evaluate = (frame: Frame) => Value;

/** A variable, an element, a member or lanes of one: what an assignment, `++` or an atomic writes. */
export interface Place {
  read: Evaluate;
  write(frame: Frame, value: Value): void;
  /** Stores what `update` makes of the value, indices evaluated once; `update` returns a new value. */
  modify(frame: Frame, update: (old: Value, frame: Frame) => Value): Value;
}

/** What a place compiler needs from the code around it. */
export interface PlaceContext {
  expression(node: Expression): Evaluate;
  binding(name: string, position: SourcePosition): Binding;
  readonly structOf: StructOf;
}

/** A place in a buffer: its byte address and how a value lies there. */
interface MemoryPlace {
  readonly kind: 'memory';
  readonly resource: number;
  /** The address, or -1 once an index is out of range. */
  readonly address: (frame: Frame) => number;
  readonly type: MemoryType;
  /** The lanes of a vector a swizzle names, each `type` wide. */
  readonly swizzle?: readonly number[];
}

/** A place in JS storage: the array that holds the value, and the index or lanes of it there. */
interface StoragePlace {
  readonly kind: 'storage';
  readonly container: (frame: Frame) => Value[];
  /** The index within `container`, found after it, or nothing when it is out of range. */
  readonly key: (frame: Frame, container: Value[]) => number | undefined;
}

interface LanesPlace {
  readonly kind: 'lanes';
  readonly container: (frame: Frame) => Value[];
  /** The lanes, or nothing when a dynamic index is out of range. */
  readonly lanes: (frame: Frame) => readonly number[] | undefined;
}

type Located = MemoryPlace | StoragePlace | LanesPlace;

const LANE_BYTES = 4;

/** The place `node` names, or nothing for an expression that is no place. */
export function placeOf(node: Expression, context: PlaceContext): Place | undefined {
  const located = locatedOf(node, context);
  return located && placeFrom(located, node, context.structOf);
}

/** The element count of a runtime-sized array in a buffer, which the buffer's byte length decides. */
export function runtimeArrayLength(node: Expression, context: PlaceContext): Evaluate | undefined {
  const located = locatedOf(node, context);
  if (located?.kind !== 'memory' || located.type.kind !== 'array') return undefined;
  const { resource, address, type } = located;
  return (frame) => {
    const base = address(frame);
    return (
      type.length ?? Math.max(0, Math.floor((frame.run.memories[resource]!.byteLength - base) / type.stride))
    );
  };
}

function storageOf(binding: Binding): ((frame: Frame) => Value[]) | undefined {
  switch (binding.kind) {
    case 'local':
      return (frame) => frame.locals;
    case 'global':
      return (frame) => frame.invocation.globals;
    case 'shared':
      return (frame) => frame.shared;
    default:
      return undefined;
  }
}

function locatedOf(node: Expression, context: PlaceContext): Located | undefined {
  switch (node.kind) {
    case 'variable': {
      const binding = context.binding(node.name, node.position);
      if (binding.kind === 'memory')
        return {
          kind: 'memory',
          resource: binding.resource,
          address: () => binding.offset,
          type: binding.type,
        };
      const container = storageOf(binding);
      if (!container) return undefined;
      const slot = binding.kind === 'local' ? binding.slot : (binding as { index: number }).index;
      return { kind: 'storage', container, key: () => slot };
    }
    case 'field':
      return fieldOf(node.owner, node.name, node.position, context);
    case 'array element':
      return elementOf(node.array, node.index, node.position, context);
    case 'member':
      return swizzleOf(node, context);
    case 'operator':
      return node.op === 'OP_INDEX'
        ? elementOf(node.operands[0]!, node.operands[1]!, node.position, context)
        : undefined;
    default:
      return undefined;
  }
}

function fieldOf(
  owner: Expression,
  name: string,
  position: SourcePosition,
  context: PlaceContext
): Located | undefined {
  const located = locatedOf(owner, context);
  if (!located) return undefined;
  if (located.kind === 'memory') {
    if (located.type.kind !== 'struct')
      throw new ComputeRefusal('unsupported', `expected a struct in memory for .${name}`, position);
    const member = located.type.members.find((entry) => entry.name === name)!;
    return { ...located, address: (frame) => located.address(frame) + member.offset, type: member.type };
  }
  const index = context.structOf(owner.type)!.members.findIndex((member) => member.name === name);
  const read = valueOf(located);
  return { kind: 'storage', container: (frame) => read(frame) as Value[], key: () => index };
}

function swizzleOf(member: MemberNode, context: PlaceContext): Located | undefined {
  const located = locatedOf(member.owner, context);
  if (!located) return undefined;
  const lanes = swizzleLanes(member);
  if (located.kind === 'memory') {
    const scalar = (located.type as MemoryType & { kind: 'lanes' }).scalar;
    if (lanes.length === 1)
      return {
        ...located,
        address: (frame) => located.address(frame) + lanes[0]! * LANE_BYTES,
        type: { kind: 'lanes', scalar, lanes: 1 },
      };
    return { ...located, type: { kind: 'lanes', scalar, lanes: 1 }, swizzle: lanes };
  }
  const read = valueOf(located);
  const container = (frame: Frame) => read(frame) as Value[];
  if (lanes.length === 1) return { kind: 'storage', container, key: () => lanes[0]! };
  return { kind: 'lanes', container, lanes: () => lanes };
}

/** An index out of range reads zero and writes nothing, and the run records it. */
function elementOf(
  owner: Expression,
  indexNode: Expression,
  position: SourcePosition,
  context: PlaceContext
): Located | undefined {
  const located = locatedOf(owner, context);
  if (!located) return undefined;
  const index = context.expression(indexNode) as (frame: Frame) => number;
  const shape = glslShapeOf(owner.type);
  const isComposite = hasArraySize(owner) || !shape;
  if (located.kind === 'memory') return memoryElement(located, index, position);
  const read = valueOf(located);
  const container = (frame: Frame) => read(frame) as Value[];
  if (!isComposite && shape!.columns > 1) {
    const rows = shape!.rows;
    return {
      kind: 'lanes',
      container,
      lanes: (frame) => {
        const column = index(frame);
        if (column < 0 || column >= shape!.columns) return outOfRange(frame, position);
        return Array.from({ length: rows }, (_, row) => column * rows + row);
      },
    };
  }
  return {
    kind: 'storage',
    container,
    key: (frame, values) => {
      const at = index(frame);
      return at >= 0 && at < values.length ? at : outOfRange(frame, position);
    },
  };
}

const hasArraySize = (node: Expression) => 'arraySize' in node && node.arraySize !== undefined;

function outOfRange(frame: Frame, position: SourcePosition): undefined {
  invalidAccess(frame, position);
  return undefined;
}

function memoryElement(
  located: MemoryPlace,
  index: (frame: Frame) => number,
  position: SourcePosition
): Located {
  const { type } = located;
  if (type.kind === 'array') {
    const { element, stride } = type;
    return {
      ...located,
      type: element,
      address: (frame) => {
        const base = located.address(frame);
        const at = index(frame);
        const length =
          type.length ?? Math.floor((frame.run.memories[located.resource]!.byteLength - base) / stride);
        return at >= 0 && at < length ? base + at * stride : (outOfRange(frame, position), -1);
      },
    };
  }
  if (type.kind === 'matrix')
    return {
      ...located,
      type: { kind: 'lanes', scalar: 'float', lanes: type.rows },
      address: (frame) => {
        const base = located.address(frame);
        const at = index(frame);
        return at >= 0 && at < type.columns
          ? base + at * type.columnStride
          : (outOfRange(frame, position), -1);
      },
    };
  const lanes = (type as MemoryType & { kind: 'lanes' }).lanes;
  return {
    ...located,
    type: { kind: 'lanes', scalar: (type as MemoryType & { kind: 'lanes' }).scalar, lanes: 1 },
    address: (frame) => {
      const base = located.address(frame);
      const at = index(frame);
      return at >= 0 && at < lanes ? base + at * LANE_BYTES : (outOfRange(frame, position), -1);
    },
  };
}

/** The stored value of a JS place, without a copy: the caller reads into it or writes a part of it. */
function valueOf(located: StoragePlace | LanesPlace): Evaluate {
  if (located.kind === 'lanes')
    return (frame) => {
      const container = located.container(frame);
      const lanes = located.lanes(frame);
      return lanes ? lanes.map((lane) => container[lane]!) : [];
    };
  return (frame) => {
    const container = located.container(frame);
    const key = located.key(frame, container);
    return key === undefined ? [] : container[key]!;
  };
}

function placeFrom(located: Located, node: Expression, structOf: StructOf): Place {
  const zero = () =>
    zeroValue(
      node.type,
      hasArraySize(node) ? (node as { arraySize: number }).arraySize : undefined,
      structOf
    );
  if (located.kind === 'memory') return memoryPlace(located, zero, node.position);
  if (located.kind === 'lanes') {
    const read = valueOf(located);
    return {
      read,
      write(frame, value) {
        const container = located.container(frame);
        const lanes = located.lanes(frame);
        if (lanes) writeLanes(container, lanes, value as Value[]);
      },
      modify(frame, update) {
        const container = located.container(frame);
        const lanes = located.lanes(frame);
        if (!lanes) return update([], frame);
        const result = update(
          lanes.map((lane) => container[lane]!),
          frame
        );
        writeLanes(container, lanes, result as Value[]);
        return result;
      },
    };
  }
  const read: Evaluate = (frame) => {
    const container = located.container(frame);
    const key = located.key(frame, container);
    return key === undefined ? zero() : container[key]!;
  };
  return {
    read,
    write(frame, value) {
      const container = located.container(frame);
      const key = located.key(frame, container);
      if (key !== undefined) container[key] = cloned(value);
    },
    modify(frame, update) {
      const container = located.container(frame);
      const key = located.key(frame, container);
      if (key === undefined) return update(zero(), frame);
      const result = update(container[key]!, frame);
      container[key] = result;
      return result;
    },
  };
}

function writeLanes(container: Value[], lanes: readonly number[], values: readonly Value[]): void {
  for (let index = 0; index < lanes.length; index++) container[lanes[index]!] = values[index]!;
}

function memoryPlace(located: MemoryPlace, zero: () => Value, position: SourcePosition): Place {
  const { resource, type, swizzle } = located;
  const size = byteSize(type);
  const at = (frame: Frame, address: number) => {
    if (address < 0) return undefined;
    const memory = frame.run.memories[resource]!;
    return memory.fits(address, size) ? memory : outOfRange(frame, position);
  };
  const load = (frame: Frame, address: number): Value => {
    if (swizzle)
      return swizzle.map(
        (lane) => at(frame, address + lane * LANE_BYTES)?.load(address + lane * LANE_BYTES, type) ?? 0
      ) as Value;
    return at(frame, address)?.load(address, type) ?? zero();
  };
  const store = (frame: Frame, address: number, value: Value) => {
    if (swizzle) {
      swizzle.forEach((lane, index) =>
        at(frame, address + lane * LANE_BYTES)?.store(
          address + lane * LANE_BYTES,
          type,
          (value as Value[])[index]!
        )
      );
      return;
    }
    at(frame, address)?.store(address, type, value);
  };
  return {
    read: (frame) => load(frame, located.address(frame)),
    write: (frame, value) => store(frame, located.address(frame), value),
    modify(frame, update) {
      const address = located.address(frame);
      const result = update(load(frame, address), frame);
      store(frame, address, result);
      return result;
    },
  };
}
