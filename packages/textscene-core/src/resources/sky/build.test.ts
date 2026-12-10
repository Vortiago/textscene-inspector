import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { FrameBindings, TextureProxyViews } from '../textures/animatedtexture/proxy';
import { buildSkyEnvironment } from './build';
import { decodeSky, decodeSkyMaterial } from './decode';
import type { Sky } from './types';
import { testRenderer } from '../../testing/recordingWebGL';
import { debandingDrawnBy } from './skyLayers.testkit';
import { publishLiveTargets } from '../../r3f/liveTargets';
import { publishedCanvasTarget } from '../../r3f/liveTargets.testkit';
import { createCanvasTarget } from '../../r3f/offscreen/targets';
import { canvasColorSpaceOf } from '../../r3f/canvasColorSpace';

/** A sky of `materialType` with `properties` and every other property at Godot's default. */
function defaultSky(materialType: string, properties: Record<string, string> = {}): Sky {
  return decodeSky({}, decodeSkyMaterial(materialType, properties)!);
}

describe('buildSkyEnvironment layers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("bakes the sky's layers without reading a pixel back", async () => {
    const { renderer } = await testRenderer();
    const readBack = vi.spyOn(renderer.getContext(), 'readPixels');

    const env = buildSkyEnvironment(renderer, {
      sky: defaultSky('ProceduralSkyMaterial'),
      lights: [],
      asBackground: true,
      energy: 1,
    });

    expect(env).not.toBeNull();
    expect(readBack).not.toHaveBeenCalled();
  });

  it('bakes the layers of a radiance above 256 at 256, 640 texels wide (edge case)', async () => {
    const { renderer } = await testRenderer();
    const sky: Sky = {
      material: decodeSkyMaterial('ProceduralSkyMaterial', {})!,
      processMode: 'automatic',
      radianceFilter: 'importance-sample',
      radianceSize: 1024,
    };

    const env = buildSkyEnvironment(renderer, { sky, lights: [], asBackground: false, energy: 1 });

    expect(env!.layers.target.width).toBe(640);
  });
});

describe('buildSkyEnvironment debanding', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The debanding scale of the radiance octmap the build of `sky` at `energy` draws. */
  async function radianceDebanding(sky: Sky, energy: number): Promise<number | undefined> {
    const { renderer } = await testRenderer();
    const drawn = debandingDrawnBy(renderer, () =>
      buildSkyEnvironment(renderer, { sky, lights: [], asBackground: false, energy })
    );
    return drawn[0];
  }

  it("adds the noise to a debanded sky's radiance at the inverse of the energy a surface reads it at", async () => {
    expect(await radianceDebanding(defaultSky('ProceduralSkyMaterial'), 2)).toBe(0.5);
  });

  it.each([
    [
      'a sky that turns use_debanding off',
      decodeSky({}, decodeSkyMaterial('ProceduralSkyMaterial', { use_debanding: 'false' })!),
    ],
    ['a PanoramaSkyMaterial', defaultSky('PanoramaSkyMaterial')],
  ])('adds no noise to the radiance of %s', async (_label, sky) => {
    expect(await radianceDebanding(sky, 1)).toBe(0);
  });

  it('adds no noise to the radiance of a sky no surface reads (edge case)', async () => {
    expect(await radianceDebanding(defaultSky('ProceduralSkyMaterial'), 0)).toBe(0);
  });
});

describe('buildSkyEnvironment radiance size', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The face size of each cube the build renders, and whether it filters a PMREM besides the layers. */
  async function cubeSizes(radianceSize: number, asBackground = true) {
    const { renderer } = await testRenderer();
    const rendered: number[] = [];
    vi.spyOn(THREE.CubeCamera.prototype, 'update').mockImplementation(function (this: THREE.CubeCamera) {
      rendered.push(this.renderTarget.width);
    });
    const pmrem = vi.spyOn(THREE.PMREMGenerator.prototype, 'fromCubemap');
    const sky: Sky = {
      material: decodeSkyMaterial('ProceduralSkyMaterial', {})!,
      processMode: 'automatic',
      radianceFilter: 'importance-sample',
      radianceSize,
    };
    const env = buildSkyEnvironment(renderer, { sky, lights: [], asBackground, energy: 1 });
    return { rendered, hasPmrem: pmrem.mock.calls.length > 0, hasBackground: env!.background !== null };
  }

  it.each([32, 256])(
    'renders only the radiance cube of size %i, as the background draws the sky at each pixel',
    async (size) => {
      expect(await cubeSizes(size)).toEqual({ rendered: [size], hasPmrem: false, hasBackground: true });
    }
  );

  it('bakes a size above 256 at 256 (edge case)', async () => {
    expect(await cubeSizes(1024)).toEqual({ rendered: [256], hasPmrem: false, hasBackground: true });
  });

  it('builds no background for a sky that is not the background', async () => {
    expect(await cubeSizes(32, false)).toEqual({ rendered: [32], hasPmrem: false, hasBackground: false });
  });
});

describe('buildSkyEnvironment panorama wiring', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * Builds a panorama sky with the cube render stubbed. `sampled` is the
   * panorama the sky shader read, taken during the render because the builder
   * frees it straight after. With `renders` false the render throws.
   */
  async function build(
    panorama: THREE.Texture | null,
    { renders = true, sky = defaultSky('PanoramaSkyMaterial') } = {}
  ) {
    const { renderer } = await testRenderer();
    let sampled: THREE.Texture | null = null;
    vi.spyOn(THREE.CubeCamera.prototype, 'update').mockImplementation((_renderer, scene) => {
      const mesh = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      sampled = mesh.material.uniforms.source_panorama!.value as THREE.Texture;
      if (!renders) throw new Error('no WebGL context');
    });
    const env = buildSkyEnvironment(renderer, { sky, lights: [], panorama, asBackground: true, energy: 1 });
    return { env, sampled: sampled as THREE.Texture | null };
  }

  it('samples a clamped panorama through a tiled clone of its source', async () => {
    // The panorama shader samples with `fract(atan(...))`, so u wraps 0..1 and
    // needs Repeat. The loader's shared entry is clamp, so the sky clones it
    // rather than mutating the entry a 2D consumer shares.
    const shared = new THREE.Texture();
    const { env, sampled } = await build(shared);
    expect(env).not.toBeNull();
    expect(sampled).not.toBe(shared);
    expect(sampled!.wrapS).toBe(THREE.RepeatWrapping);
    expect(sampled!.wrapT).toBe(THREE.RepeatWrapping);
    expect(sampled!.source).toBe(shared.source);
    expect(shared.wrapS).toBe(THREE.ClampToEdgeWrapping);
  });

  it('samples the panorama linearly with no mipmaps, as `filter_linear` does', async () => {
    const { sampled } = await build(new THREE.Texture());
    expect([sampled!.magFilter, sampled!.minFilter]).toEqual([THREE.LinearFilter, THREE.LinearFilter]);
  });

  it('samples the panorama of `filter = false` at the nearest texel, as `filter_nearest` does', async () => {
    const sky = defaultSky('PanoramaSkyMaterial', { filter: 'false' });
    const { sampled } = await build(new THREE.Texture(), { sky });
    expect([sampled!.magFilter, sampled!.minFilter]).toEqual([THREE.NearestFilter, THREE.NearestFilter]);
  });

  it('samples no panorama when the sky has none (edge case)', async () => {
    const { env, sampled } = await build(null);
    expect(env).not.toBeNull();
    expect(sampled).toBeNull();
  });

  it('draws the background from the panorama the radiance bakes from', async () => {
    const { env, sampled } = await build(new THREE.Texture());
    expect(env!.background!.material.uniforms.source_panorama!.value).toBe(sampled);
  });

  it('frees its clone with the environment, as the background samples it each frame', async () => {
    const shared = new THREE.Texture();
    const { env, sampled } = await build(shared);
    const disposed = vi.fn();
    sampled!.addEventListener('dispose', disposed);
    env!.dispose();
    expect(disposed).toHaveBeenCalledOnce();
  });

  it('frees its clone when the sky fails to render (error case)', async () => {
    // The clone is made and freed inside the build, so a prototype spy is the
    // only place a test can see its disposal.
    const disposedTextures: THREE.Texture[] = [];
    const realDispose = THREE.Texture.prototype.dispose;
    vi.spyOn(THREE.Texture.prototype, 'dispose').mockImplementation(function (this: THREE.Texture) {
      disposedTextures.push(this);
      realDispose.call(this);
    });
    const shared = new THREE.Texture();
    const { env, sampled } = await build(shared, { renders: false });
    expect(env).toBeNull();
    expect(disposedTextures).toContain(sampled);
    expect(disposedTextures).not.toContain(shared);
  });

  it('fills its copy of a live panorama before the cube samples it', async () => {
    const { renderer } = await testRenderer();
    const target = createCanvasTarget(8, 4, 'SubViewport', canvasColorSpaceOf(false));
    const withdraw = publishLiveTargets([target.texture], renderer, false);
    const bound: (THREE.Texture | undefined)[] = [];
    const setRenderTarget = renderer.setRenderTarget.bind(renderer);
    vi.spyOn(renderer, 'setRenderTarget').mockImplementation((renderTarget, ...rest) => {
      bound.push(renderTarget?.texture as THREE.Texture | undefined);
      setRenderTarget(renderTarget, ...rest);
    });
    let boundBeforeCube: (THREE.Texture | undefined)[] = [];
    let sampled: THREE.Texture | null = null;
    vi.spyOn(THREE.CubeCamera.prototype, 'update').mockImplementation((_renderer, scene) => {
      const mesh = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      sampled = mesh.material.uniforms.source_panorama!.value as THREE.Texture;
      boundBeforeCube = [...bound];
    });
    const sky = defaultSky('PanoramaSkyMaterial');
    buildSkyEnvironment(renderer, {
      sky,
      lights: [],
      panorama: target.texture,
      asBackground: true,
      energy: 1,
    });
    withdraw();
    expect(sampled).not.toBe(target.texture);
    expect(boundBeforeCube).toContain(sampled);
  });

  it('never disposes a shared panorama that already repeats and filters as the sky samples', async () => {
    const shared = new THREE.Texture();
    shared.wrapS = shared.wrapT = THREE.RepeatWrapping;
    shared.minFilter = THREE.LinearFilter;
    shared.generateMipmaps = false;
    const disposed = vi.fn();
    shared.addEventListener('dispose', disposed);
    const { env, sampled } = await build(shared);
    expect(sampled).toBe(shared);
    env!.dispose();
    expect(disposed).not.toHaveBeenCalled();
  });
});

describe('buildSkyEnvironment over a live panorama', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Builds a panorama sky over `panorama`, and answers it with the cube targets each render drew. */
  async function buildOver(panorama: THREE.Texture) {
    const { renderer } = await testRenderer();
    const drawnCubes: THREE.WebGLCubeRenderTarget[] = [];
    vi.spyOn(THREE.CubeCamera.prototype, 'update').mockImplementation(function (this: THREE.CubeCamera) {
      drawnCubes.push(this.renderTarget);
    });
    const env = buildSkyEnvironment(renderer, {
      sky: defaultSky('PanoramaSkyMaterial'),
      lights: [],
      panorama,
      asBackground: true,
      energy: 1,
    });
    return { env: env!, drawnCubes, renderer };
  }

  it('copies the target again for the background, and bakes no cube', async () => {
    const { env, drawnCubes, renderer } = await buildOver(publishedCanvasTarget(8, 4));
    drawnCubes.length = 0;
    const draws = vi.spyOn(renderer, 'render');
    env.redrawBackground!();
    expect(draws).toHaveBeenCalled();
    expect(drawnCubes).toEqual([]);
  });

  it('offers no redraw over a panorama no pass draws', async () => {
    const { env } = await buildOver(new THREE.Texture());
    expect(env.redrawBackground).toBeUndefined();
  });
});

it('keeps the previous sky layers and its background when a later panorama bake fails', async () => {
  const { renderer } = await testRenderer();
  const frames = new TextureProxyViews(new FrameBindings());
  const release = frames.proxy.hold();
  const source = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  source.needsUpdate = true;
  expect(frames.prepare(renderer, source)).toBe(true);
  frames.publish(renderer, source);
  const sky = defaultSky('PanoramaSkyMaterial');
  const environment = buildSkyEnvironment(renderer, {
    sky,
    lights: [],
    asBackground: true,
    energy: 1,
    panorama: frames.proxy,
  });
  expect(environment).not.toBeNull();
  const first = environment!.layers;
  const background = environment!.background;
  const previous = new THREE.WebGLCubeRenderTarget(16);
  renderer.setRenderTarget(previous, 2, 0);
  renderer.xr.enabled = true;
  const failed = vi.spyOn(THREE.CubeCamera.prototype, 'update').mockImplementationOnce(function (
    this: THREE.CubeCamera,
    gl
  ) {
    gl.xr.enabled = false;
    gl.setRenderTarget(this.renderTarget, 1, 0);
    throw new Error('lost target');
  });
  try {
    expect(environment!.refreshRadiance?.()).toBeNull();
    expect(renderer.getRenderTarget()).toBe(previous);
    expect(renderer.getActiveCubeFace()).toBe(2);
    expect(renderer.xr.enabled).toBe(true);
    renderer.xr.enabled = false;
    expect(environment!.background).toBe(background);
    expect(environment!.layers).toBe(first);
    expect(environment!.refreshRadiance?.()).toBeTruthy();
  } finally {
    failed.mockRestore();
    renderer.setRenderTarget(null);
    previous.dispose();
    environment!.dispose();
    release();
  }
});
