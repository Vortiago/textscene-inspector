import { seamlessSource } from '../resources/noise/image/noiseImage';
import { lowerLevelSizes, RGBA_BYTES } from '../resources/processing/mipChain';
import { paddedAtlasSize } from '../resources/tileset/paddedAtlas';
import { jobBufferBytes, jobBuffers } from './jobBuffers';
import type { WorkerJobInput, WorkerJobName } from './jobs';

interface Cost {
  texels: number;
  bytes: number;
}

type JobCosts = { [Name in WorkerJobName]: (input: WorkerJobInput<Name>) => Cost };

function sourceSize(tex: WorkerJobInput<'noise-texture-2d' | 'noise-texture-3d'>['tex'], size: number) {
  return tex.seamless ? seamlessSource(size, tex.seamlessBlendSkirt) : size;
}

function fieldCost({ tex, colorRamp }: WorkerJobInput<'noise-texture-2d' | 'noise-texture-3d'>) {
  const { width, height, seamless, normalize } = tex;
  const srcWidth = sourceSize(tex, width);
  const srcDepth = 'depth' in tex ? sourceSize(tex, tex.depth) : 1;
  const texels = srcWidth * sourceSize(tex, height) * srcDepth;
  let bytes = texels * (1 + (normalize ? Float32Array.BYTES_PER_ELEMENT : 0));
  // Count every backing store through transfer, even if the collector can reclaim earlier intermediates.
  if (seamless) bytes += srcDepth * (width * height + srcWidth - width);
  if (colorRamp) bytes += 256 * RGBA_BYTES;
  if ('depth' in tex) {
    const depth = tex.depth === 1 ? srcDepth : tex.depth;
    if (seamless) bytes += width * height * (depth + srcDepth - tex.depth);
    if (colorRamp) bytes += width * height * depth;
  } else {
    bytes += width * height * RGBA_BYTES * (tex.asNormalMap && colorRamp ? 2 : 1);
    for (const level of lowerLevelSizes(tex)) bytes += level.width * level.height * RGBA_BYTES;
  }
  return { bytes, texels };
}

/** @canonical conservative in-flight pixel storage and work estimates for each procedural job */
export const jobCost: JobCosts = {
  'noise-texture-2d': fieldCost,
  'noise-texture-3d': fieldCost,
  'occluder-bvh': (input) => {
    const triangles = Math.floor(input.indices.length / 3);
    // The sorted corners, two node slots per triangle, and the build's own corners, boxes and centres.
    const output = triangles * (2 * 9 * 4 + 2 * (6 * 4 + 2 * 4) + (6 + 3) * 4 + 4);
    const bytes = jobBufferBytes(jobBuffers['occluder-bvh'].input(input), output);
    return { texels: triangles, bytes };
  },
  'padded-atlas': (input) => {
    const { width, height } = paddedAtlasSize(input.layout, input.layout.textureSize);
    const texels = width * height;
    const output = texels * RGBA_BYTES * input.pixels.data.BYTES_PER_ELEMENT;
    const bytes = jobBufferBytes(jobBuffers['padded-atlas'].input(input), output);
    return { texels, bytes };
  },
};
