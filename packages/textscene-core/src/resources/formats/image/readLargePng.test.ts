import { afterEach, describe, expect, it, vi } from 'vitest';
import { readLargePng } from './readLargePng';

const size = { width: 1024, height: 513 };

function header(depth = 8): ArrayBuffer {
  const bytes = new Uint8Array(26);
  bytes[24] = depth;
  return bytes.buffer;
}

function decoder(format: VideoPixelFormat, overrides: Partial<VideoFrame> = {}) {
  const copyTo = vi.fn((output: Uint8Array, options: VideoFrameCopyToOptions) => {
    const { y, width, height } = options.rect!;
    expect(options.format).toBeUndefined();
    expect(output.length).toBe(4 * width! * height!);
    output.set([7, 31, 73, y === 0 ? 0 : 1]);
    return Promise.resolve([{ offset: 0, stride: width! * 4 }]);
  });
  const closeFrame = vi.fn();
  const closeDecoder = vi.fn();
  const open = vi.fn();
  const frame = {
    format,
    displayWidth: size.width,
    displayHeight: size.height,
    copyTo,
    close: closeFrame,
    ...overrides,
  };
  vi.stubGlobal(
    'ImageDecoder',
    class {
      tracks = { selectedTrack: { animated: false } };
      constructor(options: ImageDecoderInit) {
        open(options);
      }
      decode = async () => ({ image: frame });
      close = closeDecoder;
    }
  );
  return { copyTo, closeFrame, closeDecoder, open };
}

afterEach(() => vi.unstubAllGlobals());

describe('native PNG upload bands', () => {
  it('copies native channels with straight alpha, including RGB under zero alpha and the last partial band', async () => {
    const { copyTo, closeFrame, closeDecoder, open } = decoder('BGRA');
    const data = header();
    const base = await readLargePng(data, size);
    expect(base).toMatchObject(size);
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ data, type: 'image/png', colorSpaceConversion: 'none' })
    );
    expect(copyTo.mock.calls.map(([, options]) => options.rect)).toEqual([
      { x: 0, y: 0, width: 1024, height: 512 },
      { x: 0, y: 512, width: 1024, height: 1 },
    ]);
    expect(base!.data.slice(0, 4)).toEqual(Uint8Array.of(73, 31, 7, 0));
    expect(base!.data.slice(512 * 4096, 512 * 4096 + 4)).toEqual(Uint8Array.of(73, 31, 7, 1));
    expect(closeFrame).toHaveBeenCalledOnce();
    expect(closeDecoder).toHaveBeenCalledOnce();
  });

  it.each(['RGBA', 'BGRX', 'RGBX'] as const)(
    'preserves the %s channel order and fills opaque padding',
    async (format) => {
      decoder(format);
      const base = await readLargePng(header(), size);
      const rgb = format === 'BGRX' ? [73, 31, 7] : [7, 31, 73];
      expect(Array.from(base!.data.slice(0, 4))).toEqual([...rgb, format === 'RGBA' ? 0 : 255]);
    }
  );

  it('leaves small, truncated and high depth PNGs on the existing path', async () => {
    const { open } = decoder('BGRA');
    expect(await readLargePng(header(), { ...size, height: 512 })).toBeUndefined();
    expect(await readLargePng(new ArrayBuffer(0), size)).toBeUndefined();
    expect(await readLargePng(header(16), size)).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });

  it('falls back when the browser lacks ImageDecoder', async () => {
    vi.stubGlobal('ImageDecoder', undefined);
    expect(await readLargePng(header(), size)).toBeUndefined();
  });

  it.each([{ displayHeight: 7 }, { rotation: 180 }, { flip: true }, { format: 'I420' as const }])(
    'leaves the layout %j to the browser image path',
    async (layout) => {
      const { closeFrame, closeDecoder, copyTo } = decoder('BGRA', { ...layout, displayWidth: size.width });
      expect(await readLargePng(header(), size)).toBeUndefined();
      expect(copyTo).not.toHaveBeenCalled();
      expect(closeFrame).toHaveBeenCalledOnce();
      expect(closeDecoder).toHaveBeenCalledOnce();
    }
  );

  it('never returns a partially copied image when a band fails', async () => {
    const { copyTo, closeFrame, closeDecoder } = decoder('BGRA');
    copyTo.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('unsupported crop'));
    expect(await readLargePng(header(), size)).toBeUndefined();
    expect(closeFrame).toHaveBeenCalledOnce();
    expect(closeDecoder).toHaveBeenCalledOnce();
  });
});
