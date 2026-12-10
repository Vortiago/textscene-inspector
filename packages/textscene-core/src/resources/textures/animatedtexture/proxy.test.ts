import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { handleOf } from '../../../r3f/sharedTexture';
import { textureView, releaseView } from '../textureView';
import { setup } from './animatedTexture.testkit';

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
  releaseView(view);
  release();
});
