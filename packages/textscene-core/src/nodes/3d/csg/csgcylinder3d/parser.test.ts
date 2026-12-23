import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { parseCSGCylinder3D } from './parser';
import { heading } from '../../../../parser/testing/parserKit';

let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
});

// Defaults are Godot's, from class_csgcylinder3d: radius 0.5, height 2.0, sides 8, cone false.
describe('parseCSGCylinder3D', () => {
  it('parses radius and height', () => {
    const props = parseCSGCylinder3D(heading('CSGCylinder3D', { name: 'Plant' }), {
      radius: '0.25',
      height: '0.8',
    });
    expect(props.radius).toBe(0.25);
    expect(props.height).toBe(0.8);
  });

  it('applies Godot defaults when absent (radius 0.5, height 2, sides 8, cone false)', () => {
    const props = parseCSGCylinder3D(heading('CSGCylinder3D', { name: 'Cyl' }), {});
    expect(props.radius).toBe(0.5);
    expect(props.height).toBe(2);
    expect(props.sides).toBe(8);
    expect(props.cone).toBe(false);
  });

  it('parses sides and cone', () => {
    const props = parseCSGCylinder3D(heading('CSGCylinder3D', { name: 'Cyl' }), {
      sides: '16',
      cone: 'true',
    });
    expect(props.sides).toBe(16);
    expect(props.cone).toBe(true);
  });

  it('captures the material reference and transform', () => {
    const props = parseCSGCylinder3D(heading('CSGCylinder3D', { name: 'Cyl' }), {
      transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 8.5, 0.4, -16.5)',
      material: 'SubResource("StandardMaterial3D_frame")',
    });
    expect(props.materialPath).toBe('SubResource("StandardMaterial3D_frame")');
    expect(props.transform?.origin.x).toBeCloseTo(8.5, 5);
  });

  it('falls back to defaults on garbage (never NaN) and warns', () => {
    const props = parseCSGCylinder3D(heading('CSGCylinder3D', { name: 'Cyl' }), {
      radius: 'garbage',
      height: 'garbage',
      sides: 'garbage',
    });
    expect(props.radius).toBe(0.5);
    expect(props.height).toBe(2);
    expect(props.sides).toBe(8);
    expect(Number.isNaN(props.radius)).toBe(false);
    expect(warnSpy).toHaveBeenCalled();
  });

  // Godot 4.6.3 printed each stored value after it loaded the written one.
  it.each([
    ['0', 8],
    ['2.9', 8],
    ['3', 3],
    ['100', 100],
  ])('stores sides = %s as %d, for a setter that refuses fewer than 3', (sides, stored) => {
    expect(parseCSGCylinder3D(heading('CSGCylinder3D', { name: 'Cyl' }), { sides }).sides).toBe(stored);
  });

  it('keeps a radius and a height below 0, which their setters store', () => {
    const props = parseCSGCylinder3D(heading('CSGCylinder3D', { name: 'Cyl' }), {
      radius: '-1',
      height: '-2',
    });
    expect([props.radius, props.height]).toEqual([-1, -2]);
  });
});
