import type { TracedJobInput, TracedJobName, TracedJobOutput } from './importSteps';

type JobBuffers = {
  [Name in TracedJobName]: {
    input(input: TracedJobInput<Name>): number;
    output(output: TracedJobOutput<Name>): ArrayBufferLike[];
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
  'mesh-lods': {
    input: ({ surface }) => arrayBytes(Object.values(surface)),
    output: (lods) => lods.map(({ indices }) => indices.buffer),
  },
  'occluder-bvh': {
    input: ({ vertices, indices, transform }) => arrayBytes([vertices, indices, transform]),
    output: ({ corners, bounds, links }) => [corners.buffer, bounds.buffer, links.buffer],
  },
  'padded-atlas': {
    input: ({ pixels }) => pixels.data.buffer.byteLength,
    output: ({ data }) => [data.buffer],
  },
};

/** The bytes of the typed arrays among `values`. */
function arrayBytes(values: readonly unknown[]): number {
  let bytes = 0;
  for (const value of values) if (ArrayBuffer.isView(value)) bytes += value.byteLength;
  return bytes;
}
