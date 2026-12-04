import { describe, expect, it } from 'vitest';
import { globalShaderUniforms } from './globalShaderUniforms.js';

describe('globalShaderUniforms', () => {
  it("makes the buffer at a project's size", () => {
    expect(globalShaderUniforms(8192).bufferSize).toBe(8192);
  });

  it.each([16, 5000])('makes a buffer of %i slots, which fills part of its last row', (bufferSize) => {
    expect(globalShaderUniforms(bufferSize).texture.image.height).toBe(Math.ceil(bufferSize / 1024));
  });

  it('keeps the buffer while the size holds', () => {
    const buffer = globalShaderUniforms(4096);

    expect(globalShaderUniforms()).toBe(buffer);
  });

  it('gives no slots past the end of a full buffer', () => {
    const buffer = globalShaderUniforms(4096);
    while (buffer.allocate(16) >= 0);

    expect(buffer.allocate(16)).toBe(-1);
  });
});
