import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { readImagePixels } from './imagePixels';

/** A WebGL2 stand-in that records each call and reads back `texels`. */
function fakeGl(texels: number[], { complete = true, error = 0, staleErrors = 0 } = {}) {
  const calls: string[] = [];
  let pendingStaleErrors = staleErrors;
  const unpack = new Map<number, unknown>();
  const gl = {
    TEXTURE_2D: 1,
    FRAMEBUFFER: 2,
    COLOR_ATTACHMENT0: 3,
    RGBA: 4,
    RGBA8: 5,
    UNSIGNED_BYTE: 6,
    NONE: 7,
    FRAMEBUFFER_COMPLETE: 8,
    NO_ERROR: 0,
    UNPACK_FLIP_Y_WEBGL: 10,
    UNPACK_PREMULTIPLY_ALPHA_WEBGL: 11,
    UNPACK_COLORSPACE_CONVERSION_WEBGL: 12,
    MAX_TEXTURE_SIZE: 13,
    getParameter: (name: number) => (name === 13 ? 4096 : null),
    createTexture: () => 'texture',
    createFramebuffer: () => 'framebuffer',
    bindTexture: () => calls.push('bindTexture'),
    bindFramebuffer: () => calls.push('bindFramebuffer'),
    pixelStorei: (name: number, value: unknown) => unpack.set(name, value),
    texImage2D: () => calls.push(`texImage2D premultiply=${String(unpack.get(11))}`),
    framebufferTexture2D: () => calls.push('framebufferTexture2D'),
    checkFramebufferStatus: () => (complete ? 8 : 9),
    getError: () => {
      if (pendingStaleErrors === 0) return error;
      pendingStaleErrors -= 1;
      return 1282;
    },
    readPixels: (_x: number, _y: number, _w: number, _h: number, _f: number, _t: number, out: Uint8Array) =>
      out.set(texels),
    deleteTexture: () => calls.push('deleteTexture'),
    deleteFramebuffer: () => calls.push('deleteFramebuffer'),
    // Lost once read, so the next read asks the canvas again and gets its own fake.
    isContextLost: () => true,
  };
  return { gl: gl as unknown as WebGL2RenderingContext, calls, unpack };
}

const image = { width: 2, height: 1 };

/** `readImagePixels` of a decoded `target`, with `gl` as the WebGL2 context a canvas hands out. */
function readThroughGl(gl: WebGL2RenderingContext, target: unknown) {
  const canvas = { getContext: () => gl } as unknown as HTMLCanvasElement;
  const createElement = vi.spyOn(document, 'createElement').mockReturnValue(canvas);
  try {
    return readImagePixels(target);
  } finally {
    createElement.mockRestore();
  }
}

describe('readImagePixels of a decoded image through WebGL2', () => {
  it('returns the uploaded bytes unpremultiplied, with the RGB behind alpha 0 intact', () => {
    const texels = [255, 255, 255, 0, 10, 20, 30, 128];
    const { gl } = fakeGl(texels);

    const pixels = readThroughGl(gl, image);

    expect(pixels).toEqual({ data: new Uint8Array(texels), width: 2, height: 1 });
  });

  it('uploads with no premultiply, no flip and no colour conversion', () => {
    const { gl, calls, unpack } = fakeGl([0, 0, 0, 0, 0, 0, 0, 0]);

    readThroughGl(gl, image);

    expect(calls).toContain('texImage2D premultiply=false');
    expect(unpack.get(gl.UNPACK_FLIP_Y_WEBGL)).toBe(false);
    expect(unpack.get(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL)).toBe(gl.NONE);
  });

  it('returns undefined when the framebuffer cannot hold the image', () => {
    const { gl } = fakeGl([0, 0, 0, 0, 0, 0, 0, 0], { complete: false });

    expect(readThroughGl(gl, image)).toBeUndefined();
  });

  it('returns undefined when the upload or read raises a GL error', () => {
    const { gl } = fakeGl([0, 0, 0, 0, 0, 0, 0, 0], { error: 1281 });

    expect(readThroughGl(gl, image)).toBeUndefined();
  });

  it('reads an image although an earlier read left an error on the shared context', () => {
    const texels = [1, 2, 3, 4, 5, 6, 7, 8];
    const { gl } = fakeGl(texels, { staleErrors: 2 });

    expect(readThroughGl(gl, image)?.data).toEqual(new Uint8Array(texels));
  });

  it('deletes its texture and framebuffer after the read', () => {
    const { gl, calls } = fakeGl([0, 0, 0, 0, 0, 0, 0, 0]);

    readThroughGl(gl, image);

    expect(calls).toEqual(expect.arrayContaining(['deleteTexture', 'deleteFramebuffer']));
  });

  it('returns undefined for an image with no size', () => {
    const { gl } = fakeGl([]);

    expect(readThroughGl(gl, { width: 0, height: 0 })).toBeUndefined();
  });
});

describe('readImagePixels', () => {
  it("returns a DataTexture image's own bytes", () => {
    const data = new Uint8Array([1, 2, 3, 4]);

    expect(readImagePixels({ data, width: 1, height: 1 })).toEqual({ data, width: 1, height: 1 });
  });

  it('reads half floats as their values clamped to bytes (edge case)', () => {
    const halves = new Uint16Array([0.5, 2, -1, 1].map((value) => THREE.DataUtils.toHalfFloat(value)));

    expect(Array.from(readImagePixels({ data: halves, width: 1, height: 1 })!.data)).toEqual([
      128, 255, 0, 255,
    ]);
  });

  it('returns undefined for a DataTexture image without a size', () => {
    expect(readImagePixels({ data: new Uint8Array(4), width: 0, height: 0 })).toBeUndefined();
  });

  it('returns undefined for a decoded image where no WebGL2 context exists (happy-dom)', () => {
    expect(readImagePixels({ width: 2, height: 2 })).toBeUndefined();
  });

  it('returns undefined for nothing decoded', () => {
    expect(readImagePixels(null)).toBeUndefined();
  });
});

describe('readbackSizeLimit', () => {
  // A fresh module, as a context an earlier read cached would answer in place of the fake.
  async function freshLimit(gl: WebGL2RenderingContext | null) {
    vi.resetModules();
    const { readbackSizeLimit } = await import('./imagePixels');
    const canvas = { getContext: () => gl } as unknown as HTMLCanvasElement;
    const createElement = vi.spyOn(document, 'createElement').mockReturnValue(canvas);
    try {
      return readbackSizeLimit();
    } finally {
      createElement.mockRestore();
    }
  }

  it("is the readback context's largest texture side", async () => {
    expect(await freshLimit(fakeGl([]).gl)).toBe(4096);
  });

  it('is undefined where no WebGL2 context exists', async () => {
    expect(await freshLimit(null)).toBeUndefined();
  });
});
