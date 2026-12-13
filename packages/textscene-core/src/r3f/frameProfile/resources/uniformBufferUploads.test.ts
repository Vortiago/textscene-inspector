import { describe, expect, it, vi } from 'vitest';
import { countUniformBufferUploads } from './uniformBufferUploads.js';

const UNIFORM_BUFFER = 0x8a11;
const ARRAY_BUFFER = 0x8892;
const DYNAMIC_DRAW = 0x88e8;

function observedContext() {
  const bufferData = vi.fn();
  const bufferSubData = vi.fn();
  const gl = { UNIFORM_BUFFER, bufferData, bufferSubData };
  const uploaded = vi.fn();
  const stop = countUniformBufferUploads(gl as unknown as WebGL2RenderingContext, uploaded);
  return { gl, bufferData, bufferSubData, uploaded, stop };
}

describe('countUniformBufferUploads', () => {
  it('counts initial data and the filled words of a block, then restores both methods', () => {
    const { gl, bufferData, bufferSubData, uploaded, stop } = observedContext();
    const words = new Uint32Array(16);
    gl.bufferData(UNIFORM_BUFFER, words, DYNAMIC_DRAW);
    gl.bufferSubData(UNIFORM_BUFFER, 32, words, 3, 4);
    expect(bufferData).toHaveBeenCalledWith(UNIFORM_BUFFER, words, DYNAMIC_DRAW);
    expect(bufferSubData).toHaveBeenCalledWith(UNIFORM_BUFFER, 32, words, 3, 4);
    expect(bufferSubData.mock.contexts).toEqual([gl]);
    expect(uploaded.mock.calls).toEqual([[64], [16]]);
    stop();
    expect(gl.bufferData).toBe(bufferData);
    expect(gl.bufferSubData).toBe(bufferSubData);
  });

  it('respects source view boundaries for offsets and omitted lengths', () => {
    const { gl, uploaded } = observedContext();
    const data = new ArrayBuffer(64);
    gl.bufferData(UNIFORM_BUFFER, data, DYNAMIC_DRAW);
    gl.bufferData(UNIFORM_BUFFER, new Uint16Array(data, 2, 10), DYNAMIC_DRAW, 3, 0);
    gl.bufferSubData(UNIFORM_BUFFER, 16, new DataView(data, 12, 8), 2);
    gl.bufferSubData(UNIFORM_BUFFER, 0, new Float32Array(data, 16, 4));
    expect(uploaded.mock.calls).toEqual([[64], [14], [6], [16]]);
  });

  it('ignores storage reservations, empty ranges, invalid ranges and writes to vertex buffers', () => {
    const { gl, uploaded } = observedContext();
    const words = new Uint32Array(16);
    gl.bufferData(UNIFORM_BUFFER, 64, DYNAMIC_DRAW);
    gl.bufferData(UNIFORM_BUFFER, null, DYNAMIC_DRAW);
    gl.bufferSubData(UNIFORM_BUFFER, 8, words, 16, 0);
    gl.bufferSubData(UNIFORM_BUFFER, 8, words, 15, 4);
    gl.bufferData(ARRAY_BUFFER, words, DYNAMIC_DRAW);
    gl.bufferSubData(ARRAY_BUFFER, 0, words);
    expect(uploaded).not.toHaveBeenCalled();
  });

  it('passes through a thrown error without recording a transfer', () => {
    const { gl, bufferSubData, uploaded } = observedContext();
    bufferSubData.mockImplementation(() => {
      throw new TypeError('invalid source');
    });
    expect(() => gl.bufferSubData(UNIFORM_BUFFER, 0, new Uint8Array(8))).toThrow('invalid source');
    expect(uploaded).not.toHaveBeenCalled();
  });
});
