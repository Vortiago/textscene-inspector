import { StrictMode, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { nodeReference } from '../../reading/scopedReference';
import { sceneTables } from '../../reading/reading.testkit';
import { createFakeResourceLoader } from '../../testing/createFakeResourceLoader';
import { ResourceLoaderProvider } from '../../ResourceLoaderContext';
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
  expect(players.mounted.get()).toEqual([]);
});
