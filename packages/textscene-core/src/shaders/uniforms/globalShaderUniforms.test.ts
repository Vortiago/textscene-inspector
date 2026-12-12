import { describe, expect, it } from 'vitest';
import type { GlobalBufferSettings } from '../../godot/rendering/globalShaderBuffer.js';
import { variant } from '../../godot/variant/value/variant.js';
import {
  GlobalShaderUniforms,
  globalShaderUniformsFor,
  globalShaderUniformsOf,
} from './globalShaderUniforms.js';

const newContext = () => ({}) as WebGL2RenderingContext;

const sized = (bufferSize: number, globals: GlobalBufferSettings['globals'] = []): GlobalBufferSettings => ({
  bufferSize,
  globals,
});

const AMOUNT = { name: 'amount', type: 'float', value: variant('FLOAT', 0.25) } as const;
const TINT = { name: 'tint', type: 'color', value: variant('COLOR', { r: 1, g: 0, b: 0, a: 1 }) } as const;

describe('globalShaderUniformsFor', () => {
  it("makes the context's buffer at its project's size", () => {
    expect(globalShaderUniformsFor(newContext(), sized(8192)).bufferSize).toBe(8192);
  });

  it('keeps the buffer while the size holds', () => {
    const context = newContext();
    const buffer = globalShaderUniformsFor(context, sized(4096));

    expect(globalShaderUniformsFor(context, sized(4096))).toBe(buffer);
  });

  it('gives each context a buffer of its own, as Godot gives each device its own', () => {
    expect(globalShaderUniformsFor(newContext(), sized(4096))).not.toBe(
      globalShaderUniformsFor(newContext(), sized(4096))
    );
  });

  it("adds the project's globals before anything else, so the first takes slot 0", () => {
    const { parameters } = globalShaderUniformsFor(newContext(), sized(4096, [TINT, AMOUNT]));

    expect([parameters.indexOf('tint'), parameters.indexOf('amount')]).toEqual([0, 2]);
  });

  it('keeps the buffer when the globals change', () => {
    const context = newContext();
    const buffer = globalShaderUniformsFor(context, sized(4096, [AMOUNT]));

    expect(globalShaderUniformsFor(context, sized(4096, [TINT]))).toBe(buffer);
  });

  it('keeps a global at its slot when the project adds another before it, as the editor adds it', () => {
    const context = newContext();
    globalShaderUniformsFor(context, sized(4096, [AMOUNT]));

    const { parameters } = globalShaderUniformsFor(context, sized(4096, [TINT, AMOUNT]));
    expect([parameters.indexOf('amount'), parameters.indexOf('tint')]).toEqual([0, 1]);
  });

  it('writes the new value of a global the project changes', () => {
    const context = newContext();
    const buffer = globalShaderUniformsFor(context, sized(4096, [AMOUNT]));
    globalShaderUniformsFor(context, sized(4096, [{ ...AMOUNT, value: variant('FLOAT', 0.5) }]));

    expect(new Float32Array(buffer.words.buffer, 0, 1)[0]).toBe(0.5);
  });

  it('removes a global the project drops, so a material reads slot 0 for it', () => {
    const context = newContext();
    globalShaderUniformsFor(context, sized(4096, [TINT, AMOUNT]));

    expect(globalShaderUniformsFor(context, sized(4096, [TINT])).parameters.indexOf('amount')).toBe(0);
  });

  it('re-adds a global whose type changes, at the first free slots', () => {
    const context = newContext();
    globalShaderUniformsFor(context, sized(4096, [AMOUNT]));
    const asColor = { ...TINT, name: 'amount' };

    expect(globalShaderUniformsFor(context, sized(4096, [asColor])).parameters.indexOf('amount')).toBe(0);
  });

  it("remakes a context's buffer when its project's size changes", () => {
    const context = newContext();
    globalShaderUniformsFor(context, sized(4096));

    expect(globalShaderUniformsFor(context, sized(8192)).bufferSize).toBe(8192);
  });
});

describe('globalShaderUniformsOf', () => {
  it('gives a context the buffer of the project it draws', () => {
    const context = newContext();
    const buffer = globalShaderUniformsFor(context, sized(8192));

    expect(globalShaderUniformsOf(context)).toBe(buffer);
  });

  it('gives a context that drew no instance uniforms an empty buffer of the default size (edge case)', () => {
    expect(globalShaderUniformsOf(newContext()).bufferSize).toBe(65536);
  });
});

describe('GlobalShaderUniforms', () => {
  it.each([16, 5000])('makes a buffer of %i slots, which fills part of its last row', (bufferSize) => {
    expect(new GlobalShaderUniforms(bufferSize).uploaded({}).image.height).toBe(Math.ceil(bufferSize / 1024));
  });

  it('gives no slots past the end of a full buffer', () => {
    const buffer = new GlobalShaderUniforms(4096);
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
