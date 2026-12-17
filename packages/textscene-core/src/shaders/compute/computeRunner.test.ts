import { describe, expect, it, vi } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { ComputeRunner, type ComputeWorker } from './computeRunner.js';
import { dispatchCompute } from './dispatchCompute.js';
import type { ComputeDispatch } from './dispatchTypes.js';
import type { ComputeReply, ComputeRequest } from './worker/computeProtocol.js';
import { installComputeWorker } from './worker/computeWorkerEntry.js';

const LANES = `#version 450
layout(local_size_x = 8) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
shared uint lanes[8];
void main() {
  uint lane = gl_LocalInvocationID.x;
  uint id = gl_GlobalInvocationID.x;
  lanes[lane] = id * 3u + 1u;
  barrier();
  result.values[id] = id * 257u + lanes[7u - lane];
}
`;

const TICKETS = `#version 450
layout(local_size_x = 64) in;
layout(set = 0, binding = 0, std430) buffer Tickets { uint next; uint taken[]; } tickets;
void main() { tickets.taken[gl_GlobalInvocationID.x] = atomicAdd(tickets.next, 1u); }
`;

const RUNAWAY = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
void main() { for (;;) result.values[0] += 1u; }
`;

const LAST_WRITE_RESTORES = `#version 450
layout(local_size_x = 8) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
void main() {
  if (gl_LocalInvocationID.x != 0u) return;
  if (gl_WorkGroupID.x == 0u) result.values[0] = 5u;
  if (gl_WorkGroupID.x == gl_NumWorkGroups.x - 1u) result.values[0] = 0u;
}
`;

const STEPS_PER_LANE = `#version 450
layout(local_size_x = 8) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
void main() { for (uint pass = 0u; pass < 4u; pass++) result.values[gl_GlobalInvocationID.x] += 1u; }
`;

const FIRST_GROUP_LOOPS = `#version 450
layout(local_size_x = 8) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
void main() {
  if (gl_WorkGroupID.x != 0u || gl_LocalInvocationID.x != 0u) return;
  for (uint pass = 0u; pass < 100000u; pass++) result.values[0] += 1u;
}
`;

const SPECIALISED = `#version 450
layout(local_size_x_id = 0) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
void main() { result.values[gl_GlobalInvocationID.x] = 1u; }
`;

/** `text` with `count` constant declarations of seven tokens each before `main`. */
const withConstants = (text: string, count: number) =>
  text.replace(
    'void main()',
    `${Array.from({ length: count }, (_, index) => `const float c${index} = 0.0;`).join('\n')}\nvoid main()`
  );

function programOf(text: string) {
  const { program, refusal } = compileComputeStage({ path: 'shader.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

const dispatchOf = (groups: number, bytes: number, stepLimit?: number): ComputeDispatch => ({
  groups: [groups, 1, 1],
  bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(bytes) }],
  ...(stepLimit ? { stepLimit } : {}),
});

type FakeWorker = ComputeWorker & {
  requests: ComputeRequest[];
  isTerminated: boolean;
  /** A silent worker takes requests and never answers. */
  isSilent: boolean;
  raiseError(message: string): void;
};

/** A worker that answers in a later task, with its messages cloned as `postMessage` clones them. */
function fakeWorker(): FakeWorker {
  const listeners: ((event: { data?: unknown }) => void)[] = [];
  const errorListeners: ((event: { message?: string }) => void)[] = [];
  let onRequest: (event: { data: ComputeRequest }) => void = () => undefined;
  installComputeWorker({
    addEventListener: (_type, listener) => {
      onRequest = listener;
    },
    postMessage: (reply: ComputeReply) => {
      setTimeout(() => {
        if (!worker.isTerminated)
          for (const listener of listeners) listener({ data: structuredClone(reply) });
      });
    },
  });
  const worker = {
    requests: [] as ComputeRequest[],
    isTerminated: false,
    isSilent: false,
    addEventListener: (type: string, listener: (event: { data?: unknown; message?: string }) => void) => {
      if (type === 'message') listeners.push(listener);
      else errorListeners.push(listener);
    },
    raiseError: (message: string) => errorListeners.forEach((listener) => listener({ message })),
    postMessage: (request: ComputeRequest) => {
      worker.requests.push(request);
      if (worker.isSilent) return;
      const copy = structuredClone(request);
      setTimeout(() => onRequest({ data: copy }));
    },
    terminate: () => {
      worker.isTerminated = true;
    },
  };
  return worker;
}

/** A worker that aborts `abort` right after the runner reads a reply whose `ok` is `isOk`. */
function abortingAfterReply(abort: AbortController, isOk: boolean): ComputeWorker {
  const worker = fakeWorker();
  const listen = worker.addEventListener;
  worker.addEventListener = (type, listener) =>
    listen(type, (event: { data?: unknown; message?: string }) => {
      listener(event);
      if ((event.data as ComputeReply | undefined)?.ok === isOk) abort.abort();
    });
  return worker;
}

const words = (buffer: ArrayBuffer | undefined) => [...new Uint32Array(buffer!)];

describe('ComputeRunner', () => {
  it('splits a program with no global atomic over its workers, with the bytes of one run', async () => {
    const workers: ReturnType<typeof fakeWorker>[] = [];
    const runner = new ComputeRunner({
      createWorker: () => workers[workers.push(fakeWorker()) - 1]!,
      workers: 4,
    });
    const program = programOf(LANES);
    const dispatch = dispatchOf(2048, 2048 * 8 * 4);

    const result = await runner.dispatch(program, dispatch);

    expect(result.path).toBe('cpu workers');
    expect(workers).toHaveLength(4);
    expect(words(result.bindings[0]!.buffer)).toEqual(
      words(dispatchCompute(program, dispatch).bindings[0]!.buffer)
    );
    expect(result.statistics.invocations).toBe(2048 * 8);
  });

  it('runs a dispatch of large bindings on one worker, so no batch copies them again', async () => {
    const workers: ReturnType<typeof fakeWorker>[] = [];
    const runner = new ComputeRunner({
      createWorker: () => workers[workers.push(fakeWorker()) - 1]!,
      workers: 4,
    });
    // Over half the 64 MiB the batches of one dispatch may copy, so a second batch would pass it.
    const bytes = 2 ** 25 + 2048 * 8 * 4;

    await runner.dispatch(programOf(LANES), dispatchOf(2048, bytes));

    expect(workers).toHaveLength(1);
  });

  it('runs a program of many tokens on one worker, so no batch copies it again', async () => {
    const workers: ReturnType<typeof fakeWorker>[] = [];
    const runner = new ComputeRunner({
      createWorker: () => workers[workers.push(fakeWorker()) - 1]!,
      workers: 4,
    });
    const program = programOf(withConstants(LANES, 3_000));

    await runner.dispatch(program, dispatchOf(2048, 2048 * 8 * 4));

    expect(workers).toHaveLength(1);
  });

  it('runs a program whose atomic orders groups on one worker', async () => {
    const workers: ReturnType<typeof fakeWorker>[] = [];
    const runner = new ComputeRunner({
      createWorker: () => workers[workers.push(fakeWorker()) - 1]!,
      workers: 4,
    });
    const program = programOf(TICKETS);

    const result = await runner.dispatch(program, dispatchOf(256, 4 + 256 * 64 * 4));

    expect(workers).toHaveLength(1);
    expect(result.reason).toContain('one worker');
    expect(words(result.bindings[0]!.buffer)[0]).toBe(256 * 64);
  });

  it('sends a program to a worker once', async () => {
    const worker = fakeWorker();
    const runner = new ComputeRunner({ createWorker: () => worker, workers: 1 });
    const program = programOf(LANES);

    await runner.dispatch(program, dispatchOf(1, 32));
    await runner.dispatch(program, dispatchOf(2, 64));

    expect(worker.requests.map((request) => request.kind)).toEqual(['program', 'dispatch', 'dispatch']);
  });

  it('forgets the oldest programs a worker holds once their tokens pass its budget', async () => {
    const worker = fakeWorker();
    const runner = new ComputeRunner({ createWorker: () => worker, workers: 1 });
    const large = () => programOf(withConstants(LANES, 6_000));

    await runner.dispatch(large(), dispatchOf(1, 32));
    await runner.dispatch(large(), dispatchOf(1, 32));

    expect(worker.requests).toContainEqual({ kind: 'forget', id: expect.any(Number) });
  });

  it('stops the workers of an aborted dispatch and rejects it', async () => {
    const worker = fakeWorker();
    const runner = new ComputeRunner({ createWorker: () => worker, workers: 1 });
    const abort = new AbortController();

    const run = runner.dispatch(programOf(LANES), dispatchOf(4, 128), { signal: abort.signal });
    await Promise.resolve();
    abort.abort();

    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.isTerminated).toBe(true);
  });

  it("keeps a later batch's write of the original value, as one run in group order does", async () => {
    const runner = new ComputeRunner({ createWorker: fakeWorker, workers: 4 });
    const program = programOf(LAST_WRITE_RESTORES);
    const dispatch = dispatchOf(2048, 4);

    const result = await runner.dispatch(program, dispatch);

    expect(result.reason).toContain('4 workers');
    expect(words(result.bindings[0]!.buffer)).toEqual([0]);
  });

  it('rejects a split dispatch that runs past its step limit in all, as one run does', async () => {
    const runner = new ComputeRunner({ createWorker: fakeWorker, workers: 4 });
    const program = programOf(STEPS_PER_LANE);
    const invocations = 2048 * 8;
    const dispatch = dispatchOf(2048, invocations * 4, invocations * 2);

    expect(() => dispatchCompute(program, dispatch)).toThrow(
      'loop passes, calls and copied or compared lanes'
    );
    await expect(runner.dispatch(program, dispatch)).rejects.toMatchObject({
      name: 'StepLimitError',
      limit: invocations * 2,
    });
  });

  it('gives each batch a share of the step limit, so the batches together spend no more than it', async () => {
    const workers: ReturnType<typeof fakeWorker>[] = [];
    const runner = new ComputeRunner({
      createWorker: () => workers[workers.push(fakeWorker()) - 1]!,
      workers: 4,
    });
    const program = programOf(STEPS_PER_LANE);
    const { steps } = dispatchCompute(program, dispatchOf(2048, 2048 * 8 * 4)).statistics;

    await runner.dispatch(program, dispatchOf(2048, 2048 * 8 * 4, steps));

    const limits = workers.flatMap((worker) =>
      worker.requests.flatMap((request) => (request.kind === 'dispatch' ? [request.dispatch.stepLimit!] : []))
    );
    expect(limits).toHaveLength(4);
    expect(limits.reduce((total, limit) => total + limit, 0)).toBeLessThanOrEqual(steps!);
  });

  it('runs a dispatch whole when one batch passes its share, so uneven work passes as one run does', async () => {
    const runner = new ComputeRunner({ createWorker: fakeWorker, workers: 4 });
    const program = programOf(FIRST_GROUP_LOOPS);
    const { steps } = dispatchCompute(program, dispatchOf(2048, 4)).statistics;

    const result = await runner.dispatch(program, dispatchOf(2048, 4, steps));

    expect(result.statistics.steps).toBe(steps);
  });

  it('starts no whole run for a dispatch aborted as a batch passes its share', async () => {
    const abort = new AbortController();
    let started = 0;
    const abortingAtStepLimit = () => {
      started++;
      return abortingAfterReply(abort, false);
    };
    const runner = new ComputeRunner({ createWorker: abortingAtStepLimit, workers: 4 });
    const program = programOf(FIRST_GROUP_LOOPS);
    const { steps } = dispatchCompute(program, dispatchOf(2048, 4)).statistics;

    const run = runner.dispatch(program, dispatchOf(2048, 4, steps), { signal: abort.signal });

    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(started).toBe(4);
  });

  it('rejects a dispatch aborted as its workers answer', async () => {
    const abort = new AbortController();
    const runner = new ComputeRunner({ createWorker: () => abortingAfterReply(abort, true), workers: 1 });

    const run = runner.dispatch(programOf(LANES), dispatchOf(4, 128), { signal: abort.signal });

    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('refuses a worker count that is not a whole number of at least one', () => {
    for (const workers of [1.5, 0, Number.NaN])
      expect(() => new ComputeRunner({ workers })).toThrow(
        `expected a whole number of workers of at least 1, found ${workers}`
      );
  });

  it('names a worker count a caller gives by its kind and length, not its contents', () => {
    const workers = 'x'.repeat(2 ** 20) as unknown as number;
    expect(() => new ComputeRunner({ workers })).toThrow(
      'expected a whole number of workers of at least 1, found a string of 1048576 characters'
    );
  });

  it('splits by the workgroup size the specialisation gives', async () => {
    const runner = new ComputeRunner({ createWorker: fakeWorker, workers: 4 });
    const program = programOf(SPECIALISED);
    const dispatch = { ...dispatchOf(64, 64 * 256 * 4), specialization: [{ id: 0, value: 256 }] };

    const result = await runner.dispatch(program, dispatch);

    expect(result.statistics.invocations).toBe(64 * 256);
    expect(result.reason).toContain('4 workers');
  });

  it('sends the workers only the first and last value of each constant the program declares', async () => {
    const workers: ReturnType<typeof fakeWorker>[] = [];
    const runner = new ComputeRunner({
      createWorker: () => workers[workers.push(fakeWorker()) - 1]!,
      workers: 1,
    });
    const specialization = [
      { id: 0, value: 64 },
      { id: 7, value: 1 },
      { id: 0, value: 256 },
    ];

    await runner.dispatch(programOf(SPECIALISED), { ...dispatchOf(1, 256 * 4), specialization });

    const sent = workers[0]!.requests.flatMap((request) =>
      request.kind === 'dispatch' ? [request.dispatch.specialization] : []
    );
    expect(sent).toEqual([
      [
        { id: 0, value: 64 },
        { id: 0, value: 256 },
      ],
    ]);
  });

  it('sends the workers only the first binding at each slot the program declares', async () => {
    const workers: ReturnType<typeof fakeWorker>[] = [];
    const runner = new ComputeRunner({
      createWorker: () => workers[workers.push(fakeWorker()) - 1]!,
      workers: 1,
    });
    const first = new ArrayBuffer(8 * 4);
    const bindings = [
      { set: 3, binding: 9, buffer: new ArrayBuffer(4) },
      { set: 0, binding: 0, buffer: first },
      { set: 0, binding: 0, buffer: new ArrayBuffer(8 * 4) },
    ];

    await runner.dispatch(programOf(LANES), { groups: [1, 1, 1], bindings });

    const sent = workers[0]!.requests.flatMap((request) =>
      request.kind === 'dispatch' ? [request.dispatch.bindings] : []
    );
    expect(sent).toEqual([[{ set: 0, binding: 0, buffer: first }]]);
  });

  it('runs with the first of two bindings at one slot, as Godot does', () => {
    const bindings = [
      { set: 0, binding: 0, buffer: new ArrayBuffer(8 * 4) },
      { set: 0, binding: 0, buffer: new ArrayBuffer(4) },
    ];

    const result = dispatchCompute(programOf(LANES), { groups: [1, 1, 1], bindings });

    expect(result.bindings.map((binding) => binding.buffer?.byteLength)).toEqual([8 * 4]);
  });

  it('rejects a runaway loop with the step limit the worker hit', async () => {
    const runner = new ComputeRunner({ createWorker: fakeWorker, workers: 1 });

    const run = runner.dispatch(programOf(RUNAWAY), dispatchOf(1, 4, 1_000));

    await expect(run).rejects.toMatchObject({ name: 'StepLimitError', limit: 1_000 });
  });

  it('rejects a dispatch whose binding is missing before any work', async () => {
    const runner = new ComputeRunner({ createWorker: fakeWorker });

    const run = runner.dispatch(programOf(LANES), { groups: [1, 1, 1], bindings: [] });

    await expect(run).rejects.toMatchObject({ name: 'ComputeDispatchError' });
  });

  it('frees what the GPU path keeps when it is released', () => {
    const gpu = { reasonAgainst: () => undefined, run: vi.fn(), release: vi.fn() };
    new ComputeRunner({ gpu }).release();
    expect(gpu.release).toHaveBeenCalledOnce();
  });

  it('gives a program the GPU path runs whole to it', async () => {
    const program = programOf(LANES);
    const gpuResult = {
      ...dispatchCompute(program, dispatchOf(1, 32)),
      path: 'webgl2' as const,
      reason: 'drawn',
    };
    const gpu = { reasonAgainst: () => undefined, run: vi.fn(async () => gpuResult) };
    const runner = new ComputeRunner({ gpu });

    const result = await runner.dispatch(program, dispatchOf(1, 32));

    expect(result.path).toBe('webgl2');
    expect(gpu.run).toHaveBeenCalledOnce();
  });

  it('runs a program the GPU path cannot run whole on the CPU, saying why', async () => {
    const gpu = { reasonAgainst: () => 'a buffer', run: vi.fn() };
    const runner = new ComputeRunner({ gpu });

    const result = await runner.dispatch(programOf(LANES), dispatchOf(1, 32));

    expect(result.path).toBe('cpu');
    expect(result.reason).toContain('not WebGL2: a buffer');
    expect(gpu.run).not.toHaveBeenCalled();
  });

  it('runs a program on the CPU when its GPU run fails, saying how it failed', async () => {
    const gpu = {
      reasonAgainst: () => undefined,
      run: vi.fn(async () => {
        throw new Error('a shader error');
      }),
    };
    const runner = new ComputeRunner({ gpu });

    const result = await runner.dispatch(programOf(LANES), dispatchOf(1, 32));

    expect(result.path).toBe('cpu');
    expect(result.reason).toContain('not WebGL2: its run failed: a shader error');
  });

  it('starts no CPU run for a dispatch aborted while its GPU run fails', async () => {
    const abort = new AbortController();
    const gpu = {
      reasonAgainst: () => undefined,
      run: vi.fn(async () => {
        abort.abort();
        throw new Error('a shader error');
      }),
    };
    const worker = fakeWorker();
    const runner = new ComputeRunner({ gpu, createWorker: () => worker, workers: 1 });

    const run = runner.dispatch(programOf(LANES), dispatchOf(1, 32), { signal: abort.signal });

    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.requests).toEqual([]);
  });

  it('rejects a dispatch aborted while its GPU run succeeds', async () => {
    const program = programOf(LANES);
    const abort = new AbortController();
    const gpuResult = {
      ...dispatchCompute(program, dispatchOf(1, 32)),
      path: 'webgl2' as const,
      reason: 'drawn',
    };
    const gpu = {
      reasonAgainst: () => undefined,
      run: vi.fn(async () => {
        abort.abort();
        return gpuResult;
      }),
    };
    const runner = new ComputeRunner({ gpu });

    const run = runner.dispatch(program, dispatchOf(1, 32), { signal: abort.signal });

    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects a dispatch, and runs nothing in this thread, when no worker starts', async () => {
    const runner = new ComputeRunner({
      createWorker: () => {
        throw new Error('no workers here');
      },
    });

    await expect(runner.dispatch(programOf(LANES), dispatchOf(1, 32))).rejects.toThrow(
      'expected the compute worker, got Error: no workers here'
    );
  });

  it('rejects a dispatch, and runs nothing in this thread, when a worker fails to load', async () => {
    const worker = fakeWorker();
    worker.isSilent = true;
    const runner = new ComputeRunner({ createWorker: () => worker });

    const run = runner.dispatch(programOf(LANES), dispatchOf(1, 32));
    run.catch(() => undefined);
    await vi.waitFor(() => expect(worker.requests).toHaveLength(2));
    worker.raiseError('the script failed to load');

    await expect(run).rejects.toThrow('expected the compute worker, got the script failed to load');
    expect(worker.isTerminated).toBe(true);
  });

  it('runs in this thread when the runner has no worker factory', async () => {
    const result = await new ComputeRunner().dispatch(programOf(LANES), dispatchOf(1, 32));

    expect(result.path).toBe('cpu');
    expect(words(result.bindings[0]!.buffer)[0]).toBe(7 * 3 + 1);
  });

  it('rejects the job of a worker that raises an error after it answered, and runs it nowhere else', async () => {
    const workers: FakeWorker[] = [];
    const runner = new ComputeRunner({
      createWorker: () => workers[workers.push(fakeWorker()) - 1]!,
      workers: 1,
    });
    const program = programOf(LANES);
    await runner.dispatch(program, dispatchOf(1, 32));

    workers[0]!.isSilent = true;
    const run = runner.dispatch(program, dispatchOf(1, 32));
    run.catch(() => undefined);
    await vi.waitFor(() =>
      expect(workers[0]!.requests.filter(({ kind }) => kind === 'dispatch')).toHaveLength(2)
    );
    workers[0]!.raiseError('out of memory');

    await expect(run).rejects.toThrow('out of memory');
    const next = await runner.dispatch(program, dispatchOf(1, 32));
    expect(next.path).toBe('cpu workers');
    expect(workers).toHaveLength(2);
  });
});
