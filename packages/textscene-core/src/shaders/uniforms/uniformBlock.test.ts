import { EventDispatcher } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { add, Break, Fn, If, Loop, float, int, uint, uintBitsToFloat, vec4 } from 'three/tsl';
import { collectGarbage } from '../../utils/collectGarbage.testkit.js';
import { generatedProgram } from '../generatedShader.testkit.js';
import { PassView } from '../../testing/spatialPass.testkit.js';
import { LEAST_UNIFORM_BLOCK_BYTES } from './uniformBuffer';
import { bindBlocks, BlockWords, UniformBlockNode, UniformRanges } from './uniformBlock.js';

const INVALID_INDEX = 0xffffffff;

/** A material as the block sees it: something that sends `dispose`. */
const materialOf = () => new EventDispatcher<{ dispose: object }>();

/** A WebGL 2 context of 24 binding points that records the uniform block calls and the words uploaded. */
function contextOf(dropped: readonly string[] = []) {
  const uploads: number[][] = [];
  return {
    uploads,
    canvas: new EventTarget(),
    UNIFORM_BUFFER: 0x8a11,
    COPY_READ_BUFFER: 0x8f36,
    COPY_WRITE_BUFFER: 0x8f37,
    DYNAMIC_DRAW: 0x88e8,
    MAX_UNIFORM_BUFFER_BINDINGS: 0x8a2f,
    INVALID_INDEX,
    getParameter: () => 24,
    createBuffer: vi.fn(() => ({})),
    deleteBuffer: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    bufferSubData: vi.fn((_target: number, _at: number, data: Uint32Array, from: number, length: number) => {
      uploads.push([...data.subarray(from, from + length)]);
    }),
    bindBufferBase: vi.fn(),
    bindBufferRange: vi.fn(),
    copyBufferSubData: vi.fn(),
    getUniformBlockIndex: vi.fn((_program: object, name: string) =>
      dropped.includes(name) ? INVALID_INDEX : name.length
    ),
    uniformBlockBinding: vi.fn(),
  };
}

type Context = ReturnType<typeof contextOf>;

/** A context that keeps each buffer's words and loses `copyBufferSubData`, as an Adreno 840 does. */
function storingContextOf() {
  const stores = new Map<object, Uint32Array>();
  const ranges = new Map<number, { buffer: object; at: number }>();
  let bound: object | null = null;
  const gl: Context = {
    ...contextOf(),
    bindBuffer: vi.fn((_target: number, buffer: object | null) => (bound = buffer)),
    bufferData: vi.fn((_target: number, bytes: number) => stores.set(bound!, new Uint32Array(bytes / 4))),
    bufferSubData: vi.fn((_target: number, at: number, data: Uint32Array, from: number, length: number) =>
      stores.get(bound!)!.set(data.subarray(from, from + length), at / 4)
    ),
    bindBufferRange: vi.fn((_target: number, point: number, buffer: object, at: number) =>
      ranges.set(point, { buffer, at })
    ),
  };
  const firstWordAt = (point: number) => {
    const { buffer, at } = ranges.get(point)!;
    return stores.get(buffer)![at / 4];
  };
  return { gl, firstWordAt };
}

/** A renderer that draws `material` with `program` on `gl`. */
function rendererOf(gl: Context, material: object, program: WebGLProgram) {
  const properties = new Map([[material, { currentProgram: { program } }]]);
  const has = (key: object) => properties.has(key);
  return { getContext: () => gl, properties: { has, get: properties.get.bind(properties) }, renders: 0 };
}

/** Draws `node` once, as the nodes handler binds it before a draw of `material`. */
function draw(node: UniformBlockNode, renderer: ReturnType<typeof rendererOf>, material: object) {
  bindBlocks(renderer as never, { material, renderId: ++renderer.renders } as never, [node]);
}

/** A node of `slots` whose blocks in `program` are `names`, bound to `words`. */
function nodeIn(program: WebGLProgram, names: readonly string[], words: BlockWords | null, slots = 1) {
  const node = new UniformBlockNode(slots);
  node.namesIn.set(program, names);
  node.wordsOf = () => words;
  return node;
}

describe('UniformBlockNode', () => {
  it('binds words of fewer slots than the block as a whole block from their place in one buffer', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const [first, second] = [new BlockWords(1), new BlockWords(1)];
    const node = nodeIn(program, ['NodeBuffer_object_0'], first, 4);
    node.takesShortWords = true;
    const renderer = rendererOf(gl, material, program);
    first.write(new Uint32Array([1, 2, 3, 4]));
    second.write(new Uint32Array([5, 6, 7, 8]));

    draw(node, renderer, material);
    node.wordsOf = () => second;
    draw(node, renderer, material);

    const ranges = gl.bindBufferRange.mock.calls.map(([, , buffer, at, bytes]) => ({ buffer, at, bytes }));
    expect(ranges).toEqual([
      { buffer: ranges[0]!.buffer, at: 0, bytes: 64 },
      { buffer: ranges[0]!.buffer, at: 24, bytes: 64 },
    ]);
    expect(gl.uploads).toEqual([
      [1, 2, 3, 4],
      [5, 6, 7, 8],
    ]);
    expect(gl.bufferSubData.mock.calls.map(([, at]) => at)).toEqual([0, 24]);
  });

  it('keeps the words of every surface when they fill more than one page', () => {
    const { gl, firstWordAt } = storingContextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0'], null, 1023);
    node.takesShortWords = true;
    const renderer = rendererOf(gl, material, program);
    const surfaces = Array.from({ length: 600 }, (_, index) => {
      const words = new BlockWords(11);
      words.write(new Uint32Array([index + 1]));
      return words;
    });
    const drawnWords = () =>
      surfaces.map((words) => {
        node.wordsOf = () => words;
        draw(node, renderer, material);
        return firstWordAt(23);
      });

    const [firstFrame, nextFrame] = [drawnWords(), drawnWords()];

    const everyIndex = surfaces.map((_, index) => index + 1);
    expect(firstFrame).toEqual(everyIndex);
    expect(nextFrame).toEqual(everyIndex);
  });

  it('uploads a changed word to its own place in a page', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const [first, second] = [new BlockWords(1), new BlockWords(1)];
    const node = nodeIn(program, ['NodeBuffer_object_0'], first, 4);
    node.takesShortWords = true;
    const renderer = rendererOf(gl, material, program);
    draw(node, renderer, material);
    node.wordsOf = () => second;
    draw(node, renderer, material);
    const secondAt = gl.bindBufferRange.mock.lastCall![3];

    second.setWord(2, 7);
    second.commitChanges();
    draw(node, renderer, material);

    expect(gl.bufferSubData.mock.lastCall![1]).toBe(secondAt + 2 * Uint32Array.BYTES_PER_ELEMENT);
    expect(gl.uploads.at(-1)).toEqual([7]);
  });

  it('refuses words that a block of another size holds', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const words = new BlockWords(1);
    const larger = nodeIn(program, ['NodeBuffer_object_0'], words, 4);
    larger.takesShortWords = true;
    const filled = nodeIn(program, ['NodeBuffer_object_1'], words);
    const renderer = rendererOf(gl, material, program);
    draw(larger, renderer, material);

    expect(() => draw(filled, renderer, material)).toThrow(
      'expected the 64 byte block that holds the words, got one of 16 bytes'
    );
  });

  it('uploads its words once for every draw of one version, and again after a write', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const words = new BlockWords(1);
    const node = nodeIn(program, ['NodeBuffer_object_0'], words);
    const renderer = rendererOf(gl, material, program);

    draw(node, renderer, material);
    draw(node, renderer, material);
    words.setWord(1, 2);
    words.commitChanges();
    draw(node, renderer, material);

    expect(gl.uploads).toEqual([[0, 0, 0, 0], [2]]);
    expect(gl.bufferSubData).toHaveBeenLastCalledWith(gl.UNIFORM_BUFFER, 4, words.words, 1, 1);
  });

  it('spans out-of-order writes and resets the range at the next edit', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const words = new BlockWords(2);
    const node = nodeIn(program, ['NodeBuffer_object_0'], words, 2);
    const renderer = rendererOf(gl, material, program);
    words.write(new Uint32Array([1, 2, 3, 4, 5, 6, 7, 8]));
    draw(node, renderer, material);
    words.setWord(5, 60);
    words.setWord(2, 30);
    words.setWord(6, 70);
    words.commitChanges();
    draw(node, renderer, material);
    words.setWord(7, 80);
    words.commitChanges();
    draw(node, renderer, material);

    expect(gl.uploads.slice(1)).toEqual([[30, 4, 5, 60, 70], [80]]);
    expect(gl.bufferSubData.mock.calls.slice(1).map(([, at]) => at)).toEqual([8, 28]);
  });

  it('requires the previous version on each context, including after a restore', () => {
    const [a, b] = [contextOf(), contextOf()];
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const words = new BlockWords(1);
    const node = nodeIn(program, ['NodeBuffer_object_0'], words);
    const first = rendererOf(a, material, program);
    const second = rendererOf(b, material, program);
    words.setWord(0, 4);
    words.commitChanges();
    draw(node, first, material);
    draw(node, second, material);
    words.setWord(1, 5);
    words.commitChanges();
    draw(node, first, material);
    words.setWord(2, 6);
    words.commitChanges();
    draw(node, first, material);
    draw(node, second, material);
    a.canvas.dispatchEvent(new Event('webglcontextrestored'));
    words.setWord(0, 7);
    words.commitChanges();
    draw(node, first, material);
    draw(node, second, material);

    expect(a.uploads).toEqual([[4, 0, 0, 0], [5], [6], [7, 5, 6, 0]]);
    expect(b.uploads).toEqual([[4, 0, 0, 0], [4, 5, 6, 0], [7]]);
  });

  it('keeps the full write after an empty fill or an edit outside the filled range', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const words = new BlockWords(1);
    const node = nodeIn(program, ['NodeBuffer_object_0'], words);
    const renderer = rendererOf(gl, material, program);
    words.write(new Uint32Array(0));
    draw(node, renderer, material);
    words.write(new Uint32Array([1, 2]));
    draw(node, renderer, material);
    words.setWord(3, 4);
    words.commitChanges();
    draw(node, renderer, material);
    words.write(new Uint32Array([7, 8, 9, 10]));
    draw(node, renderer, material);

    expect(gl.uploads).toEqual([
      [1, 2],
      [1, 2],
      [7, 8, 9, 10],
    ]);
  });

  it('allocates its buffer once, and uploads only the words a write filled', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const words = new BlockWords(2);
    const node = nodeIn(program, ['NodeBuffer_object_0'], words, 2);
    const renderer = rendererOf(gl, material, program);

    words.write(new Uint32Array([1, 2, 3, 4, 5]));
    draw(node, renderer, material);
    words.write(new Uint32Array([6]));
    draw(node, renderer, material);

    expect([gl.uploads, gl.bufferData.mock.calls]).toEqual([
      [[1, 2, 3, 4, 5], [6]],
      [[gl.UNIFORM_BUFFER, 32, gl.DYNAMIC_DRAW]],
    ]);
  });

  it('reconstructs each buffer over sparse edits, whole writes and gaps between draws', () => {
    const words = new BlockWords(8);
    const program = {} as WebGLProgram;
    const node = nodeIn(program, ['NodeBuffer_object_0'], words, 8);
    const material = materialOf();
    const views = [1, 2, 5].map((period) => {
      const gl = contextOf();
      return { period, gl, renderer: rendererOf(gl, material, program), gpu: new Uint32Array(32) };
    });
    for (let step = 0; step < 128; step++) {
      if (step % 17 === 0) words.write(new Uint32Array(32).fill(step));
      else {
        if (step % 3 !== 0) words.setWord((step * 11) % 32, 0x80000000 + step);
        if (step % 4 === 0) words.setWord((step * 7) % 32, step);
        words.commitChanges();
      }
      for (const { gl, renderer, period, gpu } of views) {
        if (step % period !== 0) continue;
        if (step === 60) {
          gl.canvas.dispatchEvent(new Event('webglcontextrestored'));
          gpu.fill(0);
        }
        const before = gl.uploads.length;
        draw(node, renderer, material);
        if (gl.uploads.length > before) {
          const [, byteOffset] = gl.bufferSubData.mock.calls[before]!;
          gpu.set(gl.uploads[before]!, byteOffset / Uint32Array.BYTES_PER_ELEMENT);
        }
        expect(gpu).toEqual(words.words);
      }
    }
  });

  it("binds each of a program's blocks at its own point, from the top point down, once a program", () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0', 'NodeBuffer_object_12'], new BlockWords(1));
    const renderer = rendererOf(gl, material, program);

    draw(node, renderer, material);
    draw(node, renderer, material);

    expect(gl.uniformBlockBinding.mock.calls).toEqual([
      [program, 19, 23],
      [program, 20, 22],
    ]);
  });

  it('binds a buffer to a point only when the point holds another', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const [first, second] = [new BlockWords(1), new BlockWords(1)];
    let words = first;
    const node = nodeIn(program, ['NodeBuffer_object_0'], null);
    node.wordsOf = () => words;
    const renderer = rendererOf(gl, material, program);

    draw(node, renderer, material);
    draw(node, renderer, material);
    words = second;
    draw(node, renderer, material);

    expect(gl.bindBufferBase).toHaveBeenCalledTimes(2);
  });

  it('makes, uploads and binds its buffer again after the context is restored', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(1));
    const renderer = rendererOf(gl, material, program);

    draw(node, renderer, material);
    gl.canvas.dispatchEvent(new Event('webglcontextrestored'));
    draw(node, renderer, material);

    expect([gl.createBuffer, gl.bindBufferBase].map((call) => call.mock.calls.length)).toEqual([2, 2]);
  });

  it('restores one copy of a shared scene for both programs until the last material goes', () => {
    const view = new PassView();
    const gl = contextOf();
    const first = view.surface();
    const second = view.surface('shader_type spatial; render_mode unshaded;');
    const drawPass = () =>
      view.render(() => {
        for (const spatial of [first, second]) {
          view.draw(spatial);
          const program = {} as WebGLProgram;
          const block = spatial.blocks.get('scene_data_block')!.node;
          block.namesIn.set(program, ['SceneData']);
          const renderer = rendererOf(gl, spatial.material, program);
          bindBlocks(renderer as never, view.frame, [block]);
        }
      });

    drawPass();
    expect(gl.uploads).toHaveLength(1);
    gl.canvas.dispatchEvent(new Event('webglcontextrestored'));
    drawPass();
    expect(gl.uploads).toHaveLength(2);
    expect(gl.uploads[1]).toEqual(gl.uploads[0]);
    first.material.dispose();
    expect(gl.deleteBuffer).not.toHaveBeenCalled();
    second.material.dispose();
    expect(gl.deleteBuffer).toHaveBeenCalledTimes(1);
  });

  it('deletes no buffer of a lost context, which the restored context does not own', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(1));

    draw(node, rendererOf(gl, material, program), material);
    gl.canvas.dispatchEvent(new Event('webglcontextrestored'));
    material.dispatchEvent({ type: 'dispose' });

    expect(gl.deleteBuffer).not.toHaveBeenCalled();
  });

  it('deletes its buffer when the last material that binds it is disposed', () => {
    const gl = contextOf();
    const program = {} as WebGLProgram;
    const [first, second] = [materialOf(), materialOf()];
    const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(1));

    const [drawsFirst, drawsSecond] = [rendererOf(gl, first, program), rendererOf(gl, second, program)];
    draw(node, drawsFirst, first);
    drawsSecond.renders = drawsFirst.renders;
    draw(node, drawsSecond, second);
    first.dispatchEvent({ type: 'dispose' });
    const whileBound = gl.deleteBuffer.mock.calls.length;
    second.dispatchEvent({ type: 'dispose' });

    expect([whileBound, gl.deleteBuffer.mock.calls.length]).toEqual([0, 1]);
  });

  it('deletes the buffer of words collected while their material lives on, and only once', () => {
    const registries: { free: (held: unknown) => void; held: Map<unknown, unknown> }[] = [];
    vi.stubGlobal(
      'FinalizationRegistry',
      class {
        readonly held = new Map<unknown, unknown>();
        constructor(readonly free: (held: unknown) => void) {
          registries.push(this);
        }
        register(_words: object, held: unknown, token: unknown) {
          this.held.set(token, held);
        }
        unregister(token: unknown) {
          this.held.delete(token);
        }
      }
    );
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(1));

    draw(node, rendererOf(gl, material, program), material);
    vi.unstubAllGlobals();
    for (const registry of registries) registry.held.forEach((held) => registry.free(held));
    const onCollect = gl.deleteBuffer.mock.calls.length;
    material.dispatchEvent({ type: 'dispose' });

    expect([onCollect, gl.deleteBuffer.mock.calls.length]).toEqual([1, 1]);
  });

  it('leaves no dispose listener on a living material once its words are collected', () => {
    const registries: { free: (held: unknown) => void; held: Map<unknown, unknown> }[] = [];
    vi.stubGlobal(
      'FinalizationRegistry',
      class {
        readonly held = new Map<unknown, unknown>();
        constructor(readonly free: (held: unknown) => void) {
          registries.push(this);
        }
        register(_words: object, held: unknown, token: unknown) {
          this.held.set(token, held);
        }
        unregister(token: unknown) {
          this.held.delete(token);
        }
      }
    );
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(1));

    draw(node, rendererOf(gl, material, program), material);
    vi.unstubAllGlobals();
    for (const registry of registries) registry.held.forEach((held) => registry.free(held));

    expect(
      (material as unknown as { _listeners?: { dispose?: unknown[] } })._listeners?.dispose ?? []
    ).toEqual([]);
  });

  it('lets a material dropped without a dispose be collected with the words it holds', async () => {
    const gl = contextOf();
    const dropped = (() => {
      const [material, program] = [materialOf(), {} as WebGLProgram];
      const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(1));
      Object.assign(material, { node });
      draw(node, rendererOf(gl, material, program), material);
      return new WeakRef(material);
    })();

    await collectGarbage([dropped]);

    expect(dropped.deref()).toBeUndefined();
  });

  it('deletes its buffer at a dispose once every other material that bound it is collected', async () => {
    const gl = contextOf();
    const [kept, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(1));
    const previous = (() => {
      const dropped = materialOf();
      draw(node, rendererOf(gl, dropped, program), dropped);
      return new WeakRef(dropped);
    })();
    draw(node, rendererOf(gl, kept, program), kept);

    await collectGarbage([previous]);
    kept.dispatchEvent({ type: 'dispose' });

    expect(gl.deleteBuffer).toHaveBeenCalledTimes(1);
  });

  it('binds again for the same draw number of another renderer', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const [first, second] = [new BlockWords(1), new BlockWords(1)];
    let words = first;
    const node = nodeIn(program, ['NodeBuffer_object_0'], null);
    node.wordsOf = () => words;

    draw(node, rendererOf(gl, material, program), material);
    words = second;
    draw(node, rendererOf(gl, material, program), material);

    expect(gl.bindBufferBase).toHaveBeenCalledTimes(2);
  });

  it('binds nothing before the handler names its blocks in the program', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn({} as WebGLProgram, ['NodeBuffer_object_0'], new BlockWords(1));

    draw(node, rendererOf(gl, material, program), material);

    expect([gl.bufferData, gl.bindBufferBase].map((call) => call.mock.calls.length)).toEqual([0, 0]);
  });

  it('binds no point to a block the driver dropped', () => {
    const gl = contextOf(['NodeBuffer_object_0']);
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(1));

    draw(node, rendererOf(gl, material, program), material);

    expect(gl.uniformBlockBinding).not.toHaveBeenCalled();
  });

  it('refuses words of fewer slots than a block that takes whole words', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(1), 2);

    expect(() => draw(node, rendererOf(gl, material, program), material)).toThrow(
      'expected 2 slots for the block, got 1'
    );
  });

  it('refuses words of more slots than its block', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(2));

    expect(() => draw(node, rendererOf(gl, material, program), material)).toThrow(
      'expected at most 1 slots for the block, got 2'
    );
  });
});

describe('BlockWords', () => {
  it('keeps the last update available through unchanged packs and invalidates it on a full write', () => {
    const words = new BlockWords(1);
    words.setWord(2, 3);
    words.commitChanges();
    words.commitChanges();
    expect(words.version).toBe(1);
    expect(words.changes).toEqual({ fromVersion: 0, first: 2, end: 3 });
    expect(() => words.write(new Uint32Array(5))).toThrow('expected at most 4 words');
    expect(words.version).toBe(1);
    words.write(new Uint32Array(4));
    expect(words.changes.fromVersion).toBe(-1);
    expect(words.version).toBe(2);
  });

  it('writes words from the first slot, fills only them, and moves its version', () => {
    const words = new BlockWords(2);
    words.write(new Uint32Array([1, 2]));
    expect([[...words.words.subarray(0, words.filledWords)], words.version]).toEqual([[1, 2], 1]);
  });

  it('answers whether a word changed', () => {
    const words = new BlockWords(1);
    expect([words.setWord(0, 7), words.setWord(0, 7)]).toEqual([true, false]);
  });
});

describe('UniformBlockNode update', () => {
  it('runs its draw hook and binds nothing, so the nodes after it can still write', () => {
    const gl = contextOf();
    const [material, program] = [materialOf(), {} as WebGLProgram];
    const node = nodeIn(program, ['NodeBuffer_object_0'], new BlockWords(1));
    const hook = vi.fn();
    node.beforeDraw = hook;

    node.update({ renderer: rendererOf(gl, material, program), material, renderId: 1 } as never);

    expect([hook.mock.calls.length, gl.bufferData.mock.calls.length]).toEqual([1, 0]);
  });
});

describe('UniformBlockNode slot', () => {
  it('loads a slot of a loop-changed index inside the loop, so each pass reads its own slot', () => {
    const block = new UniformBlockNode(4);
    const fragmentNode = Fn(() => {
      const index = uint(0).toVar();
      const total = float(0).toVar();
      Loop(() => {
        If(index.greaterThanEqual(uint(3)), () => Break());
        const slot = block.slot(int(index)) as unknown as Record<'x' | 'y', never>;
        total.addAssign(add(uintBitsToFloat(slot.x) as never, uintBitsToFloat(slot.y) as never) as never);
        index.addAssign(uint(1));
      });
      return vec4(total);
    })();

    const { fragment } = generatedProgram({ fragmentNode });

    const main = fragment.slice(fragment.indexOf('void main'));
    expect(main.indexOf('nodeUniform0[')).toBeGreaterThan(main.indexOf('while'));
  });
});

describe('UniformRanges', () => {
  it('aligns each draw and keeps room to bind a full block at its offset', () => {
    const ranges = new UniformRanges(256);
    expect(ranges.reserve(128)).toBe(0);
    ranges.words.words[0] = 0x7fc00002;
    const offset = ranges.reserve(384);
    expect(offset).toBe(256);
    expect(ranges.words.words.byteLength).toBeGreaterThanOrEqual(offset + LEAST_UNIFORM_BLOCK_BYTES);
    expect(ranges.words.words[0]).toBe(0x7fc00002);
    expect(ranges.changedBytes()).toBe(256 + 384);
  });

  it('starts each pass at zero even after a full block', () => {
    const ranges = new UniformRanges(64);
    ranges.reserve(LEAST_UNIFORM_BLOCK_BYTES);
    expect(ranges.reserve(16)).toBe(LEAST_UNIFORM_BLOCK_BYTES);
    ranges.clear();
    expect(ranges.changedBytes()).toBe(0);
    expect(ranges.reserve(64)).toBe(0);
  });

  it.each([0, -16, 4, LEAST_UNIFORM_BLOCK_BYTES + 16])(
    'rejects a range of %i bytes before reserving any space',
    (bytes) => {
      const ranges = new UniformRanges(256);
      expect(() => ranges.reserve(bytes)).toThrow(/uniform block/);
      expect(ranges.reserve(16)).toBe(0);
    }
  );
});
