import type { Expression, MemberNode } from '../../language/shaderTree.js';
import { swizzleLanes } from '../../language/swizzle.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import { arraySizeOf, fixedArraySizeOf, hasArraySize, RUNTIME_SIZED } from '../../language/treeWalk.js';
import { glslShapeOf, isMatrixShape, type GlslShape } from '../../template/glslTypes.js';
import { ComputeRefusal } from '../computeRefusal.js';
import { checkReadLanes, invalidAccess, spendSteps, type Frame } from './frame.js';
import type { Value } from './lanes.js';
import {
  byteSize,
  LANE_BYTES,
  laneStrideOf,
  readerOf,
  writerOf,
  type BoundMemory,
  type MemoryType,
} from './memory.js';
import type { Binding } from './scope.js';
import { memberIndexOf } from '../../language/memberIndex.js';
import { runtimeWalkStepsOf, walkStepsOf } from './valueBudget.js';
import { copied, zeroCopierFor, type ZeroCopier } from './meteredValues.js';
import type { StructOf } from './values.js';

/** The steps a whole value costs: a number, or by the length its buffer gives a runtime-sized array. */
type WalkSteps = number | ((length: number) => number);

/** An expression compiled to a function of the frame. */
export type Evaluate = (frame: Frame) => Value;

/** A variable, an element, a member or lanes of one: what an assignment, `++` or an atomic writes. */
export interface Place {
  read: Evaluate;
  write(frame: Frame, value: Value): void;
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
  /** Whether any part of `node` may write a place, so a value read before it is read first. */
  mayWrite(node: Expression): boolean;
  /** `node`'s value, copied unless it is a fresh temporary, so a later write leaves it alone. */
  owned(node: Expression): Evaluate;
  readonly structOf: StructOf;
}

/** A place in a buffer: its byte address and how a value lies there. */
interface MemoryPlace {
  readonly kind: 'memory';
  readonly resource: number;
  /** The address, or NO_ADDRESS once an index is out of range. */
  readonly address: (frame: Frame) => number;
  /** The address when no index on the way to it is dynamic. */
  readonly fixed: number | undefined;
  readonly type: MemoryType;
  /** The lanes of a vector a swizzle names, each `type` wide. */
  readonly swizzle: readonly number[] | undefined;
}

/** A place in JS storage: the array that holds the value, and the index or lanes of it there. */
interface StoragePlace {
  readonly kind: 'storage';
  readonly container: (frame: Frame) => Value[];
  readonly bindContainer: BindContainer;
  /** The index within `container`, found after it, or nothing when it is out of range. */
  readonly key: (frame: Frame, container: Value[]) => number | undefined;
}

interface LanesPlace {
  readonly kind: 'lanes';
  readonly container: (frame: Frame) => Value[];
  readonly bindContainer: BindContainer;
  /** The lanes, or nothing when a dynamic index is out of range. */
  readonly lanes: (frame: Frame) => readonly number[] | undefined;
}

type Located = MemoryPlace | StoragePlace | LanesPlace;

/** Found once and read at each use, so a bound place reaches an owner's array that a write replaced. */
type BindContainer = (frame: Frame) => () => Value[];

const NO_ADDRESS = -1;

/** The container under an owner that an index put out of range: members read zero and take no write. */
const NO_VALUE: Value[] = Object.freeze([]) as unknown as Value[];

const isAddress = (address: number) => address >= 0;

/** `address` moved on by `bytes`, or still no address: a place past an invalid index stays invalid. */
const shifted = (address: number, bytes: number) => (isAddress(address) ? address + bytes : NO_ADDRESS);

/** The place `node` names, or nothing for an expression that is no place. */
export function placeOf(node: Expression, context: PlaceContext): Place | undefined {
  const located = new LocatedCompiler(context, false).located(node);
  return located && placeFrom(located, node, context.structOf);
}

/** A part of a value no place holds, as `f()[1]` or `(a + b).x`: the whole value, then the part. */
export function temporaryRead(node: Expression, context: PlaceContext): Evaluate {
  if (node.kind === 'member') {
    const owner = context.expression(node.owner);
    const lanes = swizzleLanes(node);
    if (lanes.length === 1) return (frame) => (owner(frame) as Value[])[lanes[0]!]!;
    return (frame) => {
      const value = owner(frame) as Value[];
      return lanes.map((lane) => value[lane]!);
    };
  }
  if (node.kind === 'field') {
    const owner = context.expression(node.owner);
    const index = memberIndexOf(context.structOf(node.owner.type)!.members, node.name);
    return (frame) => (owner(frame) as Value[])[index]!;
  }
  const located = new LocatedCompiler(context, true).located(node);
  if (!located)
    throw new ComputeRefusal(
      'unsupported',
      `expected a readable expression, found ${node.kind}`,
      node.position
    );
  return placeFrom(located, node, context.structOf).read;
}

/** The element count of a runtime-sized array in a buffer, which the buffer's byte length decides. */
export function runtimeArrayLength(node: Expression, context: PlaceContext): Evaluate | undefined {
  const located = new LocatedCompiler(context, false).located(node);
  if (located?.kind !== 'memory' || located.type.kind !== 'array') return undefined;
  const { resource, address, type } = located;
  return (frame) => {
    const base = address(frame);
    return isAddress(base) ? frame.run.memories[resource]!.lengthOf(base, type) : 0;
  };
}

function storageOf(binding: Binding): StoragePlace | undefined {
  switch (binding.kind) {
    case 'local':
      return storageAt((frame) => frame.locals, binding.slot);
    case 'global':
      return storageAt((frame) => frame.invocation.globals, binding.slot);
    case 'shared':
      return storageAt((frame) => frame.shared, binding.slot);
    default:
      return undefined;
  }
}

const foundOnce =
  (container: (frame: Frame) => Value[]): BindContainer =>
  (frame) => {
    const found = container(frame);
    return () => found;
  };

const storageAt = (container: (frame: Frame) => Value[], slot: number): StoragePlace => ({
  kind: 'storage',
  container,
  bindContainer: foundOnce(container),
  key: () => slot,
});

/** Storage inside the value of `owner`, as a member, a lane or an element of it. */
function ownedBy(owner: StoragePlace | LanesPlace): Pick<StoragePlace, 'container' | 'bindContainer'> {
  const read = valueOf(owner);
  const container = (frame: Frame) => read(frame) as Value[];
  // Lanes read as a new array, which no write reaches.
  if (owner.kind === 'lanes') return { container, bindContainer: foundOnce(container) };
  return {
    container,
    bindContainer: (frame) => {
      const outer = owner.bindContainer(frame);
      const key = owner.key(frame, outer());
      return () => (key === undefined ? NO_VALUE : ((outer()[key] as Value[] | undefined) ?? NO_VALUE));
    },
  };
}

const lanesTypeOf = (type: MemoryType): MemoryType & { kind: 'lanes' } => {
  if (type.kind !== 'lanes') throw new Error(`expected a vector in memory, got a ${type.kind}`);
  return type;
};

/** The shape of the matrix `owner` is, when an index into it reads a column and not an array element. */
function matrixShapeOf(owner: Expression): GlslShape | undefined {
  const shape = glslShapeOf(owner.type);
  return shape && isMatrixShape(shape) && !hasArraySize(owner) ? shape : undefined;
}

/** The lanes of each column of a matrix, found once so a column place allocates none. */
function columnLanes({ columns, rows }: GlslShape): (readonly number[])[] {
  return Array.from({ length: columns }, (_, column) =>
    Array.from({ length: rows }, (_, row) => column * rows + row)
  );
}

/** Compiles the node of a place to where it lies. A temporary owner stands as a place of its own value. */
class LocatedCompiler {
  constructor(
    private readonly context: PlaceContext,
    private readonly allowsTemporaries: boolean
  ) {}

  /** `isWrittenAfter`: an index evaluated after the place's owner may write that owner's storage. */
  located(node: Expression, isWrittenAfter = false): Located | undefined {
    switch (node.kind) {
      case 'variable':
        return this.variable(node.name, node.position);
      case 'field':
        return this.field(node.owner, node.name, node.position, isWrittenAfter);
      case 'array element':
        return this.element(node.array, node.index, node.position, isWrittenAfter);
      case 'member':
        return this.swizzle(node, isWrittenAfter);
      case 'operator':
        return node.op === 'OP_INDEX'
          ? this.element(node.operands[0]!, node.operands[1]!, node.position, isWrittenAfter)
          : undefined;
      default:
        return undefined;
    }
  }

  /** A temporary owner that a later index may write is copied, as the value it had is the one indexed. */
  private owner(node: Expression, isWrittenAfter: boolean): Located | undefined {
    const located = this.located(node, isWrittenAfter);
    if (located || !this.allowsTemporaries) return located;
    const evaluate = isWrittenAfter ? this.context.owned(node) : this.context.expression(node);
    return storageAt((frame) => [evaluate(frame)], 0);
  }

  private variable(name: string, position: SourcePosition): Located | undefined {
    const binding = this.context.binding(name, position);
    if (binding.kind !== 'memory') return storageOf(binding);
    const { offset } = binding;
    return {
      kind: 'memory',
      resource: binding.resource,
      address: () => offset,
      fixed: offset,
      type: binding.type,
      swizzle: undefined,
    };
  }

  private field(
    owner: Expression,
    name: string,
    position: SourcePosition,
    isWrittenAfter: boolean
  ): Located | undefined {
    const located = this.owner(owner, isWrittenAfter);
    if (!located) return undefined;
    if (located.kind === 'memory') {
      if (located.type.kind !== 'struct')
        throw new ComputeRefusal('unsupported', `expected a struct in memory for .${name}`, position);
      const member = located.type.members[memberIndexOf(located.type.members, name)]!;
      return atOffset(located, member.offset, member.type, undefined);
    }
    const index = memberIndexOf(this.context.structOf(owner.type)!.members, name);
    return { kind: 'storage', ...ownedBy(located), key: () => index };
  }

  private swizzle(member: MemberNode, isWrittenAfter: boolean): Located | undefined {
    const located = this.owner(member.owner, isWrittenAfter);
    if (!located) return undefined;
    const lanes = swizzleLanes(member);
    if (located.kind === 'memory') {
      const vector = lanesTypeOf(located.type);
      const named = located.swizzle ? lanes.map((lane) => located.swizzle![lane]!) : lanes;
      const type: MemoryType = { ...vector, lanes: 1 };
      if (named.length === 1) return atOffset(located, named[0]! * laneStrideOf(vector), type, undefined);
      return { ...located, type, swizzle: named };
    }
    if (located.kind === 'lanes') return swizzleOfLanes(located, lanes);
    const owned = ownedBy(located);
    if (lanes.length === 1) return { kind: 'storage', ...owned, key: () => lanes[0] };
    return { kind: 'lanes', ...owned, lanes: () => lanes };
  }

  /** An index out of range reads zero and writes nothing, and the run records it. */
  private element(
    owner: Expression,
    indexNode: Expression,
    position: SourcePosition,
    isWrittenAfter: boolean
  ): Located | undefined {
    const indexMayWrite = this.context.mayWrite(indexNode);
    const located = this.owner(owner, isWrittenAfter || indexMayWrite);
    if (!located) return undefined;
    const index = this.context.expression(indexNode) as (frame: Frame) => number;
    if (located.kind === 'memory') return memoryElement(located, index, position);
    if (located.kind === 'lanes')
      return indexMayWrite
        ? lanesBeforeIndex(located, index, position)
        : elementOfLanes(located, index, position);
    const container = ownedBy(located);
    const { owned, indexAt } = indexMayWrite
      ? indexedFirst(container, index)
      : { owned: container, indexAt: index };
    const matrix = matrixShapeOf(owner);
    if (matrix) return columnOf(owned, matrix, indexAt, position);
    return {
      kind: 'storage',
      ...owned,
      key: (frame, values) => {
        const at = indexAt(frame);
        if (values === NO_VALUE) return undefined;
        return at >= 0 && at < values.length ? at : outOfRange(frame, position);
      },
    };
  }
}

/** `located` moved on by `bytes` to a value of `type`; a constant address stays constant. */
function atOffset(
  located: MemoryPlace,
  bytes: number,
  type: MemoryType,
  swizzle: readonly number[] | undefined
): MemoryPlace {
  if (located.fixed !== undefined) {
    const fixed = located.fixed + bytes;
    return { ...located, address: () => fixed, fixed, type, swizzle };
  }
  const { address } = located;
  return { ...located, address: (frame) => shifted(address(frame), bytes), type, swizzle };
}

const containerOf = ({ container, bindContainer }: LanesPlace) => ({ container, bindContainer });

/** Lanes of lanes, as `m[1].y`: found in the owner's container, which a write must reach. */
function swizzleOfLanes(owner: LanesPlace, lanes: readonly number[]): Located {
  if (lanes.length === 1)
    return { kind: 'storage', ...containerOf(owner), key: (frame) => owner.lanes(frame)?.[lanes[0]!] };
  return {
    kind: 'lanes',
    ...containerOf(owner),
    lanes: (frame) => {
      const outer = owner.lanes(frame);
      return outer && lanes.map((lane) => outer[lane]!);
    },
  };
}

/** A lane of lanes, as `m[1][i]` or `v.yx[i]`: the index counts within the owner's lanes. */
function elementOfLanes(
  owner: LanesPlace,
  index: (frame: Frame) => number,
  position: SourcePosition
): Located {
  return {
    kind: 'storage',
    ...containerOf(owner),
    key: (frame) => {
      const at = index(frame);
      const outer = owner.lanes(frame);
      if (!outer) return undefined;
      return at >= 0 && at < outer.length ? outer[at] : outOfRange(frame, position);
    },
  };
}

/** `owned` read after its index runs, held until the key reads it, so an index that replaces it is seen. */
function indexedFirst(
  owned: Pick<StoragePlace, 'container' | 'bindContainer'>,
  index: (frame: Frame) => number
) {
  let heldIndex = 0;
  const bindContainer: BindContainer = (frame) => {
    const bound = owned.bindContainer(frame);
    heldIndex = index(frame);
    return bound;
  };
  return {
    owned: { container: (frame: Frame) => bindContainer(frame)(), bindContainer },
    indexAt: () => heldIndex,
  };
}

/** A lane of `owner`, its lanes chosen before the index runs: `m[i]` before the `i++` of `m[i][i++]`. */
function lanesBeforeIndex(
  owner: LanesPlace,
  index: (frame: Frame) => number,
  position: SourcePosition
): Located {
  let heldLanes: readonly number[] | undefined;
  const lanesFirst = (frame: Frame) => {
    const bound = owner.bindContainer(frame);
    heldLanes = owner.lanes(frame);
    return bound;
  };
  const { owned, indexAt } = indexedFirst({ container: owner.container, bindContainer: lanesFirst }, index);
  return elementOfLanes({ ...owner, ...owned, lanes: () => heldLanes }, indexAt, position);
}

/** A column of a matrix held in JS storage, as lanes of the matrix. */
function columnOf(
  owned: Pick<LanesPlace, 'container' | 'bindContainer'>,
  matrix: GlslShape,
  index: (frame: Frame) => number,
  position: SourcePosition
): Located {
  const columns = columnLanes(matrix);
  return {
    kind: 'lanes',
    ...owned,
    lanes: (frame) => {
      const column = index(frame);
      return column >= 0 && column < columns.length ? columns[column] : outOfRange(frame, position);
    },
  };
}

function outOfRange(frame: Frame, position: SourcePosition): undefined {
  invalidAccess(frame, position);
  return undefined;
}

function memoryElement(
  located: MemoryPlace,
  index: (frame: Frame) => number,
  position: SourcePosition
): MemoryPlace {
  const { type } = located;
  if (type.kind === 'array') {
    const { stride, length } = type;
    const count =
      length ??
      ((frame: Frame, base: number) =>
        Math.floor((frame.run.memories[located.resource]!.byteLength - base) / stride));
    return indexed(located, index, position, count, stride, type.element, undefined);
  }
  if (type.kind === 'matrix') {
    const column: MemoryType = {
      kind: 'lanes',
      scalar: 'float',
      lanes: type.rows,
      laneStride: type.rowStride,
    };
    return indexed(located, index, position, type.columns, type.columnStride, column, undefined);
  }
  const vector = lanesTypeOf(type);
  const { swizzle } = located;
  const lane: MemoryType = { ...vector, lanes: 1 };
  return indexed(
    located,
    index,
    position,
    swizzle?.length ?? vector.lanes,
    laneStrideOf(vector),
    lane,
    swizzle
  );
}

/** The element `index` names, of `count` that lie `stride` apart, or of the `lanes` a swizzle names. */
function indexed(
  located: MemoryPlace,
  index: (frame: Frame) => number,
  position: SourcePosition,
  count: number | ((frame: Frame, base: number) => number),
  stride: number,
  type: MemoryType,
  lanes: readonly number[] | undefined
): MemoryPlace {
  const { address } = located;
  const place = (base: number, at: number) => base + (lanes ? lanes[at]! : at) * stride;
  const resolved =
    typeof count === 'number'
      ? (frame: Frame) => {
          const base = address(frame);
          const at = index(frame);
          if (!isAddress(base)) return NO_ADDRESS;
          if (at >= 0 && at < count) return place(base, at);
          outOfRange(frame, position);
          return NO_ADDRESS;
        }
      : (frame: Frame) => {
          const base = address(frame);
          const at = index(frame);
          if (!isAddress(base)) return NO_ADDRESS;
          if (at >= 0 && at < count(frame, base)) return place(base, at);
          outOfRange(frame, position);
          return NO_ADDRESS;
        };
  return { ...located, address: resolved, fixed: undefined, type, swizzle: undefined };
}

/** The stored value of a JS place, without a copy: the caller reads into it or writes a part of it. */
function valueOf(located: StoragePlace | LanesPlace): Evaluate {
  if (located.kind === 'lanes')
    return (frame) => {
      const container = located.container(frame);
      const lanes = located.lanes(frame);
      return lanes && container !== NO_VALUE ? lanes.map((lane) => container[lane]!) : NO_VALUE;
    };
  return (frame) => {
    const container = located.container(frame);
    const key = located.key(frame, container);
    return key === undefined ? NO_VALUE : ((container[key] as Value | undefined) ?? NO_VALUE);
  };
}

/** Found once, a place reads and writes the same way whether the caller binds it or not. */
function placeOver<Slot extends BoundPlace>(
  locate: (frame: Frame, slot: Slot) => void,
  make: () => Slot
): Place {
  // A scratch slot serves the unbound read and write: each uses it before any other code runs.
  const scratch = make();
  return {
    read: (frame) => {
      locate(frame, scratch);
      return scratch.read();
    },
    write: (frame, value) => {
      locate(frame, scratch);
      scratch.write(value);
    },
    bind: (frame) => {
      const slot = make();
      locate(frame, slot);
      return slot;
    },
  };
}

/** Set by a bind: the container is found again at each use, the scratch slot keeps the one found. */
type BoundContainer = (() => Value[]) | undefined;

class StorageSlot implements BoundPlace {
  frame!: Frame;
  container: Value[] = [];
  bound: BoundContainer;
  key: number | undefined;

  constructor(
    private readonly zero: ZeroCopier,
    private readonly steps: number,
    private readonly position: SourcePosition
  ) {}

  read(): Value {
    const container = this.bound ? this.bound() : this.container;
    if (this.key === undefined || container === NO_VALUE) return this.zero(this.frame.run);
    return container[this.key]!;
  }

  write(value: Value): void {
    const container = this.bound ? this.bound() : this.container;
    if (this.key !== undefined && container !== NO_VALUE)
      container[this.key] = copied(this.frame.run, value, this.steps, this.position);
  }
}

class LanesSlot implements BoundPlace {
  frame!: Frame;
  container: Value[] = [];
  bound: BoundContainer;
  lanes: readonly number[] | undefined;

  constructor(private readonly zero: ZeroCopier) {}

  read(): Value {
    const { lanes } = this;
    const container = this.bound ? this.bound() : this.container;
    if (!lanes || container === NO_VALUE) return this.zero(this.frame.run);
    const out = new Array<Value>(lanes.length);
    for (let index = 0; index < lanes.length; index++) out[index] = container[lanes[index]!]!;
    return out;
  }

  write(value: Value): void {
    const { lanes } = this;
    const container = this.bound ? this.bound() : this.container;
    if (!lanes || container === NO_VALUE) return;
    // `v.yx = v` reads lanes this loop has already written.
    const source = value === container ? container.slice() : (value as Value[]);
    for (let index = 0; index < lanes.length; index++) container[lanes[index]!] = source[index]!;
  }
}

/** How a value of one memory place is read and written at an address, counting what lies outside. */
interface MemoryAccess {
  read(frame: Frame, address: number): Value;
  write(frame: Frame, address: number, value: Value): void;
}

class MemorySlot implements BoundPlace {
  frame!: Frame;
  address = NO_ADDRESS;

  constructor(private readonly access: MemoryAccess) {}

  read(): Value {
    return this.access.read(this.frame, this.address);
  }

  write(value: Value): void {
    this.access.write(this.frame, this.address, value);
  }
}

/** A value of `located.type` as a whole: one range check, then the reader or writer of its type. */
function wholeAccess(
  located: MemoryPlace,
  zero: ZeroCopier,
  steps: WalkSteps,
  position: SourcePosition
): MemoryAccess {
  const { resource, type } = located;
  const size = byteSize(type);
  const read = readerOf(type);
  const write = writerOf(type);
  const stepsAt =
    typeof steps === 'number'
      ? () => steps
      : (memory: BoundMemory, address: number) =>
          steps(memory.lengthOf(address, type as MemoryType & { kind: 'array' }));
  return {
    read(frame, address) {
      if (!isAddress(address)) return zero(frame.run);
      const memory = frame.run.memories[resource]!;
      if (!memory.fits(address, size)) {
        invalidAccess(frame, position);
        return zero(frame.run);
      }
      const spent = stepsAt(memory, address);
      // A walk's steps are the lanes and arrays the read builds.
      checkReadLanes(spent, position);
      if (spent !== 0) spendSteps(frame.run, spent, position);
      return read(memory, address);
    },
    write(frame, address, value) {
      if (!isAddress(address)) return;
      const memory = frame.run.memories[resource]!;
      const spent = stepsAt(memory, address);
      if (spent !== 0) spendSteps(frame.run, spent, position);
      if (memory.fits(address, size)) write(memory, address, value);
      else invalidAccess(frame, position);
    },
  };
}

/** The lanes a swizzle names: each is checked alone, as one lane may lie in the buffer and another not. */
function swizzledAccess(
  located: MemoryPlace,
  swizzle: readonly number[],
  position: SourcePosition
): MemoryAccess {
  const { resource, type } = located;
  const stride = type.kind === 'lanes' ? laneStrideOf(type) : LANE_BYTES;
  const read = readerOf(type);
  const write = writerOf(type);
  const zeroLane = type.kind === 'lanes' && type.scalar === 'bool' ? false : 0;
  return {
    read(frame, address) {
      const out = new Array<Value>(swizzle.length);
      const memory = isAddress(address) ? frame.run.memories[resource]! : undefined;
      for (let index = 0; index < swizzle.length; index++) {
        const at = address + swizzle[index]! * stride;
        if (memory?.fits(at, LANE_BYTES)) out[index] = read(memory, at);
        else {
          if (memory) invalidAccess(frame, position);
          out[index] = zeroLane;
        }
      }
      return out;
    },
    write(frame, address, value) {
      if (!isAddress(address)) return;
      const memory = frame.run.memories[resource]!;
      for (let index = 0; index < swizzle.length; index++) {
        const at = address + swizzle[index]! * stride;
        if (memory.fits(at, LANE_BYTES)) write(memory, at, (value as Value[])[index]!);
        else invalidAccess(frame, position);
      }
    },
  };
}

function memoryPlace(
  located: MemoryPlace,
  zero: ZeroCopier,
  steps: WalkSteps,
  position: SourcePosition
): Place {
  const access = located.swizzle
    ? swizzledAccess(located, located.swizzle, position)
    : wholeAccess(located, zero, steps, position);
  const { fixed, address } = located;
  const locate =
    fixed === undefined
      ? (frame: Frame, slot: MemorySlot) => {
          slot.frame = frame;
          slot.address = address(frame);
        }
      : (frame: Frame, slot: MemorySlot) => {
          slot.frame = frame;
          slot.address = fixed;
        };
  return placeOver(locate, () => new MemorySlot(access));
}

function placeFrom(located: Located, node: Expression, structOf: StructOf): Place {
  const size = arraySizeOf(node);
  const zero = zeroCopierFor(node.type, size > 0 ? size : undefined, structOf, node.position);
  const steps = walkStepsOf(node.type, fixedArraySizeOf(node), structOf);
  if (located.kind === 'memory') {
    const walk = size === RUNTIME_SIZED ? runtimeWalkStepsOf(node.type, structOf) : steps;
    return memoryPlace(located, zero, walk, node.position);
  }
  if (located.kind === 'lanes') {
    const place = placeOver(
      (frame, slot: LanesSlot) => {
        slot.frame = frame;
        const container = located.container(frame);
        slot.lanes = located.lanes(frame);
        slot.container = container;
      },
      () => new LanesSlot(zero)
    );
    return {
      ...place,
      bind: (frame) => {
        const slot = new LanesSlot(zero);
        slot.frame = frame;
        slot.bound = located.bindContainer(frame);
        slot.lanes = located.lanes(frame);
        return slot;
      },
    };
  }
  const place = placeOver(
    (frame, slot: StorageSlot) => {
      slot.frame = frame;
      const container = located.container(frame);
      slot.key = located.key(frame, container);
      slot.container = container;
    },
    () => new StorageSlot(zero, steps, node.position)
  );
  return {
    ...place,
    bind: (frame) => {
      const slot = new StorageSlot(zero, steps, node.position);
      slot.frame = frame;
      slot.bound = located.bindContainer(frame);
      slot.key = located.key(frame, slot.bound());
      return slot;
    },
  };
}
