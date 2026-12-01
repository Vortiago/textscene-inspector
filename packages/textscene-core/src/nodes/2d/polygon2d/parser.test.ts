import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { parsePolygon2D } from './parser';
import { heading } from '../../../parser/testing/parserKit';

describe('parsePolygon2D', () => {
  it('parses the witnessed polygon/color/position form', () => {
    const props = parsePolygon2D(heading('Polygon2D', { name: 'Polygon2DInverted' }), {
      position: 'Vector2(480, -416)',
      color: 'Color(0.717647, 0.686275, 0.231373, 1)',
      polygon: 'PackedVector2Array(65.3057, 508.435, 117.632, 527.527, 155.815, 517.627, 155.108, 478.029)',
    });
    // Float32Array stores 32-bit floats, so compare with tolerance.
    const expected = [65.3057, 508.435, 117.632, 527.527, 155.815, 517.627, 155.108, 478.029];
    expect(props.polygon.length).toBe(expected.length);
    expected.forEach((v, i) => expect(props.polygon[i]).toBeCloseTo(v, 3));
    expect(props.color.r).toBeCloseTo(0.717647, 5);
    expect(props.color.a).toBe(1);
    expect(props.position).toEqual({ x: 480, y: -416 });
  });

  it('captures the texture reference when present', () => {
    const props = parsePolygon2D(heading('Polygon2D', { name: 'Tex' }), {
      texture: 'SubResource("8")',
      polygon: 'PackedVector2Array(0, 0, 1, 0, 1, 1)',
    });
    expect(props.texture).toBe('SubResource("8")');
  });

  it('defaults color to white and offset to (0,0) when absent', () => {
    const props = parsePolygon2D(heading('Polygon2D', { name: 'P' }), {
      polygon: 'PackedVector2Array(0, 0, 2, 0, 2, 2)',
    });
    expect(props.color).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(props.offset).toEqual({ x: 0, y: 0 });
  });

  it('tolerates a missing polygon (empty array, no throw)', () => {
    const props = parsePolygon2D(heading('Polygon2D', { name: 'Empty' }), {});
    expect(props.polygon.length).toBe(0);
  });

  it('tolerates a malformed polygon by falling back to empty', () => {
    const props = parsePolygon2D(heading('Polygon2D', { name: 'Bad' }), {
      polygon: 'PackedVector2Array(0, nope, 1)',
    });
    expect(props.polygon.length).toBe(0);
  });

  it('keeps the skeleton path and each bone path with its weights', () => {
    const props = parsePolygon2D(heading('Polygon2D', { name: 'Skinned' }), {
      skeleton: 'NodePath("../Skeleton")',
      bones:
        '[NodePath("Upper"), PackedFloat32Array(1, 0.5), NodePath("Upper/Lower"), PackedFloat32Array(0, 0.5)]',
    });
    expect(props.skeleton).toBe('NodePath("../Skeleton")');
    expect(props.bones.map((entry) => entry.path)).toEqual(['NodePath("Upper")', 'NodePath("Upper/Lower")']);
    expect(Array.from(props.bones[1]!.weights)).toEqual([0, 0.5]);
  });

  it('reads a malformed bones array as no bones', () => {
    const props = parsePolygon2D(heading('Polygon2D', { name: 'Odd' }), {
      bones: '[NodePath("Upper")]',
    });
    expect(props.bones).toEqual([]);
  });
});

describe('parsePolygon2D warnings', () => {
  afterEach(() => vi.restoreAllMocks());

  it('names the node and the Godot property in a warning', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    parsePolygon2D(heading('Polygon2D', { name: 'P' }), { internal_vertex_count: 'nope' });

    expect(warn.mock.calls[0]![0]).toMatch(/^Polygon2D "P"\.internal_vertex_count: /);
  });
});
