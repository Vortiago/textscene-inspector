import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import type { ComputeDispatch } from '../dispatchTypes.js';
import type { ComputeReply, ComputeRequest } from './computeProtocol.js';
import { installComputeWorker } from './computeWorkerEntry.js';

const TEXT = `#version 450
layout(local_size_x = 2) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
void main() { result.values[gl_GlobalInvocationID.x] = 7u; }
`;

const PROGRAM_ID = 3;

function programOf() {
  const { program, refusal } = compileComputeStage({ path: 'worker.glsl', text: TEXT });
  if (!program) throw new Error(refusal.message);
  return program;
}

const dispatch: ComputeDispatch = {
  groups: [1, 1, 1],
  bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(8) }],
};

function installedWorker() {
  const replies: { reply: ComputeReply; transfer: Transferable[] }[] = [];
  let listener: ((event: { data: ComputeRequest }) => void) | undefined;
  installComputeWorker({
    addEventListener: (_type, handler) => (listener = handler),
    postMessage: (reply, transfer) => replies.push({ reply, transfer }),
  });
  const send = (data: ComputeRequest) => listener!({ data });
  return { replies, send };
}

const dispatchRequest = (job: number, program = PROGRAM_ID): ComputeRequest => ({
  kind: 'dispatch',
  job,
  program,
  dispatch,
  range: { first: 0, end: 1 },
  recordsWrites: false,
});

describe('installComputeWorker', () => {
  it('sends no reply for a program it keeps', () => {
    const { replies, send } = installedWorker();
    send({ kind: 'program', id: PROGRAM_ID, program: programOf() });
    expect(replies).toEqual([]);
  });

  it('runs a dispatch on a kept program and replies with the job and the bytes it wrote', () => {
    const { replies, send } = installedWorker();
    send({ kind: 'program', id: PROGRAM_ID, program: programOf() });
    send(dispatchRequest(11));
    const { reply } = replies[0]!;
    expect(reply).toMatchObject({ job: 11, ok: true });
    if (!reply.ok) throw new Error(reply.error.message);
    expect([...new Uint32Array(reply.output.bindings[0]!.buffer!)]).toEqual([7, 7]);
  });

  it('hands over the buffers of an answer instead of copying them', () => {
    const { replies, send } = installedWorker();
    send({ kind: 'program', id: PROGRAM_ID, program: programOf() });
    send(dispatchRequest(1));
    expect(replies[0]!.transfer).toHaveLength(1);
  });

  it('replies with an error for a program it was never sent', () => {
    const { replies, send } = installedWorker();
    send(dispatchRequest(2));
    expect(replies[0]!.reply).toMatchObject({
      job: 2,
      ok: false,
      error: { message: 'expected program 3 on the worker, found none' },
    });
    expect(replies[0]!.transfer).toEqual([]);
  });

  it('replies with an error for a program it has forgotten', () => {
    const { replies, send } = installedWorker();
    send({ kind: 'program', id: PROGRAM_ID, program: programOf() });
    send({ kind: 'forget', id: PROGRAM_ID });
    send(dispatchRequest(4));
    expect(replies[0]!.reply).toMatchObject({ job: 4, ok: false });
  });

  it('replies with the error a failing dispatch throws, and goes on to answer the next', () => {
    const { replies, send } = installedWorker();
    send({ kind: 'program', id: PROGRAM_ID, program: programOf() });
    send({ ...dispatchRequest(5), dispatch: { ...dispatch, stepLimit: 1 } } as ComputeRequest);
    send(dispatchRequest(6));
    expect(replies.map(({ reply }) => [reply.job, reply.ok])).toEqual([
      [5, false],
      [6, true],
    ]);
    const failure = replies[0]!.reply;
    expect(!failure.ok && failure.error.name).toBe('StepLimitError');
  });
});
