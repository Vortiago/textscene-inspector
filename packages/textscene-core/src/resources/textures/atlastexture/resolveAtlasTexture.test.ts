/** An AtlasTexture's cell, cut out of a loaded sheet once, and out of a live target after each of its renders. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { resolveAtlasTexture } from './resolveAtlasTexture';
import { decodeAtlasTexture } from './decode';
import { publishLiveTargets } from '../../../r3f/liveTargets';
import { copiesFilledFrom } from '../../../r3f/liveTargets.testkit';
import { holdUntilReleased } from '../../../r3f/useDisposeOnRelease';
import { createCanvasTarget } from '../../../r3f/offscreen/targets';
import { canvasColorSpaceOf } from '../../../r3f/canvasColorSpace';
import {
  clearProceduralTextures,
  pinProceduralTexture,
  unpinProceduralTexture,
} from '../proceduralTextureCache';

const CELL = decodeAtlasTexture({ region: 'Rect2(0, 0, 8, 4)' });

let withdrawals: (() => void)[] = [];
afterEach(() => {
  withdrawals.forEach((withdraw) => withdraw());
  withdrawals = [];
  clearProceduralTextures();
});

describe('resolveAtlasTexture', () => {
  it('cuts the cell out of a loaded sheet, kept by the procedural cache', () => {
    const sheet = new THREE.DataTexture(new Uint8Array(16 * 16 * 4), 16, 16);
    const resolution = resolveAtlasTexture(CELL, sheet);
    expect(resolution?.texture.image).toMatchObject({ width: 8, height: 4 });
    expect(resolution?.key).toEqual(expect.any(String));
  });

  it('keeps blank image overhangs separate from the clamped draw in the cache', () => {
    const sheet = new THREE.DataTexture(new Uint8Array([10, 0, 0, 255, 20, 0, 0, 255]), 2, 1);
    const cell = decodeAtlasTexture({ region: 'Rect2(-1, 0, 4, 1)' });
    const draw = resolveAtlasTexture(cell, sheet)!;
    const image = resolveAtlasTexture(cell, sheet, 'image')!;
    const red = (texture: THREE.Texture) => {
      const { data } = (texture as THREE.DataTexture).image;
      return Array.from(data!).filter((_, index) => index % 4 === 0);
    };

    expect(red(draw.texture)).toEqual([10, 10, 20, 20]);
    expect(red(image.texture)).toEqual([0, 10, 20, 0]);
    expect(resolveAtlasTexture(cell, sheet, 'image')?.texture).toBe(image.texture);
    expect(resolveAtlasTexture(cell, sheet)?.texture).toBe(draw.texture);
  });

  it('leaves the whole image transparent when the region misses the sheet', () => {
    const sheet = new THREE.DataTexture(new Uint8Array(16).fill(255), 2, 2);
    const cell = decodeAtlasTexture({ region: 'Rect2(3, 4, 2, 1)' });
    const image = resolveAtlasTexture(cell, sheet, 'image')!.texture as THREE.DataTexture;
    expect(image.image.data).toEqual(new Uint8Array(8));
  });

  it('shares a pinned crop across wrappers and releases it after both readers leave', () => {
    const sheet = new THREE.DataTexture(new Uint8Array(1024 * 3072 * 4), 1024, 3072);
    const read = (id: string, region = 'Rect2(0,0,1024,3072)') =>
      resolveAtlasTexture(decodeAtlasTexture({ atlas: `SubResource("${id}")`, region }), sheet)!;
    const first = read('normal');
    pinProceduralTexture(first.key!);
    const other = read('specular');
    pinProceduralTexture(other.key!);
    expect(other.texture).toBe(first.texture);
    expect(other.key).toBe(first.key);
    const dispose = vi.spyOn(first.texture, 'dispose');
    const partial = read('normal', 'Rect2(0,256,1024,2560)');
    expect(partial.texture.image).toMatchObject({ width: 1024, height: 2560 });
    expect(partial.texture).not.toBe(first.texture);
    expect(read('specular', 'Rect2(0,256,1024,2560)').texture).toBe(partial.texture);
    clearProceduralTextures();
    unpinProceduralTexture(first.key!);
    expect(dispose).not.toHaveBeenCalled();
    unpinProceduralTexture(other.key!);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('recuts on a sheet, version, source position or margin change and retries an unreadable sheet', () => {
    const sheet = new THREE.DataTexture(new Uint8Array(0), 16, 16);
    sheet.flipY = true;
    expect(resolveAtlasTexture(CELL, sheet)).toBeNull();
    const pixels = new Uint8Array(16 * 16 * 4);
    pixels[0] = 10;
    pixels[4] = 20;
    sheet.image.data = pixels;
    const read = (atlas = CELL, source = sheet) => {
      const texture = resolveAtlasTexture(atlas, source)!.texture as THREE.DataTexture;
      return texture.image.data![0];
    };
    expect(read()).toBe(10);
    expect(read({ ...CELL, region: { ...CELL.region, x: 1 } })).toBe(20);
    expect(read({ ...CELL, margin: { ...CELL.margin, x: 1 } })).toBe(0);
    expect(read(CELL, new THREE.DataTexture(new Uint8Array(pixels.length), 16, 16))).toBe(0);
    pixels[0] = 30;
    sheet.needsUpdate = true;
    expect(read()).toBe(30);
    sheet.image.data = new Uint8Array(pixels.length).fill(40);
    expect(read()).toBe(40);
  });

  it('cuts the cell out of a live target as a crop its pass refills, held by its reader', () => {
    const target = createCanvasTarget(16, 16, 'SubViewport', canvasColorSpaceOf(false));
    withdrawals.push(publishLiveTargets([target.texture], null, false));
    const resolution = resolveAtlasTexture(CELL, target.texture)!;
    withdrawals.push(holdUntilReleased(resolution.texture));
    expect([copiesFilledFrom(target.texture), resolution.key]).toEqual([[resolution.texture], null]);
  });
});
