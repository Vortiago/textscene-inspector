import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useMultisampledTarget } from './multisampledTarget';
import { MSAA_DISABLED } from '../../godot/rendering/msaa';
import {
  DEPTH24_STENCIL8,
  DEPTH_COMPONENT16,
  DEPTH_COMPONENT24,
  RG16F,
  fakeWebGL2Context,
  type FakeContextOptions,
  rendererOver,
  RGBA16F,
  RGBA8,
  SRGB8_ALPHA8,
} from '../testing/fakeWebGL2Context';

/** `Viewport.MSAA` modes (`scene/main/viewport.h`). */
const MSAA_4X = 2;
const MSAA_8X = 3;

/** A device whose 8-bit linear storage lists 8, its sRGB storage only 4, and its half float only 2. */
const SPLIT_DEVICE = {
  [RGBA8]: [8, 4, 2],
  [SRGB8_ALPHA8]: [4, 2],
  [RGBA16F]: [2],
  [DEPTH_COMPONENT24]: [8, 4, 2],
};

function splitDevice(options: Omit<FakeContextOptions, 'counts'> = {}): object {
  return fakeWebGL2Context({ counts: SPLIT_DEVICE, ...options });
}

/** Mounts `read` as a hook on a canvas over `context`, and returns what it gave. */
async function onCanvas<T>(context: object, read: () => T): Promise<T> {
  let seen: T | undefined;
  function Probe() {
    seen = read();
    return null;
  }
  const renderer = await ReactThreeTestRenderer.create(<Probe />, { gl: rendererOver(context) });
  await renderer.unmount();
  return seen as T;
}

const linearTarget = () => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, stencilBuffer: false });

function srgbTarget(): THREE.WebGLRenderTarget {
  const target = linearTarget();
  target.texture.colorSpace = THREE.SRGBColorSpace;
  return target;
}

async function targetSamples(context: object, mode: number, create: () => THREE.WebGLRenderTarget) {
  return (await onCanvas(context, () => useMultisampledTarget(mode, create))).samples;
}

describe('useMultisampledTarget', () => {
  it('multisamples an 8-bit linear target at the count RGBA8 and depth share', async () => {
    expect(await targetSamples(splitDevice(), MSAA_8X, linearTarget)).toBe(8);
  });

  it('gives a half-float target, such as the scene buffer, the count RGBA16F lists', async () => {
    const halfFloat = () =>
      new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, type: THREE.HalfFloatType });
    expect(await targetSamples(splitDevice(), MSAA_8X, halfFloat)).toBe(2);
  });

  it('queries the same two-channel colour and 16-bit depth storage that the target uses', async () => {
    const queries: number[] = [];
    const device = fakeWebGL2Context({ counts: { [RG16F]: [4, 2], [DEPTH_COMPONENT16]: [2] }, queries });
    const create = () =>
      new THREE.WebGLRenderTarget(4, 4, {
        format: THREE.RGFormat,
        type: THREE.HalfFloatType,
        depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedShortType),
      });
    expect(await targetSamples(device, MSAA_8X, create)).toBe(2);
    expect(queries).toEqual([DEPTH_COMPONENT16, RG16F]);
  });

  it('gives an sRGB-tagged target with no pinned format the count SRGB8_ALPHA8 lists', async () => {
    expect(await targetSamples(splitDevice(), MSAA_8X, srgbTarget)).toBe(4);
  });

  it('follows a pinned internal format over the colour space tag', async () => {
    const pinned = () => {
      const target = srgbTarget();
      target.texture.internalFormat = 'RGBA8';
      return target;
    };
    expect(await targetSamples(splitDevice(), MSAA_8X, pinned)).toBe(8);
  });

  it('falls to the closest lower count that colour and depth share', async () => {
    const context = fakeWebGL2Context({ counts: { [RGBA8]: [8, 4, 2], [DEPTH_COMPONENT24]: [4, 2] } });
    expect(await targetSamples(context, MSAA_8X, linearTarget)).toBe(4);
  });

  it('draws one sample per pixel at MSAA_DISABLED', async () => {
    expect(await targetSamples(splitDevice(), MSAA_DISABLED, linearTarget)).toBe(0);
  });

  it('draws one sample per pixel on a device without multisampled targets (error path)', async () => {
    expect(await targetSamples({}, MSAA_4X, linearTarget)).toBe(0);
  });

  it('queries a lost context again once the browser restores it (edge case)', async () => {
    const lost = { current: true };
    const context = splitDevice({ lost });
    expect(await targetSamples(context, MSAA_4X, linearTarget)).toBe(0);
    lost.current = false;
    expect(await targetSamples(context, MSAA_4X, linearTarget)).toBe(4);
  });

  it('gives a target with a stencil buffer the count its colour and DEPTH24_STENCIL8 share', async () => {
    const context = fakeWebGL2Context({
      counts: { [RGBA8]: [8, 4, 2], [DEPTH_COMPONENT24]: [8, 4, 2], [DEPTH24_STENCIL8]: [2] },
    });
    const stencilTarget = () => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, stencilBuffer: true });
    expect(await targetSamples(context, MSAA_4X, stencilTarget)).toBe(2);
    expect(await targetSamples(context, MSAA_4X, linearTarget)).toBe(4);
  });

  it('queries each storage of a context once, however many targets ask', async () => {
    const queries: number[] = [];
    const context = splitDevice({ queries });
    await targetSamples(context, MSAA_4X, linearTarget);
    await targetSamples(context, MSAA_8X, linearTarget);
    expect(queries).toEqual([DEPTH_COMPONENT24, RGBA8]);
  });
});
