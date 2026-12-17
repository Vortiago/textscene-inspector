import { describe, expect, it } from 'vitest';
import { withOwnBytes } from './ownBytes.js';

const image = { width: 1, height: 1, format: 'DATA_FORMAT_R32_SFLOAT', bytes: new Float32Array([7]).buffer };

describe('withOwnBytes', () => {
  it('gives an image its own copy of the texels', () => {
    const own = withOwnBytes({ set: 0, binding: 0, image });
    expect([own.image!.bytes !== image.bytes, new Float32Array(own.image!.bytes)[0]]).toEqual([true, 7]);
  });

  it('gives each image of an array its own copy of the texels', () => {
    const own = withOwnBytes({ set: 0, binding: 0, images: [image] });
    expect(own.images![0]!.bytes).not.toBe(image.bytes);
  });

  it('keeps a binding that carries no bytes', () => {
    const sampler = { filter: 'linear', repeat: 'clamp' } as const;
    expect(withOwnBytes({ set: 0, binding: 1, sampler })).toEqual({ set: 0, binding: 1, sampler });
  });
});
