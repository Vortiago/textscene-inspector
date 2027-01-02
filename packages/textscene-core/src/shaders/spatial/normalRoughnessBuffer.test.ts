import * as THREE from 'three';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { NormalRoughnessBuffer } from './normalRoughnessBuffer.js';
import { PLAIN_SAMPLER, type StoredSampler } from './storedSampler.js';

const REPEATING = { anisotropy: 4, repeats: true, clamps: false };
const BOTH = { ...REPEATING, clamps: true };

async function frame() {
  const { renderer } = await testRenderer();
  const target = new THREE.WebGLRenderTarget(64, 32);
  renderer.setRenderTarget(target);
  const buffer = new NormalRoughnessBuffer();
  onTestFinished(() => {
    buffer.release();
    target.dispose();
  });
  function read(source: THREE.Texture | null, sampler: StoredSampler) {
    const copy = buffer.prepare(source, sampler);
    if (copy) buffer.copy(renderer, copy);
    return copy;
  }
  return { renderer, target, buffer, read };
}

describe('the normal-roughness sampler', () => {
  it('uses the prepass texture directly when a read fetches texels', async () => {
    const { target, buffer, read } = await frame();
    expect(read(target.texture, PLAIN_SAMPLER)).toBeNull();
    expect(buffer.texture).toBe(target.texture);
    expect(buffer.clamped.texture).toBe(target.texture);
  });

  it('keeps the sampler of the texture shared with the effects', async () => {
    const { target, buffer, read } = await frame();
    expect(read(target.texture, REPEATING)).toBe(target.texture);
    expect(buffer.texture).not.toBe(target.texture);
    expect(buffer.texture).toMatchObject({
      image: { width: 64, height: 32 },
      anisotropy: 4,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
    });
    expect(target.texture.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(target.texture.anisotropy).toBe(1);
    const first = buffer.texture;
    expect(read(target.texture, REPEATING)).toBe(target.texture);
    expect(buffer.texture).toBe(first);
    expect(buffer.clamped.texture).toBe(first);
  });

  it('only keeps a second copy while an anisotropic read needs both wraps', async () => {
    const { target, buffer, read } = await frame();
    read(target.texture, BOTH);
    expect(buffer.texture).not.toBe(buffer.clamped.texture);
    expect(buffer.clamped.texture).toMatchObject({ wrapS: THREE.ClampToEdgeWrapping, anisotropy: 4 });
    expect(buffer.texture?.wrapS).toBe(THREE.RepeatWrapping);
    expect(read(target.texture, REPEATING)).toBe(target.texture);
    expect(buffer.clamped.texture).toBe(buffer.texture);
  });

  it('reserves both wraps without a copy and drops the last frame when switching the prepass off', async () => {
    const { renderer, target, buffer, read } = await frame();
    const initial = renderer.info.memory.textures;
    const copies = vi.spyOn(renderer.getContext(), 'copyTexSubImage2D');
    read(target.texture, BOTH);
    expect(copies).toHaveBeenCalledTimes(2);
    copies.mockClear();
    const freed = new Set<THREE.Texture>();
    for (const texture of [buffer.texture!, buffer.clamped.texture!]) {
      texture.renderTarget!.addEventListener('dispose', () => freed.add(texture));
    }
    buffer.reserve(renderer, 64, 32, BOTH);
    expect(freed.size).toBe(2);
    expect(renderer.getRenderTarget()).toBe(target);
    expect(renderer.info.memory.textures).toBe(initial + 2);
    freed.clear();
    buffer.reserve(renderer, 64, 32, BOTH);
    expect(freed.size).toBe(0);
    buffer.reserve(renderer, 43, 27, BOTH);
    expect(copies).not.toHaveBeenCalled();
    for (const texture of [buffer.texture!, buffer.clamped.texture!]) {
      expect(texture.image).toMatchObject({ width: 43, height: 27 });
    }
    expect(buffer.texture?.wrapS).toBe(THREE.RepeatWrapping);
    expect(buffer.clamped.texture?.wrapS).toBe(THREE.ClampToEdgeWrapping);
    read(target.texture, PLAIN_SAMPLER);
    expect(renderer.info.memory.textures).toBe(initial);
    expect(buffer.texture).toBe(target.texture);
  });

  it('follows a resize then frees both copies for a frame without a prepass', async () => {
    const { renderer, target, buffer, read } = await frame();
    read(target.texture, BOTH);
    target.setSize(23, 18);
    renderer.setRenderTarget(target);
    read(target.texture, BOTH);
    const copies = [buffer.texture!, buffer.clamped.texture!];
    const freed = new Set<THREE.Texture>();
    for (const texture of copies) {
      expect(texture.image).toMatchObject({ width: 23, height: 18 });
      texture.renderTarget!.addEventListener('dispose', () => freed.add(texture));
    }
    read(null, BOTH);
    expect(buffer.texture).toBeNull();
    expect(buffer.clamped.texture).toBeNull();
    expect(freed).toEqual(new Set(copies));
    buffer.release();
    expect(target.texture.renderTarget).toBe(target);
  });
});
