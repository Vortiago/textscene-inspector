/**
 * An Environment, a Sky or a sky material can each live in a standalone `.tres`, and Godot treats
 * that form as it treats the inline one. The seam under test is the resolver hook, not the rendered
 * sky, because the question is whether the reference is followed. A resolved `Sky` is `SkyLayer`'s
 * business.
 */
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { useResolvedEnvironment } from './useResolvedEnvironment';
import { useGodotToneMapper } from '../../../r3f/environment/useGodotToneMapper';
import { GodotToneMapper } from '../../../r3f/environment/GodotToneMapper';
import { NO_ENVIRONMENT_TONE_MAPPING } from '../../../godot/rendering/environment/toneMapping';
import { emptyIcon, gradientIcon, iconUploads } from '../../../r3f/controls/native/testing/ownIcon';
import { glowParamsFor } from '../../../resources/environment/godotGlow';
import type {
  EnvironmentResolution,
  ResolvedEnvironment,
} from '../../../r3f/environment/WorldEnvironmentScope';
import { ViewShowProvider } from '../../../r3f/viewShow/ViewShowContext';
import { SceneResourcesProvider, type SceneResources } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { texture2DPlaceholder } from '../../../resources/textures/texture2DPlaceholder';
import * as atlasBuild from '../../../resources/textures/atlastexture/build';
import type { ParsedResource } from '../../../parser/parsedResource';
import type { TscnExternalResource, TscnInternalResource } from '../../../parser/types';

function tres(resourceType: string, properties: Record<string, string>): ParsedResource {
  return { resourceType, properties, extResources: [], subResources: [] };
}

const SKY_MATERIAL_TRES = tres('ProceduralSkyMaterial', {
  sky_top_color: 'Color(0, 0.69, 0.89, 1)',
  sky_horizon_color: 'Color(0.72, 0.91, 1, 1)',
});

/** Render the hook and hand back its resolution. A file seeded `null` failed to load. */
async function resolution(
  environmentRef: string | undefined,
  internals: TscnInternalResource[],
  externals: TscnExternalResource[],
  files: Record<string, ParsedResource | null> = {},
  fake = createFakeResourceLoader()
): Promise<EnvironmentResolution | null> {
  for (const [path, parsed] of Object.entries(files)) fake.resources.seed(path, parsed);

  let seen: EnvironmentResolution | null = null;
  function Probe() {
    seen = useResolvedEnvironment(environmentRef);
    return null;
  }
  const tree = (
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={internals} externalResources={externals}>
        <Probe />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(tree);
  // A second pass so an external .tres served from the seeded cache is reflected.
  await renderer.update(tree);
  return seen;
}

/** The resolved Environment, or null for any other resolution. */
async function resolve(...args: Parameters<typeof resolution>): Promise<ResolvedEnvironment | null> {
  const seen = await resolution(...args);
  return seen?.status === 'resolved' ? seen.environment : null;
}

const ENVIRONMENT_WITH_SKY: TscnInternalResource = {
  id: 'Environment_1',
  type: 'Environment',
  data: { background_mode: '2', sky: 'SubResource("Sky_1")' },
};

const PROCEDURAL_MATERIAL: TscnInternalResource = {
  id: 'Mat_1',
  type: 'ProceduralSkyMaterial',
  data: { sky_top_color: 'Color(0, 1, 1, 1)' },
};

describe('useResolvedEnvironment — references held in an external .tres', () => {
  it('follows a sky_material held in an ExtResource (the truck town witness)', async () => {
    const resolved = await resolve(
      'SubResource("Environment_1")',
      [ENVIRONMENT_WITH_SKY, { id: 'Sky_1', type: 'Sky', data: { sky_material: 'ExtResource("1_sky")' } }],
      [{ id: '1_sky', path: 'res://town/sky_day.tres', type: 'Material' }],
      { 'res://town/sky_day.tres': SKY_MATERIAL_TRES }
    );
    expect(resolved?.sky).not.toBeNull();
    expect(resolved?.sky?.material.file).toBe('ProceduralSkyMaterial');
  });

  it('follows a Sky held in an ExtResource, and its material in that file', async () => {
    const resolved = await resolve(
      'SubResource("Environment_1")',
      [
        {
          id: 'Environment_1',
          type: 'Environment',
          data: { background_mode: '2', sky: 'ExtResource("1_skyres")' },
        },
      ],
      [{ id: '1_skyres', path: 'res://sky.tres', type: 'Sky' }],
      {
        'res://sky.tres': {
          ...tres('Sky', { sky_material: 'SubResource("Mat_1")' }),
          subResources: [PROCEDURAL_MATERIAL],
        },
      }
    );
    expect(resolved?.sky?.material.file).toBe('ProceduralSkyMaterial');
  });

  it('reads a .tres SubResource from that file, never the scene id it shares', async () => {
    const resolved = await resolve(
      'ExtResource("1_env")',
      [{ id: 'Sky_1', type: 'Sky', data: { sky_material: 'SubResource("Mat_1")' } }, PROCEDURAL_MATERIAL],
      [{ id: '1_env', path: 'res://env.tres', type: 'Environment' }],
      {
        'res://env.tres': {
          ...tres('Environment', { background_mode: '2', sky: 'SubResource("Sky_1")' }),
          subResources: [{ id: 'Sky_1', type: 'Sky', data: {} }],
        },
      }
    );
    expect(resolved?.sky).toBeNull();
  });

  it('follows the whole Environment held in an ExtResource', async () => {
    // No vendored witness at this level, but sharing one environment .tres across scenes
    // is a normal Godot idiom, and losing it costs fog and tonemapping too, not just sky.
    const resolved = await resolve(
      'ExtResource("1_env")',
      [],
      [{ id: '1_env', path: 'res://default_env.tres', type: 'Environment' }],
      {
        'res://default_env.tres': tres('Environment', {
          background_mode: '1',
          background_color: 'Color(0.6, 0.6, 0.6, 1)',
        }),
      }
    );
    expect(resolved).not.toBeNull();
    expect(resolved!.settings).toBeTruthy();
  });

  it('leaves glow maps unloaded while disabled and reads the edited reference on restore', async () => {
    const fake = createFakeResourceLoader();
    const requests: string[] = [];
    fake.textures.setRequestImpl((path) => requests.push(path));
    function Probe() {
      useResolvedEnvironment('SubResource("Environment_1")');
      return null;
    }
    const view = (glow: boolean, path: string) => (
      <ViewShowProvider quality={{ glow }}>
        <ResourceLoaderProvider loader={fake.loader}>
          <SceneResourcesProvider
            internalResources={[
              {
                id: 'Environment_1',
                type: 'Environment',
                data: { glow_enabled: 'true', glow_map: 'ExtResource("1_map")' },
              },
            ]}
            externalResources={[{ id: '1_map', type: 'Texture2D', path }]}
          >
            <Probe />
          </SceneResourcesProvider>
        </ResourceLoaderProvider>
      </ViewShowProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(view(false, 'res://first.png'));
    await renderer.update(view(false, 'res://edited.png'));
    expect(requests).toEqual([]);
    await renderer.update(view(true, 'res://edited.png'));
    expect(requests).toEqual(['res://edited.png']);
    await renderer.unmount();
  });

  it('resolves a glow_map sub-resource in the Environment .tres pools', async () => {
    const gradient = {
      id: 'Gradient_1',
      type: 'GradientTexture2D',
      data: { gradient: 'SubResource("Ramp_1")' },
    };
    const ramp = { id: 'Ramp_1', type: 'Gradient', data: {} };
    const resolved = await resolve(
      'ExtResource("1_env")',
      [],
      [{ id: '1_env', path: 'res://glow_env.tres', type: 'Environment' }],
      {
        'res://glow_env.tres': {
          resourceType: 'Environment',
          properties: { glow_enabled: 'true', glow_map: 'SubResource("Gradient_1")' },
          extResources: [],
          subResources: [gradient, ramp],
        },
      }
    );
    expect(resolved?.settings.glow?.map).toBe('SubResource("Gradient_1")');
    expect(resolved?.glowMap?.texture).toBeInstanceOf(THREE.Texture);
  });

  /** A Texture2D colour correction looks each channel up apart (`environment.cpp:1074-1078`). */
  const LUT_RESOURCES: TscnInternalResource[] = [
    { id: 'Lut_1', type: 'GradientTexture1D', data: { gradient: 'SubResource("Ramp_1")' } },
    { id: 'Ramp_1', type: 'Gradient', data: {} },
  ];
  const lutEnvironment = (adjusts: string) => ({
    id: 'Environment_1',
    type: 'Environment',
    data: { adjustment_enabled: adjusts, adjustment_color_correction: 'SubResource("Lut_1")' },
  });

  it('resolves a GradientTexture1D colour correction as a lookup per channel', async () => {
    const resolved = await resolve(
      'SubResource("Environment_1")',
      [lutEnvironment('true'), ...LUT_RESOURCES],
      []
    );
    expect(resolved?.colorCorrection?.isOneDimensional).toBe(true);
    expect(resolved?.colorCorrection?.texture).toBeInstanceOf(THREE.Texture);
  });

  it('samples the whole sheet RID for an atlas colour correction', async () => {
    const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture');
    try {
      const resolved = await resolve(
        'SubResource("Environment_1")',
        [
          lutEnvironment('true'),
          { id: 'sheet', type: 'NoiseTexture2D', data: { width: '128', height: '48' } },
          {
            id: 'Lut_1',
            type: 'AtlasTexture',
            data: { atlas: 'SubResource("sheet")', region: 'Rect2(1,0,1,1)' },
          },
        ],
        []
      );
      expect(crop).not.toHaveBeenCalled();
      expect(resolved?.colorCorrection?.isOneDimensional).toBe(true);
      expect(resolved?.colorCorrection?.texture).toBe(texture2DPlaceholder());
    } finally {
      crop.mockRestore();
    }
  });

  async function toneMapScene(fake: ReturnType<typeof createFakeResourceLoader>) {
    const uploads = iconUploads();
    function Probe() {
      const found = useResolvedEnvironment('SubResource("Environment_1")');
      const environment = found.status === 'resolved' ? found.environment : null;
      useGodotToneMapper({
        adjustments: environment?.settings.adjustments ?? null,
        toneMapping: environment?.settings.toneMapping ?? NO_ENVIRONMENT_TONE_MAPPING,
        colorCorrection: environment?.colorCorrection ?? null,
        glowMap: environment?.glowMap ?? null,
        glow: environment && glowParamsFor(environment.settings),
        autoExposure: null,
        dofBlur: null,
        transparentBackground: false,
        usesDebanding: false,
        usesFxaa: false,
      });
      return null;
    }
    await Promise.all([
      import('../../../shaders/effects/postProcess'),
      import('../../../shaders/nodesHandler'),
    ]);
    const scene = (
      data: Record<string, string>,
      { internalResources, externalResources }: SceneResources
    ) => {
      const environment = { id: 'Environment_1', type: 'Environment', data };
      return uploads.wrap(
        <ResourceLoaderProvider loader={fake.loader}>
          <SceneResourcesProvider
            internalResources={[environment, ...internalResources]}
            externalResources={externalResources}
          >
            <Probe />
          </SceneResourcesProvider>
        </ResourceLoaderProvider>
      );
    };
    return { uploads, scene };
  }

  it.each(['placeholder', 'gradient', 'PNG'])(
    'keeps a %s glow map only for the same resource during a banded upload',
    async (source) => {
      const fake = createFakeResourceLoader();
      const { uploads, scene } = await toneMapScene(fake);
      const bind = vi.spyOn(GodotToneMapper.prototype, 'setGlowMap');
      const clear = vi.spyOn(GodotToneMapper.prototype, 'clearGlowMap');
      onTestFinished(() => {
        bind.mockRestore();
        clear.mockRestore();
      });
      const path = 'res://glow.png';
      const image = (side: number) => {
        const texture = new THREE.DataTexture(new Uint8Array(side * side * 4), side, side);
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
      };
      const map = (id: string, large: boolean) => {
        const glow = { glow_enabled: 'true', glow_map_strength: '1' };
        if (source === 'PNG')
          return scene(
            { ...glow, glow_map: `ExtResource("${id}")` },
            { internalResources: [], externalResources: [{ id, path, type: 'Texture2D' }] }
          );
        const { ref, resources } = source === 'placeholder' && !large ? emptyIcon() : gradientIcon(id, large);
        return scene({ ...glow, glow_map: ref }, resources);
      };
      if (source === 'PNG') fake.textures.seed(path, image(16));
      const renderer = await ReactThreeTestRenderer.create(map('glow', false));
      await waitFor(() => expect(bind).toHaveBeenCalledOnce());
      const initial = bind.mock.lastCall![0];
      const released = vi.fn();
      initial.addEventListener('dispose', released);
      if (source === 'placeholder') expect(initial.source.uuid).toBe(texture2DPlaceholder().source.uuid);
      if (source === 'PNG') {
        await ReactThreeTestRenderer.act(async () => {
          fake.textures.clearCache(path);
          fake.textures._resolve(path, image(1024));
        });
      } else await renderer.update(map('glow', true));
      expect(uploads.queue.tick(0)).toBe(1);
      expect(uploads.gpu.rowsCopied()).toBe(512);
      expect(bind).toHaveBeenCalledOnce();
      if (source !== 'placeholder') {
        expect(clear).not.toHaveBeenCalled();
        expect(released).not.toHaveBeenCalled();
        await renderer.update(map('other', true));
      }
      expect(clear).toHaveBeenCalledOnce();
      expect(released).toHaveBeenCalledOnce();
      expect(uploads.gpu.allocated()).toBe(1);
      await uploads.drain();
      expect(bind).toHaveBeenCalledTimes(2);
      const drawn = bind.mock.lastCall![0];
      expect(drawn.image).toMatchObject({ width: 1024, height: 1024 });
      expect(drawn.colorSpace).toBe(THREE.NoColorSpace);
      // A new inline resource cancels the first gradient halfway. The PNG keeps its source across IDs.
      expect(uploads.gpu.rowsCopied()).toBe(source === 'gradient' ? 1536 : 1024);
      await renderer.unmount();
      expect(uploads.gpu.allocated()).toBe(0);
    }
  );

  async function drawLookup(fake: ReturnType<typeof createFakeResourceLoader>, path: string, type: string) {
    const { uploads, scene: environment } = await toneMapScene(fake);
    const bind = vi.spyOn(GodotToneMapper.prototype, 'setOptions');
    onTestFinished(() => bind.mockRestore());
    const current = () => bind.mock.lastCall?.[0].colorCorrection;
    const scene = (id: string) =>
      environment(
        { adjustment_enabled: 'true', adjustment_color_correction: `ExtResource("${id}")` },
        { internalResources: [], externalResources: [{ id, path, type }] }
      );
    const renderer = await ReactThreeTestRenderer.create(scene('lut'));
    await waitFor(() => expect(bind).toHaveBeenCalled());
    return { uploads, current, renderer, scene };
  }

  it.each(['Texture3D', 'Texture', 'Texture2D'])(
    'updates both sampler dimensions when a %s file changes between a volume and an atlas',
    async (type) => {
      const fake = createFakeResourceLoader();
      const path = 'res://effect.tres';
      const volume = tres('NoiseTexture3D', {});
      fake.resources.seed(path, volume);
      const sheet = gradientIcon('sheet', true);
      const flat = {
        ...tres('AtlasTexture', { atlas: sheet.ref, region: 'Rect2(2,3,8,8)' }),
        subResources: [...sheet.resources.internalResources],
      };
      const { uploads, renderer, current } = await drawLookup(fake, path, type);
      const reload = (next: ParsedResource) =>
        ReactThreeTestRenderer.act(async () => {
          fake.resources.clearCache(path);
          fake.resources._resolve(path, next);
        });
      const dimensions = () => {
        const lut = current();
        return (
          lut && [
            lut.isOneDimensional,
            lut.raw instanceof THREE.Data3DTexture,
            lut.decoding instanceof THREE.Data3DTexture,
          ]
        );
      };
      expect(dimensions()).toEqual([false, true, true]);
      const released = vi.fn();
      current()!.decoding.addEventListener('dispose', released);
      await reload(flat);
      for (const rows of [512, 1024, 1536]) {
        await ReactThreeTestRenderer.act(async () => {
          expect(uploads.queue.tick(0)).toBe(1);
        });
        expect(uploads.gpu.rowsCopied()).toBe(rows);
        expect(dimensions()).toBeNull();
        expect(released).toHaveBeenCalledOnce();
      }
      await uploads.drain();
      expect(dimensions()).toEqual([true, false, false]);
      expect(uploads.gpu.rowsCopied()).toBe(2048);
      const { raw, decoding } = current()!;
      expect(raw.source.uuid).toBe(decoding.source.uuid);
      expect(raw.image).toMatchObject({ width: 1024, height: 1024 });
      expect([raw.colorSpace, decoding.colorSpace]).toEqual([THREE.NoColorSpace, THREE.SRGBColorSpace]);
      await reload(volume);
      expect(dimensions()).toEqual([false, true, true]);
      expect(uploads.gpu.storageOf(raw)).toBeUndefined();
      expect(uploads.queue.hasPending).toBe(false);
      await renderer.unmount();
    }
  );

  it('holds both sampler views for a PNG reload and releases both on reassignment', async () => {
    const fake = createFakeResourceLoader();
    const path = 'res://ramp.png';
    const image = (side: number) => new THREE.DataTexture(new Uint8Array(side * side * 4), side, side);
    const first = image(16);
    const next = image(1024);
    fake.textures.seed(path, first);
    const { uploads, renderer, current, scene } = await drawLookup(fake, path, 'Texture2D');
    const held = current()!;
    const released = vi.fn();
    held.raw.addEventListener('dispose', released);
    held.decoding.addEventListener('dispose', released);
    await ReactThreeTestRenderer.act(async () => {
      fake.textures.clearCache(path);
      fake.textures._resolve(path, next);
    });
    expect(uploads.queue.tick(0)).toBe(1);
    expect(uploads.gpu.rowsCopied()).toBe(512);
    expect(current() === held).toBe(true);
    expect(released).not.toHaveBeenCalled();
    await renderer.update(scene('other'));
    expect(current()).toBeNull();
    expect(released).toHaveBeenCalledTimes(2);
    await uploads.drain();
    const { raw, decoding } = current()!;
    expect([raw.source.uuid, decoding.source.uuid]).toEqual([next.source.uuid, next.source.uuid]);
    expect(uploads.gpu.rowsCopied()).toBe(2048);
    await renderer.unmount();
    expect(uploads.gpu.allocated()).toBe(0);
  });

  it('loads a colour correction declared Texture2D as a 2D texture alone (environment.cpp:1074)', async () => {
    const fake = createFakeResourceLoader();
    fake.textures.seed('res://lut.png', new THREE.Texture());
    const volumeRequests: string[] = [];
    fake.textures3D.setRequestImpl((path) => volumeRequests.push(path));
    const environment = {
      id: 'Environment_1',
      type: 'Environment',
      data: { adjustment_enabled: 'true', adjustment_color_correction: 'ExtResource("1_lut")' },
    };
    const lut = { id: '1_lut', path: 'res://lut.png', type: 'Texture2D' };
    const resolved = await resolve('SubResource("Environment_1")', [environment], [lut], {}, fake);
    expect([resolved?.colorCorrection?.isOneDimensional, volumeRequests]).toEqual([true, []]);
  });

  it('keeps the declared class for a PNG imported as a volume', async () => {
    const fake = createFakeResourceLoader();
    const lut = { id: 'lut', path: 'res://volume.png', type: 'CompressedTexture3D' };
    const volume = new THREE.Data3DTexture(new Uint8Array(32), 2, 2, 2);
    fake.textures3D.seed(lut.path, volume);
    const flat = vi.fn();
    fake.textures.setRequestImpl(flat);
    const environment = {
      id: 'Environment_1',
      type: 'Environment',
      data: { adjustment_enabled: 'true', adjustment_color_correction: 'ExtResource("lut")' },
    };
    const resolved = await resolve('SubResource("Environment_1")', [environment], [lut], {}, fake);
    expect(resolved?.colorCorrection?.texture).toBe(volume);
    expect(resolved?.colorCorrection?.isOneDimensional).toBe(false);
    expect(flat).not.toHaveBeenCalled();
  });

  it('loads no colour correction while the adjustments are off, as Godot reads none (edge case)', async () => {
    const resolved = await resolve(
      'SubResource("Environment_1")',
      [lutEnvironment('false'), ...LUT_RESOURCES],
      []
    );
    expect(resolved?.colorCorrection).toBeNull();
  });

  it('resolves a panorama sub-resource in the sky material .tres pools', async () => {
    const gradient = {
      id: 'Gradient_1',
      type: 'GradientTexture2D',
      data: { gradient: 'SubResource("Ramp_1")' },
    };
    const ramp = { id: 'Ramp_1', type: 'Gradient', data: {} };
    const resolved = await resolve(
      'SubResource("Environment_1")',
      [ENVIRONMENT_WITH_SKY, { id: 'Sky_1', type: 'Sky', data: { sky_material: 'ExtResource("1_sky")' } }],
      [{ id: '1_sky', path: 'res://panorama_sky.tres', type: 'Material' }],
      {
        'res://panorama_sky.tres': {
          ...tres('PanoramaSkyMaterial', { panorama: 'SubResource("Gradient_1")' }),
          subResources: [gradient, ramp],
        },
      }
    );
    expect(resolved?.sky?.material.file).toBe('PanoramaSkyMaterial');
    expect(resolved?.sky?.material.textures.source_panorama).toBeDefined();
  });

  it('still resolves the inline SubResource chain every other corpus scene uses', async () => {
    const resolved = await resolve(
      'SubResource("Environment_1")',
      [
        ENVIRONMENT_WITH_SKY,
        { id: 'Sky_1', type: 'Sky', data: { sky_material: 'SubResource("Mat_1")' } },
        { id: 'Mat_1', type: 'ProceduralSkyMaterial', data: { sky_top_color: 'Color(0, 1, 1, 1)' } },
      ],
      [],
      {}
    );
    expect(resolved?.sky?.material.file).toBe('ProceduralSkyMaterial');
  });

  it('bakes a Real-Time Sky with the fast filter', async () => {
    const resolved = await resolve(
      'SubResource("Environment_1")',
      [
        ENVIRONMENT_WITH_SKY,
        { id: 'Sky_1', type: 'Sky', data: { sky_material: 'SubResource("Mat_1")', process_mode: '3' } },
        PROCEDURAL_MATERIAL,
      ],
      [],
      {}
    );
    expect(resolved?.sky?.radianceFilter).toBe('fast');
  });

  it('resolves the environment even while its sky .tres is still loading', async () => {
    // Progressive fill-in: fog and tonemapping must not wait on the sky.
    const resolved = await resolve(
      'SubResource("Environment_1")',
      [ENVIRONMENT_WITH_SKY, { id: 'Sky_1', type: 'Sky', data: { sky_material: 'ExtResource("1_sky")' } }],
      [{ id: '1_sky', path: 'res://never.tres', type: 'Material' }],
      {}
    );
    expect(resolved).not.toBeNull();
    expect(resolved!.sky).toBeNull();
  });

  it('is none when there is no environment reference at all', async () => {
    expect(await resolution(undefined, [], [], {})).toEqual({ status: 'none' });
  });

  it('is none when the reference resolves to something that is not an Environment', async () => {
    const resolved = await resolution(
      'SubResource("Nope_1")',
      [{ id: 'Nope_1', type: 'BoxMesh', data: {} }],
      [],
      {}
    );
    expect(resolved).toEqual({ status: 'none' });
  });

  it('is pending while the Environment .tres loads', async () => {
    const resolved = await resolution(
      'ExtResource("1_env")',
      [],
      [{ id: '1_env', path: 'res://env.tres', type: 'Environment' }],
      {}
    );
    expect(resolved).toEqual({ status: 'pending' });
  });

  it('is none when the Environment .tres fails to load, as Godot holds no Environment then', async () => {
    const resolved = await resolution(
      'ExtResource("1_env")',
      [],
      [{ id: '1_env', path: 'res://missing.tres', type: 'Environment' }],
      { 'res://missing.tres': null }
    );
    expect(resolved).toEqual({ status: 'none' });
  });
});

describe('useResolvedEnvironment — one Sky for each Sky resource', () => {
  const SKY: TscnInternalResource = {
    id: 'Sky_1',
    type: 'Sky',
    data: { sky_material: 'SubResource("Mat_1")' },
  };

  it('resolves one Sky for every Environment that draws the same Sky resource, as viewports share its radiance', async () => {
    const internals = [ENVIRONMENT_WITH_SKY, SKY, PROCEDURAL_MATERIAL];
    const first = await resolve('SubResource("Environment_1")', internals, []);
    const second = await resolve('SubResource("Environment_1")', internals, []);

    expect(second?.settings).not.toBe(first?.settings);
    expect(second?.sky).toBe(first?.sky);
  });

  it('resolves a new Sky for a new material', async () => {
    const first = await resolve(
      'SubResource("Environment_1")',
      [ENVIRONMENT_WITH_SKY, SKY, PROCEDURAL_MATERIAL],
      []
    );
    const edited = { ...PROCEDURAL_MATERIAL, data: { sky_top_color: 'Color(1, 0, 0, 1)' } };
    const second = await resolve('SubResource("Environment_1")', [ENVIRONMENT_WITH_SKY, SKY, edited], []);

    expect(second?.sky).not.toBe(first?.sky);
  });
});
