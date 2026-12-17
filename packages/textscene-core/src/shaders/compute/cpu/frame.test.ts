import { describe, expect, it } from 'vitest';
import {
  checkReadLanes,
  invalidAccess,
  record,
  traceBytesOf,
  spendSteps,
  step,
  StepLimitError,
  type ComputeTraceEntry,
  type Frame,
  type RunState,
} from './frame.js';

const POSITION = { file: 'frame.glsl', line: 3, column: 1 };
const OTHER_POSITION = { file: 'frame.glsl', line: 9, column: 5 };

/** The lanes a trace may hold. */
const TRACE_LANES_AT_MOST = 2 ** 20;

/** The lanes an entry costs before its value: an object header, as a worker clones each entry. */
const ENTRY_LANES = 4;

/** A frame of a run with `stepLimit` steps; the invocation traces when `trace` is given. */
function frameOf(stepLimit: number, trace?: ComputeTraceEntry[]): Frame {
  const run = { steps: 0, stepLimit, invalidAccesses: 0, traceLanes: 0 } as RunState;
  const invocation = { trace } as Frame['invocation'];
  return { run, invocation } as Frame;
}

describe('StepLimitError', () => {
  it('names the limit and the position in its message', () => {
    const error = new StepLimitError(100, POSITION);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('StepLimitError');
    expect(error.message).toContain('frame.glsl:3: the dispatch ran more than 100 steps');
    expect(error.limit).toBe(100);
    expect(error.position).toBe(POSITION);
  });
});

describe('step', () => {
  it('counts one step', () => {
    const frame = frameOf(5);
    step(frame, POSITION);
    step(frame, POSITION);
    expect(frame.run.steps).toBe(2);
  });

  it('allows the step that reaches the limit', () => {
    const frame = frameOf(1);
    expect(() => step(frame, POSITION)).not.toThrow();
  });

  it('refuses the step past the limit, at the position it is given', () => {
    const frame = frameOf(1);
    step(frame, POSITION);
    expect(() => step(frame, OTHER_POSITION)).toThrow(
      expect.objectContaining({ name: 'StepLimitError', position: OTHER_POSITION })
    );
  });
});

describe('spendSteps', () => {
  it('adds the steps to the run', () => {
    const { run } = frameOf(10);
    spendSteps(run, 4, POSITION);
    spendSteps(run, 3, POSITION);
    expect(run.steps).toBe(7);
  });

  it('spends nothing when it is given none', () => {
    const { run } = frameOf(0);
    expect(() => spendSteps(run, 0, POSITION)).not.toThrow();
    expect(run.steps).toBe(0);
  });

  it('refuses steps that pass the limit', () => {
    const { run } = frameOf(10);
    expect(() => spendSteps(run, 11, POSITION)).toThrow(StepLimitError);
  });
});

describe('record', () => {
  it('records nothing for an invocation that is not traced', () => {
    const frame = frameOf(10);
    record(frame, POSITION, 1);
    expect(frame.run.traceLanes).toBe(0);
  });

  it('records a statement without a value as its position alone', () => {
    const trace: ComputeTraceEntry[] = [];
    record(frameOf(10, trace), POSITION);
    expect(trace).toEqual([{ position: POSITION }]);
  });

  it('records a copy of the value, so a later write does not change the trace', () => {
    const trace: ComputeTraceEntry[] = [];
    const value = [1, 2];
    record(frameOf(10, trace), POSITION, value);
    value[0] = 9;
    expect(trace).toEqual([{ position: POSITION, value: [1, 2] }]);
  });

  it('records a value of 0 as a value', () => {
    const trace: ComputeTraceEntry[] = [];
    record(frameOf(10, trace), POSITION, 0);
    expect(trace).toEqual([{ position: POSITION, value: 0 }]);
  });

  it('counts the lanes it holds, an array costing its header beside its parts', () => {
    const frame = frameOf(10, []);
    record(frame, POSITION, 5);
    record(frame, POSITION, [1, 2]);
    const ARRAY_HEADER_LANES = 4;
    expect(frame.run.traceLanes).toBe(ENTRY_LANES + 1 + (ENTRY_LANES + ARRAY_HEADER_LANES + 2));
  });

  it('counts an entry with no value as its object header', () => {
    const frame = frameOf(10, []);
    record(frame, POSITION);
    expect(frame.run.traceLanes).toBe(ENTRY_LANES);
  });

  it('refuses a trace that would hold more than 2^20 lanes', () => {
    const frame = frameOf(10, []);
    frame.run.traceLanes = TRACE_LANES_AT_MOST - ENTRY_LANES + 1;
    expect(() => record(frame, POSITION)).toThrow('the trace would hold more than 1048576 values');
  });
});

describe('traceBytesOf', () => {
  it('counts each entry as its object header and its value, 8 bytes a lane', () => {
    const ARRAY_HEADER_LANES = 4;
    const trace: ComputeTraceEntry[] = [{ position: POSITION }, { position: POSITION, value: [1, 2] }];
    expect(traceBytesOf(trace)).toBe(8 * (ENTRY_LANES + ENTRY_LANES + ARRAY_HEADER_LANES + 2));
  });
});

describe('invalidAccess', () => {
  it('counts each access and keeps the position of the first', () => {
    const frame = frameOf(10);
    invalidAccess(frame, POSITION);
    invalidAccess(frame, OTHER_POSITION);
    expect(frame.run.invalidAccesses).toBe(2);
    expect(frame.run.firstInvalidAccess).toBe(POSITION);
  });
});

describe('checkReadLanes', () => {
  const position = { file: 'shader.glsl', line: 3, column: 1 };

  it('lets a read build a value of the most lanes an invocation holds', () => {
    expect(() => checkReadLanes(2 ** 20, position)).not.toThrow();
  });

  it('refuses a read of one lane more, at its line', () => {
    expect(() => checkReadLanes(2 ** 20 + 1, position)).toThrow(
      'shader.glsl:3: the read builds a value of 1048577 lanes, more than the 1048576 an invocation holds'
    );
  });
});
