import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseTresFile } from '../../../parser/parsedResource.js';
import { bytesView } from '../../../utils/bytesView.js';
import { iterateSurfaceBlocks, readInt, readPackedBytes } from './surfaceFields.js';
import { decodeSkin } from './skinData.js';
import { surfaceLayout } from './surfaceFormat.js';
import type { SkinLayout } from './surfaceFormat.js';

const SKIN_FIXTURE = readFileSync(join(import.meta.dirname, 'testing', 'skinFormats.tres'), 'utf8');
const blocks = [...iterateSurfaceBlocks(parseTresFile(SKIN_FIXTURE).properties['_surfaces']!)];

/** The stored `skin_data` of one fixture surface, with its layout's skin record and vertex count. */
function skinRegion(blockIndex: number): { skin: SkinLayout; bytes: Uint8Array; vertexCount: number } {
  const block = blocks[blockIndex]!;
  const skin = surfaceLayout(readInt(block, 'format')).skin;
  if (!skin) throw new Error(`fixture surface ${blockIndex} has no skin bits`);
  return { skin, bytes: readPackedBytes(block, 'skin_data'), vertexCount: readInt(block, 'vertex_count') };
}

/** One 8-weight record: `indices` uint16 then `weights` uint16, the fixture's own record shape. */
function eightWeightRecord(indices: number[], weights: number[]): Uint8Array {
  const bytes = new Uint8Array(32);
  const view = bytesView(bytes);
  indices.forEach((bone, slot) => view.setUint16(slot * 2, bone, true));
  weights.forEach((weight, slot) => view.setUint16(16 + slot * 2, weight, true));
  return bytes;
}

describe('a four-weight surface', () => {
  const { skin, bytes, vertexCount } = skinRegion(0);
  const bones = decodeSkin(skin, bytes, vertexCount, vi.fn())!;

  it('reads the stored bone indices', () => {
    expect(Array.from(bones.indices)).toEqual([
      0, 5, 10, 4, 3, 8, 2, 7, 6, 0, 5, 10, 9, 3, 8, 2, 1, 6, 0, 5, 4, 9, 3, 8,
    ]);
  });

  it('reads the weights as the stored unorm16 values, without an added renormalisation', () => {
    const stored = [31456, 15728, 10485, 7864];
    stored.forEach((weight, slot) => {
      expect(bones.weights[slot]).toBeCloseTo(weight / 65535, 6);
    });
    expect(bones.weights[4]).toBeCloseTo(25533 / 65535, 6);
    expect(bones.weights[23]).toBeCloseTo(11497 / 65535, 6);
  });

  it('reads the same values from the compressed surface, which quantises nothing here', () => {
    const region = skinRegion(2);
    const compressed = decodeSkin(region.skin, region.bytes, region.vertexCount, vi.fn())!;
    expect(Array.from(compressed.indices)).toEqual(Array.from(bones.indices));
    expect(Array.from(compressed.weights)).toEqual(Array.from(bones.weights));
  });
});

describe('an eight-weight surface', () => {
  const { skin, bytes, vertexCount } = skinRegion(4);
  const bones = decodeSkin(skin, bytes, vertexCount, vi.fn())!;

  it('keeps the four largest weights with their paired indices', () => {
    // The fixture's rows are authored in descending order, so the kept four are the leading four.
    expect(Array.from(bones.indices.slice(0, 8))).toEqual([0, 5, 10, 4, 3, 8, 2, 7]);
  });

  it('renormalises the kept weights to sum to 1', () => {
    const kept = [24112, 12056, 8037, 6028];
    const total = kept.reduce((sum, weight) => sum + weight, 0);
    kept.forEach((weight, slot) => {
      expect(bones.weights[slot]).toBeCloseTo(weight / total, 6);
    });
    expect([...bones.weights.subarray(0, 4)].reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 6);
  });

  it('reads the same trimmed skin from the compressed surface', () => {
    const region = skinRegion(6);
    const compressed = decodeSkin(region.skin, region.bytes, region.vertexCount, vi.fn())!;
    expect(Array.from(compressed.indices)).toEqual(Array.from(bones.indices));
    expect(Array.from(compressed.weights)).toEqual(Array.from(bones.weights));
  });
});

describe('ties in an eight-weight record', () => {
  const skin: SkinLayout = { perVertex: 8, stride: 32 };
  // Hand-built: Godot's importer writes weights ordered, so the saved fixture holds no tie to read.
  const record = eightWeightRecord(
    [11, 22, 33, 44, 55, 66, 77, 88],
    [32767, 0, 32767, 32767, 32768, 32768, 0, 0]
  );
  const bones = decodeSkin(skin, record, 1, vi.fn())!;

  it('takes the larger weights first and lets the earlier slot win a tie', () => {
    expect(Array.from(bones.indices)).toEqual([55, 66, 11, 33]);
    const kept = [32768, 32768, 32767, 32767];
    kept.forEach((weight, slot) => {
      expect(bones.weights[slot]).toBeCloseTo(weight / 131070, 6);
    });
  });
});

describe('a surface with nothing to skin', () => {
  const { skin, bytes, vertexCount } = skinRegion(0);

  it('reads no bones from empty skin data and warns of nothing', () => {
    const onShort = vi.fn();
    expect(decodeSkin(skin, new Uint8Array(0), vertexCount, onShort)).toBeUndefined();
    expect(onShort).not.toHaveBeenCalled();
  });

  it('reads no bones for no vertices', () => {
    expect(decodeSkin(skin, bytes, 0, vi.fn())).toBeUndefined();
  });

  it('warns with the byte counts and reads no bones when the region is short', () => {
    const onShort = vi.fn();
    const truncated = bytes.subarray(0, bytes.byteLength - 8);
    expect(decodeSkin(skin, truncated, vertexCount, onShort)).toBeUndefined();
    expect(onShort).toHaveBeenCalledWith(truncated.byteLength, bytes.byteLength);
  });
});
