/**
 * The `_surfaces` field readers: the AABB and Vector4 tuples and the base64 byte payloads,
 * each found through `dictCallField`, and the surface name.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { readAabb, readName, readPackedBytes, readUvScale } from './surfaceFields';
import { LINEAR_SCAN_CEILING_MS, msToRead, unclosedCalls } from '../../../godot/testing/unclosedCalls';

let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
});

describe('readAabb', () => {
  it('reads the position and size Godot writes', () => {
    expect(readAabb('{ "aabb": AABB(-1, -1, 1, 2, 2, 1e-05), "format": 1 }')).toEqual({
      position: [-1, -1, 1],
      size: [2, 2, 1e-5],
    });
  });

  it('reads the padded form the tokenizer also loads', () => {
    // get_token discards any character <= 32 before a token (variant_parser.cpp:415-417).
    expect(readAabb('{ "aabb" : AABB ( 0, 0, 0, 1, 1, 1 ) }')).toEqual({
      position: [0, 0, 0],
      size: [1, 1, 1],
    });
  });

  it('is undefined for a short, non-finite or absent aabb', () => {
    expect(readAabb('{ "aabb": AABB(0, 0, 0, 1, 1) }')).toBeUndefined();
    expect(readAabb('{ "aabb": AABB(0, 0, 0, 1, 1, inf) }')).toBeUndefined();
    expect(readAabb('{ "format": 1 }')).toBeUndefined();
  });

  it('reads a crafted block of unclosed aabb calls in linear time (edge case)', () => {
    const block = unclosedCalls('"aabb":AABB(');
    expect(readAabb(block)).toBeUndefined();
    expect(msToRead(readAabb, block)).toBeLessThan(LINEAR_SCAN_CEILING_MS);
  });
});

describe('readUvScale', () => {
  it('reads all four components: UV1 scale in x and y, UV2 scale in z and w', () => {
    expect(readUvScale('{ "uv_scale": Vector4(8, 4, 2, 6) }')).toEqual([8, 4, 2, 6]);
  });

  it('is undefined for another type under the key', () => {
    expect(readUvScale('{ "uv_scale": Vector2(8, 4) }')).toBeUndefined();
  });

  it('keeps a zero scale, which means the stored value is the UV', () => {
    expect(readUvScale('{ "uv_scale": Vector4(0, 0, 0, 0) }')).toEqual([0, 0, 0, 0]);
  });
});

describe('readPackedBytes', () => {
  it('decodes the base64 payload of the named key', () => {
    const block = '{ "vertex_data": PackedByteArray("AQID"), "index_data": PackedByteArray("BA==") }';
    expect(Array.from(readPackedBytes(block, 'vertex_data'))).toEqual([1, 2, 3]);
    expect(Array.from(readPackedBytes(block, 'index_data'))).toEqual([4]);
  });

  it('reads the padded form the tokenizer also loads', () => {
    expect(
      Array.from(readPackedBytes('{ "vertex_data" : PackedByteArray ( "AQID" ) }', 'vertex_data'))
    ).toEqual([1, 2, 3]);
  });

  it('gives an empty buffer and a warning for a corrupt payload', () => {
    expect(readPackedBytes('{ "vertex_data": PackedByteArray("!!!") }', 'vertex_data')).toHaveLength(0);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('vertex_data holds no readable PackedByteArray')
    );
  });

  it('gives an empty buffer for an absent key or an empty array', () => {
    expect(readPackedBytes('{ "format": 1 }', 'vertex_data')).toHaveLength(0);
    expect(readPackedBytes('{ "vertex_data": PackedByteArray() }', 'vertex_data')).toHaveLength(0);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('reads the list of bytes a file of short byte arrays holds', () => {
    const block = '{ "vertex_data": PackedByteArray(0, 128, 63, 255) }';
    expect(Array.from(readPackedBytes(block, 'vertex_data'))).toEqual([0, 128, 63, 255]);
  });

  it('gives an empty buffer and a warning for a list element that is no number', () => {
    expect(readPackedBytes('{ "vertex_data": PackedByteArray(1, x) }', 'vertex_data')).toHaveLength(0);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('vertex_data holds no readable PackedByteArray')
    );
  });

  it('narrows a listed element as Godot does, so -1 stores 255 (edge case)', () => {
    expect(Array.from(readPackedBytes('{ "vertex_data": PackedByteArray(-1, 256) }', 'vertex_data'))).toEqual(
      [255, 0]
    );
  });

  it('decodes every byte value exactly', () => {
    const every = Uint8Array.from({ length: 256 }, (_, i) => i);
    const base64 = btoa(String.fromCharCode(...every));
    const block = `{ "vertex_data": PackedByteArray("${base64}") }`;
    expect(readPackedBytes(block, 'vertex_data')).toEqual(every);
  });

  it('reads the first field of a key, as a duplicate never stands in for it', () => {
    const block = '{ "vertex_data": PackedByteArray(1, 2), "vertex_data": PackedByteArray("AQID") }';
    expect(Array.from(readPackedBytes(block, 'vertex_data'))).toEqual([1, 2]);
  });
});

describe('readName', () => {
  it('reads the name Godot writes', () => {
    expect(readName('{ "format": 1, "name": "Body" }')).toBe('Body');
  });

  it('runs past an escaped quote and decodes it', () => {
    expect(readName('{ "name": "say \\"hi\\"", "format": 1 }')).toBe('say "hi"');
  });

  it('is undefined for a surface with no name', () => {
    expect(readName('{ "format": 1 }')).toBeUndefined();
  });

  it('reads a hand-written StringName as its text, as the String slot converts it', () => {
    expect(readName('{ "format": 1, "name": &"Body" }')).toBe('Body');
  });
});
