import { describe, expect, it } from 'vitest';
import { encodedNormalTangent } from '../../../godot/rendering/meshNormalTangent';
import { surfaceLayout, type SurfaceLayout } from './surfaceFormat';
import { attributeRecords, decodeDrawnNormalFrame } from './vertexBuffers';

const RGBA_FLOAT_CUSTOM0 = (1 << 0) | (1 << 6) | (7 << 13);

describe('attributeRecords', () => {
  it('reads one record of the format width for each vertex', () => {
    const records = attributeRecords(new Uint8Array(32), 2, surfaceLayout(RGBA_FLOAT_CUSTOM0), () => {});

    expect(records?.attributeStride).toBe(16);
  });

  it('reads no records from attribute_data narrower than the format, and reports the width (error case)', () => {
    const widths: number[] = [];

    const records = attributeRecords(new Uint8Array(8), 1, surfaceLayout(RGBA_FLOAT_CUSTOM0), (width) =>
      widths.push(width)
    );

    expect(records).toBeUndefined();
    expect(widths).toEqual([8]);
  });

  it('reads no records, and reports nothing, for a format with no attribute record (edge case)', () => {
    const widths: number[] = [];

    expect(
      attributeRecords(new Uint8Array(0), 3, surfaceLayout(1 << 0), (width) => widths.push(width))
    ).toBeUndefined();
    expect(widths).toEqual([]);
  });
});

describe('decodeDrawnNormalFrame', () => {
  const layout: SurfaceLayout = {
    compressed: false,
    isPosition2D: false,
    tangent: 'octahedral',
    positionStride: 12,
    normalStride: 8,
    attributeStride: 0,
    hasColor: false,
    uvOffset: -1,
    uv2Offset: -1,
    customs: [],
  };

  /** One vertex: a position of zeros, then its normal and tangent lanes. */
  function storedVertex(lanes: readonly number[]): Uint8Array {
    const bytes = new Uint8Array(layout.positionStride + layout.normalStride);
    const view = new DataView(bytes.buffer);
    lanes.forEach((lane, i) => view.setUint16(layout.positionStride + i * 2, lane, true));
    return bytes;
  }

  it('reads normals and tangents that store back as the lanes the file holds', () => {
    const lanes = [32767, 65535, 40000, 50000];

    const { normals, tangents } = decodeDrawnNormalFrame(storedVertex(lanes), 1, layout);

    expect(encodedNormalTangent([...normals!], [...tangents!])).toEqual(lanes);
  });

  it('reads no frame of its own for an axis-angle layout, whose axis already keeps its lanes', () => {
    const frame = decodeDrawnNormalFrame(storedVertex([32767, 65535, 0, 0]), 1, {
      ...layout,
      tangent: 'frame',
    });

    expect(frame).toEqual({});
  });
});
