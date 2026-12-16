import type { SamplerSettings } from './cpu/images.js';
import type { ComputeBinding, ComputeDispatch, ComputeImage } from './dispatchTypes.js';

/** `source` with only the `keys` it sets: a worker clones every field, counted or not. */
function picked<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  const kept = {} as Pick<T, K>;
  for (const key of keys) if (source[key] !== undefined) kept[key] = source[key];
  return kept;
}

const samplerOf = (sampler: SamplerSettings): SamplerSettings => picked(sampler, ['filter', 'repeat']);

function imageOf(image: ComputeImage): ComputeImage {
  const kept = picked(image, ['width', 'height', 'depth', 'format', 'bytes', 'samples']);
  return image.sampler ? { ...kept, sampler: samplerOf(image.sampler) } : kept;
}

function bindingOf(binding: ComputeBinding): ComputeBinding {
  const { buffer, image, images, sampler } = binding;
  return {
    set: binding.set,
    binding: binding.binding,
    ...(buffer && { buffer }),
    ...(image && { image: imageOf(image) }),
    ...(images && { images: images.map(imageOf) }),
    ...(sampler && { sampler: samplerOf(sampler) }),
  };
}

/** `dispatch` with only the fields its types declare, so the bytes a check counts are all a run copies. */
export function canonicalDispatch(dispatch: ComputeDispatch): ComputeDispatch {
  const { trace } = dispatch;
  const kept = picked(dispatch, ['groups', 'pushConstant', 'specialization', 'stepLimit']);
  return {
    ...kept,
    bindings: dispatch.bindings.map(bindingOf),
    ...(trace && { trace: picked(trace, ['group', 'lane']) }),
  };
}
