import { halfToFloat, roundToHalf } from '../../../godot/math/halfFloat.js';
import { toUint16, toUint32, toUint8 } from '../../../godot/variant/intWidth.js';
import { roundEven } from '../../language/glslangCalls.js';

/** How a texel's channels lie in bytes. */
type Encoding = 'float' | 'half' | 'uint' | 'sint' | 'unorm' | 'snorm';

/** One format: its channel count, how each channel is held, and the bytes of one channel. */
export interface ImageFormat {
  /** Godot's `RenderingDevice.DataFormat` name. */
  readonly name: string;
  readonly channels: number;
  readonly encoding: Encoding;
  readonly channelBytes: number;
}

const format = (name: string, channels: number, encoding: Encoding, channelBytes: number): ImageFormat => ({
  name,
  channels,
  encoding,
  channelBytes,
});

/** The image formats of GLSL's layout qualifiers this port reads and writes (GLSL 4.60, 4.4.7). */
const FORMATS_BY_QUALIFIER: Readonly<Record<string, ImageFormat>> = {
  r32f: format('DATA_FORMAT_R32_SFLOAT', 1, 'float', 4),
  rg32f: format('DATA_FORMAT_R32G32_SFLOAT', 2, 'float', 4),
  rgba32f: format('DATA_FORMAT_R32G32B32A32_SFLOAT', 4, 'float', 4),
  r16f: format('DATA_FORMAT_R16_SFLOAT', 1, 'half', 2),
  rg16f: format('DATA_FORMAT_R16G16_SFLOAT', 2, 'half', 2),
  rgba16f: format('DATA_FORMAT_R16G16B16A16_SFLOAT', 4, 'half', 2),
  r32ui: format('DATA_FORMAT_R32_UINT', 1, 'uint', 4),
  rg32ui: format('DATA_FORMAT_R32G32_UINT', 2, 'uint', 4),
  rgba32ui: format('DATA_FORMAT_R32G32B32A32_UINT', 4, 'uint', 4),
  r32i: format('DATA_FORMAT_R32_SINT', 1, 'sint', 4),
  rg32i: format('DATA_FORMAT_R32G32_SINT', 2, 'sint', 4),
  rgba32i: format('DATA_FORMAT_R32G32B32A32_SINT', 4, 'sint', 4),
  r16ui: format('DATA_FORMAT_R16_UINT', 1, 'uint', 2),
  rg16ui: format('DATA_FORMAT_R16G16_UINT', 2, 'uint', 2),
  rgba16ui: format('DATA_FORMAT_R16G16B16A16_UINT', 4, 'uint', 2),
  r16i: format('DATA_FORMAT_R16_SINT', 1, 'sint', 2),
  rg16i: format('DATA_FORMAT_R16G16_SINT', 2, 'sint', 2),
  rgba16i: format('DATA_FORMAT_R16G16B16A16_SINT', 4, 'sint', 2),
  r8ui: format('DATA_FORMAT_R8_UINT', 1, 'uint', 1),
  rg8ui: format('DATA_FORMAT_R8G8_UINT', 2, 'uint', 1),
  rgba8ui: format('DATA_FORMAT_R8G8B8A8_UINT', 4, 'uint', 1),
  r8i: format('DATA_FORMAT_R8_SINT', 1, 'sint', 1),
  rg8i: format('DATA_FORMAT_R8G8_SINT', 2, 'sint', 1),
  rgba8i: format('DATA_FORMAT_R8G8B8A8_SINT', 4, 'sint', 1),
  r8: format('DATA_FORMAT_R8_UNORM', 1, 'unorm', 1),
  rg8: format('DATA_FORMAT_R8G8_UNORM', 2, 'unorm', 1),
  rgba8: format('DATA_FORMAT_R8G8B8A8_UNORM', 4, 'unorm', 1),
  r16: format('DATA_FORMAT_R16_UNORM', 1, 'unorm', 2),
  rg16: format('DATA_FORMAT_R16G16_UNORM', 2, 'unorm', 2),
  rgba16: format('DATA_FORMAT_R16G16B16A16_UNORM', 4, 'unorm', 2),
  r8_snorm: format('DATA_FORMAT_R8_SNORM', 1, 'snorm', 1),
  rg8_snorm: format('DATA_FORMAT_R8G8_SNORM', 2, 'snorm', 1),
  rgba8_snorm: format('DATA_FORMAT_R8G8B8A8_SNORM', 4, 'snorm', 1),
  r16_snorm: format('DATA_FORMAT_R16_SNORM', 1, 'snorm', 2),
  rg16_snorm: format('DATA_FORMAT_R16G16_SNORM', 2, 'snorm', 2),
  rgba16_snorm: format('DATA_FORMAT_R16G16B16A16_SNORM', 4, 'snorm', 2),
};

/** No layout qualifier names a depth format: a texture reads its depth as the red channel. */
const DEPTH_FORMATS = [format('DATA_FORMAT_D32_SFLOAT', 1, 'float', 4)];

const FORMATS_BY_NAME = new Map(
  [...Object.values(FORMATS_BY_QUALIFIER), ...DEPTH_FORMATS].map((entry) => [entry.name, entry])
);

/** The format of a layout qualifier, `rgba8`, or nothing for one this port does not hold. */
export const formatOfQualifier = (qualifier: string): ImageFormat | undefined =>
  Object.hasOwn(FORMATS_BY_QUALIFIER, qualifier) ? FORMATS_BY_QUALIFIER[qualifier] : undefined;

/** The packed formats of GLSL's list, which this port does not read or write yet. */
const PACKED_QUALIFIERS = new Set(['r11f_g11f_b10f', 'rgb10_a2', 'rgb10_a2ui']);

export const isFormatQualifier = (word: string): boolean =>
  Object.hasOwn(FORMATS_BY_QUALIFIER, word) || PACKED_QUALIFIERS.has(word);

/**
 * The format of a Godot `DataFormat` name, or nothing for one this port does not hold.
 * @canonical The image format of a Godot DataFormat name
 */
export const formatOfName = (name: string): ImageFormat | undefined => FORMATS_BY_NAME.get(name);

/** Wrap and filter of a sampled texture; RDSamplerState's defaults (rendering_device_commons.h:520). */
export interface SamplerSettings {
  readonly filter: 'nearest' | 'linear';
  readonly repeat: 'clamp' | 'repeat' | 'mirror';
}

/** The faces of a cube: its layers come in whole sets of these. */
export const CUBE_FACES = 6;

export const DEFAULT_SAMPLER: SamplerSettings = { filter: 'nearest', repeat: 'clamp' };

/** An image a dispatch binds, texel by texel; a multisample texel holds its samples one after the other. */
export class BoundImage {
  readonly view: DataView;

  constructor(
    readonly bytes: ArrayBuffer,
    readonly format: ImageFormat,
    readonly width: number,
    readonly height: number,
    readonly depth: number,
    readonly sampler: SamplerSettings = DEFAULT_SAMPLER,
    readonly samples = 1
  ) {
    this.view = new DataView(bytes);
  }

  /** Set by `recordWrites`: a byte is 1 once a store reaches it. */
  written: Uint8Array | undefined;

  recordWrites(): void {
    this.written = new Uint8Array(this.bytes.byteLength);
  }

  /** Written only by `empty`: the image of no texels, built on the first read past an array's end. */
  private emptyImage: BoundImage | undefined;

  /** An image of no texels in this one's format, which an element index past an array's end reads. */
  get empty(): BoundImage {
    this.emptyImage ??= new BoundImage(new ArrayBuffer(0), this.format, 0, 0, 0, this.sampler, this.samples);
    return this.emptyImage;
  }

  /** Written only by `sampledWith`: this image's bytes read through each sampler a program pairs it with. */
  private readonly samplings = new Map<SamplerSettings, BoundImage>();

  /** This image's texels read through `sampler`, as `sampler2D(texture, sampler)` reads them. */
  sampledWith(sampler: SamplerSettings): BoundImage {
    const found = this.samplings.get(sampler);
    if (found) return found;
    const { bytes, format, width, height, depth, samples } = this;
    const sampled = new BoundImage(bytes, format, width, height, depth, sampler, samples);
    this.samplings.set(sampler, sampled);
    return sampled;
  }

  /** Whether the texel lies inside the image; one outside reads zero and writes nothing. */
  contains(x: number, y: number, z: number, sample = 0): boolean {
    const isInside = x >= 0 && y >= 0 && z >= 0 && x < this.width && y < this.height && z < this.depth;
    return isInside && sample >= 0 && sample < this.samples;
  }

  /** The channels of a texel as numbers, the format's missing channels as GLSL fills them: 0, 0, 1. */
  load(x: number, y: number, z: number, sample = 0): number[] {
    const out = [0, 0, 0, 1];
    this.loadInto(x, y, z, out, 0, sample);
    return out;
  }

  /** `load` into `out` from `at`, for a caller that reads many texels into one array. */
  loadInto(x: number, y: number, z: number, out: number[] | Float32Array, at: number, sample = 0): void {
    const offset = this.offsetOf(x, y, z, sample);
    const { channels, channelBytes } = this.format;
    for (let channel = 0; channel < 4; channel++)
      out[at + channel] =
        channel < channels ? this.readChannel(offset + channel * channelBytes) : channel === 3 ? 1 : 0;
  }

  store(x: number, y: number, z: number, channels: readonly number[], sample = 0): void {
    const offset = this.offsetOf(x, y, z, sample);
    this.written?.fill(1, offset, offset + this.format.channels * this.format.channelBytes);
    for (let channel = 0; channel < this.format.channels; channel++)
      this.writeChannel(offset + channel * this.format.channelBytes, channels[channel]!);
  }

  private offsetOf(x: number, y: number, z: number, sample = 0): number {
    const texel = (z * this.height + y) * this.width + x;
    return (texel * this.samples + sample) * this.format.channels * this.format.channelBytes;
  }

  private readChannel(offset: number): number {
    const { encoding, channelBytes } = this.format;
    const view = this.view;
    switch (encoding) {
      case 'float':
        return view.getFloat32(offset, true);
      case 'half':
        return Math.fround(halfToFloat(view.getUint16(offset, true)));
      case 'uint':
        return channelBytes === 4
          ? view.getUint32(offset, true)
          : channelBytes === 2
            ? view.getUint16(offset, true)
            : view.getUint8(offset);
      case 'sint':
        return channelBytes === 4
          ? view.getInt32(offset, true)
          : channelBytes === 2
            ? view.getInt16(offset, true)
            : view.getInt8(offset);
      case 'unorm':
        return Math.fround(
          (channelBytes === 2 ? view.getUint16(offset, true) : view.getUint8(offset)) / unormMax(channelBytes)
        );
      default: {
        const value = channelBytes === 2 ? view.getInt16(offset, true) : view.getInt8(offset);
        return Math.fround(Math.max(value / snormMax(channelBytes), -1));
      }
    }
  }

  private writeChannel(offset: number, value: number): void {
    const { encoding, channelBytes } = this.format;
    const view = this.view;
    switch (encoding) {
      case 'float':
        view.setFloat32(offset, value, true);
        return;
      case 'half':
        view.setUint16(offset, roundToHalf(value), true);
        return;
      case 'uint':
      case 'sint':
        writeInteger(view, offset, channelBytes, value);
        return;
      case 'unorm':
        writeInteger(view, offset, channelBytes, scaled(clamp(value, 0, 1), unormMax(channelBytes)));
        return;
      default:
        writeInteger(view, offset, channelBytes, scaled(clamp(value, -1, 1), snormMax(channelBytes)));
    }
  }
}

/** A float multiply, then ties to even: Vulkan allows either tie. */
const scaled = (value: number, max: number) => roundEven(Math.fround(value * max));
const unormMax = (bytes: number) => 2 ** (8 * bytes) - 1;
const snormMax = (bytes: number) => 2 ** (8 * bytes - 1) - 1;
// Vulkan leaves a NaN's normalised value open: Godot on llvmpipe stores the top of the range.
const clamp = (value: number, low: number, high: number) =>
  Number.isNaN(value) ? high : Math.min(Math.max(value, low), high);

/** An integer channel keeps the low bits of the value, as a narrowing store does. */
function writeInteger(view: DataView, offset: number, bytes: number, value: number): void {
  if (bytes === 4) view.setUint32(offset, toUint32(value), true);
  else if (bytes === 2) view.setUint16(offset, toUint16(value), true);
  else view.setUint8(offset, toUint8(value));
}
