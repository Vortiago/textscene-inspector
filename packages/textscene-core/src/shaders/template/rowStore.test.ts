import { vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { DataTexture } from 'three';
import { TextureNode } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { generatedFragmentShader } from '../generatedShader.testkit';
import type { StructValue } from '../language/emitValue.js';
import {
  FrameRowStore,
  ROW_TEXELS,
  RowStore,
  rowTextureHolding,
  TEXEL_WORDS,
  type RowRegion,
} from './rowStore.js';
import { RowBlock } from './rowBlock.js';

const ROW_WORDS = ROW_TEXELS * TEXEL_WORDS;

/** A block of one uint, `flags`, in `store`. */
const flagsBlock = (store: RowStore) =>
  new RowBlock([{ name: 'flags', type: 'uint' }], 'std430', () => undefined, store);

const flagsOf = (rows: RowBlock) => (rows.value as StructValue).members.get('flags') as Node;

/** Runs the per-draw update of a fetch of `region`, as three does before the first draw. */
function drawOnce(store: RowStore, region: RowRegion): void {
  const fetch = store.fetch(region, 0 as never, 0 as never) as unknown as TextureNode;
  fetch.update({ renderId: 1, object: {} } as never);
}

describe('RowStore', () => {
  it('reports the changed word interval before aligning to texels', () => {
    const store = new RowStore();
    const region = store.region();
    const dirty = { first: 0, end: 0 };
    store.write(region, Uint32Array.of(1, 2, 3, 4));
    store.write(region, Uint32Array.of(1, 3, 5, 4), dirty);
    expect(dirty).toEqual({ first: 1, end: 3 });
  });

  it('asks for a full upload when the region outgrows its layout', () => {
    const store = new RowStore();
    const region = store.region();
    const dirty = { first: 1, end: 2 };
    store.write(region, Uint32Array.of(1));
    store.write(region, new Uint32Array(ROW_TEXELS * TEXEL_WORDS + 1), dirty);
    expect(dirty.end).toBe(0);
  });

  it('leaves the span alone when removing an already zero tail', () => {
    const store = new RowStore();
    const region = store.region();
    const dirty = { first: 1, end: 2 };
    store.write(region, Uint32Array.of(1, 0, 0));
    expect(store.write(region, Uint32Array.of(1), dirty)).toBe(false);
    expect(dirty).toEqual({ first: 1, end: 2 });
  });

  it('reads every block of a program through one sampler', () => {
    const store = new RowStore();
    const [first, second] = [flagsBlock(store), flagsBlock(store)];
    const read = vec4(flagsOf(first) as never, flagsOf(second) as never, 0, 0) as unknown as Node;
    expect(generatedFragmentShader(read).match(/uniform usampler2D/g)).toHaveLength(1);
  });

  it("reads its first block from row 0 as a constant, so no draw binds three's per-object group for it", () => {
    const rows = flagsBlock(new RowStore());
    expect(generatedFragmentShader(vec4(flagsOf(rows) as never, 0, 0, 0) as unknown as Node)).not.toMatch(
      /uniform object\b/
    );
  });

  it('reads a frame block from the row it is given, which moves as the frame grows', () => {
    const rows = flagsBlock(new FrameRowStore());
    expect(generatedFragmentShader(vec4(flagsOf(rows) as never, 0, 0, 0) as unknown as Node)).toMatch(
      /uniform object\b/
    );
  });

  it('reads two unwritten stores through two samplers, as each may take its own texture at a write', () => {
    const [first, second] = [flagsBlock(new RowStore()), flagsBlock(new RowStore())];
    const read = vec4(flagsOf(first) as never, flagsOf(second) as never, 0, 0) as unknown as Node;
    expect(generatedFragmentShader(read).match(/uniform usampler2D/g)).toHaveLength(2);
  });

  it('reads its rows as stored, with no flip branch at each fetch', () => {
    const rows = flagsBlock(new RowStore());
    expect(generatedFragmentShader(vec4(flagsOf(rows) as never, 0, 0, 0) as unknown as Node)).not.toContain(
      'textureSize'
    );
  });

  it('moves the regions after a block that grows, with their words', () => {
    const store = new RowStore();
    const [first, second] = [store.region(), store.region()];
    store.write(second, Uint32Array.of(9));
    store.write(first, new Uint32Array(ROW_WORDS + 1));
    const data = (store.texture.image as { data: Uint32Array }).data;
    expect([second.firstRow, data[2 * ROW_WORDS]]).toEqual([2, 9]);
  });

  it('keeps the rows of its longest write, so draws of other lengths lay nothing out between them', () => {
    const store = new RowStore();
    const region = store.region();
    store.write(region, new Uint32Array(ROW_WORDS + 1));
    const texture = store.texture.image;
    store.write(region, Uint32Array.of(7));
    const data = (store.texture.image as { data: Uint32Array }).data;
    expect([region.rows, store.texture.image === texture, data[0], data[ROW_WORDS]]).toEqual([2, true, 7, 0]);
  });

  it('reads the texture of a draw once, however many fetches the program makes', () => {
    const store = new RowStore();
    const region = store.region();
    let reads = 0;
    store.readEachDraw(region, () => (reads++, null));
    const fetches = [
      store.fetch(region, 0 as never, 0 as never),
      store.fetch(region, 1 as never, 0 as never),
    ];
    const draw = { renderId: 1, object: {} } as never;
    for (const fetch of fetches) (fetch as unknown as { update(frame: never): void }).update(draw);
    expect(reads).toBe(1);
  });

  it('points a clone of a fetch, as a material copy makes, at the texture a draw reads', () => {
    const store = new RowStore();
    const region = store.region();
    const texture = new DataTexture();
    store.readEachDraw(region, () => texture);
    const copy = (store.fetch(region, 0 as never, 0 as never) as unknown as TextureNode).clone();
    (copy as unknown as { update(frame: never): void }).update({ renderId: 1, object: {} } as never);
    expect(copy.value).toBe(texture);
  });

  it('sets one texture a draw, however many fetches the programs hold', () => {
    const store = new RowStore();
    const region = store.region();
    store.readEachDraw(region, () => new DataTexture());
    const fetches = Array.from({ length: 50 }, (_, x) => store.fetch(region, x as never, 0 as never));
    const sets = vi.spyOn(TextureNode.prototype, 'value', 'set');
    (fetches[0] as unknown as { update(frame: never): void }).update({ renderId: 1, object: {} } as never);
    expect(sets).toHaveBeenCalledTimes(1);
    sets.mockRestore();
  });

  it('uploads nothing for a write of the words the texture already holds, as each shadow pass draws', () => {
    const store = new RowStore();
    const region = store.region();
    store.write(region, Uint32Array.of(1, 2));
    const { version } = store.texture;
    store.write(region, Uint32Array.of(1, 2));
    expect(store.texture.version).toBe(version);
  });

  it('uploads a write that only drops words from the end', () => {
    const store = new RowStore();
    const region = store.region();
    store.write(region, Uint32Array.of(1, 2));
    const { version } = store.texture;
    store.write(region, Uint32Array.of(1));
    expect(store.texture.version).toBeGreaterThan(version);
  });

  it('clears the words a shorter write leaves', () => {
    const store = new RowStore();
    const region = store.region();
    store.write(region, Uint32Array.of(1, 2));
    store.write(region, Uint32Array.of(3));
    expect([...(store.texture.image as { data: Uint32Array }).data.slice(0, 2)]).toEqual([3, 0]);
  });

  it('reads one texture of zeros from every store no draw has written, as Godot binds its default buffer', () => {
    const stores = [new RowStore(), new RowStore()];
    const read = stores.map((store) => {
      drawOnce(store, store.region());
      return store.node.value;
    });
    expect(read[0]).toBe(read[1]);
  });

  it('reads the texture of zeros before its first draw, so a fetch three never updates binds no texture of its own', () => {
    const store = new RowStore();
    store.region();
    expect(store.node.value).toBe(new RowStore().node.value);
  });

  it('reads its own texture once a draw has written it', () => {
    const store = new RowStore();
    const region = store.region();
    store.writeEachDraw(region, () => Uint32Array.of(1));
    drawOnce(store, region);
    expect(store.node.value).toBe(store.texture);
  });

  it('reads the texture of zeros while its draws write no words, as a mesh of no instances binds in Godot', () => {
    const store = new RowStore();
    const region = store.region();
    store.writeEachDraw(region, () => null);
    drawOnce(store, region);
    expect(store.node.value).toBe(new RowStore().node.value);
  });
});

describe('rowTextureHolding', () => {
  it('holds the words in a new texture of as many rows as they take', () => {
    const texture = rowTextureHolding(new Uint32Array(ROW_WORDS + 1).fill(3), undefined);
    expect([texture.image.height, (texture.image as { data: Uint32Array }).data[ROW_WORDS]]).toEqual([2, 3]);
  });

  it('rewrites a held texture of the same rows, and marks it for upload', () => {
    const held = rowTextureHolding(Uint32Array.of(1, 2), undefined);
    const { version } = held;
    const texture = rowTextureHolding(Uint32Array.of(5), held);
    const { data } = texture.image as { data: Uint32Array };
    expect([texture === held, data[0], data[1], texture.version > version]).toEqual([true, 5, 0, true]);
  });

  it('makes a new texture for words that take more rows than the held one (edge)', () => {
    const held = rowTextureHolding(Uint32Array.of(1), undefined);
    expect(rowTextureHolding(new Uint32Array(ROW_WORDS + 1), held)).not.toBe(held);
  });
});
