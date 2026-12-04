import { describe, expect, it } from 'vitest';
import {
  bindGlobalShaderUniforms,
  GlobalShaderUniforms,
  globalShaderUniforms,
  globalShaderUniformsOf,
} from './globalShaderUniforms.js';

describe('globalShaderUniforms', () => {
  it("makes the buffer at a project's size", () => {
    expect(globalShaderUniforms(8192).bufferSize).toBe(8192);
  });

  it.each([16, 5000])('makes a buffer of %i slots, which fills part of its last row', (bufferSize) => {
    expect(globalShaderUniforms(bufferSize).uploaded({}).image.height).toBe(Math.ceil(bufferSize / 1024));
  });

  it('keeps the buffer while the size holds', () => {
    const buffer = globalShaderUniforms(4096);

    expect(globalShaderUniforms(4096)).toBe(buffer);
  });

  it("keeps one project's buffer while a project of another size draws", () => {
    const first = globalShaderUniforms(4096);
    globalShaderUniforms(8192);

    expect(globalShaderUniforms(4096)).toBe(first);
  });

  it('gives a WebGL context the buffer of the project it draws', () => {
    const context = {} as WebGL2RenderingContext;
    bindGlobalShaderUniforms(context, globalShaderUniforms(8192));
    globalShaderUniforms(4096);

    expect(globalShaderUniformsOf(context).bufferSize).toBe(8192);
  });

  it('gives a context that drew no instance uniforms the default buffer (edge case)', () => {
    expect(globalShaderUniformsOf({} as WebGL2RenderingContext).bufferSize).toBe(65536);
  });

  it('gives no slots past the end of a full buffer', () => {
    const buffer = globalShaderUniforms(4096);
    while (buffer.allocate(16) >= 0);

    expect(buffer.allocate(16)).toBe(-1);
  });

  it('uploads the whole buffer to a renderer that has not drawn it, after another has', () => {
    const buffer = new GlobalShaderUniforms(8192);
    const first = {};
    buffer.uploaded(first);
    buffer.markDirty(2048, 1);
    buffer.uploaded(first);

    expect(buffer.uploaded({}).updateRanges).toEqual([]);
  });

  it('gives each renderer a texture of its own, as Godot gives each device its buffer', () => {
    const buffer = new GlobalShaderUniforms(4096);

    expect(buffer.uploaded({})).not.toBe(buffer.uploaded({}));
  });

  it("keeps a renderer's dirty rows until that renderer uploads", () => {
    const buffer = new GlobalShaderUniforms(8192);
    const first = {};
    const second = {};
    buffer.uploaded(first);
    buffer.uploaded(second);
    buffer.markDirty(2048, 1);
    buffer.uploaded(first);

    expect(buffer.uploaded(second).updateRanges).toEqual([{ start: 2 * 1024 * 4, count: 1024 * 4 }]);
  });

  it('forgets every renderer it held once disposed, so a closed preview is not kept', () => {
    const buffer = new GlobalShaderUniforms(4096);
    const renderer = {};
    const before = buffer.uploaded(renderer);
    buffer.dispose();

    expect(buffer.uploaded(renderer)).not.toBe(before);
  });
});
