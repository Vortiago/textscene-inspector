import { describe, expect, it, vi } from 'vitest';
import { countTextureUploads } from './textureUploads';

function fakeContext() {
  const texSubImage2D = vi.fn(() => 'uploaded');
  return { gl: { texSubImage2D, drawArrays: vi.fn() } as unknown as WebGL2RenderingContext, texSubImage2D };
}

describe('countTextureUploads', () => {
  it('counts each upload and still makes it', () => {
    const { gl, texSubImage2D } = fakeContext();
    const onUpload = vi.fn();
    countTextureUploads(gl, onUpload);

    const result = gl.texSubImage2D(0, 0, 0, 0, 0, 0, 0, 0, null);

    expect([onUpload.mock.calls.length, texSubImage2D.mock.calls.length, result]).toEqual([1, 1, 'uploaded']);
  });

  it('counts no draw call', () => {
    const { gl } = fakeContext();
    const onUpload = vi.fn();
    countTextureUploads(gl, onUpload);

    gl.drawArrays(0, 0, 3);

    expect(onUpload).not.toHaveBeenCalled();
  });

  it("puts the context's own call back at stop", () => {
    const { gl, texSubImage2D } = fakeContext();
    countTextureUploads(gl, vi.fn())();

    expect(gl.texSubImage2D).toBe(texSubImage2D);
  });
});

describe('uploaded texels', () => {
  it.each([
    ['texImage2D', [0, 0, 0, 5, 7, 0, 0, 0, null], 0],
    ['texImage2D', [0, 0, 0, 0, 0, null], 0],
    ['texImage2D', [0, 0, 0, 5, 7, 0, 0, 0, 0], 35],
    ['texSubImage2D', [0, 0, 2, 3, 5, 7, 0, 0, new Uint8Array(512), 4], 35],
    ['texSubImage2D', [0, 0, 2, 3, 0, 0, { width: 5, height: 7 }], 35],
    ['texImage2D', [0, 0, 0, 0, 0, { naturalWidth: 5, naturalHeight: 7, width: 1, height: 2 }], 35],
    ['texImage2D', [0, 0, 0, 0, 0, { videoWidth: 5, videoHeight: 7 }], 35],
    ['texImage2D', [0, 0, 0, 0, 0, { displayWidth: 5, displayHeight: 7 }], 35],
    ['compressedTexImage2D', [0, 0, 0, 8, 4, 0, new Uint8Array(16)], 32],
    ['compressedTexSubImage2D', [0, 0, 4, 0, 8, 4, 0, 16, 0], 32],
    ['texImage3D', [0, 0, 0, 4, 8, 3, 0, 0, 0, null], 0],
    ['texImage3D', [0, 0, 0, 4, 8, 3, 0, 0, 0, new Uint8Array(96)], 96],
    ['texSubImage3D', [0, 0, 1, 2, 3, 4, 8, 3, 0, 0, 0], 96],
    ['compressedTexImage3D', [0, 0, 0, 4, 8, 3, 0, 48, 0], 96],
    ['compressedTexSubImage3D', [0, 0, 0, 4, 0, 4, 8, 3, 0, new Uint8Array(48)], 96],
  ] as const)('%s counts the requested extent (%#)', (method, args, expected) => {
    const gl = { [method]: vi.fn() };
    const onUpload = vi.fn();
    countTextureUploads(gl as unknown as WebGL2RenderingContext, onUpload);
    gl[method]!(...args);
    expect(onUpload).toHaveBeenCalledWith(expected);
  });
});
