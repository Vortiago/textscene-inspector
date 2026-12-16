import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { disposeResized, fitsKept, programsToForget, type ImageResources } from './keptImages.js';

const kept = (width: number, height: number): ImageResources => ({
  texture: new THREE.DataTexture(null, width, height),
  target: undefined,
});

const image = (width: number, height: number) => ({
  width,
  height,
  format: 'DATA_FORMAT_R8_UNORM',
  bytes: new ArrayBuffer(0),
});

describe('disposeResized', () => {
  it('disposes every kept image the dispatch resizes, before any replacement is made', () => {
    const images = new Map([
      ['a', kept(1, 2047)],
      ['b', kept(1, 2047)],
    ]);
    let disposed = 0;
    for (const { texture } of images.values()) texture.addEventListener('dispose', () => disposed++);
    disposeResized(images, [
      { name: 'a', image: image(2047, 1), isStored: false },
      { name: 'b', image: image(2047, 1), isStored: false },
    ]);
    expect([disposed, images.size]).toEqual([2, 0]);
  });

  it('keeps an image the dispatch gives at its kept size', () => {
    const images = new Map([['a', kept(4, 4)]]);
    disposeResized(images, [{ name: 'a', image: image(4, 4), isStored: false }]);
    expect(images.size).toBe(1);
  });
});

describe('programsToForget', () => {
  it('forgets the oldest other programs until every held byte and the needed bytes fit', () => {
    const held = new Map([
      ['a', 300],
      ['b', 300],
      ['c', 300],
      ['current', 100],
    ]);
    expect(programsToForget(held, 'current', 500, 1000)).toEqual(['a', 'b']);
  });

  it('never forgets the program that runs', () => {
    expect(programsToForget(new Map([['current', 900]]), 'current', 400, 1000)).toEqual([]);
  });
});

describe('fitsKept', () => {
  const stored = (width: number, height: number): ImageResources => ({
    texture: new THREE.DataTexture(null, width, height),
    target: new THREE.WebGLRenderTarget(width, height),
  });

  it('fits an image of the same size that the program does not store', () => {
    expect(fitsKept(kept(4, 3), { name: 'a', image: image(4, 3), isStored: false })).toBe(true);
  });

  it('refuses an image of another width', () => {
    expect(fitsKept(kept(4, 3), { name: 'a', image: image(5, 3), isStored: false })).toBe(false);
  });

  it('refuses an image of another height', () => {
    expect(fitsKept(kept(4, 3), { name: 'a', image: image(4, 2), isStored: false })).toBe(false);
  });

  it('fits an image the program stores to a kept image that has a target', () => {
    expect(fitsKept(stored(4, 3), { name: 'a', image: image(4, 3), isStored: true })).toBe(true);
  });

  it('refuses a stored image whose kept image has no target', () => {
    expect(fitsKept(kept(4, 3), { name: 'a', image: image(4, 3), isStored: true })).toBe(false);
  });

  it('refuses an image the program no longer stores, whose kept image has a target', () => {
    expect(fitsKept(stored(4, 3), { name: 'a', image: image(4, 3), isStored: false })).toBe(false);
  });
});
