import { StrictMode, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { nodeReference } from '../../reading/scopedReference';
import { sceneTables } from '../../reading/reading.testkit';
import { createFakeResourceLoader } from '../../testing/createFakeResourceLoader';
import { ResourceLoaderProvider } from '../../ResourceLoaderContext';
import { environmentSettingsOf } from '../../environment/testing/environmentSettings';
import { useGlowMap, usePanorama } from '../../../nodes/3d/worldenvironment/environmentTextures';
import { useTexture2D } from '../../useTexture2D';
import { AnimatedTextureContext } from './context';
import { AnimatedTextureFrameSources } from './FrameSources';
import { AnimatedTexturePlayers } from './players';

const scene = `[ext_resource type="Texture2D" path="res://frame.png" id="file"]
[sub_resource type="AnimatedTexture" id="inner"]
pause = true
frame_0/texture = ExtResource("file")
[sub_resource type="AnimatedTexture" id="outer"]
pause = true
frame_0/texture = SubResource("inner")`;

it('shares a late frame at its origin and releases nested reads under StrictMode', async () => {
  const loader = createFakeResourceLoader();
  const players = new AnimatedTexturePlayers();
  const tables = sceneTables(scene);
  const inner = nodeReference('SubResource("inner")', tables);
  const outer = nodeReference('SubResource("outer")', tables);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StrictMode>
      <ResourceLoaderProvider loader={loader.loader}>
        <AnimatedTextureContext.Provider value={players}>
          <AnimatedTextureFrameSources players={players} />
          {children}
        </AnimatedTextureContext.Provider>
      </ResourceLoaderProvider>
    </StrictMode>
  );
  const reader = renderHook(() => [useTexture2D(inner), useTexture2D(outer)] as const, { wrapper });
  expect(reader.result.current[0].isArriving).toBe(true);
  const original = new THREE.DataTexture(new Uint8Array(32), 4, 2);
  await act(async () => loader.textures._resolve('res://frame.png', original));
  const [first, nested] = reader.result.current;
  expect(first.animated?.getImage()).toBe(original);
  expect(nested.getImage?.()).toBe(original);
  expect(nested.size).toEqual({ width: 4, height: 2 });
  expect(players.mounted.get()).toHaveLength(2);
  expect(nested.texture?.source).not.toBe(original.source);
  reader.unmount();
  await Promise.resolve();
  expect(players.mounted.get()).toEqual([]);
});

it('starts paused readers at the authored AtlasTexture frame, binding the whole sheet at the cell size', async () => {
  const tables = sceneTables(`[ext_resource type="Texture2D" path="res://sheet.png" id="sheet"]
[sub_resource type="AtlasTexture" id="cell"]
atlas = ExtResource("sheet")
region = Rect2(1, 2, 3, 4)
[sub_resource type="AnimatedTexture" id="movie"]
frames = 2
current_frame = 1
pause = true
frame_1/texture = SubResource("cell")`);
  const fake = createFakeResourceLoader();
  const sheet = new THREE.DataTexture(new Uint8Array(8 * 8 * 4), 8, 8);
  fake.textures.seed('res://sheet.png', sheet);
  const players = new AnimatedTexturePlayers();
  const ref = nodeReference('SubResource("movie")', tables);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ResourceLoaderProvider loader={fake.loader}>
      <AnimatedTextureContext.Provider value={players}>
        <AnimatedTextureFrameSources players={players} />
        {children}
      </AnimatedTextureContext.Provider>
    </ResourceLoaderProvider>
  );
  const reader = renderHook(() => useTexture2D(ref), { wrapper });
  expect(reader.result.current.size).toEqual({ width: 3, height: 4 });
  expect(reader.result.current.texture?.image).toEqual(sheet.image);
  expect(reader.result.current.getImage?.()?.image).toMatchObject({ width: 3, height: 4 });
  reader.unmount();
});

function wrappedMovie(paused: boolean) {
  const players = new AnimatedTexturePlayers();
  const fake = createFakeResourceLoader();
  const tables = sceneTables(`[ext_resource type="Texture2D" path="res://a.png" id="a"]
[ext_resource type="Texture2D" path="res://b.png" id="b"]
[sub_resource type="AnimatedTexture" id="movie"]
frames = 2
pause = ${paused}
one_shot = true
frame_0/duration = 0.25
frame_0/texture = ExtResource("a")
frame_1/texture = ExtResource("b")
[sub_resource type="CanvasTexture" id="canvas"]
diffuse_texture = SubResource("movie")
[sub_resource type="AtlasTexture" id="atlas"]
atlas = SubResource("movie")
region = Rect2(0, 0, 2, 8)`);
  for (const [name, width] of [
    ['a', 16],
    ['b', 32],
  ] as const) {
    fake.textures.seed(
      'res://' + name + '.png',
      new THREE.DataTexture(new Uint8Array(width * 8 * 4), width, 8)
    );
  }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ResourceLoaderProvider loader={fake.loader}>
      <AnimatedTextureContext.Provider value={players}>
        <AnimatedTextureFrameSources players={players} />
        {children}
      </AnimatedTextureContext.Provider>
    </ResourceLoaderProvider>
  );
  return { reference: (id: string) => nodeReference(`SubResource("${id}")`, tables), wrapper, players };
}

it('samples panorama and glow maps by their whole RID and rejects CanvasTexture RIDs', () => {
  const settings = environmentSettingsOf({ glow_enabled: 'true', glow_map: 'SubResource("atlas")' });
  const { reference, wrapper } = wrappedMovie(true);
  const hook = renderHook(
    () => [
      usePanorama(reference('movie')),
      usePanorama(reference('atlas')),
      usePanorama(reference('canvas')),
      useGlowMap(settings, reference('atlas')),
      useGlowMap(settings, reference('canvas')),
    ],
    { wrapper }
  );
  const [movie, atlas, canvas, glow, invalidGlow] = hook.result.current;
  expect(movie?.image).toMatchObject({ width: 16 });
  expect(glow).toBe(movie);
  expect(invalidGlow).toBeNull();
  expect(atlas).toBe(movie);
  expect(canvas).toBeNull();
  hook.unmount();
});

it('recaptures the draw size when assigned another wrapper of the same movie', () => {
  const { reference, wrapper, players } = wrappedMovie(false);
  const hook = renderHook(({ id }) => useTexture2D(reference(id), 'plain', undefined, { drawBase: false }), {
    initialProps: { id: 'movie' },
    wrapper,
  });
  const gl = { properties: { get: () => ({}) }, initTexture() {} } as unknown as THREE.WebGLRenderer;
  expect(hook.result.current.size?.width).toBe(16);
  players.draw(gl, 0, true);
  players.draw(gl, 1, true);
  expect(hook.result.current.animated?.size.width).toBe(32);
  hook.rerender({ id: 'movie' });
  expect(hook.result.current.size?.width).toBe(16);
  hook.rerender({ id: 'canvas' });
  expect(hook.result.current.size?.width).toBe(32);
  hook.unmount();
});

it('keeps loaded frames when the last base reader starts sampling an atlas cell in the same commit', () => {
  const { reference, wrapper } = wrappedMovie(true);
  const hook = renderHook(({ id }) => useTexture2D(reference(id)), {
    initialProps: { id: 'movie' },
    wrapper,
  });
  const movie = hook.result.current.animated;
  expect(movie?.ready).toBe(true);
  hook.rerender({ id: 'atlas' });
  expect(hook.result.current.animated).toBe(movie);
  expect(hook.result.current.texture).not.toBeNull();
  hook.rerender({ id: 'movie' });
  expect(hook.result.current.animated).toBe(movie);
  hook.unmount();
});
