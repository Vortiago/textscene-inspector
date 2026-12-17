import { describe, expect, it } from 'vitest';
import {
  BoundImage,
  DEFAULT_SAMPLER,
  formatOfName,
  formatOfQualifier,
  isFormatQualifier,
  type ImageFormat,
  type SamplerSettings,
} from './images.js';

const formatNamed = (name: string): ImageFormat => {
  const format = formatOfName(name);
  if (!format) throw new Error(`expected the format ${name}`);
  return format;
};

/** A `width` by `height` image of one layer in the format named `name`, all bytes zero. */
function imageOf(name: string, width = 2, height = 1, samples = 1): BoundImage {
  const format = formatNamed(name);
  const bytes = new ArrayBuffer(width * height * samples * format.channels * format.channelBytes);
  return new BoundImage(bytes, format, width, height, 1, DEFAULT_SAMPLER, samples);
}

describe('formatOfQualifier', () => {
  it('gives the Godot format of a layout qualifier', () => {
    expect(formatOfQualifier('rgba8')).toMatchObject({
      name: 'DATA_FORMAT_R8G8B8A8_UNORM',
      channels: 4,
      channelBytes: 1,
      encoding: 'unorm',
    });
  });

  it('gives nothing for a packed qualifier this port does not hold', () => {
    expect(formatOfQualifier('rgb10_a2')).toBeUndefined();
  });

  it('gives nothing for a word that is no qualifier, an inherited property name included', () => {
    expect(formatOfQualifier('toString')).toBeUndefined();
    expect(formatOfQualifier('')).toBeUndefined();
  });
});

describe('isFormatQualifier', () => {
  it('holds a qualifier this port reads and writes', () => {
    expect(isFormatQualifier('r32f')).toBe(true);
  });

  it('holds a packed qualifier of GLSL, though this port does not read it yet', () => {
    expect(isFormatQualifier('r11f_g11f_b10f')).toBe(true);
    expect(isFormatQualifier('rgb10_a2ui')).toBe(true);
  });

  it('refuses a word that is no format qualifier', () => {
    expect(isFormatQualifier('std430')).toBe(false);
    expect(isFormatQualifier('constructor')).toBe(false);
  });
});

describe('formatOfName', () => {
  it('gives the format of a Godot DataFormat name', () => {
    expect(formatOfName('DATA_FORMAT_R16G16_SFLOAT')).toMatchObject({ channels: 2, encoding: 'half' });
  });

  it('gives the depth format that no qualifier names', () => {
    expect(formatOfName('DATA_FORMAT_D32_SFLOAT')).toMatchObject({ channels: 1, encoding: 'float' });
  });

  it('gives nothing for a name this port does not hold', () => {
    expect(formatOfName('DATA_FORMAT_UNDEFINED')).toBeUndefined();
  });
});

describe('BoundImage', () => {
  it('stores a float texel and loads it back', () => {
    const image = imageOf('DATA_FORMAT_R32G32_SFLOAT');
    image.store(1, 0, 0, [1.5, -2]);
    expect(image.load(1, 0, 0)).toEqual([1.5, -2, 0, 1]);
  });

  it('fills the channels a format lacks as GLSL does: 0, 0, 1', () => {
    expect(imageOf('DATA_FORMAT_R32_SFLOAT').load(0, 0, 0)).toEqual([0, 0, 0, 1]);
  });

  it('stores a unorm texel clamped to [0, 1] and rounded to the nearest step', () => {
    const image = imageOf('DATA_FORMAT_R8_UNORM');
    image.store(0, 0, 0, [2]);
    image.store(1, 0, 0, [0.5]);
    expect(image.load(0, 0, 0)[0]).toBe(1);
    expect(image.load(1, 0, 0)[0]).toBe(Math.fround(128 / 255));
  });

  it('stores a snorm texel clamped to [-1, 1]', () => {
    const image = imageOf('DATA_FORMAT_R8_SNORM');
    image.store(0, 0, 0, [-3]);
    expect(image.load(0, 0, 0)[0]).toBe(-1);
  });

  it('keeps the low bits of an integer written to a narrower channel', () => {
    const image = imageOf('DATA_FORMAT_R8_UINT');
    image.store(0, 0, 0, [0x1ff]);
    expect(image.load(0, 0, 0)[0]).toBe(0xff);
  });

  it('reads a signed integer channel as negative', () => {
    const image = imageOf('DATA_FORMAT_R16_SINT');
    image.store(0, 0, 0, [-5]);
    expect(image.load(0, 0, 0)[0]).toBe(-5);
  });

  it('rounds a half-float channel to the nearest half', () => {
    const image = imageOf('DATA_FORMAT_R16_SFLOAT');
    image.store(0, 0, 0, [1 + 2 ** -12]);
    expect(image.load(0, 0, 0)[0]).toBe(1);
  });

  it('keeps the samples of one texel one after the other', () => {
    const image = imageOf('DATA_FORMAT_R32_UINT', 1, 1, 2);
    image.store(0, 0, 0, [7], 1);
    expect(image.load(0, 0, 0, 0)[0]).toBe(0);
    expect(image.load(0, 0, 0, 1)[0]).toBe(7);
  });

  it('loads into an array at the offset it is given', () => {
    const image = imageOf('DATA_FORMAT_R32_UINT');
    image.store(0, 0, 0, [9]);
    const out = [0, 0, 0, 0, 0];
    image.loadInto(0, 0, 0, out, 1);
    expect(out).toEqual([0, 9, 0, 0, 1]);
  });

  describe('contains', () => {
    const image = imageOf('DATA_FORMAT_R32_UINT', 2, 3, 2);

    it('holds the corners of the image', () => {
      expect(image.contains(0, 0, 0)).toBe(true);
      expect(image.contains(1, 2, 0, 1)).toBe(true);
    });

    it('refuses a texel one past an edge or below zero', () => {
      expect(image.contains(2, 0, 0)).toBe(false);
      expect(image.contains(0, 3, 0)).toBe(false);
      expect(image.contains(0, 0, 1)).toBe(false);
      expect(image.contains(-1, 0, 0)).toBe(false);
    });

    it('refuses a sample the image does not hold', () => {
      expect(image.contains(0, 0, 0, 2)).toBe(false);
      expect(image.contains(0, 0, 0, -1)).toBe(false);
    });
  });

  describe('recordWrites', () => {
    it('marks the bytes of each channel a store reaches', () => {
      const image = imageOf('DATA_FORMAT_R16G16_UINT');
      image.recordWrites();
      image.store(1, 0, 0, [1, 2]);
      expect([...image.written!]).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    });

    it('leaves no record before it is called', () => {
      const image = imageOf('DATA_FORMAT_R16G16_UINT');
      image.store(0, 0, 0, [1, 2]);
      expect(image.written).toBeUndefined();
    });
  });

  describe('empty', () => {
    it('is an image of no texels in the same format and sampler, which contains no texel', () => {
      const image = imageOf('DATA_FORMAT_R32_UINT');
      expect(image.empty).toMatchObject({ width: 0, height: 0, depth: 0, format: image.format });
      expect(image.empty.contains(0, 0, 0)).toBe(false);
    });

    it('is built once', () => {
      const image = imageOf('DATA_FORMAT_R32_UINT');
      expect(image.empty).toBe(image.empty);
    });
  });

  describe('sampledWith', () => {
    const linear: SamplerSettings = { filter: 'linear', repeat: 'repeat' };

    it('reads the same bytes through the sampler it is given', () => {
      const image = imageOf('DATA_FORMAT_R32_UINT');
      image.store(0, 0, 0, [4]);
      const sampled = image.sampledWith(linear);
      expect(sampled.sampler).toBe(linear);
      expect(sampled.load(0, 0, 0)[0]).toBe(4);
    });

    it('sees a store made through the original image', () => {
      const image = imageOf('DATA_FORMAT_R32_UINT');
      const sampled = image.sampledWith(linear);
      image.store(1, 0, 0, [8]);
      expect(sampled.load(1, 0, 0)[0]).toBe(8);
    });

    it('gives one image for one sampler', () => {
      const image = imageOf('DATA_FORMAT_R32_UINT');
      expect(image.sampledWith(linear)).toBe(image.sampledWith(linear));
      expect(image.sampledWith({ ...linear })).not.toBe(image.sampledWith(linear));
    });
  });
});
