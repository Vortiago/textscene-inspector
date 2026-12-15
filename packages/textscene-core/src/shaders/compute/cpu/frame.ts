import type { SourcePosition } from '../../language/shadingLanguageError.js';
import type { BoundImage, SamplerSettings } from './images.js';
import type { Value } from './lanes.js';
import { ARRAY_LANES } from './valueBudget.js';
import { cloned } from './values.js';
import type { BoundMemory } from './memory.js';

/** One statement an invocation ran, and the value it computed where it computes one. */
export interface ComputeTraceEntry {
  readonly position: SourcePosition;
  readonly value?: Value;
}

/** The invocation a dispatch traces: its workgroup, and its lane, `gl_LocalInvocationIndex`. */
export interface ComputeTraceTarget {
  readonly group: readonly [number, number, number];
  readonly lane: number;
}

/** The IDs of one invocation (GLSL 4.60, 7.1.6). */
export interface Invocation {
  readonly globalId: readonly number[];
  readonly localId: readonly number[];
  readonly groupId: readonly number[];
  /** Written by `runInTurn` as one invocation serves the whole workgroup in turn. */
  localIndex: number;
  /** The private globals: GLSL gives each invocation its own copy. */
  readonly globals: Value[];
  /** Set on the traced invocation alone. */
  readonly trace?: ComputeTraceEntry[];
}

/** What one dispatch holds: its resources, its counts and its budget. */
export interface RunState {
  readonly memories: readonly (BoundMemory | undefined)[];
  /** Each resource's images: one, or one per element of an array of images or textures. */
  readonly images: readonly (readonly BoundImage[] | undefined)[];
  readonly samplers: readonly (SamplerSettings | undefined)[];
  readonly groupCount: readonly number[];
  readonly workgroupSize: readonly number[];
  /** Statements, loop passes, calls and the lanes of large copies and comparisons, against `stepLimit`. */
  steps: number;
  readonly stepLimit: number;
  /** Where the last step was taken: a split dispatch over its limit in all reports it. */
  lastStep?: SourcePosition;
  /** The first out-of-range read or write of a value array, by its position in the source. */
  firstInvalidAccess?: SourcePosition;
  invalidAccesses: number;
  readonly traceTarget?: ComputeTraceTarget;
  /** Filled by the traced invocation, when this run holds its workgroup. */
  trace?: ComputeTraceEntry[];
  /** The lanes the trace holds so far, against `TRACE_LANES_AT_MOST`. */
  traceLanes: number;
}

/** One call of one function by one invocation. */
export interface Frame {
  readonly locals: Value[];
  readonly invocation: Invocation;
  /** The shared variables of the invocation's workgroup. */
  readonly shared: Value[];
  readonly run: RunState;
  returned?: Value;
}

/** Thrown when a dispatch runs more steps than its budget allows. */
export class StepLimitError extends Error {
  constructor(
    readonly limit: number,
    readonly position: SourcePosition
  ) {
    super(
      `${position.file}:${position.line}: the dispatch ran more than ${limit} steps: statements, loop passes, calls and copied or compared lanes`
    );
    this.name = 'StepLimitError';
  }
}

/** Counts one loop pass or call, and stops a dispatch that runs past its budget. */
export function step(frame: Frame, position: SourcePosition): void {
  frame.run.lastStep = position;
  if (++frame.run.steps > frame.run.stepLimit) throw new StepLimitError(frame.run.stepLimit, position);
}

/** Counts several steps at once: the lanes a copy or comparison walks, or the statements a block runs. */
export function spendSteps(run: RunState, steps: number, position: SourcePosition): void {
  run.lastStep = position;
  if ((run.steps += steps) > run.stepLimit) throw new StepLimitError(run.stepLimit, position);
}

/** Gives a fresh copy of a zero value on each call. */
export type ZeroCopier = (run: RunState) => Value;

/** A fresh copy of `zero` on each call, its lanes counted where `steps` is not zero. */
export function zeroCopierOf(zero: Value, steps: number, position: SourcePosition): ZeroCopier {
  if (steps === 0) return () => cloned(zero);
  return (run) => {
    spendSteps(run, steps, position);
    return cloned(zero);
  };
}

/** The lanes a trace may hold: each entry keeps its own copy, so the step limit does not bound them. */
const TRACE_LANES_AT_MOST = 2 ** 22;

/** Thrown when a trace would hold more lanes than `TRACE_LANES_AT_MOST`. */
class TraceLimitError extends Error {
  constructor(position: SourcePosition) {
    super(`${position.file}:${position.line}: the trace would hold more than ${TRACE_LANES_AT_MOST} values`);
    this.name = 'TraceLimitError';
  }
}

/** The lanes a value holds, an array counted as `ARRAY_LANES` beside its parts. */
function heldLanes(value: Value): number {
  if (!Array.isArray(value)) return 1;
  let lanes = ARRAY_LANES;
  for (let index = 0; index < value.length; index++) lanes += heldLanes(value[index]!);
  return lanes;
}

/** Records one statement the traced invocation ran, with a copy of its value, within the trace's budget. */
export function record(frame: Frame, position: SourcePosition, value?: Value): void {
  const trace = frame.invocation.trace;
  if (!trace) return;
  frame.run.traceLanes += value === undefined ? 1 : 1 + heldLanes(value);
  if (frame.run.traceLanes > TRACE_LANES_AT_MOST) throw new TraceLimitError(position);
  trace.push(value === undefined ? { position } : { position, value: cloned(value) });
}

/** Records an index out of an array's range, which reads zero and writes nothing. */
export function invalidAccess(frame: Frame, position: SourcePosition): void {
  frame.run.invalidAccesses++;
  frame.run.firstInvalidAccess ??= position;
}
