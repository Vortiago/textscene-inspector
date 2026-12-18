import { describe, expect, it } from 'vitest';
import { readLods } from './surfaceFields';

describe('readLods', () => {
  it('reads 16-bit indices for a surface of up to 65536 vertices (rendering_server.cpp:1346)', () => {
    const block = '"lods": [0.25, PackedByteArray(0, 0, 2, 0, 1, 0)],';

    expect(readLods(block, 3)).toEqual([{ edgeLength: 0.25, indices: Uint32Array.of(0, 2, 1) }]);
  });

  it('reads 32-bit indices past 65536 vertices', () => {
    const block = '"lods": [0.5, PackedByteArray(1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0)],';

    expect(readLods(block, 70000)[0]!.indices).toEqual(Uint32Array.of(1, 2, 3));
  });

  it('reads none from a surface with no lods', () => {
    expect(readLods('"primitive": 3,', 3)).toEqual([]);
  });

  it('skips an entry whose edge length is no number', () => {
    expect(readLods('"lods": [wide, PackedByteArray(0, 0, 1, 0, 2, 0)],', 3)).toEqual([]);
  });

  it('keeps only whole triangles of a LOD whose index count is not a multiple of 3', () => {
    const block = '"lods": [0.25, PackedByteArray(0, 0, 2, 0, 1, 0, 1, 0)],';

    expect(readLods(block, 3)[0]!.indices).toEqual(Uint32Array.of(0, 2, 1));
  });
});
