import { describe, expect, it } from 'vitest';
import { ComputeDispatchError } from '../checkDispatch.js';
import { StepLimitError } from '../cpu/frame.js';
import type { GroupsResult } from '../dispatchCompute.js';
import { receivedError, repliedBuffers, sentError } from './computeProtocol.js';

const POSITION = { file: 'worker.glsl', line: 7, column: 3 };

const resultOf = (bindings: GroupsResult['bindings'], writes?: GroupsResult['writes']): GroupsResult => ({
  bindings,
  statistics: { groups: 1, invocations: 1, steps: 1 },
  invalidAccesses: 0,
  ...(writes ? { writes } : {}),
});

describe('sentError', () => {
  it('keeps the limit and position of a step limit error', () => {
    expect(sentError(new StepLimitError(50, POSITION))).toMatchObject({
      name: 'StepLimitError',
      limit: 50,
      position: POSITION,
    });
  });

  it('keeps the problems of a dispatch error', () => {
    expect(sentError(new ComputeDispatchError(['a', 'b']))).toMatchObject({
      name: 'ComputeDispatchError',
      problems: ['a', 'b'],
    });
  });

  it('keeps the name and message of another error', () => {
    expect(sentError(new RangeError('out of range'))).toEqual({
      name: 'RangeError',
      message: 'out of range',
    });
  });

  it('names a thrown value that is no error as an Error with its text', () => {
    expect(sentError('plain text')).toEqual({ name: 'Error', message: 'plain text' });
  });
});

describe('receivedError', () => {
  it('raises a step limit error again with its limit and position', () => {
    const error = receivedError(sentError(new StepLimitError(50, POSITION)));
    expect(error).toBeInstanceOf(StepLimitError);
    expect(error).toMatchObject({ limit: 50, position: POSITION });
  });

  it('raises a dispatch error again with its problems', () => {
    const error = receivedError(sentError(new ComputeDispatchError(['a', 'b'])));
    expect(error).toBeInstanceOf(ComputeDispatchError);
    expect((error as ComputeDispatchError).problems).toEqual(['a', 'b']);
  });

  it('raises any other error as a plain error under its name', () => {
    const error = receivedError({ name: 'RangeError', message: 'out of range' });
    expect(error.constructor).toBe(Error);
    expect(error).toMatchObject({ name: 'RangeError', message: 'out of range' });
  });
});

describe('repliedBuffers', () => {
  const image = (bytes: ArrayBuffer) => ({ width: 1, height: 1, format: 'DATA_FORMAT_R8_UNORM', bytes });

  it('lists the buffer, image and image-array bytes of each binding', () => {
    const buffer = new ArrayBuffer(1);
    const single = new ArrayBuffer(2);
    const first = new ArrayBuffer(3);
    const second = new ArrayBuffer(4);
    const output = resultOf([
      { set: 0, binding: 0, buffer },
      { set: 0, binding: 1, image: image(single) },
      { set: 0, binding: 2, images: [image(first), image(second)] },
    ]);
    expect(repliedBuffers(output)).toEqual([buffer, single, first, second]);
  });

  it('lists a buffer shared by two bindings once', () => {
    const shared = new ArrayBuffer(1);
    const output = resultOf([
      { set: 0, binding: 0, buffer: shared },
      { set: 0, binding: 1, buffer: shared },
    ]);
    expect(repliedBuffers(output)).toEqual([shared]);
  });

  it('adds the write masks, leaving out a slot that stores nothing', () => {
    const buffer = new ArrayBuffer(1);
    const mask = new ArrayBuffer(1);
    const output = resultOf([{ set: 0, binding: 0, buffer }], [[mask], [undefined]]);
    expect(repliedBuffers(output)).toEqual([buffer, mask]);
  });

  it('lists nothing for a sampler or no binding', () => {
    expect(repliedBuffers(resultOf([]))).toEqual([]);
    expect(
      repliedBuffers(resultOf([{ set: 0, binding: 0, sampler: { filter: 'nearest', repeat: 'clamp' } }]))
    ).toEqual([]);
  });
});
