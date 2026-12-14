/**
 * A sprite over a sheet large enough to upload in bands, mounted under a real
 * `TiledUploadQueue` whose renderer keeps three's texture cache. The test drives
 * the frames: each `tick` is one frame of `TiledUploadDriver`, one band long.
 */
import { act, type ReactElement } from 'react';
import { expect, onTestFinished, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../SceneResourcesContext';
import type { TscnInternalResource } from '../../parser/types';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { TiledUploadContext } from './TiledUploadContext';
import { TiledUploadQueue } from './TiledUploadQueue';
import { fakeWebGLTextures } from './fakeWebGLTextures.testkit';
import { sampledTextures } from '../../nodes/3d/testing/translatedMaterial';

const SHEET_PATH = 'res://sheet.png';
/** The first load imports the translator, which takes seconds on a cold module cache. */
const TRANSLATOR_LOAD_TIMEOUT_MS = 20_000;
const SHEET_WIDTH = 4096;
export const SHEET_BANDS = 4;
/** The queue's band for a 4096-wide sheet: 128 rows, about 2 MiB. */
const SHEET_BAND_ROWS = 128;
export const SHEET_HEIGHT = SHEET_BAND_ROWS * SHEET_BANDS;
/** The `texture` a sprite sets to draw the sheet. */
export const SHEET_REF = 'ExtResource("sheet")';

function sheet(): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    new Uint8Array(SHEET_WIDTH * SHEET_HEIGHT * 4),
    SHEET_WIDTH,
    SHEET_HEIGHT
  );
  texture.needsUpdate = true;
  return texture;
}

/** Mounts `spriteAt(0)`, and shows `spriteAt(frame)` on each `showFrame`. */
export async function mountSheetSprite(
  spriteAt: (frame: number) => ReactElement,
  internalResources: TscnInternalResource[] = []
) {
  const gpu = fakeWebGLTextures();
  const queue = new TiledUploadQueue(gpu.renderer, () => 0);
  const fake = createFakeResourceLoader();
  fake.textures.seed(SHEET_PATH, sheet());
  const tree = (frame: number): ReactElement => (
    <TiledUploadContext.Provider value={queue}>
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={internalResources}
          externalResources={[{ id: 'sheet', type: 'Texture2D', path: SHEET_PATH }]}
        >
          {spriteAt(frame)}
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    </TiledUploadContext.Provider>
  );
  const renderer = await ReactThreeTestRenderer.create(tree(0));
  onTestFinished(async () => {
    await renderer.unmount();
  });
  // The translator loads first, then the sampled copy queues its upload.
  await vi.waitFor(() => expect(gpu.allocated()).toBeGreaterThan(0), { timeout: TRANSLATOR_LOAD_TIMEOUT_MS });
  return {
    gpu,
    drawnMap: (): THREE.Texture | null => {
      const [mesh] = renderer.scene.findAllByType('Mesh');
      const material = (mesh?.instance as THREE.Mesh | undefined)?.material as THREE.Material | undefined;
      return (material?.visible && sampledTextures(material)[0]) || null;
    },
    drawnGeometry: (): THREE.BufferGeometry => {
      const [mesh] = renderer.scene.findAllByType('Mesh');
      return (mesh!.instance as THREE.Mesh).geometry;
    },
    showFrame: (frame: number) => renderer.update(tree(frame)),
    tick: async () => {
      await act(async () => {
        queue.tick(0);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    },
  };
}
