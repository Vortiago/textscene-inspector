import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  ROOT_POSITIONAL_SHADOW_ATLAS,
  VIEWPORT_POSITIONAL_SHADOW_ATLAS,
} from '../../../godot/scene/viewport';
import { ViewportShadowAtlas } from './viewportShadowAtlas';

const rootAtlas = () => new ViewportShadowAtlas(ROOT_POSITIONAL_SHADOW_ATLAS);
const subViewportAtlas = () => new ViewportShadowAtlas(VIEWPORT_POSITIONAL_SHADOW_ATLAS);

/** An omni light whose shadow holds a cube of `size`, as a fit leaves it. */
function omniWithCube(size: number): { light: THREE.PointLight; map: THREE.WebGLCubeRenderTarget } {
  const light = new THREE.PointLight();
  const map = new THREE.WebGLCubeRenderTarget(size);
  light.shadow.map = map;
  return { light, map };
}

/** The side of the slot `light` holds in `atlas`, or null for none. */
const slotSizeOf = (atlas: ViewportShadowAtlas, light: THREE.PointLight | THREE.SpotLight) =>
  atlas.slot(light)?.size ?? null;

describe('ViewportShadowAtlas.allocate', () => {
  it('gives a light the slot its viewport’s atlas holds for it', () => {
    const light = new THREE.SpotLight();
    const root = rootAtlas();
    const sub = subViewportAtlas();
    root.allocate([{ owner: light, isOmni: false, coverage: 1 }], 0);
    sub.allocate([{ owner: light, isOmni: false, coverage: 1 }], 0);
    expect(slotSizeOf(root, light)).toBe(1024);
    // A SubViewport's atlas is 2048 texels, so its largest slot is 512.
    expect(slotSizeOf(sub, light)).toBe(512);
  });

  it('holds no slot for a light that never asked (edge case)', () => {
    expect(slotSizeOf(rootAtlas(), new THREE.PointLight())).toBeNull();
  });
});

describe('ViewportShadowAtlas.bindShadow', () => {
  it('keeps each viewport’s map for a light that two viewports render', () => {
    const { light, map: rootMap } = omniWithCube(1024);
    const root = rootAtlas();
    const sub = subViewportAtlas();
    root.bindShadow(light.shadow);
    sub.bindShadow(light.shadow);
    expect(light.shadow.map).toBeNull();
    const subMap = new THREE.WebGLCubeRenderTarget(256);
    light.shadow.map = subMap;
    root.bindShadow(light.shadow);
    expect(light.shadow.map).toBe(rootMap);
    sub.bindShadow(light.shadow);
    expect(light.shadow.map).toBe(subMap);
  });

  it('adopts the map three allocated before any viewport bound it (edge case)', () => {
    const { light, map } = omniWithCube(512);
    rootAtlas().bindShadow(light.shadow);
    expect(light.shadow.map).toBe(map);
  });

  it('parks no map for a light that has none yet (error case)', () => {
    const light = new THREE.SpotLight();
    const root = rootAtlas();
    const sub = subViewportAtlas();
    root.bindShadow(light.shadow);
    sub.bindShadow(light.shadow);
    root.bindShadow(light.shadow);
    expect(light.shadow.map).toBeNull();
  });
});

describe('ViewportShadowAtlas.retain', () => {
  it('visits each live light once across both parked and bound shadows', () => {
    const root = rootAtlas();
    const other = subViewportAtlas();
    const lights = new Set(Array.from({ length: 8 }, () => omniWithCube(64).light));
    let reads = 0;
    let parked = 0;
    for (const light of lights) {
      const { shadow } = light;
      root.bindShadow(shadow);
      if (++parked % 2 === 0) other.bindShadow(shadow);
      Object.defineProperty(light, 'shadow', {
        get() {
          reads++;
          return shadow;
        },
      });
    }
    root.retain(lights);
    expect(reads).toBe(lights.size);
    root.dispose();
    other.dispose();
  });

  it('drops a parked cube when an edit replaces its shadow on the same light', () => {
    const { light, map } = omniWithCube(256);
    const dispose = vi.spyOn(map, 'dispose');
    const root = rootAtlas();
    root.bindShadow(light.shadow);
    subViewportAtlas().bindShadow(light.shadow);
    const lights = new Set([light]);
    root.retain(lights);
    light.shadow = new THREE.PointLight().shadow;
    root.retain(lights);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('releases its parked cube when it adopts a disposed viewport’s newer one', () => {
    const { light, map } = omniWithCube(256);
    const dispose = vi.spyOn(map, 'dispose');
    const root = rootAtlas();
    const other = subViewportAtlas();
    root.bindShadow(light.shadow);
    other.bindShadow(light.shadow);
    const newer = new THREE.WebGLCubeRenderTarget(128);
    light.shadow.map = newer;
    other.dispose();
    root.bindShadow(light.shadow);
    expect(light.shadow.map).toBe(newer);
    expect(dispose).toHaveBeenCalledOnce();
    root.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('disposes the parked map and frees the slot of a light that left the scene', () => {
    const { light, map } = omniWithCube(1024);
    const dispose = vi.spyOn(map, 'dispose');
    const root = rootAtlas();
    root.allocate([{ owner: light, isOmni: true, coverage: 1 }], 0);
    root.bindShadow(light.shadow);
    subViewportAtlas().bindShadow(light.shadow);
    root.retain(new Set());
    expect(dispose).toHaveBeenCalledOnce();
    expect(slotSizeOf(root, light)).toBeNull();
  });

  it('keeps everything for a light still in the scene (edge case)', () => {
    const { light, map } = omniWithCube(1024);
    const dispose = vi.spyOn(map, 'dispose');
    const root = rootAtlas();
    root.allocate([{ owner: light, isOmni: true, coverage: 1 }], 0);
    root.bindShadow(light.shadow);
    root.retain(new Set([light]));
    expect(dispose).not.toHaveBeenCalled();
    expect(slotSizeOf(root, light)).toBe(1024);
  });

  it('leaves a bound map with its light, which disposes it itself (error case)', () => {
    const { light, map } = omniWithCube(1024);
    const dispose = vi.spyOn(map, 'dispose');
    const root = rootAtlas();
    root.bindShadow(light.shadow);
    root.retain(new Set());
    expect(dispose).not.toHaveBeenCalled();
    expect(light.shadow.map).toBe(map);
  });
});

describe('ViewportShadowAtlas.dispose', () => {
  it('disposes the maps it parked', () => {
    const { light, map } = omniWithCube(1024);
    const dispose = vi.spyOn(map, 'dispose');
    const root = rootAtlas();
    root.bindShadow(light.shadow);
    subViewportAtlas().bindShadow(light.shadow);
    root.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('lets the next viewport adopt the map its light holds (edge case)', () => {
    const { light, map } = omniWithCube(1024);
    const root = rootAtlas();
    root.bindShadow(light.shadow);
    root.dispose();
    subViewportAtlas().bindShadow(light.shadow);
    expect(light.shadow.map).toBe(map);
  });

  it('disposes nothing when it parked nothing (error case)', () => {
    const { light, map } = omniWithCube(1024);
    const dispose = vi.spyOn(map, 'dispose');
    const root = rootAtlas();
    root.bindShadow(light.shadow);
    root.dispose();
    expect(dispose).not.toHaveBeenCalled();
  });
});

describe('ViewportShadowAtlas and its atlas texture', () => {
  /** Fresh modules, so no atlas an earlier test left holding the texture counts. */
  async function freshModules() {
    vi.resetModules();
    const target = await import('./shadowAtlasTarget');
    const { ViewportShadowAtlas: FreshAtlas } = await import('./viewportShadowAtlas');
    return { target, FreshAtlas };
  }

  const aSpotRequest = () => [{ owner: new THREE.SpotLight(), isOmni: false, coverage: 1 }];

  it('retains the default root and SubViewport targets between draws', async () => {
    const { target, FreshAtlas } = await freshModules();
    const sub = new FreshAtlas(VIEWPORT_POSITIONAL_SHADOW_ATLAS);
    const requests = aSpotRequest();
    sub.allocate(requests, 0);
    const subTarget = target.positionalShadowAtlas();
    expect(subTarget.width).toBe(2048);
    const root = new FreshAtlas(ROOT_POSITIONAL_SHADOW_ATLAS);
    root.allocate(aSpotRequest(), 0);
    expect(target.positionalShadowAtlas().width).toBe(4096);
    expect(target.positionalShadowAtlas()).not.toBe(subTarget);
    sub.allocate(requests, 100);
    expect(target.positionalShadowAtlas()).toBe(subTarget);
    root.dispose();
    expect(target.positionalShadowAtlas().width).toBe(2048);
    sub.dispose();
  });

  it('bounds live attachments for many SubViewports and keeps the root at full resolution', async () => {
    const { target, FreshAtlas } = await freshModules();
    const root = new FreshAtlas(ROOT_POSITIONAL_SHADOW_ATLAS);
    const requests = aSpotRequest();
    root.allocate(requests, 0);
    const rootTarget = target.positionalShadowAtlas();
    const rootBuild = target.positionalShadowAtlasBuild();
    const targets = new Set([rootTarget]);
    const views = Array.from({ length: 64 }, () => new FreshAtlas(VIEWPORT_POSITIONAL_SHADOW_ATLAS));
    for (const view of views) {
      view.allocate(aSpotRequest(), 0);
      const atlas = target.positionalShadowAtlas();
      expect([atlas.width, atlas.height]).toEqual([2048, 2048]);
      targets.add(atlas);
    }
    const texels = [...targets].reduce((total, atlas) => total + atlas.width * atlas.height, 0);
    expect(texels).toBeLessThanOrEqual(4096 ** 2 + 2048 ** 2);
    const last = target.positionalShadowAtlas();
    const lastBuild = target.positionalShadowAtlasBuild();
    for (const view of views.slice(0, -1)) view.dispose();
    expect(target.positionalShadowAtlas()).toBe(last);
    expect(target.positionalShadowAtlasBuild()).toBe(lastBuild);
    root.allocate(requests, 16);
    expect(target.positionalShadowAtlas()).toBe(rootTarget);
    expect(rootTarget.width).toBe(4096);
    expect(target.positionalShadowAtlasBuild()).toBe(rootBuild);
    views.at(-1)!.dispose();
    root.dispose();
  });

  it('preserves smaller slot sizes inside a shared backing texture', async () => {
    const { target, FreshAtlas } = await freshModules();
    const root = new FreshAtlas(ROOT_POSITIONAL_SHADOW_ATLAS);
    const large = new FreshAtlas(VIEWPORT_POSITIONAL_SHADOW_ATLAS);
    const small = new FreshAtlas({ ...VIEWPORT_POSITIONAL_SHADOW_ATLAS, size: 512 });
    const requests = aSpotRequest();
    const light = requests[0]!.owner;
    root.allocate(aSpotRequest(), 0);
    large.allocate(requests, 0);
    const backing = target.positionalShadowAtlas();
    const build = target.positionalShadowAtlasBuild();
    for (let tick = 0; tick < 10; tick++) {
      small.allocate(requests, tick);
      expect(small.slot(light)?.size).toBe(128);
      expect(target.positionalShadowAtlas()).toBe(backing);
      expect(backing.width).toBe(2048);
      expect(target.positionalShadowAtlasBuild()).toBe(build);
      large.allocate(requests, tick);
      expect(large.slot(light)?.size).toBe(512);
      expect(target.positionalShadowAtlasBuild()).toBe(build);
    }
    large.dispose();
    small.allocate(requests, 11);
    expect(target.positionalShadowAtlas().width).toBe(512);
    small.dispose();
    root.dispose();
  });

  it('frees a viewport’s attachments when a scene edit removes the last light', async () => {
    const { target, FreshAtlas } = await freshModules();
    const view = new FreshAtlas(VIEWPORT_POSITIONAL_SHADOW_ATLAS);
    view.allocate(aSpotRequest(), 0);
    const built = target.positionalShadowAtlasBuild();
    view.retain(new Set());
    view.allocate([], 16);
    expect(target.positionalShadowAtlas().width).toBe(1);
    view.allocate(aSpotRequest(), 32);
    expect(target.positionalShadowAtlas().width).toBe(2048);
    expect(target.positionalShadowAtlasBuild()).not.toBe(built);
    view.dispose();
  });

  it('keeps the atlas at one texel until a light takes a slot (edge case)', async () => {
    const { target, FreshAtlas } = await freshModules();
    const root = new FreshAtlas(ROOT_POSITIONAL_SHADOW_ATLAS);
    root.allocate([], 0);
    expect(target.positionalShadowAtlas().width).toBe(1);
    root.dispose();
  });

  it('places a slot in texels of its own viewport’s atlas', () => {
    const light = new THREE.SpotLight();
    const sub = subViewportAtlas();
    sub.allocate([{ owner: light, isOmni: false, coverage: 1 }], 0);
    // A SubViewport's 2048 atlas puts its second quadrant at x = 1024.
    expect(sub.slot(light)).toEqual({ x: 1024, y: 0, size: 512, paraboloidStep: null });
    sub.dispose();
  });
});
