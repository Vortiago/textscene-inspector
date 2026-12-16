import { describe, expect, it } from 'vitest';
import { withGodotExtent } from './imageExtent.js';

const IMAGE = { width: 2, height: 2, format: 'DATA_FORMAT_R8_UNORM', bytes: new ArrayBuffer(4) };

describe('withGodotExtent', () => {
  it('sizes each image of an array as Godot sizes a 1D texture', () => {
    const binding = { set: 0, binding: 0, images: [IMAGE] };
    expect(withGodotExtent(binding, { type: 'sampler1D', count: 1 }).images![0]!.height).toBe(1);
  });

  it('leaves an image list of the wrong length as given, for the dispatch check to refuse', () => {
    const binding = { set: 0, binding: 0, images: [IMAGE, IMAGE, IMAGE] };
    expect(withGodotExtent(binding, { type: 'sampler1D', count: 1 })).toBe(binding);
  });
});
