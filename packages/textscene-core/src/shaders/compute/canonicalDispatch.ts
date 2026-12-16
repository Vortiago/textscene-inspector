import type { SamplerSettings } from './cpu/images.js';
import type { ComputeBinding, ComputeDispatch, ComputeImage, SpecializationValue } from './dispatchTypes.js';

/** `source` with only the `keys` it sets: a worker clones every field, counted or not. */
function picked<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  const kept = {} as Pick<T, K>;
  for (const key of keys) if (source[key] !== undefined) kept[key] = source[key];
  return kept;
}

/** The counts alone, as a worker clones an array's other fields too; a non-array stays for the check. */
const countsOf = <T extends readonly number[]>(counts: T): T =>
  Array.isArray(counts) ? ([...counts] as unknown as T) : counts;

const specializationOf = (entry: SpecializationValue): SpecializationValue => picked(entry, ['id', 'value']);

const samplerOf = (sampler: SamplerSettings): SamplerSettings => picked(sampler, ['filter', 'repeat']);

function imageOf(image: ComputeImage): ComputeImage {
  const kept = picked(image, ['width', 'height', 'depth', 'format', 'bytes', 'samples']);
  return image.sampler ? { ...kept, sampler: samplerOf(image.sampler) } : kept;
}

/** A field of a binding that carries what a resource reads. */
export type Payload = 'buffer' | 'image' | 'images' | 'sampler';

/** `binding` with the declared fields of each payload its slot reads; a miscounted image array stays. */
export function canonicalBinding(
  binding: ComputeBinding,
  payloads: ReadonlySet<Payload>,
  count: number | undefined
): ComputeBinding {
  const { buffer, image, images, sampler } = binding;
  const isCounted = images?.length === (count ?? 1);
  return {
    set: binding.set,
    binding: binding.binding,
    ...(payloads.has('buffer') && buffer && { buffer }),
    ...(payloads.has('image') && image && { image: imageOf(image) }),
    ...(payloads.has('images') && images && { images: isCounted ? images.map(imageOf) : images }),
    ...(payloads.has('sampler') && sampler && { sampler: samplerOf(sampler) }),
  };
}

/** `dispatch` with only the fields its type declares; `declaredDispatch` trims the bindings it keeps. */
export function canonicalDispatch(dispatch: ComputeDispatch): ComputeDispatch {
  const { trace, specialization } = dispatch;
  const kept = picked(dispatch, ['pushConstant', 'stepLimit']);
  return {
    ...kept,
    groups: countsOf(dispatch.groups),
    bindings: dispatch.bindings,
    ...(specialization && { specialization: specialization.map(specializationOf) }),
    ...(trace && { trace: { group: countsOf(trace.group), lane: trace.lane } }),
  };
}
