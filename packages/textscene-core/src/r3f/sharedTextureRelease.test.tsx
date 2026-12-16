import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SharedTextureRelease, releasedOnUnmount } from './sharedTexture';
import { RendererProbe, recordTextures, withRenderTargets } from '../testing/recordingWebGL';
import { defaultWhiteTexture } from './materials/defaultWhiteTexture';
import { ltcTextures } from './areaLight/ltcTextures';
import { dfgTexture } from '../shaders/spatial/dfgTexture';
import { sharedDefaultTexture } from '../shaders/uniforms/defaultTextures';
import { useProceduralTexturePins } from '../resources/useProceduralTexture';
import {
  cacheProceduralTexture,
  cachedProceduralTexture,
  clearProceduralTextures,
} from '../resources/textures/proceduralTextureCache';

/** A canvas with the release mounted, its renderer, and the unmount that ends it. */
async function canvas(children?: ReactNode) {
  let renderer: THREE.WebGLRenderer | undefined;
  const root = await ReactThreeTestRenderer.create(
    <>
      <SharedTextureRelease />
      <RendererProbe onRenderer={(found) => (renderer = found)} />
      {children}
    </>,
    { gl: withRenderTargets }
  );
  return { renderer: renderer!, unmount: () => root.unmount() };
}

/** The dispose listeners three left on `texture`, one per renderer that uploaded it. */
function disposeListeners(texture: THREE.Texture): number {
  const listeners = (texture as unknown as { _listeners?: Record<string, unknown[]> })._listeners;
  return listeners?.dispose?.length ?? 0;
}

describe('SharedTextureRelease', () => {
  it('preserves a live canvas’s procedural upload until the last canvas closes', async () => {
    const key = 'noise';
    const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    texture.needsUpdate = true;
    const dispose = vi.spyOn(texture, 'dispose');
    cacheProceduralTexture(key, texture);
    function Slot() {
      useProceduralTexturePins([key]);
      return null;
    }
    const closing = await canvas(<Slot />);
    const live = await canvas(<Slot />);
    const recording = recordTextures(live.renderer);
    closing.renderer.initTexture(texture);
    live.renderer.initTexture(texture);
    const firstUpload = recording.uploads();
    expect(firstUpload).toBeGreaterThan(0);
    expect(disposeListeners(texture)).toBe(2);

    await closing.unmount();
    expect(dispose).not.toHaveBeenCalled();
    expect(disposeListeners(texture)).toBe(1);
    live.renderer.initTexture(texture);
    expect(recording.uploads()).toBe(firstUpload);

    await live.unmount();
    expect(disposeListeners(texture)).toBe(0);
    expect(dispose).toHaveBeenCalledOnce();
    expect(cachedProceduralTexture(key)).toBe(texture);
    clearProceduralTextures();
  });

  it('leaves no listener of an unmounted canvas on each shared texture', async () => {
    const textures = [defaultWhiteTexture(), ltcTextures().float.lut1, dfgTexture()];
    const { renderer, unmount } = await canvas();
    for (const texture of textures) renderer.initTexture(texture);

    await unmount();

    expect(textures.map(disposeListeners)).toEqual([0, 0, 0]);
  });

  it("leaves no listener of an unmounted canvas on a shader's shared default texture", async () => {
    const texture = sharedDefaultTexture('flat', 'normal');
    const { renderer, unmount } = await canvas();
    renderer.initTexture(texture);

    await unmount();

    expect(disposeListeners(texture)).toBe(0);
  });

  it('lets a live canvas upload a shared texture again at its next draw (edge case)', async () => {
    const texture = releasedOnUnmount(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    texture.needsUpdate = true;
    const closing = await canvas();
    const live = await canvas();
    const recording = recordTextures(live.renderer);
    live.renderer.initTexture(texture);
    closing.renderer.initTexture(texture);
    const firstUpload = recording.uploads();

    await closing.unmount();
    live.renderer.initTexture(texture);

    expect(recording.uploads()).toBe(2 * firstUpload);
    await live.unmount();
  });

  it('releases a shared texture no renderer uploaded (edge case)', async () => {
    const texture = releasedOnUnmount(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    const { unmount } = await canvas();

    await expect(unmount()).resolves.toBeUndefined();
    expect(disposeListeners(texture)).toBe(0);
  });
});
