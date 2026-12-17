import type { SamplerSettings } from './cpu/images.js';
import type { ComputeBinding, ComputeDispatch, ComputeImage, SpecializationValue } from './dispatchTypes.js';

/** Whether `value` has fields to read: anything else stays as given, for the check to refuse. */
export const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** `source` with only the `keys` it sets: a worker clones every field, counted or not. */
function picked<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  if (!isObject(source)) return source;
  const kept = {} as Pick<T, K>;
  for (const key of keys) if (source[key] !== undefined) kept[key] = source[key];
  return kept;
}

/** The three counts alone, as a worker clones an array's other fields; another shape stays for the check. */
const countsOf = <T extends readonly number[]>(counts: T): T =>
  Array.isArray(counts) && counts.length === 3 ? ([counts[0], counts[1], counts[2]] as unknown as T) : counts;

/** The entry's id and value alone, for each entry a dispatch keeps. */
export const specializationOf = (entry: SpecializationValue): SpecializationValue =>
  picked(entry, ['id', 'value']);

const samplerOf = (sampler: SamplerSettings): SamplerSettings => picked(sampler, ['filter', 'repeat']);

function imageOf(image: ComputeImage): ComputeImage {
  if (!isObject(image)) return image;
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
  const isCounted = Array.isArray(images) && images.length === (count ?? 1);
  return {
    set: binding.set,
    binding: binding.binding,
    ...(payloads.has('buffer') && buffer && { buffer }),
    ...(payloads.has('image') && image && { image: imageOf(image) }),
    ...(payloads.has('images') && images && { images: isCounted ? images.map(imageOf) : images }),
    ...(payloads.has('sampler') && sampler && { sampler: samplerOf(sampler) }),
  };
}

/** `dispatch` with only its declared fields; `declaredDispatch` trims its bindings and specialization. */
export function canonicalDispatch(dispatch: ComputeDispatch): ComputeDispatch {
  const { trace } = dispatch;
  const kept = picked(dispatch, ['pushConstant', 'specialization', 'stepLimit']);
  return {
    ...kept,
    groups: countsOf(dispatch.groups),
    bindings: dispatch.bindings,
    ...(trace && { trace: { group: countsOf(trace.group), lane: trace.lane } }),
  };
}
