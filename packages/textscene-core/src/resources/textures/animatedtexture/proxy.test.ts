import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { handleOf } from '../../../r3f/sharedTexture';
import { readableTextures } from '../../../r3f/textureAtlas/godotImage';
import { textureView, viewToRelease } from '../textureView';
import { casterVersionOf } from '../../../shaders/shadows/casterInputs.js';
import { transpileSpatial } from '../../../shaders/spatial/transpileSpatial.js';
import { AnimatedTextureProxy, FrameBindings, TextureProxyViews } from './proxy.js';
import { setup } from './animatedTexture.testkit';

it('moves a displaced shadow when playback switches between equally uploaded frames', () => {
  const { proxy } = new TextureProxyViews(new FrameBindings());
  const first = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  const second = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  first.needsUpdate = true;
  second.needsUpdate = true;
  const program = transpileSpatial(
    'shader_type spatial; uniform sampler2D heights; void vertex(){VERTEX.y += textureLod(heights, UV, 0.0).r;}'
  );
  const box = new THREE.Mesh(new THREE.BoxGeometry(), program.material);
  box.castShadow = true;
  const heights = program.parameters.get('heights')!;
  heights.set(proxy);
  // Playback publishes each frame to the view that carries this sampler's settings.
  const view = heights.textureNodes?.[0]?.value;
  if (!(view instanceof AnimatedTextureProxy)) throw new Error('Expected a backing view for heights');
  view.showPixels(first, false);
  const start = casterVersionOf(box);
  expect(casterVersionOf(box)).toBe(start);
  view.showPixels(second, false);
  const next = casterVersionOf(box);
  expect(next).toBeGreaterThan(start);
  expect(casterVersionOf(box)).toBe(next);
  view.showPixels(first, false);
  expect(casterVersionOf(box)).toBeGreaterThan(next);
  heights.dispose?.();
});

it('uploads revised frame pixels once per sampler while keeping the sampled views', () => {
  const { players, player, gl, red } = setup('pause = true');
  const release = players.retain(player, { drawBase: false });
  const view = textureView(player.proxy, { colorSpace: THREE.SRGBColorSpace });
  players.draw(gl, 0, true);
  const before = handleOf(gl, view).__webglTexture;
  vi.mocked(gl.initTexture).mockClear();
  red.rid.image.data![0] = 90;
  red.rid.needsUpdate = true;
  players.draw(gl, 0, true);
  expect(gl.initTexture).toHaveBeenCalledTimes(1);
  expect(handleOf(gl, view).__webglTexture).not.toBe(before);
  players.draw(gl, 0, true);
  expect(gl.initTexture).toHaveBeenCalledTimes(1);
  viewToRelease(view)?.dispose();
  release();
});

it('keeps a copied cookie, its mip levels and sampler storage separate from a direct reader', () => {
  const { player, gl, red } = setup('pause = true');
  const mip = { width: 1, height: 1, data: new Uint8Array([40, 0, 0, 255]) };
  red.rid.mipmaps = [red.rid.image as typeof mip, mip];
  red.rid.needsUpdate = true;
  const view = textureView(player.proxy, { colorSpace: THREE.NoColorSpace });
  player.draw(gl, 0, true, true);
  const copied = player.atlas.pixelsForAtlas as THREE.DataTexture;
  const levels = copied.mipmaps as (typeof mip)[];
  expect(levels[0]?.data).toBe(copied.image.data);
  const oldHandle = handleOf(gl, view).__webglTexture;
  gl.initTexture(red.rid);
  expect(handleOf(gl, red.rid).__webglTexture).not.toBe(oldHandle);
  const ridSizes: number[] = [];
  const stop = player.onRidSize(({ width }) => ridSizes.push(width));
  mip.data[0] = 90;
  red.rid.image = { ...red.rid.image, width: 2, data: new Uint8Array(8) };
  red.rid.needsUpdate = true;
  player.draw(gl, 0, true, false);
  expect(ridSizes).toEqual([1, 2]);
  expect(levels[1]?.data[0]).toBe(40);
  expect(copied.image.data?.[0]).toBe(255);
  expect(view.image).toMatchObject({ width: 2 });
  stop();
  viewToRelease(view)?.dispose();
  player.release();
});

it('keeps a live-only frame on its loader bytes when an unrelated light joins the decal atlas', () => {
  const { players, player, gl, red } = setup('pause = true');
  const release = players.retain(player);
  const leave = players.holdAtlas(new THREE.Texture());
  players.draw(gl, 0, true);
  expect((player.proxy.image as THREE.DataTexture['image']).data).toBe(red.rid.image.data);
  const join = players.holdAtlas(player.proxy);
  players.draw(gl, 0, true);
  expect((player.atlas.pixelsForAtlas?.image as THREE.DataTexture['image']).data).not.toBe(
    red.rid.image.data
  );
  join();
  leave();
  release();
});

it('reads latched top-down decal bytes after an area light already read the borrowed image', () => {
  const { player, gl, red } = setup('pause = true');
  red.rid.flipY = true;
  red.rid.needsUpdate = true;
  const first = (view: THREE.Texture) => readableTextures([view])[0]?.image.data[0];
  player.draw(gl, 0, true, false);
  expect(first(player.proxy)).toBe(255);
  player.draw(gl, 0, true, true);
  expect(first(player.atlas)).toBe(255);
  red.rid.image.data![0] = 90;
  red.rid.needsUpdate = true;
  player.draw(gl, 0, true, false);
  expect(first(player.atlas)).toBe(255);
  expect(first(player.proxy)).toBe(90);
  player.release();
});
