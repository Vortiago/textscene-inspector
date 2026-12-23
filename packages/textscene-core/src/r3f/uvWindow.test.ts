import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyUvWindow, canvasRegionUvWindow, flippedUvWindow, regionUvWindow } from './uvWindow';

const SIZE = { x: 64, y: 32 };

describe('regionUvWindow', () => {
  it('is the identity window for the whole texture', () => {
    expect(regionUvWindow({ x: 0, y: 0, w: 64, h: 32 }, SIZE)).toEqual({
      repeat: { x: 1, y: 1 },
      offset: { x: 0, y: 0 },
    });
  });

  it("puts a region at the image's top on three's top v, since three's v runs bottom-up", () => {
    expect(regionUvWindow({ x: 16, y: 0, w: 16, h: 8 }, SIZE)).toEqual({
      repeat: { x: 0.25, y: 0.25 },
      offset: { x: 0.25, y: 0.75 },
    });
  });

  it('puts a region at the bottom of the image at v = 0 (edge case)', () => {
    expect(regionUvWindow({ x: 0, y: 24, w: 32, h: 8 }, SIZE).offset).toEqual({ x: 0, y: 0 });
  });

  it('reaches past [0, 1] for a region larger than the texture (edge case)', () => {
    expect(regionUvWindow({ x: -32, y: -16, w: 128, h: 64 }, SIZE)).toEqual({
      repeat: { x: 2, y: 2 },
      offset: { x: -0.5, y: -0.5 },
    });
  });

  it('reads the texels before the position for a negative side, as Sprite3D does (sprite_3d.cpp:136-141)', () => {
    expect(regionUvWindow({ x: 32, y: 8, w: -16, h: 8 }, SIZE)).toEqual({
      repeat: { x: -0.25, y: 0.25 },
      offset: { x: 0.5, y: 0.5 },
    });
  });
});

describe('flippedUvWindow', () => {
  const crop = { repeat: { x: 0.5, y: 0.25 }, offset: { x: 0.25, y: 0.5 } };

  it('keeps the window with neither flag set', () => {
    expect(flippedUvWindow(crop, false, false)).toEqual(crop);
  });

  it('sweeps the same window from its far edge on each flipped axis', () => {
    expect(flippedUvWindow(crop, true, true)).toEqual({
      repeat: { x: -0.5, y: -0.25 },
      offset: { x: 0.75, y: 0.75 },
    });
  });

  it('flips one axis alone (edge case)', () => {
    expect(flippedUvWindow(crop, false, true)).toEqual({
      repeat: { x: 0.5, y: -0.25 },
      offset: { x: 0.25, y: 0.75 },
    });
  });
});

describe('canvasRegionUvWindow', () => {
  it('is the plain window of a region with positive sides', () => {
    const region = { x: 16, y: 8, w: 16, h: 8 };
    expect(canvasRegionUvWindow(region, SIZE)).toEqual(regionUvWindow(region, SIZE));
  });

  // renderer_canvas_cull.cpp:1642-1653
  it.each([
    ['width', { x: 16, y: 8, w: -16, h: 8 }, { repeat: { x: -0.25, y: 0.25 }, offset: { x: 0.5, y: 0.5 } }],
    [
      'height',
      { x: 16, y: 8, w: 16, h: -8 },
      { repeat: { x: 0.25, y: -0.25 }, offset: { x: 0.25, y: 0.75 } },
    ],
  ])('reads the texels after the position in reverse for a negative %s', (_side, region, window) => {
    expect(canvasRegionUvWindow(region, SIZE)).toEqual(window);
  });
});

describe('applyUvWindow', () => {
  it("writes the window into the texture's repeat and offset", () => {
    const texture = new THREE.Texture();
    applyUvWindow(texture, { repeat: { x: -0.5, y: 0.25 }, offset: { x: 0.75, y: 0.5 } });
    expect([texture.repeat.toArray(), texture.offset.toArray()]).toEqual([
      [-0.5, 0.25],
      [0.75, 0.5],
    ]);
  });
});
