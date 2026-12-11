import * as THREE from 'three';
import { expect, it } from 'vitest';
import { FrameBindings, TextureProxyViews } from '../textures/animatedtexture/proxy';
import { animatedSkyPanorama } from './animatedPanorama';

it('shares the committed sampler for each sky filter and takes source colour from each frame', () => {
  const raw = new TextureProxyViews(new FrameBindings()).proxy;
  raw.colorSpace = THREE.NoColorSpace;
  const shared = animatedSkyPanorama(raw, true);
  expect(shared).toBe(animatedSkyPanorama(raw, true));
  expect(shared?.request?.colorSpace).toBe(THREE.SRGBColorSpace);
  expect(shared?.hasBacking).toBe(false);
  expect(animatedSkyPanorama(raw, false)).not.toBe(shared);
  shared?.dispose();
  expect(animatedSkyPanorama(raw, true)).not.toBe(shared);
});
