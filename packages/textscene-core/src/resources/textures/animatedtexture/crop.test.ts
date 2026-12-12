import * as THREE from 'three';
import { expect, it } from 'vitest';
import { TiledUploadQueue } from '../../../r3f/tiledUpload/TiledUploadQueue';
import { readableTextures } from '../../../r3f/textureAtlas/godotImage';
import { handleOf } from '../../../r3f/sharedTexture';
import { textureView, viewToRelease } from '../textureView';
import { AnimatedTextureProxy } from './proxy';
import { setup } from './animatedTexture.testkit';

it('publishes a crop and whole-sheet sampler together across a tiled upload and context restore', async () => {
  const { player, gl } = setup('one_shot = true');
  for (const [index, width] of [16, 1024].entries()) {
    const bytes = new Uint8Array(width * width * 4).fill(index ? 200 : 40);
    const rid = new THREE.DataTexture(bytes, width, width);
    rid.needsUpdate = true;
    player.setImage(index, { rid, size: { width, height: width } });
  }
  const crop = player.crop({
    atlas: null,
    filterClip: false,
    region: { x: 0, y: 0, width: 8, height: 8 },
    margin: { x: 0, y: 0, width: 0, height: 0 },
  });
  const release = player.retainCrop(crop);
  const sampler = { colorSpace: THREE.NoColorSpace };
  const diffuse = textureView(crop.texture!, sampler);
  const normal = textureView(player.proxy, sampler);
  const releaseBase = player.proxy.hold();
  const cookie = textureView(player.atlas, sampler);
  const firstByte = (view: THREE.Texture) =>
    view instanceof AnimatedTextureProxy && view.hasBacking
      ? (view.image as THREE.DataTexture['image']).data?.[0]
      : null;
  const sampled = () => [firstByte(diffuse), firstByte(normal)];
  const makeQueue = () =>
    new TiledUploadQueue(
      { initTexture: (texture) => gl.initTexture(texture), writeRows() {}, generateMipmaps() {} },
      () => 0,
      { allowance: () => 1, markIssued() {} }
    );
  let queue = makeQueue();
  const draw = (delta: number, rebuild = false) =>
    player.draw(gl, delta, true, rebuild, { queue, work: null });
  const band = async () => {
    queue.tick(0);
    await Promise.resolve();
    return draw(0);
  };
  draw(0, true);
  expect(sampled()).toEqual([40, 40]);
  expect(draw(1, true)).toBe(0);
  expect(sampled()).toEqual([40, 40]);
  expect(firstByte(cookie)).toBe(40);
  expect(firstByte(player.proxy)).toBe(40);
  expect(readableTextures([player.proxy])[0]?.image.data[0]).toBe(200);
  expect(readableTextures([player.atlas])[0]?.image.data[0]).toBe(200);
  await band();
  expect(sampled()).toEqual([40, 40]);
  await band();
  expect(sampled()).toEqual([200, 200]);
  player.resetRenderer();
  queue = makeQueue();
  expect(draw(0)).toBe(0);
  expect(sampled()).toEqual([null, null]);
  await band();
  expect(sampled()).toEqual([null, null]);
  await band();
  expect(sampled()).toEqual([200, 200]);
  expect(draw(0)).toBe(Infinity);
  // Keep all sampled handles until the revised pixels finish uploading.
  const oldNormal = handleOf(gl, normal).__webglTexture;
  const oldCrop = handleOf(gl, diffuse).__webglTexture;
  const edited = player.getImage() as THREE.DataTexture;
  edited.image.data!.fill(90);
  edited.needsUpdate = true;
  expect(draw(0)).toBe(0);
  expect(handleOf(gl, normal).__webglTexture).toBe(oldNormal);
  expect(handleOf(gl, diffuse).__webglTexture).toBe(oldCrop);
  await band();
  expect(handleOf(gl, normal).__webglTexture).toBe(oldNormal);
  await band();
  expect(handleOf(gl, normal).__webglTexture).not.toBe(oldNormal);
  expect(handleOf(gl, diffuse).__webglTexture).not.toBe(oldCrop);
  expect(sampled()).toEqual([90, 90]);
  expect(draw(0)).toBe(Infinity);
  releaseBase();
  for (const view of [diffuse, normal, cookie]) viewToRelease(view)?.dispose();
  release();
});
