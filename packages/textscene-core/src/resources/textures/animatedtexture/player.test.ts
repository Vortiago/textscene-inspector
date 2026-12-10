import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { loadedValue } from '../../reading/reading.testkit';
import { handleOf } from '../../../r3f/sharedTexture';
import { readableTextures } from '../../../r3f/textureAtlas/godotImage';
import { TEXTURE_2D } from '../texture2d/kind';
import { godotTextureFilterState } from '../godotTextureFilter';
import { textureView, releaseView } from '../textureView';
import { AnimatedTexturePlayers } from './players';

function renderer() {
  const handles = new WeakMap<THREE.Texture, object>();
  const get = (texture: THREE.Texture) => {
    const value = handles.get(texture) ?? {};
    handles.set(texture, value);
    return value;
  };
  const initTexture = vi.fn((texture: THREE.Texture) => Object.assign(get(texture), { __webglTexture: {} }));
  return { properties: { get }, initTexture } as unknown as THREE.WebGLRenderer;
}

function frame(red: number, width: number) {
  const bytes = new Uint8Array(width * 4);
  for (let i = 0; i < width; i++) bytes.set([red, 255 - red, 0, 255], i * 4);
  const texture = new THREE.DataTexture(bytes, width, 1);
  texture.needsUpdate = true;
  return { rid: texture, size: { width, height: 1 } };
}

function setup(properties = '') {
  const source = loadedValue(
    TEXTURE_2D,
    'SubResource("movie")',
    `
[sub_resource type="GradientTexture2D" id="a"]
[sub_resource type="GradientTexture2D" id="b"]
[sub_resource type="AnimatedTexture" id="movie"]
frames = 2
frame_0/texture = SubResource("a")
frame_0/duration = 0.25
frame_1/texture = SubResource("b")
frame_1/duration = 0.25
${properties}`
  );
  if (source.form !== 'animated') throw new Error('Expected AnimatedTexture');
  const players = new AnimatedTexturePlayers();
  const player = players.player(source);
  const red = frame(255, 1);
  const green = frame(0, 2);
  player.setImage(0, red);
  player.setImage(1, green);
  return { players, player, red, green, gl: renderer() };
}

describe('AnimatedTexture draw', () => {
  it('keeps sampler and handle identities through a cycle, uploading each frame once per sampler', () => {
    const { players, player, gl, red, green } = setup();
    const release = players.retain(player, false);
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
    const release = players.retain(player, false);
    players.draw(gl, 0, false);
    expect(player.proxy.currentPixels).toBe(red.rid);
    players.draw(gl, 0, true);
    expect(player.proxy.currentPixels).toBe(green.rid);
    release();
  });

  it('copies decal texels on a join, reads current area pixels on rebuild, and leaves both slots idle', () => {
    const { players, player, red, green, gl } = setup('one_shot = true');
    const release = players.retain(player, false);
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
      const release = players.retain(player, false);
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
  const release = players.retain(player, false);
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
