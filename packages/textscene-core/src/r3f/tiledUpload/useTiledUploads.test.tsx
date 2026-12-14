import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TextureCopies } from '../../shaders/uniforms/textureCopies';
import { TiledUploadContext } from './TiledUploadContext';
import { TiledUploadQueue } from './TiledUploadQueue';
import { fakeWebGLTextures } from './fakeWebGLTextures.testkit';
import { useTiledUploads } from './useTiledUploads';

const WIDTH = 1024;
const HEIGHT = 516;
const source = () => new THREE.DataTexture(new Uint8Array(WIDTH * HEIGHT * 4), WIDTH, HEIGHT);

function holdViews(sources: readonly THREE.Texture[]) {
  const copies = new TextureCopies('test shared sampler', () => {});
  const textures = sources.map((texture) => copies.copyOf(texture));
  return { textures, release: () => copies.release([]) };
}

describe('useTiledUploads', () => {
  it('keeps completed bands while another shader sampler arrives', async () => {
    const gpu = fakeWebGLTextures();
    const queue = new TiledUploadQueue(gpu.renderer, () => 0);
    const first = source();
    const second = source();
    const { result, rerender, unmount } = renderHook(
      (sources: THREE.Texture[]) => useTiledUploads(sources, holdViews),
      {
        initialProps: [first],
        wrapper: ({ children }: { children: ReactNode }) => (
          <TiledUploadContext.Provider value={queue}>{children}</TiledUploadContext.Provider>
        ),
      }
    );
    await act(async () => {
      queue.tick(0);
    });
    expect(gpu.rowsCopied()).toBe(512);
    rerender([first, second]);
    expect(result.current).toBe(false);
    await act(async () => {
      queue.tick(100);
    });
    expect(result.current).toBe(true);
    expect(gpu.rowsCopied()).toBe(2 * HEIGHT);
    rerender([second]);
    await act(async () => {
      queue.tick(100);
    });
    expect(result.current).toBe(true);
    expect(gpu.rowsCopied()).toBe(2 * HEIGHT);
    expect(gpu.allocated()).toBe(1);
    unmount();
    await Promise.resolve();
    expect(gpu.allocated()).toBe(0);
  });
});
