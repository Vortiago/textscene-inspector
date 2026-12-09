import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyTexels } from '../pipeline/copyTexels.js';
import { ClampedTwin } from './clampedTwin.js';
import type { StoredSampler } from './storedSampler.js';

vi.mock('../pipeline/copyTexels.js', () => ({ copyTexels: vi.fn() }));

const renderer = {} as THREE.WebGLRenderer;
const BOTH_WRAPS: StoredSampler = { anisotropy: 4, repeats: true, clamps: true };
const ONE_WRAP: StoredSampler = { anisotropy: 4, repeats: false, clamps: true };

afterEach(() => {
  vi.restoreAllMocks();
});

function bufferOf(): THREE.WebGLRenderTarget {
  const buffer = new THREE.WebGLRenderTarget(64, 32, { depthBuffer: false });
  Object.assign(buffer.texture, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 });
  return buffer;
}

describe("the clamped twin's fit", () => {
  it("takes the buffer's size and texture, clamped, while the frame reads both wraps", () => {
    const buffer = bufferOf();
    const twin = new ClampedTwin(buffer);

    twin.fit(BOTH_WRAPS);

    expect(twin.texture).not.toBe(buffer.texture);
    expect([twin.texture.image.width, twin.texture.image.height]).toEqual([64, 32]);
    expect([twin.texture.wrapS, twin.texture.wrapT, twin.texture.anisotropy]).toEqual([
      THREE.ClampToEdgeWrapping,
      THREE.ClampToEdgeWrapping,
      4,
    ]);
  });

  it('gives clamped reads the buffer itself while the frame reads one wrap', () => {
    const buffer = bufferOf();
    const twin = new ClampedTwin(buffer);

    twin.fit(ONE_WRAP);

    expect(twin.texture).toBe(buffer.texture);
  });

  it("takes the buffer's new filter, a change of no size (edge case)", () => {
    const buffer = bufferOf();
    const twin = new ClampedTwin(buffer);
    twin.fit(BOTH_WRAPS);
    buffer.texture.minFilter = THREE.NearestFilter;

    twin.fit(BOTH_WRAPS);

    expect(twin.texture.minFilter).toBe(THREE.NearestFilter);
  });

  it('keeps its storage while the buffer is unchanged', () => {
    const twin = new ClampedTwin(bufferOf());
    twin.fit(BOTH_WRAPS);
    const freed = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');

    twin.fit(BOTH_WRAPS);

    expect(freed).not.toHaveBeenCalled();
  });
});

describe("the clamped twin's release", () => {
  it('frees its storage and gives clamped reads the buffer', () => {
    const buffer = bufferOf();
    const twin = new ClampedTwin(buffer);
    twin.fit(BOTH_WRAPS);
    const freed = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');

    twin.release();

    expect(freed).toHaveBeenCalledOnce();
    expect(twin.texture).toBe(buffer.texture);
  });

  it('frees nothing when it holds no twin (edge case)', () => {
    const twin = new ClampedTwin(bufferOf());
    twin.fit(ONE_WRAP);
    const freed = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose');

    twin.release();

    expect(freed).not.toHaveBeenCalled();
  });
});

describe("the clamped twin's copy", () => {
  it('copies the buffer into the twin while the frame reads both wraps', () => {
    const buffer = bufferOf();
    const twin = new ClampedTwin(buffer);
    twin.fit(BOTH_WRAPS);
    vi.mocked(copyTexels).mockClear();

    twin.copy(renderer);

    expect(copyTexels).toHaveBeenCalledWith(renderer, buffer.texture, expect.anything(), undefined);
  });

  it('copies nothing while the frame reads one wrap (edge case)', () => {
    const twin = new ClampedTwin(bufferOf());
    twin.fit(ONE_WRAP);
    vi.mocked(copyTexels).mockClear();

    twin.copy(renderer);

    expect(copyTexels).not.toHaveBeenCalled();
  });
});
