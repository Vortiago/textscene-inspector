import type { WorkerJobInput, WorkerJobName, WorkerJobOutput } from './jobs';

type JobBuffers = {
  [Name in WorkerJobName]: {
    input(input: WorkerJobInput<Name>): number;
    output(output: WorkerJobOutput<Name>): ArrayBufferLike[];
  };
};

/** @canonical the owner retains its input for retry while structured clone copies the backing store */
export function jobBufferBytes(inputBytes: number, outputBytes: number | null): number {
  return 2 * inputBytes + (outputBytes ?? 0);
}

/** @canonical the binary backing stores of every procedural job, including whole stores behind subarrays */
export const jobBuffers: JobBuffers = {
  'noise-texture-2d': {
    input: () => 0,
    output: ({ levels }) => levels.map(({ data }) => data.buffer),
  },
  'noise-texture-3d': {
    input: () => 0,
    output: ({ texels }) => [texels.buffer],
  },
  'padded-atlas': {
    input: ({ pixels }) => pixels.data.buffer.byteLength,
    output: ({ data }) => [data.buffer],
  },
};
