import { describe, expect, it } from 'vitest';
import type { ComputeSource } from './computeFile.js';
import { ComputeRunner } from './computeRunner.js';
import { ComputeSession, type ComputeRevision } from './computeSession.js';
import type { ComputeDispatch } from './dispatchTypes.js';

const COUNTER = `#[compute]
#version 450
#include "step.glsl"
layout(local_size_x = 4) in;
layout(set = 0, binding = 0, std430) buffer Counts { uint values[]; } counts;
layout(push_constant, std430) uniform Params { uint frame; uint pad[3]; } params;
void main() { counts.values[gl_GlobalInvocationID.x] += STEP + params.frame; }
`;

const sourceOf = (step: number, text = COUNTER): ComputeSource => ({
  path: 'res://counter.glsl',
  text,
  readInclude: (path) => (path === 'res://step.glsl' ? `#define STEP ${step}u\n` : undefined),
});

const frameConstant = (frame: number) => new Uint32Array([frame, 0, 0, 0]).buffer;

const countsBinding = (values: readonly number[]) => ({
  set: 0,
  binding: 0,
  buffer: new Uint32Array(values).buffer,
});

function revisionOf(step: number, dispatches: readonly ComputeDispatch[]): ComputeRevision {
  return { source: sourceOf(step), dispatches };
}

const frameDispatch = (frame: number, groups = 1): ComputeDispatch => ({
  groups: [groups, 1, 1],
  bindings: [],
  pushConstant: frameConstant(frame),
});

/** The uint values the session's latest outcome holds at set 0, binding 0. */
function countsOf(session: ComputeSession): number[] {
  const outcome = session.latest;
  if (!outcome || outcome.refusal) throw new Error(`expected a result, found ${outcome?.refusal?.message}`);
  const counts = outcome.resources.find((resource) => resource.set === 0 && resource.binding === 0);
  return Array.from(new Uint32Array(counts!.buffer!));
}

describe('ComputeSession', () => {
  it('runs a revision’s dispatches in order, each reading what the one before wrote', async () => {
    const session = new ComputeSession(new ComputeRunner());
    await session.run(
      revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0])] }, frameDispatch(10)])
    );
    expect(countsOf(session)).toEqual([12, 12, 12, 12]);
  });

  it('keeps the resources from one revision to the next, as a RenderingDevice keeps its buffers', async () => {
    const session = new ComputeSession(new ComputeRunner());
    await session.run(revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0])] }]));
    await session.run(revisionOf(5, [frameDispatch(0)]));
    expect(countsOf(session)).toEqual([6, 6, 6, 6]);
  });

  it('lets a revision replace a buffer it binds', async () => {
    const session = new ComputeSession(new ComputeRunner());
    await session.run(revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0])] }]));
    await session.run(revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([7, 7, 7, 7])] }]));
    expect(countsOf(session)).toEqual([8, 8, 8, 8]);
  });

  it('runs a larger dispatch over a larger buffer in a later revision', async () => {
    const session = new ComputeSession(new ComputeRunner());
    await session.run(revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0])] }]));
    await session.run(
      revisionOf(1, [{ ...frameDispatch(0, 2), bindings: [countsBinding([0, 0, 0, 0, 0, 0, 0, 0])] }])
    );
    expect(countsOf(session)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it('answers nothing to a revision a newer one superseded, and keeps the newer result', async () => {
    const session = new ComputeSession(new ComputeRunner());
    const older = session.run(
      revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0])] }])
    );
    const newer = session.run(
      revisionOf(3, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0])] }])
    );
    expect(await older).toBeUndefined();
    expect((await newer)?.revision).toBe(2);
    expect(countsOf(session)).toEqual([3, 3, 3, 3]);
  });

  it('reports a source error with its place, and keeps the last result', async () => {
    const session = new ComputeSession(new ComputeRunner());
    await session.run(revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0])] }]));
    const outcome = await session.run({
      source: sourceOf(1, COUNTER.replace('+= STEP', '+= MISSING')),
      dispatches: [frameDispatch(0)],
    });
    expect(outcome?.refusal?.message).toMatch(/MISSING/);
    expect(countsOf(session)).toEqual([1, 1, 1, 1]);
  });

  it('compiles a source and its includes once while neither changes', async () => {
    const session = new ComputeSession(new ComputeRunner());
    const first = await session.run(
      revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0])] }])
    );
    const same = await session.run(revisionOf(1, [frameDispatch(0)]));
    const edited = await session.run(revisionOf(2, [frameDispatch(0)]));
    expect(same?.program).toBe(first?.program);
    expect(edited?.program).not.toBe(first?.program);
  });

  it('answers nothing once released', async () => {
    const session = new ComputeSession(new ComputeRunner());
    const running = session.run(
      revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0])] }])
    );
    session.release();
    expect(await running).toBeUndefined();
    expect(session.latest).toBeUndefined();
  });

  it('keeps no binding the program does not declare', async () => {
    const session = new ComputeSession(new ComputeRunner());
    const undeclared = { set: 4, binding: 2, buffer: new ArrayBuffer(4) };
    await session.run(
      revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0]), undeclared] }])
    );
    const outcome = session.latest;
    if (!outcome || outcome.refusal) throw new Error(`expected a result, found ${outcome?.refusal?.message}`);
    expect(outcome.resources.map(({ set, binding }) => [set, binding])).toEqual([[0, 0]]);
  });

  it("refuses a revision whose dispatches' results together pass the bytes a revision keeps", async () => {
    const pastHalf = { byteLength: 2 ** 27 + 1 } as ArrayBuffer;
    const runner = {
      dispatch: async () => ({ bindings: [{ set: 0, binding: 0, buffer: pastHalf }] }),
      release: () => {},
    } as unknown as ComputeRunner;
    const session = new ComputeSession(runner);
    await expect(session.run(revisionOf(1, [frameDispatch(0), frameDispatch(1)]))).rejects.toThrow(
      /results to hold at most/
    );
  });

  it("counts a dispatch's trace in the bytes a revision keeps", async () => {
    const position = { file: 'counter.glsl', line: 1, column: 1 };
    const trace = Array.from({ length: 2 ** 21 }, () => ({ position }));
    const runner = {
      dispatch: async () => ({ bindings: [], trace }),
      release: () => {},
    } as unknown as ComputeRunner;
    const session = new ComputeSession(runner);
    const dispatches = Array.from({ length: 5 }, (_, frame) => frameDispatch(frame));
    await expect(session.run(revisionOf(1, dispatches))).rejects.toThrow(/results to hold at most/);
  });

  it('counts each empty binding a result holds in the bytes a revision keeps', async () => {
    const empty = Array.from({ length: 1024 }, (_, binding) => ({
      set: 0,
      binding,
      buffer: new ArrayBuffer(0),
    }));
    const runner = {
      dispatch: async () => ({ bindings: empty }),
      release: () => {},
    } as unknown as ComputeRunner;
    const session = new ComputeSession(runner);
    const dispatches = Array.from({ length: 4096 }, (_, frame) => frameDispatch(frame));
    await expect(session.run(revisionOf(1, dispatches))).rejects.toThrow(/results to hold at most/);
  });

  it("keeps only the resources at the newest program's slots, so each edit's buffers do not pile up", async () => {
    const session = new ComputeSession(new ComputeRunner());
    await session.run(revisionOf(1, [{ ...frameDispatch(0), bindings: [countsBinding([0, 0, 0, 0])] }]));
    const moved = COUNTER.replace('binding = 0', 'binding = 1');
    const counts = { ...countsBinding([0, 0, 0, 0]), binding: 1 };
    await session.run({
      source: sourceOf(1, moved),
      dispatches: [{ ...frameDispatch(0), bindings: [counts] }],
    });
    const outcome = session.latest;
    if (!outcome || outcome.refusal) throw new Error(`expected a result, found ${outcome?.refusal?.message}`);
    expect(outcome.resources.map(({ set, binding }) => [set, binding])).toEqual([[0, 1]]);
  });

  it('refuses a revision of more dispatches than a revision runs, before it runs any', async () => {
    let dispatched = 0;
    const runner = {
      dispatch: async () => {
        dispatched++;
        return { bindings: [] };
      },
      release: () => {},
    } as unknown as ComputeRunner;
    const session = new ComputeSession(runner);
    const dispatches = Array.from({ length: 2 ** 12 + 1 }, () => frameDispatch(0));
    await expect(session.run(revisionOf(1, dispatches))).rejects.toThrow(/at most 4096 dispatches/);
    expect(dispatched).toBe(0);
  });
});
