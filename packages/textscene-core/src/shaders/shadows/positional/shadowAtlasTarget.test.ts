/**
 * Each test imports a fresh copy of the module, so the holders one test leaves never reach the next.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { LightShadowInternals } from '../sharedAtlasShadow';

type AtlasTarget = typeof import('./shadowAtlasTarget');

let target: AtlasTarget;

beforeEach(async () => {
  vi.resetModules();
  target = await import('./shadowAtlasTarget');
});

/** Counts the times the atlas frees its GPU memory. */
function freesOf(atlas: THREE.WebGLRenderTarget): () => number {
  let count = 0;
  atlas.addEventListener('dispose', () => count++);
  return () => count;
}

describe('the positional shadow atlas texture', () => {
  it('holds 16-bit depth that a linear filter compares, strictly nearer reading as lit', () => {
    const depth = target.positionalShadowAtlasDepth();
    expect(depth.format).toBe(THREE.DepthFormat);
    expect(depth.type).toBe(THREE.UnsignedShortType);
    expect(depth.compareFunction).toBe(THREE.LessCompare);
    expect([depth.minFilter, depth.magFilter]).toEqual([THREE.LinearFilter, THREE.LinearFilter]);
  });

  it('keeps one depth texture through a material’s uniform clone', () => {
    const uniforms = { atlas: { value: target.positionalShadowAtlasDepth() } };
    expect(THREE.UniformsUtils.clone(uniforms).atlas!.value).toBe(target.positionalShadowAtlasDepth());
  });

  it('holds the depth in its colour too, as two exact bytes a raw read takes', () => {
    const colour = target.positionalShadowAtlasColour();
    expect(target.positionalShadowAtlas().texture).toBe(colour);
    expect([colour.format, colour.type]).toEqual([THREE.RGFormat, THREE.UnsignedByteType]);
    expect([colour.minFilter, colour.magFilter]).toEqual([THREE.NearestFilter, THREE.NearestFilter]);
  });

  it('keeps one colour texture through a material’s uniform clone (edge case)', () => {
    const uniforms = { atlas: { value: target.positionalShadowAtlasColour() } };
    expect(THREE.UniformsUtils.clone(uniforms).atlas!.value).toBe(target.positionalShadowAtlasColour());
  });

  it('resizes its colour with the atlas (edge case)', () => {
    target.holdPositionalShadowAtlas({}, 2048);
    expect(target.positionalShadowAtlasColour().image).toMatchObject({ width: 2048, height: 2048 });
  });
});

describe('positional atlas colour readers', () => {
  it('counts each view once across repeated queries and updates', () => {
    target.holdPositionalShadowAtlas({}, 4096);
    target.setPositionalColourReader(true);
    target.setPositionalColourReader(true);
    expect(target.positionalColourRead()).toBe(true);
    expect(target.positionalColourRead()).toBe(true);
    target.setPositionalColourReader(false);
    expect(target.positionalColourRead()).toBe(false);
    target.setPositionalColourReader(false);
    target.setPositionalColourReader(true);
    expect(target.positionalColourRead()).toBe(true);
  });

  it('ignores a reader until a viewport holds the atlas', () => {
    target.setPositionalColourReader(true);
    expect(target.positionalColourRead()).toBe(false);
    target.holdPositionalShadowAtlas({}, 4096);
    expect(target.positionalColourRead()).toBe(false);
  });

  it('combines both viewports on a shared target until the last reader leaves', () => {
    const first = {};
    const second = {};
    target.holdPositionalShadowAtlas(first, 4096);
    target.setPositionalColourReader(true);
    expect(target.positionalColourRead()).toBe(true);
    target.holdPositionalShadowAtlas(second, 4096);
    target.setPositionalColourReader(false);
    expect(target.positionalColourRead()).toBe(true);
    target.holdPositionalShadowAtlas(first, 4096);
    expect(target.positionalColourRead()).toBe(false);
    target.holdPositionalShadowAtlas(second, 4096);
    target.setPositionalColourReader(true);
    expect(target.positionalColourRead()).toBe(true);
    target.releasePositionalShadowAtlas(second);
    target.holdPositionalShadowAtlas(first, 4096);
    expect(target.positionalColourRead()).toBe(false);
  });

  it('counts a surviving reader only while a writer shares its atlas', () => {
    const writer = {};
    target.holdPositionalShadowAtlas({}, 4096);
    target.setPositionalColourReader(true);
    target.holdPositionalShadowAtlas(writer, 4096);
    expect(target.positionalColourRead()).toBe(true);
    target.releasePositionalShadowAtlas(writer);
    expect(target.positionalColourRead()).toBe(false);
    target.holdPositionalShadowAtlas(writer, 4096);
    expect(target.positionalColourRead()).toBe(true);
  });

  it('drops a reader when its next fit has no visible shadow light to visit', () => {
    const first = {};
    const second = {};
    target.holdPositionalShadowAtlas(first, 4096);
    target.setPositionalColourReader(true);
    target.holdPositionalShadowAtlas(second, 4096);
    expect(target.positionalColourRead()).toBe(true);
    target.holdPositionalShadowAtlas(first, 4096);
    // The first viewport retains the hidden light's slot and has no draw that could update it.
    target.holdPositionalShadowAtlas(second, 4096);
    expect(target.positionalColourRead()).toBe(false);
  });

  it('keeps separate targets independent', () => {
    const first = {};
    target.holdPositionalShadowAtlas(first, 4096);
    target.setPositionalColourReader(true);
    target.holdPositionalShadowAtlas({}, 2048);
    expect(target.positionalColourRead()).toBe(false);
  });

  it('moves the reader when one viewport changes canvas without another fit', () => {
    const first = {};
    const second = {};
    target.holdPositionalShadowAtlas({}, 4096);
    target.setPositionalColourReader(true, 3, first);
    target.setPositionalColourReader(true, 9, second);
    target.holdPositionalShadowAtlas({}, 4096);
    target.setPositionalColourReader(false, 3, first);
    expect(target.positionalColourRead()).toBe(false);
    target.setPositionalColourReader(false, 9, second);
    expect(target.positionalColourRead()).toBe(true);
  });

  it('discards readers of an evicted target without a frame clock', () => {
    const small = new Set<THREE.WebGLRenderTarget>();
    for (let index = 0; index < 5; index++) {
      target.holdPositionalShadowAtlas({}, 2048);
      small.add(target.positionalShadowAtlas());
      target.setPositionalColourReader(true);
    }
    target.holdPositionalShadowAtlas({}, 4096);
    expect(small.has(target.positionalShadowAtlas())).toBe(true);
    expect(target.positionalColourRead()).toBe(false);
  });

  it('keeps a later reader through one frame, drops a paused view and resumes on its next draw', () => {
    const early = {};
    const late = {};
    function draw(view: object, frame: number, reads: boolean) {
      target.holdPositionalShadowAtlas(view, 4096);
      target.setPositionalColourReader(reads, frame);
      return target.positionalColourRead();
    }
    expect(draw(early, 1, false)).toBe(false);
    expect(draw(late, 1, true)).toBe(true);
    const shared = target.positionalShadowAtlas();
    expect(draw(early, 2, false)).toBe(true);
    expect(draw(early, 2, false)).toBe(true);
    expect(draw(late, 2, true)).toBe(true);
    expect(draw(early, 3, false)).toBe(true);
    expect(draw(early, 4, false)).toBe(false);
    expect(draw(late, 4, true)).toBe(true);
    expect(draw(early, 4, false)).toBe(true);
    expect(target.positionalShadowAtlas()).toBe(shared);
    target.releasePositionalShadowAtlas(late);
    expect(target.positionalColourRead()).toBe(false);
  });

  it.each([10, 1])('can release an expired reader immediately after a jump from frame 7 to %i', (frame) => {
    const paused = {};
    const writer = {};
    target.holdPositionalShadowAtlas(paused, 4096);
    target.setPositionalColourReader(true, 7);
    target.holdPositionalShadowAtlas(writer, 4096);
    target.setPositionalColourReader(false, frame);
    expect(target.positionalColourRead()).toBe(false);
    target.releasePositionalShadowAtlas(paused);
    target.setPositionalColourReader(true, frame);
    expect(target.positionalColourRead()).toBe(true);
    target.setPositionalColourReader(false, frame + 1);
    expect(target.positionalColourRead()).toBe(false);
  });

  it('keeps the frame clocks of two canvases with the same target independent', () => {
    const a = {};
    const b = {};
    const early = {};
    const late = {};
    const other = {};
    target.holdPositionalShadowAtlas(late, 4096);
    const shared = target.positionalShadowAtlas();
    target.setPositionalColourReader(true, 100, a);
    target.holdPositionalShadowAtlas(other, 4096);
    expect(target.positionalShadowAtlas()).toBe(shared);
    target.setPositionalColourReader(false, 57, b);
    expect(target.positionalColourRead()).toBe(false);
    target.holdPositionalShadowAtlas(early, 4096);
    expect(target.positionalShadowAtlas()).toBe(shared);
    target.setPositionalColourReader(false, 101, a);
    expect(target.positionalColourRead()).toBe(true);
    target.setPositionalColourReader(false, 102, a);
    expect(target.positionalColourRead()).toBe(false);
  });

  it('forgets readers when a new viewport takes the sole released target', () => {
    const first = {};
    target.holdPositionalShadowAtlas(first, 4096);
    const shared = target.positionalShadowAtlas();
    target.setPositionalColourReader(true);
    expect(target.positionalColourRead()).toBe(true);
    target.releasePositionalShadowAtlas(first);
    expect(shared.width).toBe(1);
    target.holdPositionalShadowAtlas({}, 4096);
    expect(target.positionalShadowAtlas()).toBe(shared);
    expect(target.positionalColourRead()).toBe(false);
  });

  it('keeps a surviving reader through a resize and drops it on reassignment', () => {
    const small = {};
    const large = {};
    target.holdPositionalShadowAtlas(small, 2048);
    target.setPositionalColourReader(true);
    target.holdPositionalShadowAtlas(large, 8192);
    expect(target.positionalColourRead()).toBe(true);
    target.holdPositionalShadowAtlas(small, 4096);
    expect(target.positionalColourRead()).toBe(false);
  });
});

describe('holdPositionalShadowAtlas', () => {
  it('binds the requested size when a second viewport draws', () => {
    target.holdPositionalShadowAtlas({}, 2048);
    target.holdPositionalShadowAtlas({}, 4096);
    expect([target.positionalShadowAtlas().width, target.positionalShadowAtlas().height]).toEqual([
      4096, 4096,
    ]);
  });

  it('keeps both attachments when another camera uses the same slots', () => {
    const main = {};
    target.holdPositionalShadowAtlas(main, 4096);
    const depth = target.positionalShadowAtlasDepth();
    const colour = target.positionalShadowAtlasColour();
    const frees = freesOf(target.positionalShadowAtlas());
    target.holdPositionalShadowAtlas({}, 2048);
    expect(target.positionalShadowAtlas().width).toBe(2048);
    expect(target.positionalShadowAtlasDepth()).not.toBe(depth);
    expect(target.positionalShadowAtlasColour()).not.toBe(colour);
    target.holdPositionalShadowAtlas(main, 4096);
    expect(target.positionalShadowAtlasDepth()).toBe(depth);
    expect(target.positionalShadowAtlasColour()).toBe(colour);
    expect(frees()).toBe(0);
  });

  it('evicts enough targets for a larger atlas and preserves its requested resolution', () => {
    const live = new Map<THREE.WebGLRenderTarget, number>();
    const requests = new Map<object, number>();
    function use(holder: object, side: number) {
      requests.set(holder, side);
      target.holdPositionalShadowAtlas(holder, side);
      const atlas = target.positionalShadowAtlas();
      expect(atlas.width).toBeGreaterThanOrEqual(side);
      expect(atlas.height).toBe(atlas.width);
      if (!live.has(atlas)) {
        live.set(atlas, atlas.width * atlas.height);
        atlas.addEventListener('dispose', () => live.delete(atlas));
      }
      const texels = [...live.values()].reduce((sum, pixels) => sum + pixels, 0);
      const largest = Math.max(...requests.values());
      expect(texels).toBeLessThanOrEqual(Math.max(largest ** 2, 4096 ** 2 + 2048 ** 2));
    }

    for (let view = 0; view < 12; view++) use({}, 2048);
    const holder = {};
    use(holder, 4096);
    use({}, 512);
    use(holder, 8192);
    expect(live.size).toBe(1);
    use({}, 2048);
    expect(target.positionalShadowAtlas().width).toBe(8192);
    use(holder, 4096);
    expect(target.positionalShadowAtlas().width).toBe(4096);
  });

  it.each([
    [4096, 4096],
    [4096, 2048, 1024, 512],
    [256, 512, 1024, 128, 2048, 64, 256, 1024],
    [1024, 8192, 2048, 4096],
  ])('keeps allocations stable across repeated viewport draws (%#)', (...sizes) => {
    const views = sizes.map((side) => ({ side }));
    const targets = new Map<THREE.WebGLRenderTarget, number>();
    let disposals = 0;
    for (const view of views) {
      target.holdPositionalShadowAtlas(view, view.side);
      targets.set(target.positionalShadowAtlas(), target.positionalShadowAtlasBuild());
    }
    for (const atlas of targets.keys()) atlas.addEventListener('dispose', () => disposals++);
    for (let frame = 0; frame < 12; frame++) {
      for (const view of views) {
        target.holdPositionalShadowAtlas(view, view.side);
        const atlas = target.positionalShadowAtlas();
        expect(targets.get(atlas)).toBe(target.positionalShadowAtlasBuild());
        expect(atlas.width).toBeGreaterThanOrEqual(view.side);
        expect(atlas.height).toBeGreaterThanOrEqual(view.side);
      }
    }
    expect(disposals).toBe(0);
    for (const view of views) target.releasePositionalShadowAtlas(view);
    expect(target.positionalShadowAtlas().width).toBe(1);
  });

  it('keeps a side of one texel for a viewport whose atlas has none (error case)', () => {
    target.holdPositionalShadowAtlas({}, 0);
    expect(target.positionalShadowAtlas().width).toBe(1);
  });
});

describe('drawIntoAtlasSlot', () => {
  const slot = { x: 1024, y: 512, size: 512, paraboloidStep: null };

  function aSpotShadow(): THREE.LightShadow & LightShadowInternals {
    return new THREE.SpotLight().shadow as unknown as THREE.LightShadow & LightShadowInternals;
  }

  it('points the shadow at the atlas, with the slot as its map size', () => {
    target.holdPositionalShadowAtlas({}, 2048);
    const shadow = aSpotShadow();
    target.drawIntoAtlasSlot(shadow, slot, new THREE.Vector4());
    expect([shadow.map, shadow.mapSize.toArray()]).toEqual([target.positionalShadowAtlas(), [512, 512]]);
  });

  it('writes the slot rectangle, in slots, into the rect and the viewport', () => {
    target.holdPositionalShadowAtlas({}, 2048);
    const shadow = aSpotShadow();
    const slotRect = new THREE.Vector4();
    target.drawIntoAtlasSlot(shadow, slot, slotRect);
    expect([slotRect.toArray(), shadow._viewports[0]!.toArray()]).toEqual([
      [2, 1, 1, 1],
      [2, 1, 1, 1],
    ]);
  });

  it('sets the frame extents to the atlas over the slot, so three never resizes it (edge case)', () => {
    target.holdPositionalShadowAtlas({}, 2048);
    const shadow = aSpotShadow();
    target.drawIntoAtlasSlot(shadow, slot, new THREE.Vector4());
    expect(shadow._frameExtents.toArray()).toEqual([4, 4]);
  });
});

describe('releasePositionalShadowAtlas', () => {
  it('frees the atlas when its last holder lets go', () => {
    const holder = {};
    target.holdPositionalShadowAtlas(holder, 4096);
    const frees = freesOf(target.positionalShadowAtlas());
    target.releasePositionalShadowAtlas(holder);
    expect(frees()).toBe(1);
  });

  it('shrinks to one texel when the last holder lets go, as the shadow pass allocates it for any program', () => {
    const holder = {};
    target.holdPositionalShadowAtlas(holder, 4096);
    target.releasePositionalShadowAtlas(holder);
    expect(target.positionalShadowAtlas().width).toBe(1);
  });

  it('returns to the remaining viewport when the active one goes', () => {
    const [small, large] = [{}, {}];
    target.holdPositionalShadowAtlas(small, 2048);
    target.holdPositionalShadowAtlas(large, 4096);
    target.releasePositionalShadowAtlas(large);
    expect(target.positionalShadowAtlas().width).toBe(2048);
  });

  it('changes nothing for a holder that holds nothing (error case)', () => {
    target.holdPositionalShadowAtlas({}, 4096);
    const frees = freesOf(target.positionalShadowAtlas());
    target.releasePositionalShadowAtlas({});
    expect(frees()).toBe(0);
    expect(target.positionalShadowAtlas().width).toBe(4096);
  });
});

describe('positionalShadowAtlasBuild', () => {
  it('moves each time the atlas is resized', () => {
    const before = target.positionalShadowAtlasBuild();
    target.holdPositionalShadowAtlas({}, 2048);
    expect(target.positionalShadowAtlasBuild()).toBe(before + 1);
  });

  it('moves when the last holder frees the atlas', () => {
    const holder = {};
    target.holdPositionalShadowAtlas(holder, 2048);
    const full = target.positionalShadowAtlasBuild();
    target.releasePositionalShadowAtlas(holder);
    expect(target.positionalShadowAtlasBuild()).toBeGreaterThan(full);
    target.holdPositionalShadowAtlas(holder, 1);
    const held = target.positionalShadowAtlasBuild();
    target.releasePositionalShadowAtlas(holder);
    expect(target.positionalShadowAtlasBuild()).toBeGreaterThan(held);
  });

  it('keeps the build for each viewport when alternating between them', () => {
    const first = {};
    target.holdPositionalShadowAtlas(first, 2048);
    const held = target.positionalShadowAtlasBuild();
    target.holdPositionalShadowAtlas({}, 1024);
    expect(target.positionalShadowAtlasBuild()).not.toBe(held);
    target.holdPositionalShadowAtlas(first, 2048);
    expect(target.positionalShadowAtlasBuild()).toBe(held);
  });
});
