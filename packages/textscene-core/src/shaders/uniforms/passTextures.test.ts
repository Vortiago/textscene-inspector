import { Texture } from 'three';
import { TextureNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { bindTexture, PassTextures } from './passTextures.js';

describe('bindTexture', () => {
  it('uses the given texture when a sampler has no live copy', () => {
    const node = new TextureNode(new Texture());
    const source = new Texture();
    bindTexture(node, source);
    expect(node.value).toBe(source);
  });

  it('reads the latest copy when the source changes', () => {
    const node = new TextureNode(new Texture());
    const fallback = new Texture();
    const live = { texture: new Texture() };
    bindTexture(node, fallback, live);
    expect(node.value).toBe(live.texture);
    live.texture = new Texture();
    bindTexture(node, fallback, live);
    expect(node.value).toBe(live.texture);
  });

  it('allows a second sampler and another source to read while the first is still binding', () => {
    const first = new TextureNode(new Texture());
    const second = new TextureNode(new Texture());
    const outer = new Texture();
    const inner = new Texture();
    const fallback = new Texture();
    let reads = 0;
    const other = {
      get texture(): Texture {
        bindTexture(first, fallback, live);
        return inner;
      },
    };
    const live = {
      get texture(): Texture {
        if (++reads !== 1) return inner;
        bindTexture(second, fallback, live);
        bindTexture(first, fallback, other);
        expect(first.value).toBe(inner);
        return outer;
      },
    };
    bindTexture(first, fallback, live);
    expect(reads).toBe(2);
    expect(first.value).toBe(outer);
    expect(second.value).toBe(inner);
  });

  it('replaces a stale copy with the fallback when the buffer is unavailable', () => {
    const node = new TextureNode(new Texture());
    const fallback = new Texture();
    bindTexture(node, fallback, { texture: null });
    expect(node.value).toBe(fallback);
  });
});

describe('PassTextures', () => {
  it('restores a host edit and follows a new live copy on separate samplers', () => {
    const pass = new PassTextures();
    const screen = new TextureNode(new Texture());
    const depth = new TextureNode(new Texture());
    const colour = new Texture();
    const live = { texture: new Texture() };
    pass.bind(screen, colour);
    pass.bind(depth, new Texture(), live);
    expect(screen.value).toBe(colour);
    expect(depth.value).toBe(live.texture);

    screen.value = new Texture();
    live.texture = new Texture();
    pass.restore();
    expect(screen.value).toBe(colour);
    expect(depth.value).toBe(live.texture);
  });

  it('returns to the fallback when a live copy disappears between draws', () => {
    const pass = new PassTextures();
    const node = new TextureNode(new Texture());
    const fallback = new Texture();
    const live: { texture: Texture | null } = { texture: new Texture() };
    pass.bind(node, fallback, live);
    expect(node.value).toBe(live.texture);
    live.texture = null;
    pass.restore();
    expect(node.value).toBe(fallback);
  });

  it('releases a failed read and keeps the sampler stable during a nested restore', () => {
    const pass = new PassTextures();
    const initial = new Texture();
    const next = new Texture();
    const node = new TextureNode(initial);
    let reads = 0;
    const live = {
      get texture() {
        if (++reads === 1) throw new Error('Copy unavailable');
        if (reads === 2) pass.restore();
        expect(node.value).toBe(initial);
        return next;
      },
    };
    expect(() => pass.bind(node, new Texture(), live)).toThrow('Copy unavailable');
    pass.restore();
    expect(reads).toBe(2);
    expect(node.value).toBe(next);
  });

  it('keeps live and fallback sources when another sampler arrives during the draw', () => {
    const first = new PassTextures();
    const screen = new TextureNode(new Texture());
    const depth = new TextureNode(new Texture());
    const fallback = new Texture();
    const atlas = new Texture();
    let live: Texture | null = new Texture();
    let reads = 0;
    first.bind(screen, fallback, {
      get texture() {
        reads++;
        return live;
      },
    });
    const next = new PassTextures();
    const edit = new Texture();
    screen.value = edit;
    next.continueFrom(first);
    next.bind(depth, atlas);
    first.clear();
    expect(screen.value).toBe(edit);
    expect(reads).toBe(1);

    live = new Texture();
    depth.value = edit;
    next.restore();
    expect(screen.value).toBe(live);
    expect(depth.value).toBe(atlas);
    live = null;
    next.restore();
    expect(screen.value).toBe(fallback);
  });

  it('stops restoring samplers that the next pass drops', () => {
    const pass = new PassTextures();
    const kept = new TextureNode(new Texture());
    const dropped = new TextureNode(new Texture());
    pass.bind(kept, new Texture(), { texture: new Texture() });
    pass.bind(dropped, new Texture());
    const changed = new Texture();
    dropped.value = changed;
    pass.begin();
    const next = new Texture();
    pass.bind(kept, next);
    pass.releaseUnused();
    kept.value = changed;
    pass.restore();
    expect(kept.value).toBe(next);
    expect(dropped.value).toBe(changed);
    const visited: TextureNode[] = [];
    pass.forEach((node) => visited.push(node));
    expect(visited).toHaveLength(1);
    expect(visited[0]).toBe(kept);

    pass.clear();
    kept.value = changed;
    pass.restore();
    expect(kept.value).toBe(changed);
  });
});
