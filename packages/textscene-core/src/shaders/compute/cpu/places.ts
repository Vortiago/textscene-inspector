import type { Expression, MemberNode } from '../../language/shaderTree.js';
import { swizzleLanes } from '../../language/swizzle.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import { glslShapeOf } from '../../template/glslTypes.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { invalidAccess, type Frame } from './frame.js';
import type { Value } from './lanes.js';
import { byteSize, laneStrideOf, type MemoryType } from './memory.js';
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
  /** The place found once: a later `read` or `write` evaluates no index again. */
  bind(frame: Frame): BoundPlace;
}

/** A place whose indices are already evaluated. */
export interface BoundPlace {
  read(): Value;
  write(value: Value): void;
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
  /** The address, or NO_ADDRESS once an index is out of range. */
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

const NO_ADDRESS = -1;

/** `address` moved on by `bytes`, or still no address: a place past an invalid index stays invalid. */
const shifted = (address: number, bytes: number) => (address < 0 ? NO_ADDRESS : address + bytes);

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
    if (base < 0) return 0;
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
    return {
      ...located,
      address: (frame) => shifted(located.address(frame), member.offset),
      type: member.type,
    };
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
    const vector = located.type as MemoryType & { kind: 'lanes' };
    const named = located.swizzle ? lanes.map((lane) => located.swizzle![lane]!) : lanes;
    const type: MemoryType = { ...vector, lanes: 1 };
    if (named.length === 1)
      return {
        ...located,
        address: (frame) => shifted(located.address(frame), named[0]! * laneStrideOf(vector)),
        type,
        swizzle: undefined,
      };
    return { ...located, type, swizzle: named };
  }
  if (located.kind === 'lanes') return swizzleOfLanes(located, lanes);
  const read = valueOf(located);
  const container = (frame: Frame) => read(frame) as Value[];
  if (lanes.length === 1) return { kind: 'storage', container, key: () => lanes[0]! };
  return { kind: 'lanes', container, lanes: () => lanes };
}

/** Lanes of lanes, as `m[1].y`: found in the owner's container, which a write must reach. */
function swizzleOfLanes(owner: LanesPlace, lanes: readonly number[]): Located {
  if (lanes.length === 1)
    return { kind: 'storage', container: owner.container, key: (frame) => owner.lanes(frame)?.[lanes[0]!] };
  return {
    kind: 'lanes',
    container: owner.container,
    lanes: (frame) => {
      const outer = owner.lanes(frame);
      return outer && lanes.map((lane) => outer[lane]!);
    },
  };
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
  if (located.kind === 'lanes')
    return {
      kind: 'storage',
      container: located.container,
      key: (frame) => {
        const at = index(frame);
        const outer = located.lanes(frame);
        if (!outer) return undefined;
        return at >= 0 && at < outer.length ? outer[at] : outOfRange(frame, position);
      },
    };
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
  const element = (count: (frame: Frame, base: number) => number, stride: number) => (frame: Frame) => {
    const base = located.address(frame);
    const at = index(frame);
    if (base < 0) return NO_ADDRESS;
    if (at >= 0 && at < count(frame, base)) return base + at * stride;
    outOfRange(frame, position);
    return NO_ADDRESS;
  };
  if (type.kind === 'array') {
    const { stride } = type;
    const length = (frame: Frame, base: number) =>
      type.length ?? Math.floor((frame.run.memories[located.resource]!.byteLength - base) / stride);
    return { ...located, type: type.element, address: element(length, stride) };
  }
  if (type.kind === 'matrix')
    return {
      ...located,
      type: { kind: 'lanes', scalar: 'float', lanes: type.rows, laneStride: type.rowStride },
      address: element(() => type.columns, type.columnStride),
    };
  const vector = type as MemoryType & { kind: 'lanes' };
  return {
    ...located,
    type: { ...vector, lanes: 1 },
    address: element(() => vector.lanes, laneStrideOf(vector)),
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
      bind(frame) {
        const container = located.container(frame);
        const lanes = located.lanes(frame);
        return {
          read: () => (lanes ? lanes.map((lane) => container[lane]!) : []),
          write(value) {
            if (lanes) writeLanes(container, lanes, value as Value[]);
          },
        };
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
    bind(frame) {
      const container = located.container(frame);
      const key = located.key(frame, container);
      return {
        read: () => (key === undefined ? zero() : container[key]!),
        write(value) {
          if (key !== undefined) container[key] = cloned(value);
        },
      };
    },
  };
}

function writeLanes(container: Value[], lanes: readonly number[], values: readonly Value[]): void {
  for (let index = 0; index < lanes.length; index++) container[lanes[index]!] = values[index]!;
}

function memoryPlace(located: MemoryPlace, zero: () => Value, position: SourcePosition): Place {
  const { resource, type, swizzle } = located;
  const size = byteSize(type);
  const laneStride = type.kind === 'lanes' ? laneStrideOf(type) : LANE_BYTES;
  const at = (frame: Frame, address: number) => {
    const memory = frame.run.memories[resource]!;
    return memory.fits(address, size) ? memory : outOfRange(frame, position);
  };
  const load = (frame: Frame, address: number): Value => {
    if (address < 0) return zero();
    if (swizzle)
      return swizzle.map(
        (lane) => at(frame, address + lane * laneStride)?.load(address + lane * laneStride, type) ?? 0
      ) as Value;
    return at(frame, address)?.load(address, type) ?? zero();
  };
  const store = (frame: Frame, address: number, value: Value) => {
    if (address < 0) return;
    if (swizzle) {
      swizzle.forEach((lane, index) =>
        at(frame, address + lane * laneStride)?.store(
          address + lane * laneStride,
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
    bind(frame) {
      const address = located.address(frame);
      return {
        read: () => load(frame, address),
        write: (value) => store(frame, address, value),
      };
    },
  };
}
