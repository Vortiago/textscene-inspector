import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  FLAGS,
  batchRecordsOf,
  instanceRecord,
  modulatedInto,
  writeBatchRecords,
  writeBatchWorld,
} from './canvasInstance.js';
import { quadBatchGeometry } from './canvasRect.js';

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const MOVED = { a: 0, b: 1, c: -1, d: 0, tx: 12, ty: 7 };

const batch = () =>
  quadBatchGeometry(
    [0, 1].map(() => instanceRecord({ transform: IDENTITY, finalModulate: { r: 1, g: 1, b: 1, a: 1 } }).bytes)
  );

const worldOfRecord = (geometry: THREE.InstancedBufferGeometry, index: number) => {
  const buffer = (geometry.getAttribute('attrib_A') as THREE.InterleavedBufferAttribute).data;
  return [...buffer.array.slice(index * buffer.stride, index * buffer.stride + 6)];
};

describe('modulatedInto', () => {
  const item = { transform: IDENTITY, finalModulate: { r: 0.5, g: 1, b: 2, a: 0.5 } };
  const tint = Object.freeze({ r: 1, g: 0.5, b: 0.25, a: 0.5 });

  it('writes the product of command and item, including alpha, into the supplied storage', () => {
    const out = { ...tint };
    expect(modulatedInto(out, tint, item)).toBe(out);
    expect(out).toEqual({ r: 0.5, g: 0.5, b: 0.5, a: 0.25 });
  });

  it('converts the product to linear after modulation in an HDR canvas', () => {
    const out = { ...tint };
    modulatedInto(out, out, { ...item, usesLinearColors: true });
    const half = 0.21404114365577698;
    expect(out).toEqual({ r: half, g: half, b: half, a: 0.25 });
  });

  it('overwrites all channels after a colour edit even for a transparent item (edge case)', () => {
    const out = { ...tint };
    modulatedInto(out, tint, item);
    modulatedInto(out, tint, { ...item, finalModulate: { r: 0, g: -1, b: 1, a: 0 } });
    expect(out).toEqual({ r: 0, g: -0.5, b: 0.25, a: 0 });
  });
});

describe('batchRecordsOf', () => {
  it('hands the same records of a geometry each time, so a frame builds none', () => {
    const geometry = batch();

    expect(batchRecordsOf(geometry)).toBe(batchRecordsOf(geometry));
  });
});

describe('writeBatchWorld', () => {
  it("writes the item transform as one record's world, axes then origin", () => {
    const geometry = batch();

    writeBatchWorld(geometry, 1, MOVED);

    expect([worldOfRecord(geometry, 0), worldOfRecord(geometry, 1)]).toEqual([
      [1, 0, 0, 1, 0, 0],
      [0, 1, -1, 0, 12, 7],
    ]);
  });

  it('uploads the floats again when the world changes', () => {
    const geometry = batch();
    const buffer = (geometry.getAttribute('attrib_A') as THREE.InterleavedBufferAttribute).data;
    const version = buffer.version;

    writeBatchWorld(geometry, 0, MOVED);

    expect(buffer.version).toBe(version + 1);
  });

  it('updates every record once and skips repeated writes at float precision', () => {
    const geometry = batch();
    const { floats, words } = batchRecordsOf(geometry);
    const first = floats.version;
    const flags = words.version;
    writeBatchWorld(geometry, 'all', MOVED);
    writeBatchWorld(geometry, 'all', { ...MOVED, tx: MOVED.tx + 1e-9 });
    expect(floats.version).toBe(first + 1);
    expect(words.version).toBe(flags);
    expect(worldOfRecord(geometry, 0)).toEqual([0, 1, -1, 0, 12, 7]);
    expect(worldOfRecord(geometry, 1)).toEqual(worldOfRecord(geometry, 0));
  });

  it('checks the rest of the batch again after a partial write even if the first world matches', () => {
    const geometry = batch();
    const { floats } = batchRecordsOf(geometry);
    const initial = floats.version;
    writeBatchWorld(geometry, 'all', IDENTITY);
    expect(floats.version).toBe(initial);
    writeBatchWorld(geometry, 1, MOVED);
    writeBatchWorld(geometry, 'all', IDENTITY);
    expect(worldOfRecord(geometry, 1)).toEqual([1, 0, 0, 1, 0, 0]);
    expect(floats.version).toBe(initial + 2);

    writeBatchRecords(geometry, { transform: MOVED, finalModulate: { r: 1, g: 1, b: 1, a: 1 } }, 1, () => {});
    writeBatchWorld(geometry, 'all', MOVED);
    expect(worldOfRecord(geometry, 1)).toEqual([0, 1, -1, 0, 12, 7]);
    expect(floats.version).toBe(initial + 4);
  });

  it('uploads nothing for the world the record holds', () => {
    const geometry = batch();
    const buffer = (geometry.getAttribute('attrib_A') as THREE.InterleavedBufferAttribute).data;
    const version = buffer.version;

    writeBatchWorld(geometry, 0, IDENTITY);

    expect(buffer.version).toBe(version);
  });
});

describe('writeBatchRecords', () => {
  const WHITE = { r: 1, g: 1, b: 1, a: 1 };

  it('writes the floats and the words of each record it is asked for, and leaves the others', () => {
    const geometry = batch();

    writeBatchRecords(geometry, { transform: MOVED, finalModulate: WHITE }, 1, (record) => {
      record.words[FLAGS] = 7;
    });

    const words = (geometry.getAttribute('attrib_H') as THREE.InterleavedBufferAttribute).data;
    const floatLanes = (geometry.getAttribute('attrib_A') as THREE.InterleavedBufferAttribute).data.stride;
    expect([worldOfRecord(geometry, 0), worldOfRecord(geometry, 1)]).toEqual([
      [0, 1, -1, 0, 12, 7],
      [1, 0, 0, 1, 0, 0],
    ]);
    expect(words.array[FLAGS - floatLanes]).toBe(7);
  });

  it('uploads both buffers once for the batch', () => {
    const geometry = batch();
    const buffers = ['attrib_A', 'attrib_H'].map(
      (name) => (geometry.getAttribute(name) as THREE.InterleavedBufferAttribute).data
    );
    const versions = buffers.map(({ version }) => version);

    writeBatchRecords(geometry, { transform: IDENTITY, finalModulate: WHITE }, 2, () => {});

    expect(buffers.map(({ version }) => version)).toEqual(versions.map((version) => version + 1));
  });

  it('updates the unsigned instance offset of every record in the same batch', () => {
    const geometry = batch();
    const offsets = geometry.getAttribute('attrib_G');
    const offsetsByLocation = [
      [32, 32],
      [0, 0],
      [-1, 0xffffffff],
      [undefined, 0xffffffff],
    ] as const;
    for (const [location, word] of offsetsByLocation) {
      const item = { transform: IDENTITY, finalModulate: WHITE, instanceUniformsLocation: location };
      writeBatchRecords(geometry, item, 2, () => {});
      expect([offsets.getW(0), offsets.getW(1)]).toEqual([word, word]);
    }
    geometry.dispose();
  });

  it('clears unused lanes and the instance offset before reusing the same staging record', () => {
    const geometry = batch();
    const start = { transform: MOVED, finalModulate: WHITE, instanceUniformsLocation: 92 };
    const end = { transform: IDENTITY, finalModulate: WHITE };
    const borrowed: ArrayBuffer[] = [];
    writeBatchRecords(geometry, start, 1, (record) => {
      borrowed.push(record.bytes);
      record.floats[12] = 11;
      record.words[FLAGS] = 0xffffffff;
      record.words[31] = 0x7fc00000;
    });
    const fresh = instanceRecord(end);
    writeBatchRecords(geometry, end, 1, (record) => {
      expect(record.bytes).toBe(borrowed[0]);
      expect(record.words).toEqual(fresh.words);
      expect(record.bytes).not.toBe(fresh.bytes);
    });
    expect(worldOfRecord(geometry, 0)).toEqual([1, 0, 0, 1, 0, 0]);
    geometry.dispose();
  });
});
