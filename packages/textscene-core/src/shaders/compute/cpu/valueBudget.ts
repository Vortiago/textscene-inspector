import { spendCompileWork } from '../../language/compileWork.js';
import type { SourcePosition } from '../../language/shadingLanguageError.js';
import { elementOf, glslShapeOf, laneCountOf } from '../../template/glslTypes.js';
import { ComputeRefusal } from '../computeRefusal.js';
import type { StructNode } from '../../language/shaderTree.js';
import { perObject } from '@textscene/utils/perObject';
import type { StructOf } from './values.js';

/** The lanes of one invocation's globals plus a function's locals: far past an ordinary shader. */
export const PRIVATE_LANES_AT_MOST = 2 ** 20;

/** The lanes of one workgroup's shared values: Vulkan allows 32 KiB, so this is generous. */
export const SHARED_LANES_AT_MOST = 2 ** 20;

/** The lanes of the zero values that every compiled function keeps to copy its locals from. */
export const KEPT_LOCAL_LANES_AT_MOST = 2 ** 22;

/** The lanes a workgroup that waits holds at once, as each of its invocations keeps its own locals. */
export const WAITING_WORKGROUP_LANES_AT_MOST = 2 ** 24;

/** The lanes an array costs in that budget: a V8 array header is 32 bytes, a lane 8. */
export const ARRAY_LANES = 4;

/** A struct's lanes and the arrays its zero value builds, itself counted as one. */
interface StructCounts {
  readonly lanes: number;
  readonly parts: number;
}

/** Each struct's counts by name: a struct nested twice over is counted once, not 2^depth times. */
const structCountsOf = perObject((_structOf: StructOf) => new Map<string, StructCounts>());

function countsOf(struct: StructNode, structOf: StructOf): StructCounts {
  const known = structCountsOf(structOf);
  const found = known.get(struct.name);
  if (found) return found;
  let lanes = 0;
  let parts = 1;
  for (const member of struct.members) {
    lanes += lanesOf(member.type, member.arraySize, structOf);
    parts += partsOf(member.type, member.arraySize, structOf);
  }
  const counts = { lanes, parts };
  known.set(struct.name, counts);
  return counts;
}

/** The lanes a declaration holds, with every array multiplied out and no value built. */
function lanesOf(type: string, arraySize: number | undefined, structOf: StructOf): number {
  if (arraySize !== undefined) return arraySize * lanesOf(type, undefined, structOf);
  const element = elementOf(type);
  if (element.arraySize !== undefined) return lanesOf(element.type, element.arraySize, structOf);
  const struct = structOf(type);
  if (struct) return countsOf(struct, structOf).lanes;
  const shape = glslShapeOf(type);
  if (!shape) throw new Error(`expected a value type or a struct, got ${type}`);
  return laneCountOf(shape);
}

/** A copy or comparison of at most this many lanes, a mat4, costs no more than its statement. */
const FREE_WALK_LANES = 16;

/** The steps a copy or comparison of a value of this type costs: its lanes and arrays, or none if small. */
export function walkStepsOf(type: string, arraySize: number | undefined, structOf: StructOf): number {
  const lanes = lanesOf(type, arraySize, structOf);
  if (lanes <= FREE_WALK_LANES) return 0;
  return lanes + partsOf(type, arraySize, structOf) * ARRAY_LANES;
}

/** The steps of a walk of a runtime-sized array of `type`, by the length its bound buffer gives. */
export function runtimeWalkStepsOf(type: string, structOf: StructOf): (length: number) => number {
  const lanes = lanesOf(type, undefined, structOf);
  const parts = partsOf(type, undefined, structOf);
  return (length) =>
    length * lanes <= FREE_WALK_LANES ? 0 : length * lanes + (1 + length * parts) * ARRAY_LANES;
}

/** The arrays a declaration's zero value builds, with every array multiplied out: a scalar is inline. */
function partsOf(type: string, arraySize: number | undefined, structOf: StructOf): number {
  if (arraySize !== undefined) return 1 + arraySize * partsOf(type, undefined, structOf);
  const element = elementOf(type);
  if (element.arraySize !== undefined) return partsOf(element.type, element.arraySize, structOf);
  const struct = structOf(type);
  if (struct) return countsOf(struct, structOf).parts;
  const shape = glslShapeOf(type);
  return shape && laneCountOf(shape) === 1 ? 0 : 1;
}

/** Counts the lanes of declarations and refuses the one that passes `limit`, before it is built. */
export class LaneBudget {
  total: number;
  /** The arrays the counted declarations build, which `total` leaves out. */
  arrays = 0;

  constructor(
    private readonly limit: number,
    private readonly owner: string,
    /** Lanes already held by another budget that counts against this one. */
    held = 0,
    /** A budget that every declaration counted here also counts against. */
    private readonly outer?: LaneBudget
  ) {
    this.total = held;
  }

  add(
    name: string,
    type: string,
    arraySize: number | undefined,
    structOf: StructOf,
    position: SourcePosition
  ): void {
    this.count(name, type, arraySize, structOf, position);
    const arrays = partsOf(type, arraySize, structOf);
    spendCompileWork(arrays, position);
    this.countArrays(arrays);
  }

  private countArrays(arrays: number): void {
    this.arrays += arrays;
    this.outer?.countArrays(arrays);
  }

  /** The lanes the counted declarations hold, each array they build as `ARRAY_LANES`. */
  get heldLanes(): number {
    return this.total + this.arrays * ARRAY_LANES;
  }

  private count(
    name: string,
    type: string,
    arraySize: number | undefined,
    structOf: StructOf,
    position: SourcePosition
  ): void {
    const total = this.total + lanesOf(type, arraySize, structOf);
    if (total > this.limit)
      throw new ComputeRefusal(
        'unsupported',
        `${name} in ${this.owner}: expected at most ${this.limit} lanes, found ${total}`,
        position
      );
    this.outer?.count(name, type, arraySize, structOf, position);
    this.total = total;
  }
}
