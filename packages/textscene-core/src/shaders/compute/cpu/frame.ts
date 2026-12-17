import type { SourcePosition } from '../../language/shadingLanguageError.js';
import type { BoundImage, SamplerSettings } from './images.js';
import type { Value } from './lanes.js';
import { ARRAY_LANES, PRIVATE_LANES_AT_MOST } from './valueBudget.js';
// eslint-disable-next-line no-restricted-imports -- a trace copy is bounded by TRACE_LANES_AT_MOST, not steps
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

/** Thrown before a read builds a value larger than an invocation's private values may hold. */
class ValueLimitError extends Error {
  constructor(lanes: number, position: SourcePosition) {
    super(
      `${position.file}:${position.line}: the read builds a value of ${lanes} lanes, more than the ${PRIVATE_LANES_AT_MOST} an invocation holds`
    );
    this.name = 'ValueLimitError';
  }
}

/** Throws before a read builds a value of more than `PRIVATE_LANES_AT_MOST` lanes, arrays counted. */
export function checkReadLanes(lanes: number, position: SourcePosition): void {
  if (lanes > PRIVATE_LANES_AT_MOST) throw new ValueLimitError(lanes, position);
}

/** Thrown when a dispatch runs more steps than its budget allows. */
export class StepLimitError extends Error {
  constructor(
    readonly limit: number,
    readonly position: SourcePosition
  ) {
    super(
      `${position.file}:${position.line}: the dispatch ran more than ${limit} steps: statements, expression parts, loop passes, calls and copied or compared lanes`
    );
    this.name = 'StepLimitError';
  }
}

/** Counts one call, and stops a dispatch that runs past its budget. */
export function step(frame: Frame, position: SourcePosition): void {
  if (++frame.run.steps > frame.run.stepLimit) throw new StepLimitError(frame.run.stepLimit, position);
}

/** Counts several steps at once: the lanes a copy walks, a block's statement work, or a loop pass. */
export function spendSteps(run: RunState, steps: number, position: SourcePosition): void {
  if ((run.steps += steps) > run.stepLimit) throw new StepLimitError(run.stepLimit, position);
}

/** The lanes a trace may hold: a worker clones it whole into its reply, so steps bound it too loosely. */
const TRACE_LANES_AT_MOST = 2 ** 20;

/** The lanes an entry costs before its value: an object header, counted as an array's. */
const ENTRY_LANES = ARRAY_LANES;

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

/** The bytes a lane takes on the heap: a V8 double or pointer. */
const HEAP_LANE_BYTES = 8;

/** The heap bytes `trace` holds, as a session counts what a revision keeps. */
export function traceBytesOf(trace: readonly ComputeTraceEntry[]): number {
  let lanes = 0;
  for (const entry of trace) lanes += ENTRY_LANES + (entry.value === undefined ? 0 : heldLanes(entry.value));
  return lanes * HEAP_LANE_BYTES;
}

/** Records one statement the traced invocation ran, with a copy of its value, within the trace's budget. */
export function record(frame: Frame, position: SourcePosition, value?: Value): void {
  const trace = frame.invocation.trace;
  if (!trace) return;
  frame.run.traceLanes += ENTRY_LANES + (value === undefined ? 0 : heldLanes(value));
  if (frame.run.traceLanes > TRACE_LANES_AT_MOST) throw new TraceLimitError(position);
  trace.push(value === undefined ? { position } : { position, value: cloned(value) });
}

/** Records an index out of an array's range, which reads zero and writes nothing. */
export function invalidAccess(frame: Frame, position: SourcePosition): void {
  frame.run.invalidAccesses++;
  frame.run.firstInvalidAccess ??= position;
}
