import type { ComputeBinding, ComputeImage } from '../dispatchTypes.js';

const imageOver = (image: ComputeImage): ComputeImage => ({ ...image, bytes: image.bytes.slice(0) });

/** `binding` over its own copy of each byte it carries: a result shares no buffer with the input. */
export function withOwnBytes(binding: ComputeBinding): ComputeBinding {
  return {
    ...binding,
    ...(binding.buffer && { buffer: binding.buffer.slice(0) }),
    ...(binding.image && { image: imageOver(binding.image) }),
    ...(binding.images && { images: binding.images.map(imageOver) }),
  };
}
