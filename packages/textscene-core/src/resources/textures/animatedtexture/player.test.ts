import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { handleOf } from '../../../r3f/sharedTexture';
import { AtlasHolders } from '../../../r3f/textureAtlas/atlasHolders';
import { readableTextures } from '../../../r3f/textureAtlas/godotImage';
import { godotTextureFilterState } from '../godotTextureFilter';
import { textureView, releaseView } from '../textureView';
import { frame, renderer, setup } from './animatedTexture.testkit';

describe('AnimatedTexture draw', () => {
  it('keeps sampler and handle identities through a cycle, uploading each frame once per sampler', () => {
    const { players, player, gl, red, green } = setup();
    const release = players.retain(player, { drawBase: false });
    const sampler = textureView(player.proxy, {
      colorSpace: THREE.NoColorSpace,
      filter: godotTextureFilterState(0),
    });
    const second = textureView(player.proxy, {
      colorSpace: THREE.SRGBColorSpace,
      filter: godotTextureFilterState(3),
    });
    players.draw(gl, 1, true);
    expect(sampler.source).toBe(red.rid.source);
    const firstHandle = handleOf(gl, sampler).__webglTexture;
    players.draw(gl, 0.3, true);
    expect(sampler.source).toBe(green.rid.source);
    expect(second.source).toBe(green.rid.source);
    expect(handleOf(gl, sampler).__webglTexture).not.toBe(firstHandle);
    const uploads = vi.mocked(gl.initTexture).mock.calls.length;
    players.draw(gl, 0.25, true);
    expect(handleOf(gl, sampler).__webglTexture).toBe(firstHandle);
    expect(vi.mocked(gl.initTexture)).toHaveBeenCalledTimes(uploads);
    releaseView(sampler);
    releaseView(second);
    release();
    expect(handleOf(gl, sampler).__webglTexture).toBeUndefined();
  });

  it('keeps the start image until the first loaded visible draw even for a negative duration', () => {
    const { players, player, red, green, gl } = setup('frame_0/duration = -0.125');
    const release = players.retain(player, { drawBase: false });
    players.draw(gl, 0, false);
    expect(player.proxy.currentPixels).toBe(red.rid);
    players.draw(gl, 0, true);
    expect(player.proxy.currentPixels).toBe(green.rid);
    release();
  });

  it('copies decal texels on a join, reads current area pixels on rebuild, and leaves both slots idle', () => {
    const { players, player, red, green, gl } = setup('one_shot = true');
    const release = players.retain(player, { drawBase: false });
    const leave = players.holdAtlas(player.proxy);
    players.draw(gl, 1, true);
    expect(player.atlas.currentPixels).toBe(red.rid);
    expect(readableTextures([player.proxy])[0]?.image.data[0]).toBe(255);
    players.draw(gl, 0.3, true);
    expect(player.proxy.currentPixels).toBe(green.rid);
    expect(readableTextures([player.proxy])[0]?.image.data[0]).toBe(0);
    expect(player.atlas.currentPixels).toBe(red.rid);
    leave();
    players.draw(gl, 0, true);
    expect(player.atlas.currentPixels).toBe(red.rid);
    const remove = players.holdAtlas(new THREE.Texture());
    players.draw(gl, 0, true);
    expect(player.atlas.currentPixels).toBe(green.rid);
    expect(gl.initTexture).not.toHaveBeenCalled();
    remove();
    release();
  });

  it('keeps a settled one-shot idle and cancels pending demand draws on release', () => {
    vi.useFakeTimers();
    try {
      const { players, player, gl } = setup('one_shot = true');
      const release = players.retain(player, { drawBase: false });
      const invalidate = vi.fn();
      players.draw(gl, 1, true, invalidate);
      expect(vi.getTimerCount()).toBe(1);
      players.draw(gl, 0, true);
      expect(vi.getTimerCount()).toBe(0);
      players.draw(gl, 0.3, true, invalidate);
      expect(vi.getTimerCount()).toBe(0);
      release();
    } finally {
      vi.useRealTimers();
    }
  });
});

it('rebinds the displayed frame after a source replacement and a restored context', () => {
  const { players, player, gl, red } = setup('pause = true');
  const release = players.retain(player, { drawBase: false });
  const view = textureView(player.proxy, { colorSpace: THREE.NoColorSpace });
  players.draw(gl, 1, true);
  expect(view.source).toBe(red.rid.source);
  const replacement = frame(128, 3);
  player.setImage(0, replacement);
  players.draw(gl, 0, true);
  expect(view.source).toBe(replacement.rid.source);
  players.resetRenderer();
  const newContext = renderer();
  expect(handleOf(gl, view).__webglTexture).toBeUndefined();
  players.draw(newContext, 0, true);
  expect(handleOf(newContext, view).__webglTexture).toBeDefined();
  releaseView(view);
  release();
});

it('refreshes an existing decal when a light joins on the first restored draw', async () => {
  const { players, player, gl, red, green } = setup('one_shot = true');
  const release = players.retain(player, { drawBase: false });
  const decal = new AtlasHolders();
  decal.hold(player.atlas);
  const leave = players.holdAtlas(player.proxy);
  players.draw(gl, 0, true);
  expect(decal.takeChanged()).toEqual([player.atlas]);
  players.draw(gl, 0.3, true);
  expect(player.atlas.pixelsForAtlas).toBe(red.rid);
  expect(decal.takeChanged()).toBeUndefined();
  players.resetRenderer();
  const leaveLight = players.holdAtlas(new THREE.Texture());
  players.draw(renderer(), 0, true);
  expect(decal.takeChanged()).toEqual([player.atlas]);
  expect(player.atlas.pixelsForAtlas).toBe(green.rid);
  leaveLight();
  leave();
  release();
  await Promise.resolve();
  expect(player.atlas.pixelsForAtlas).toBeUndefined();
});
