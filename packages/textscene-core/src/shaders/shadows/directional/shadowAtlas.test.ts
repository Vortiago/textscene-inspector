import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DIRECTIONAL_SHADOW_SIZE_DEFAULT } from '../../../godot/rendering/lights/directionalShadow';

type ShadowAtlas = typeof import('./shadowAtlas');

let atlasModule: ShadowAtlas;

beforeEach(async () => {
  vi.resetModules();
  atlasModule = await import('./shadowAtlas');
});

/** A shadow that could hold the atlas. */
function aShadow(): THREE.LightShadow {
  return new THREE.DirectionalLight().shadow;
}

/** Counts the times the atlas frees its GPU memory. */
function freesOf(atlas: THREE.WebGLRenderTarget): () => number {
  const freed = vi.fn();
  atlas.addEventListener('dispose', freed);
  return () => freed.mock.calls.length;
}

describe('the directional shadow atlas', () => {
  it('is Godot’s default directional shadow size on both sides', () => {
    const atlas = atlasModule.holdDirectionalShadowAtlas(aShadow());
    expect([atlas.width, atlas.height]).toEqual([
      DIRECTIONAL_SHADOW_SIZE_DEFAULT,
      DIRECTIONAL_SHADOW_SIZE_DEFAULT,
    ]);
  });

  it('holds 16-bit depth as Godot’s default atlas, lit only where the receiver is strictly nearer', () => {
    const depth = atlasModule.directionalShadowAtlasDepth();
    expect(depth.format).toBe(THREE.DepthFormat);
    expect(depth.type).toBe(THREE.UnsignedShortType);
    expect(depth.compareFunction).toBe(THREE.LessCompare);
    expect([depth.minFilter, depth.magFilter]).toEqual([THREE.LinearFilter, THREE.LinearFilter]);
  });

  it('holds the depth in its colour too, for the blocker search', () => {
    const colour = atlasModule.directionalShadowAtlasColour();
    expect(atlasModule.holdDirectionalShadowAtlas(aShadow()).texture).toBe(colour);
    expect([colour.format, colour.type]).toEqual([THREE.RGFormat, THREE.UnsignedByteType]);
  });

  it('keeps one depth texture through a material’s uniform clone', () => {
    const uniforms = { atlas: { value: atlasModule.directionalShadowAtlasDepth() } };
    expect(THREE.UniformsUtils.clone(uniforms).atlas!.value).toBe(atlasModule.directionalShadowAtlasDepth());
  });

  it('gives every holder the same target', () => {
    const first = atlasModule.holdDirectionalShadowAtlas(aShadow());
    const second = atlasModule.holdDirectionalShadowAtlas(aShadow());
    expect(second).toBe(first);
    expect(first.depthTexture).toBe(atlasModule.directionalShadowAtlasDepth());
  });
});

describe('directional maps during nested renders', () => {
  function inside<T>(run: () => T): T {
    const scope = atlasModule.directionalMaps;
    scope.leaveDraw();
    try {
      return run();
    } finally {
      scope.returnToDraw();
    }
  }

  it('shares a target until a second view draws its own sun', () => {
    const outer = aShadow();
    const inner = aShadow();
    const main = (outer.map = atlasModule.holdDirectionalShadowAtlas(outer));
    inner.map = atlasModule.holdDirectionalShadowAtlas(inner);
    const maps = atlasModule.directionalMaps;
    expect(maps.forView()).toBe(main);
    inside(() => {
      expect(maps.forView()).toBe(main);
      inside(() => expect(atlasModule.directionalShadowAtlasDepth()).toBe(main.depthTexture));
      const separate = inside(() => {
        const target = maps.forView();
        expect(target).not.toBe(main);
        expect(inner.map).toBe(target);
        expect(atlasModule.directionalShadowAtlasDepth()).toBe(target.depthTexture);
        expect(atlasModule.directionalShadowAtlasColour()).toBe(target.texture);
        return target;
      });
      expect(outer.map).toBe(main);
      expect(maps.forView()).toBe(main);
      expect(inside(() => maps.forView())).toBe(separate);
    });
  });

  it('keeps the atlas size and raw depth format and restores a failed render', () => {
    const maps = atlasModule.directionalMaps;
    atlasModule.sizeDirectionalShadowAtlas(512);
    atlasModule.formatDirectionalShadowColour('float');
    inside(() => {
      const main = maps.forView();
      expect(() =>
        inside(() => {
          const nested = maps.forView();
          expect(nested.width).toBe(512);
          expect(nested.height).toBe(512);
          expect(nested.texture.type).toBe(THREE.FloatType);
          expect(nested.texture.format).toBe(THREE.RedFormat);
          throw new Error('caster draw failed');
        })
      ).toThrow('caster draw failed');
      expect(atlasModule.directionalShadowAtlasDepth()).toBe(main.depthTexture);
      expect(atlasModule.directionalShadowAtlasColour()).toBe(main.texture);
    });
  });

  it('releases every level of storage when the last holder lets go', () => {
    const sun = aShadow();
    const primary = atlasModule.holdDirectionalShadowAtlas(sun);
    const nested = inside(() => {
      atlasModule.directionalMaps.forView();
      return inside(() => atlasModule.directionalMaps.forView());
    });
    const freed: THREE.WebGLRenderTarget[] = [];
    for (const target of [primary, nested]) target.addEventListener('dispose', () => freed.push(target));
    atlasModule.releaseDirectionalShadowAtlas(sun);
    expect(freed).toHaveLength(2);
    expect(freed.includes(primary)).toBe(true);
    expect(freed.includes(nested)).toBe(true);
  });
});

describe('releaseDirectionalShadowAtlas', () => {
  it('frees the atlas when its last holder lets go', () => {
    const shadow = aShadow();
    const frees = freesOf(atlasModule.holdDirectionalShadowAtlas(shadow));
    atlasModule.releaseDirectionalShadowAtlas(shadow);
    expect(frees()).toBe(1);
  });

  it('keeps the atlas while another holder draws into it', () => {
    const [kept, released] = [aShadow(), aShadow()];
    const frees = freesOf(atlasModule.holdDirectionalShadowAtlas(kept));
    atlasModule.holdDirectionalShadowAtlas(released);
    atlasModule.releaseDirectionalShadowAtlas(released);
    expect(frees()).toBe(0);
  });

  it('frees nothing for a shadow that holds nothing (error case)', () => {
    const frees = freesOf(atlasModule.holdDirectionalShadowAtlas(aShadow()));
    atlasModule.releaseDirectionalShadowAtlas(aShadow());
    expect(frees()).toBe(0);
  });

  it('frees the atlas once when its last holder lets go twice (edge case)', () => {
    const shadow = aShadow();
    const frees = freesOf(atlasModule.holdDirectionalShadowAtlas(shadow));
    atlasModule.releaseDirectionalShadowAtlas(shadow);
    atlasModule.releaseDirectionalShadowAtlas(shadow);
    expect(frees()).toBe(1);
  });
});

describe('directionalShadowAtlasSide', () => {
  it("is Godot's default before a project sizes the atlas", () => {
    expect(atlasModule.directionalShadowAtlasSide()).toBe(DIRECTIONAL_SHADOW_SIZE_DEFAULT);
  });

  it('follows three when it shrinks the atlas to the GPU limit (r187 `WebGLShadowMap.js:281-285`)', () => {
    atlasModule.holdDirectionalShadowAtlas(aShadow()).setSize(2048, 2048);
    expect(atlasModule.directionalShadowAtlasSide()).toBe(2048);
  });

  it('keeps its side once the last holder lets go (edge case)', () => {
    const shadow = aShadow();
    atlasModule.holdDirectionalShadowAtlas(shadow);
    atlasModule.sizeDirectionalShadowAtlas(1024);
    atlasModule.releaseDirectionalShadowAtlas(shadow);
    expect(atlasModule.directionalShadowAtlasSide()).toBe(1024);
  });
});

describe('sizeDirectionalShadowAtlas', () => {
  it("gives the atlas and its colour, which the lit programs read, the project's side", () => {
    atlasModule.sizeDirectionalShadowAtlas(1024);

    expect(atlasModule.directionalShadowAtlasSide()).toBe(1024);
    expect(atlasModule.directionalShadowAtlasColour().image).toMatchObject({ width: 1024, height: 1024 });
  });

  it.each([
    [1000, 1024],
    [300, 512],
    [100, 128],
  ])('rounds a side of %i up to %i, as Godot sets the atlas (light_storage.cpp:2556)', (side, rounded) => {
    atlasModule.sizeDirectionalShadowAtlas(side);

    expect(atlasModule.directionalShadowAtlasSide()).toBe(rounded);
  });

  it('frees the atlas for a new side, so three builds it again at that side', () => {
    const freed = freesOf(atlasModule.holdDirectionalShadowAtlas(aShadow()));
    atlasModule.sizeDirectionalShadowAtlas(2048);

    expect(freed()).toBe(1);
  });

  it('keeps the atlas for the side it already has (edge case)', () => {
    const freed = freesOf(atlasModule.holdDirectionalShadowAtlas(aShadow()));
    atlasModule.sizeDirectionalShadowAtlas(DIRECTIONAL_SHADOW_SIZE_DEFAULT);

    expect(freed()).toBe(0);
  });

  it.each([0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'refuses a side of %s, which gives no atlas to draw into (error case)',
    (side) => {
      expect(() => atlasModule.sizeDirectionalShadowAtlas(side)).toThrow(
        `expected a finite directional shadow size of 1 or more, got ${side}`
      );
      expect(atlasModule.directionalShadowAtlasSide()).toBeGreaterThan(0);
    }
  );
});

describe('formatDirectionalShadowColour', () => {
  it('holds the depth as a float in red for the float read', () => {
    atlasModule.formatDirectionalShadowColour('float');

    const colour = atlasModule.directionalShadowAtlasColour();
    expect([colour.format, colour.type]).toEqual([THREE.RedFormat, THREE.FloatType]);
  });

  it.each(['sampled', 'fetched'] as const)('keeps two bytes for the %s read', (read) => {
    atlasModule.formatDirectionalShadowColour(read);

    const colour = atlasModule.directionalShadowAtlasColour();
    expect([colour.format, colour.type]).toEqual([THREE.RGFormat, THREE.UnsignedByteType]);
  });

  it('frees the atlas only when the format changes, so three builds it again in the new one', () => {
    const freed = freesOf(atlasModule.holdDirectionalShadowAtlas(aShadow()));
    atlasModule.formatDirectionalShadowColour('fetched');
    atlasModule.formatDirectionalShadowColour('float');

    expect(freed()).toBe(1);
  });
});
