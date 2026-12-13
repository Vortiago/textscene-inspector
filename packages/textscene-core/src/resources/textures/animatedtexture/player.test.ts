import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { handleOf } from '../../../r3f/sharedTexture';
import { AtlasHolders } from '../../../r3f/textureAtlas/atlasHolders';
import { readableTextures } from '../../../r3f/textureAtlas/godotImage';
import { godotTextureFilterState } from '../godotTextureFilter';
import { textureView, viewToRelease } from '../textureView';
import { frame, renderer, setup } from './animatedTexture.testkit';

describe('AnimatedTexture draw', () => {
  it('keeps a size snapshot stable while a light reuses its own size across frame changes', () => {
    const { players, player, gl, green } = setup();
    const release = players.retain(player, { drawBase: false });
    try {
      const size = { width: 0, height: 0 };
      players.draw(gl, 1, true);
      const first = player.ridSize;
      expect(player.ridSizeInto(size)).toBe(size);
      expect(size).toEqual({ width: 1, height: 1 });
      players.draw(gl, 0.3, true);
      expect(player.ridSizeInto(size)).toEqual({ width: 2, height: 1 });
      expect(first).toEqual({ width: 1, height: 1 });
      green.rid.image.width = 0;
      expect(player.ridSizeInto(size)).toEqual({ width: 2, height: 1 });
      green.rid.needsUpdate = true;
      players.draw(gl, 0, true);
      expect(player.ridSizeInto(size)).toEqual({ width: 1, height: 1 });
    } finally {
      release();
    }
  });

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
    expect(sampler.image).toEqual(red.rid.image);
    const firstHandle = handleOf(gl, sampler).__webglTexture;
    players.draw(gl, 0.3, true);
    expect(sampler.image).toEqual(green.rid.image);
    expect(second.source).toBe(sampler.source);
    expect(handleOf(gl, sampler).__webglTexture).not.toBe(firstHandle);
    const uploads = vi.mocked(gl.initTexture).mock.calls.length;
    players.draw(gl, 0.25, true);
    expect(handleOf(gl, sampler).__webglTexture).toBe(firstHandle);
    expect(vi.mocked(gl.initTexture)).toHaveBeenCalledTimes(uploads);
    viewToRelease(sampler)?.dispose();
    viewToRelease(second)?.dispose();
    release();
    expect(handleOf(gl, sampler).__webglTexture).toBeUndefined();
  });

  it('keeps the start image until the first loaded visible draw even for a negative duration', () => {
    const { players, player, red, green, gl } = setup('frame_0/duration = -0.125');
    const release = players.retain(player, { drawBase: false });
    players.draw(gl, 0, false);
    expect(player.proxy.currentPixels?.image).toEqual(red.rid.image);
    players.draw(gl, 0, true);
    expect(player.proxy.currentPixels?.image).toEqual(green.rid.image);
    release();
  });

  it('copies decal texels on a join, reads current area pixels on rebuild, and leaves both slots idle', () => {
    const { players, player, red, green, gl } = setup('one_shot = true');
    const release = players.retain(player, { drawBase: false });
    const leave = players.holdAtlas(player.proxy);
    players.draw(gl, 1, true);
    expect(player.atlas.currentPixels?.image).toEqual(red.rid.image);
    expect(readableTextures([player.proxy])[0]?.image.data[0]).toBe(255);
    players.draw(gl, 0.3, true);
    expect(player.proxy.currentPixels?.image).toEqual(green.rid.image);
    expect(readableTextures([player.proxy])[0]?.image.data[0]).toBe(0);
    expect(player.atlas.currentPixels?.image).toEqual(red.rid.image);
    const another = players.holdAtlas(player.proxy);
    leave();
    players.draw(gl, 0, true);
    expect(player.atlas.currentPixels?.image).toEqual(red.rid.image);
    const remove = players.holdAtlas(new THREE.Texture());
    players.draw(gl, 0, true);
    expect(player.atlas.currentPixels?.image).toEqual(green.rid.image);
    expect(gl.initTexture).not.toHaveBeenCalled();
    remove();
    another();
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
  expect(view.image).toEqual(red.rid.image);
  const replacement = frame(128, 3);
  player.setImage(0, replacement);
  players.draw(gl, 0, true);
  expect(view.image).toEqual(replacement.rid.image);
  players.resetRenderer();
  const newContext = renderer();
  expect(handleOf(gl, view).__webglTexture).toBeUndefined();
  players.draw(newContext, 0, true);
  expect(handleOf(newContext, view).__webglTexture).toBeDefined();
  viewToRelease(view)?.dispose();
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
  expect(player.atlas.pixelsForAtlas?.image).toEqual(red.rid.image);
  expect(decal.takeChanged()).toBeUndefined();
  players.resetRenderer();
  const leaveLight = players.holdAtlas(new THREE.Texture());
  players.draw(renderer(), 0, true);
  expect(decal.takeChanged()).toEqual([player.atlas]);
  expect(player.atlas.pixelsForAtlas?.image).toEqual(green.rid.image);
  leaveLight();
  leave();
  release();
  await Promise.resolve();
  expect(player.atlas.pixelsForAtlas).toBeUndefined();
});
