/**
 * Pins the null path, where a wasted decode looks identical on screen, and the sampling colour
 * space. Decode-then-filter and filter-then-decode agree on texel centres and differ only across
 * the ramp between texels, so a regression shows only on a magnified icon.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import * as THREE from 'three';
import { texture2DPlaceholder } from '../../../resources/textures/texture2DPlaceholder';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { subResource } from '../../../testing/subResource';
import { canvasMapProps } from '../../canvas2DTextureDecode';
import { canvasColorSpaceOf } from '../../canvasColorSpace';
import { useNodeIcon, useTiledNodeIcon } from './useIconTexture';
import { fakeCanvasRenderer } from '../../testing/fakeCanvasRenderer';
import { InheritedFrom, inheritedState } from '../../testing/inheritedFrom';
import { CanvasItemTextureFilter, CanvasItemTextureRepeat } from '../../../godot/scene/canvasItem';
import type { ThemedIconRef } from './solveTree';
import type { Vector2 } from '../../../godot/math/vector';
import type { TscnInternalResource } from '../../../parser/types';
import type * as ProjectSettingsContext from '../../contexts/ProjectSettingsContext';
import { iconUploads, OWN_ICON_REF, OWN_ICON_SCOPE } from './testing/ownIcon';

const ICON = 'data:image/svg+xml;base64,PHN2Zy8+';

const project = vi.hoisted(() => ({ themeScale: 1 }));

vi.mock('../../contexts/ProjectSettingsContext', async (importOriginal) => {
  const actual = await importOriginal<typeof ProjectSettingsContext>();
  return {
    ...actual,
    useProjectSettings: () => ({ ...actual.useProjectSettings(), themeScale: project.themeScale }),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  project.themeScale = 1;
});

describe('the vendored icon of useNodeIcon', () => {
  it('loads once for a url and hands back a texture the 2D canvas samples undecoded', () => {
    const { result } = renderHook(() => useNodeIcon(undefined, ICON)!.texture);

    expect(result.current).not.toBeNull();
    expect(result.current!.colorSpace).toBe(THREE.NoColorSpace);
  });

  it('holds that tag against a reassignment, which a `map` gets on every commit', () => {
    const { result } = renderHook(() => useNodeIcon(undefined, ICON)!.texture);

    result.current!.colorSpace = THREE.SRGBColorSpace;

    expect(result.current!.colorSpace).toBe(THREE.NoColorSpace);
  });

  it('turns on the sRGB multiply every painter draws it through', () => {
    const { result } = renderHook(() =>
      canvasMapProps(useNodeIcon(undefined, ICON)!.texture, canvasColorSpaceOf(false))
    );

    expect(result.current.defines).toEqual({ CANVAS_SRGB_MULTIPLY: '' });
  });

  it('memoises on the url, so a re-render with the same icon does not reload', () => {
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'load');

    const { result, rerender } = renderHook(({ url }) => useNodeIcon(undefined, url)!.texture, {
      initialProps: { url: ICON },
    });
    const first = result.current;
    rerender({ url: ICON });

    expect(result.current).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("samples with the owner's inherited filter and repeat (a Nearest parent makes the icon crisp)", () => {
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(
        InheritedFrom,
        {
          state: inheritedState({
            sampler: { filter: CanvasItemTextureFilter.NEAREST, repeat: CanvasItemTextureRepeat.ENABLED },
          }),
        },
        children
      );

    const { result } = renderHook(() => useNodeIcon(undefined, ICON)!.texture, { wrapper });

    expect([result.current.magFilter, result.current.minFilter]).toEqual([
      THREE.NearestFilter,
      THREE.NearestFilter,
    ]);
    expect(result.current.wrapS).toBe(THREE.RepeatWrapping);
  });

  it('writes the anisotropy of a Nearest with Mipmaps and Anisotropic owner after each upload', () => {
    const canvas = fakeCanvasRenderer({ isAllocated: false });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(
        canvas.wrapper,
        null,
        createElement(
          InheritedFrom,
          {
            state: inheritedState({
              sampler: {
                filter: CanvasItemTextureFilter.NEAREST_WITH_MIPMAPS_ANISOTROPIC,
                repeat: CanvasItemTextureRepeat.DISABLED,
              },
            }),
          },
          children
        )
      );
    const { result } = renderHook(() => useNodeIcon(undefined, ICON)!.texture, { wrapper });

    result.current.onUpdate!(result.current);

    expect(canvas.gl.texParameterf).toHaveBeenCalledTimes(1);
  });
});

describe('useNodeIcon', () => {
  it('loads nothing at all for a null url — no decode, no GPU texture', () => {
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'load');

    const { result } = renderHook(() => useNodeIcon(undefined, null));

    expect(result.current).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('disposes the texture when the icon turns off, rather than leaking it', async () => {
    const { result, rerender } = renderHook(({ url }) => useNodeIcon(undefined, url), {
      initialProps: { url: ICON as string | null },
    });
    const texture = result.current!.texture;
    const dispose = vi.spyOn(texture, 'dispose');

    rerender({ url: null });
    await act(async () => Promise.resolve());

    expect(result.current).toBeNull();
    expect(dispose).toHaveBeenCalled();
  });

  it.each(['null', 'nil', '  '])('draws the theme fallback for an empty %j override', (ref) => {
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'load');
    const icon = { ref, resources: OWN_ICON_SCOPE, isHeldLocally: true };
    const { result } = renderHook(() => useNodeIcon(icon, ICON));
    expect(result.current?.texture).toBeInstanceOf(THREE.Texture);
    expect(load).toHaveBeenCalledOnce();
  });

  const PROCEDURAL: TscnInternalResource[] = [
    { id: 'Gradient_1', type: 'Gradient', data: { colors: 'PackedColorArray(1, 1, 1, 1, 0, 0, 0, 1)' } },
    { id: 'G1', type: 'GradientTexture2D', data: { gradient: 'SubResource("Gradient_1")' } },
  ];

  const path = OWN_ICON_SCOPE.externalResources[0]!.path;
  const changedPath = 'res://next.png';
  type FileKind = 'file' | 'atlas' | 'canvas';
  const fileIcon = (kind: FileKind, file = path, changed = false) => {
    const externalResources = [
      { id: '1', type: 'Texture2D', path: file },
      { id: '2', type: 'Texture2D', path: file },
    ];
    const internalResources = [
      subResource('CanvasTexture', 'canvas', {
        diffuse_texture: changed ? 'ExtResource("2")' : OWN_ICON_REF,
      }),
      subResource('AtlasTexture', 'atlas', {
        atlas: OWN_ICON_REF,
        region: changed ? 'Rect2(1, 0, 1024, 1024)' : 'Rect2(0, 0, 1024, 1024)',
      }),
    ];
    return {
      ref: kind === 'file' ? OWN_ICON_REF : `SubResource("${kind}")`,
      resources: { externalResources, internalResources },
      isHeldLocally: true,
    };
  };

  function fileUpload(kind: FileKind) {
    const uploads = iconUploads();
    let fake = createFakeResourceLoader();
    const request = vi.fn();
    fake.textures.setRequestImpl(request);
    const image = (value: number) =>
      new THREE.DataTexture(new Uint8Array(1024 * 1024 * 4).fill(value), 1024, 1024);
    fake.textures.seed(path, image(10));
    const wrapper = ({ children }: { children: ReactNode }) =>
      uploads.wrap(createElement(ResourceLoaderProvider, { loader: fake.loader, children }));
    const hook = renderHook((icon: ThemedIconRef) => useNodeIcon(icon, ICON), {
      wrapper,
      initialProps: fileIcon(kind),
    });
    return {
      ...uploads,
      ...hook,
      request,
      pixel: () => (hook.result.current?.texture as THREE.DataTexture | undefined)?.image.data?.[0],
      reload: () =>
        act(() => {
          fake.textures.clearCache(path);
          fake.textures._resolve(path, image(30));
        }),
      replace: (project: boolean) => {
        if (project) fake = createFakeResourceLoader();
        fake.textures.seed(project ? path : changedPath, image(50));
        hook.rerender(fileIcon(kind, project ? path : changedPath));
      },
    };
  }

  it.each(['file', 'atlas', 'canvas'] as const)(
    'keeps the complete %s icon on screen during a same-file upload',
    async (kind) => {
      const upload = fileUpload(kind);
      expect(upload.result.current).toBeNull();
      await upload.drain();
      const first = upload.result.current!.texture;
      expect(upload.pixel()).toBe(10);
      upload.reload();
      upload.rerender(fileIcon(kind));
      expect(upload.queue.tick(0)).toBe(1);
      expect(upload.queue.hasPending).toBe(true);
      expect(upload.result.current?.texture.uuid).toBe(first.uuid);
      expect(upload.gpu.storageOf(first)?.isDeleted).toBe(false);
      await upload.drain();
      expect(upload.pixel()).toBe(30);
      expect(upload.request).toHaveBeenCalledExactlyOnceWith(path);
      expect(upload.gpu.rowsCopied()).toBe(2048);
      expect(upload.gpu.allocated()).toBe(1);
      upload.unmount();
    }
  );

  it.each(['file', 'project', 'atlas', 'canvas'] as const)(
    'withholds a new binding with the same ExtResource ID during upload (%s)',
    async (kind) => {
      const upload = fileUpload(kind === 'project' ? 'file' : kind);
      await upload.drain();
      expect(upload.pixel()).toBe(10);
      if (kind !== 'project') {
        upload.reload();
        expect(upload.queue.tick(0)).toBe(1);
        expect(upload.queue.hasPending).toBe(true);
      }
      const copied = upload.gpu.rowsCopied();
      upload.replace(kind === 'project');
      expect(upload.queue.hasPending).toBe(true);
      expect(upload.result.current?.texture.uuid).toBeUndefined();
      await upload.drain();
      expect(upload.pixel()).toBe(50);
      expect(upload.gpu.rowsCopied() - copied).toBe(1024);
      expect(upload.gpu.allocated()).toBe(1);
      upload.unmount();
    }
  );

  it.each(['atlas', 'canvas'] as const)(
    'drops the old icon if the %s binding changes during upload',
    async (kind) => {
      const upload = fileUpload(kind);
      await upload.drain();
      expect(upload.pixel()).toBe(10);
      upload.reload();
      upload.rerender(fileIcon(kind, path, true));
      expect(upload.queue.hasPending).toBe(true);
      expect(upload.result.current?.texture.uuid).toBeUndefined();
      await upload.drain();
      expect(upload.pixel()).toBe(30);
      upload.unmount();
    }
  );

  it('keeps the canvas sampler and separate windows on two icons sharing an empty sheet', () => {
    const internalResources = [
      subResource('NoiseTexture2D', 'sheet', { width: '128', height: '48' }),
      subResource('CanvasTexture', 'canvas', {
        diffuse_texture: 'SubResource("sheet")',
        texture_filter: '1',
        texture_repeat: '1',
      }),
      subResource('AtlasTexture', 'cell', {
        atlas: 'SubResource("canvas")',
        region: 'Rect2(1, 2, 8, 4)',
        filter_clip: 'true',
      }),
    ];
    const resources = { externalResources: [], internalResources };
    const icon = { ref: 'SubResource("cell")', resources, isHeldLocally: true };
    const sheet = { ...icon, ref: 'SubResource("sheet")' };
    const tiledSize = { x: 64, y: 32 };
    const { result, rerender } = renderHook(() => ({
      clipped: useTiledNodeIcon(icon, null, tiledSize, tiledSize),
      tiled: useTiledNodeIcon(sheet, null, tiledSize, tiledSize),
    }));
    const clipped = result.current.clipped!;
    const tiled = result.current.tiled!.texture;
    expect(clipped.atlas?.clipUv).toBe(true);
    expect(clipped.texture.source).toBe(tiled.source);
    expect(clipped.texture).not.toBe(tiled);
    expect(clipped.texture.repeat.toArray()).toEqual([2, 1]);
    expect(clipped.texture.offset.toArray()).toEqual([0.25, -0.5]);
    expect(clipped.texture.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(clipped.texture.magFilter).toBe(THREE.NearestFilter);
    expect(tiled.repeat.toArray()).toEqual([16, 8]);
    expect(tiled.wrapS).toBe(THREE.RepeatWrapping);
    expect(texture2DPlaceholder().repeat.toArray()).toEqual([1, 1]);
    rerender();
    expect(result.current.clipped!.texture).toBe(clipped.texture);
    expect(result.current.tiled!.texture).toBe(tiled);
  });

  it('draws the vendored default when no theme resolved this icon (`Control::get_theme_icon` — nothing anywhere)', () => {
    const { result } = renderHook(() => useNodeIcon(undefined, ICON));
    expect(result.current).not.toBeNull();
    expect(result.current!.texture.colorSpace).toBe(THREE.NoColorSpace);
  });

  it('draws the themed texture instead of the vendored default when a theme resolved this icon', () => {
    const themed: ThemedIconRef = {
      ref: 'SubResource("G1")',
      resources: { externalResources: [], internalResources: PROCEDURAL },
      isHeldLocally: true,
    };
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'load');

    const { result } = renderHook(() => useNodeIcon(themed, ICON));

    expect(result.current).not.toBeNull();
    // The vendored data-URL path was never taken.
    expect(load).not.toHaveBeenCalled();
  });

  /** Godot sets the ViewportTexture up only when every holder is local to scene (`core/io/resource.cpp:497-503`). */
  it("draws Godot's placeholder for a ViewportTexture icon a Theme holds that is not local to scene", () => {
    const themed: ThemedIconRef = {
      ref: 'SubResource("Viewport")',
      resources: {
        externalResources: [],
        internalResources: [
          { id: 'Viewport', type: 'ViewportTexture', data: { viewport_path: 'NodePath("SubViewport")' } },
        ],
      },
      isHeldLocally: false,
    };
    const { result } = renderHook(() => useNodeIcon(themed, ICON));
    expect(result.current?.texture.image).toBe(texture2DPlaceholder().image);
  });

  it("falls back to the vendored default when the themed ref cannot resolve — `Control::_set`'s NIL branch removes an invalid icon override, matching an absent one", () => {
    const themed: ThemedIconRef = {
      ref: 'ExtResource("nope")',
      resources: { externalResources: [], internalResources: [] },
      isHeldLocally: true,
    };
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'load');

    const { result } = renderHook(() => useNodeIcon(themed, ICON));

    expect(result.current).not.toBeNull();
    expect(load).toHaveBeenCalled();
  });
});

describe('useTiledNodeIcon', () => {
  const AUTHORED_SIZE = { x: 20, y: 10 };
  const SIZED_ICON = `data:image/svg+xml;base64,${btoa('<svg width="20" height="10"/>')}`;
  const windowOf = (tiledSize: Vector2 | undefined) => {
    const { result } = renderHook(() => useTiledNodeIcon(undefined, SIZED_ICON, AUTHORED_SIZE, tiledSize));
    const { repeat, offset, wrapS } = result.current!.texture;
    return { repeat: repeat.toArray(), offset: offset.toArray(), wrapS };
  };

  it('repeats a default icon by its authored size, from the top left', () => {
    expect(windowOf({ x: 90, y: 30 })).toEqual({
      repeat: [4.5, 3],
      offset: [0, -2],
      wrapS: THREE.RepeatWrapping,
    });
  });

  it('repeats a default icon by its size at the theme scale', () => {
    project.themeScale = 2;
    expect(windowOf({ x: 90, y: 30 }).repeat).toEqual([2.25, 1.5]);
  });

  // renderer_canvas_cull.cpp:1539
  it('samples the same texels for a mirrored rect, whose size is negative', () => {
    expect(windowOf({ x: -90, y: 30 })).toEqual(windowOf({ x: 90, y: 30 }));
    expect(windowOf({ x: 90, y: -30 })).toEqual(windowOf({ x: 90, y: 30 }));
  });

  it('keeps a part of a pixel', () => {
    expect(windowOf({ x: 0.5, y: 7.25 }).repeat).toEqual([0.025, 0.725]);
  });

  it('stretches a default icon without a tiled size', () => {
    expect(windowOf(undefined)).toEqual({ repeat: [1, 1], offset: [0, 0], wrapS: THREE.ClampToEdgeWrapping });
  });

  it('draws nothing while the icon of a theme loads', () => {
    const { loader } = createFakeResourceLoader();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(ResourceLoaderProvider, { loader, children });
    const icon = { ref: OWN_ICON_REF, resources: OWN_ICON_SCOPE, isHeldLocally: true };
    const tiledSize = { x: 90, y: 30 };
    const { result } = renderHook(() => useTiledNodeIcon(icon, ICON, AUTHORED_SIZE, tiledSize), { wrapper });
    expect(result.current).toBeNull();
  });
});
