/**
 * The tiled GPU upload: a large typed-array texture is allocated empty, then
 * filled in row bands across frames, within a time budget per frame, so no
 * single frame carries the whole upload.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TiledUploadQueue, type UploadRenderer } from './TiledUploadQueue';
import { mipChain, type MipLevel } from '../../resources/processing/mipChain';
import { SAMPLE_BACKING } from '../../shaders/uniforms/changingBacking';

interface Copy {
  destination: THREE.Texture;
  level: number;
  fromRow: number;
  toRow: number;
}

/** A renderer that records calls, and a clock that each band write advances by `msPerCopy`. */
function fakeRenderer(msPerCopy = 1) {
  let clock = 0;
  const copies: Copy[] = [];
  const allocations: { texture: THREE.Texture; dataReady: boolean }[] = [];
  /** Every write and mipmap generation, in call order. */
  const calls: string[] = [];
  const renderer: UploadRenderer = {
    initTexture: (texture) => {
      allocations.push({ texture, dataReady: texture.source.dataReady });
    },
    writeRows: (texture, { level, fromRow, toRow }) => {
      copies.push({ destination: texture, level, fromRow, toRow });
      calls.push(level === 0 ? `rows ${fromRow}-${toRow}` : `level ${level} rows ${fromRow}-${toRow}`);
      clock += msPerCopy;
    },
    generateMipmaps: () => {
      calls.push('mipmaps');
    },
  };
  return { renderer, copies, allocations, calls, now: () => clock };
}

/** A pacer that allows a fixed number of bands a frame and records each frame's count. */
function fakePacer(bands: number) {
  const pacer = {
    issued: [] as number[],
    bands,
    allow: (next: number) => {
      pacer.bands = next;
    },
    allowance: () => pacer.bands,
    markIssued: (copied: number) => {
      pacer.issued.push(copied);
    },
  };
  return pacer;
}

/** `texture` with the levels a CPU-built chain gives it, `mipmaps[0]` its own bytes. */
function withUploadedChain(texture: THREE.DataTexture): THREE.DataTexture {
  texture.mipmaps = mipChain(texture.image as MipLevel, false) as unknown as THREE.DataTexture['mipmaps'];
  texture.generateMipmaps = false;
  return texture;
}

function dataTexture(width: number, height: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(width * height * 4), width, height);
  texture.needsUpdate = true;
  return texture;
}

describe('TiledUploadQueue band size', () => {
  /** The rows of the first band the queue writes for a texture `width` pixels wide. */
  function firstBandRows(width: number, height: number): number {
    const { renderer, copies, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now);
    void queue.enqueue(dataTexture(width, height));
    queue.tick(0);
    return copies[0]!.toRow - copies[0]!.fromRow;
  }

  it('gives a 4096-wide texture 128 rows, about 2 MiB a band', () => {
    expect(firstBandRows(4096, 512)).toBe(128);
  });

  it('gives at least one row to a texture wider than a band', () => {
    expect(firstBandRows(1 << 20, 2)).toBe(1);
  });

  it('tiles only a texture taller than one band', () => {
    const { renderer, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now);
    expect(queue.needsTiling(dataTexture(4096, 128))).toBe(false);
    expect(queue.needsTiling(dataTexture(4096, 129))).toBe(true);
  });
});

describe('TiledUploadQueue', () => {
  it('allocates the texture empty, and restores its data flag at once', () => {
    const { renderer, allocations, now } = fakeRenderer();
    const texture = dataTexture(4096, 512);
    new TiledUploadQueue(renderer, now).enqueue(texture);

    expect(allocations).toEqual([{ texture, dataReady: false }]);
    expect(texture.source.dataReady).toBe(true);
  });

  it('copies every row exactly once, in order, into the same rows', async () => {
    const { renderer, copies, now } = fakeRenderer();
    const texture = dataTexture(4096, 300);
    const queue = new TiledUploadQueue(renderer, now);
    const upload = queue.enqueue(texture);
    queue.tick(1000);
    await upload.done;

    expect(copies.map(({ fromRow, toRow }) => [fromRow, toRow])).toEqual([
      [0, 128],
      [128, 256],
      [256, 300],
    ]);
    expect(copies.every(({ destination }) => destination === texture)).toBe(true);
  });

  it('stops a frame once its budget is spent, and carries on next frame', () => {
    const { renderer, copies, now } = fakeRenderer(3);
    const queue = new TiledUploadQueue(renderer, now);
    queue.enqueue(dataTexture(4096, 128 * 5));
    queue.tick(5);
    expect(copies).toHaveLength(2);
    queue.tick(5);
    expect(copies).toHaveLength(4);
  });

  it('copies no more full bands than the pacer allows, and says how many it copied', () => {
    const { renderer, copies, now } = fakeRenderer();
    const pacer = fakePacer(2);
    const queue = new TiledUploadQueue(renderer, now, pacer);
    queue.enqueue(dataTexture(4096, 128 * 5));

    expect(queue.tick(1000)).toBe(2);
    expect(copies).toHaveLength(2);
    pacer.allow(10);
    expect(queue.tick(1000)).toBe(3);
    expect(queue.tick(1000)).toBe(0);
  });

  it('copies nothing in a frame the pacer holds back', () => {
    const { renderer, copies, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now, fakePacer(0));
    queue.enqueue(dataTexture(4096, 128 * 2));

    expect(queue.tick(1000)).toBe(0);
    expect(copies).toHaveLength(0);
  });

  it('packs the small mip levels together and leaves the next full band for another frame', async () => {
    const { renderer, copies, now } = fakeRenderer();
    const pacer = fakePacer(3);
    const queue = new TiledUploadQueue(renderer, now, pacer);
    const first = withUploadedChain(dataTexture(1024, 1024));
    const uploaded = queue.enqueue(first);
    const second = dataTexture(2048, 512);
    queue.enqueue(second);

    expect(queue.tick(1000)).toBe(12);
    expect(copies.at(-1)?.destination).toBe(first);
    expect(copies.at(-1)).toMatchObject({ level: 10, fromRow: 0, toRow: 1 });
    expect(await uploaded.done).toBe(true);
    expect(pacer.issued).toEqual([3]);
    expect(queue.tick(1000)).toBe(2);
    expect(copies.at(-1)?.destination).toBe(second);
    expect(pacer.issued).toEqual([3, 2]);
  });

  it('stops for the main thread budget even when the next mip level would fit', () => {
    const { renderer, now } = fakeRenderer(1);
    const pacer = fakePacer(1);
    const queue = new TiledUploadQueue(renderer, now, pacer);
    queue.enqueue(withUploadedChain(dataTexture(1024, 1024)));
    expect(queue.tick(100)).toBe(1);
    expect(queue.tick(100)).toBe(1);
    expect(queue.tick(3)).toBe(3);
    expect(queue.tick(100)).toBe(7);
    expect(pacer.issued).toEqual([1, 1, 1, 1]);
  });

  it('tells the pacer how many bands each frame copied', () => {
    const { renderer, now } = fakeRenderer();
    const pacer = fakePacer(2);
    const queue = new TiledUploadQueue(renderer, now, pacer);
    queue.enqueue(dataTexture(4096, 128 * 3));

    queue.tick(1000);
    queue.tick(1000);
    queue.tick(1000);
    expect(pacer.issued).toEqual([2, 1]);
  });

  it('uploads at least one band a frame, however small the budget', () => {
    const { renderer, copies, now } = fakeRenderer(10);
    const queue = new TiledUploadQueue(renderer, now);
    queue.enqueue(dataTexture(4096, 128 * 3));
    queue.tick(0);
    expect(copies).toHaveLength(1);
  });

  it('generates mipmaps once, after the last band, for a texture that wants them', async () => {
    const { renderer, calls, now } = fakeRenderer();
    const texture = dataTexture(4096, 300);
    texture.generateMipmaps = true;
    const queue = new TiledUploadQueue(renderer, now);
    const upload = queue.enqueue(texture);
    queue.tick(1000);
    await upload.done;

    expect(calls).toEqual(['rows 0-128', 'rows 128-256', 'rows 256-300', 'mipmaps']);
  });

  it('writes each level of a chain built on the CPU after the base, in bands of its own width', async () => {
    const { renderer, calls, now } = fakeRenderer();
    const texture = withUploadedChain(dataTexture(4096, 600));
    const queue = new TiledUploadQueue(renderer, now);
    const upload = queue.enqueue(texture);
    queue.tick(1000);
    await upload.done;

    expect(calls.slice(4, 7)).toEqual(['rows 512-600', 'level 1 rows 0-256', 'level 1 rows 256-300']);
  });

  it('writes every level of a CPU-built chain down to 1 × 1', async () => {
    const { renderer, copies, now } = fakeRenderer();
    const texture = withUploadedChain(dataTexture(4096, 600));
    const queue = new TiledUploadQueue(renderer, now);
    const upload = queue.enqueue(texture);
    queue.tick(1000);
    await upload.done;

    expect(new Set(copies.map(({ level }) => level)).size).toBe(13);
  });

  it('asks the GPU for no chain over a CPU-built one', async () => {
    const { renderer, calls, now } = fakeRenderer();
    const texture = withUploadedChain(dataTexture(4096, 600));
    const queue = new TiledUploadQueue(renderer, now);
    const upload = queue.enqueue(texture);
    queue.tick(1000);
    await upload.done;

    expect(calls).not.toContain('mipmaps');
  });

  it('generates no mipmaps for a texture that wants none', async () => {
    const { renderer, calls, now } = fakeRenderer();
    const texture = dataTexture(4096, 300);
    texture.generateMipmaps = false;
    const queue = new TiledUploadQueue(renderer, now);
    const upload = queue.enqueue(texture);
    queue.tick(1000);
    await upload.done;

    expect(calls).not.toContain('mipmaps');
  });

  it('makes no further copies after a cancel, and settles as not uploaded', async () => {
    const { renderer, copies, calls, now } = fakeRenderer(3);
    const texture = dataTexture(4096, 128 * 4);
    texture.generateMipmaps = true;
    const queue = new TiledUploadQueue(renderer, now);
    const upload = queue.enqueue(texture);
    queue.tick(1);
    upload.cancel();
    queue.tick(1000);

    expect(copies).toHaveLength(1);
    expect(await upload.done).toBe(false);
    expect(calls).not.toContain('mipmaps');
  });

  it('serves two textures in the order they arrived', async () => {
    const { renderer, copies, now } = fakeRenderer();
    const first = dataTexture(4096, 256);
    const second = dataTexture(4096, 256);
    const queue = new TiledUploadQueue(renderer, now);
    queue.enqueue(first);
    queue.enqueue(second);
    queue.tick(1000);

    expect(copies.map(({ destination }) => destination)).toEqual([first, first, second, second]);
  });
});

describe('TiledUploadQueue with textures three already shares', () => {
  it('copies no row for a clone of a texture it finished uploading', async () => {
    const { renderer, copies, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now);
    const texture = dataTexture(4096, 300);
    const first = queue.enqueue(texture);
    queue.tick(1000);
    await first.done;
    const copiesBefore = copies.length;

    const again = queue.enqueue(texture.clone());
    expect(await again.done).toBe(true);
    expect(copies.length).toBe(copiesBefore);
  });

  it('binds a late clone to the resident storage with its data flag cleared', async () => {
    // The clone bumped the source version, so a draw would otherwise upload it whole.
    const { renderer, allocations, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now);
    const texture = dataTexture(4096, 300);
    const first = queue.enqueue(texture);
    queue.tick(1000);
    await first.done;

    const clone = texture.clone();
    queue.enqueue(clone);
    expect(allocations.at(-1)).toEqual({ texture: clone, dataReady: false });
    expect(clone.source.dataReady).toBe(true);
  });

  it('runs one upload for two matching clones that arrive while it is in flight', async () => {
    const { renderer, copies, allocations, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now);
    const texture = dataTexture(4096, 300);
    const clone = texture.clone();
    const first = queue.enqueue(texture);
    const second = queue.enqueue(clone);
    queue.tick(1000);

    expect(await first.done).toBe(true);
    expect(await second.done).toBe(true);
    expect(copies).toHaveLength(3);
    expect(copies.every(({ destination }) => destination === texture)).toBe(true);
    // The clone joins the filled storage once the rows are in, without a copy of its own.
    expect(allocations).toEqual([
      { texture, dataReady: false },
      { texture: clone, dataReady: false },
    ]);
  });

  it('joins the upload a texture is already in', async () => {
    const { renderer, copies, allocations, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now);
    const texture = dataTexture(4096, 300);
    texture.generateMipmaps = true;
    const first = queue.enqueue(texture);
    const second = queue.enqueue(texture);
    queue.tick(1000);

    expect(await first.done).toBe(true);
    expect(await second.done).toBe(true);
    expect(allocations).toHaveLength(1);
    expect(copies).toHaveLength(3);
  });

  it('keeps its rows when one of two consumers of the same texture leaves', async () => {
    const { renderer, copies, allocations, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now);
    const texture = dataTexture(4096, 300);
    const first = queue.enqueue(texture);
    const second = queue.enqueue(texture);
    queue.tick(0);
    first.cancel();
    queue.tick(1000);

    expect(await second.done).toBe(true);
    expect(allocations).toHaveLength(1);
    expect(copies.map(({ fromRow, toRow }) => [fromRow, toRow])).toEqual([
      [0, 128],
      [128, 256],
      [256, 300],
    ]);
  });

  it('keeps a shared upload going while one of its holders remains', async () => {
    const { renderer, copies, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now);
    const texture = dataTexture(4096, 300);
    const first = queue.enqueue(texture);
    const second = queue.enqueue(texture.clone());
    first.cancel();
    queue.tick(1000);

    expect(await first.done).toBe(false);
    expect(await second.done).toBe(true);
    expect(copies).toHaveLength(3);
  });

  it('moves a shared upload onto a remaining texture when the one it started on leaves', async () => {
    // The remaining clone has the same cache key, so its init binds the storage the rows
    // already fill, and three keeps that storage while any texture bound to it lives.
    const { renderer, copies, allocations, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now);
    const texture = dataTexture(4096, 300);
    const clone = texture.clone();
    const first = queue.enqueue(texture);
    const second = queue.enqueue(clone);
    queue.tick(0);
    first.cancel();
    queue.tick(1000);

    expect(await second.done).toBe(true);
    expect(allocations.map((allocation) => allocation.texture)).toEqual([texture, clone]);
    expect(copies.map(({ destination, fromRow, toRow }) => [destination, fromRow, toRow])).toEqual([
      [texture, 0, 128],
      [clone, 128, 256],
      [clone, 256, 300],
    ]);
  });

  it('uploads again once every texture that shared the upload is disposed', async () => {
    const { renderer, allocations, now } = fakeRenderer();
    const queue = new TiledUploadQueue(renderer, now);
    const texture = dataTexture(4096, 300);
    const first = queue.enqueue(texture);
    queue.tick(1000);
    await first.done;
    texture.dispose();

    queue.enqueue(texture.clone());
    expect(allocations).toHaveLength(2);
  });
});

describe('TiledUploadQueue.needsTiling', () => {
  const { renderer, now } = fakeRenderer();
  const queue = new TiledUploadQueue(renderer, now);

  it('tiles a typed-array texture taller than one band', () => {
    expect(queue.needsTiling(dataTexture(4096, 129))).toBe(true);
  });

  it('leaves a texture of one band or less to three', () => {
    expect(queue.needsTiling(dataTexture(4096, 128))).toBe(false);
  });

  it('never sends layers or a volume through the 2D row writer', () => {
    const pixels = new Uint8Array(1024 * 513 * 2 * 4);
    const volume = new THREE.Data3DTexture(pixels, 1024, 513, 2);
    const array = new THREE.DataArrayTexture(pixels, 1024, 513, 2);
    for (const texture of [volume, array]) {
      texture.format = THREE.RGBAFormat;
      expect(queue.needsTiling(texture)).toBe(false);
    }
  });

  it('lets a changing sampler upload each backing in its own slot', () => {
    const proxy = Object.assign(dataTexture(4096, 129), { [SAMPLE_BACKING]: () => {} });
    expect(queue.needsTiling(proxy)).toBe(false);
  });

  it('leaves a texture that is not 8-bit RGBA to three', () => {
    const floats = new THREE.DataTexture(
      new Float32Array(4096 * 256 * 4),
      4096,
      256,
      THREE.RGBAFormat,
      THREE.FloatType
    );
    const red = new THREE.DataTexture(new Uint8Array(4096 * 1024), 4096, 1024, THREE.RedFormat);

    expect(queue.needsTiling(floats)).toBe(false);
    expect(queue.needsTiling(red)).toBe(false);
  });

  it('leaves an image-backed texture to three', () => {
    const texture = new THREE.Texture({ width: 4096, height: 4096 } as unknown as HTMLImageElement);
    expect(queue.needsTiling(texture)).toBe(false);
  });
});
