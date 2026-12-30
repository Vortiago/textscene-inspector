import { describe, expect, it } from 'vitest';
import { parseCollisionShape3D } from './parser';
import { heading } from '../../../../parser/testing/parserKit';

describe('parseCollisionShape3D', () => {
  it('captures the shape reference and transform', () => {
    const props = parseCollisionShape3D(heading('CollisionShape3D', { name: 'Col' }), {
      transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0)',
      shape: 'SubResource("BoxShape3D_1")',
    });
    expect(props.shape).toBe('SubResource("BoxShape3D_1")');
    expect(props.transform?.origin.y).toBeCloseTo(1, 5);
  });

  it('parses the disabled flag', () => {
    const props = parseCollisionShape3D(heading('CollisionShape3D', { name: 'Col' }), {
      disabled: 'true',
    });
    expect(props.disabled).toBe(true);
  });

  it('keeps the debug properties the node stores', () => {
    const props = parseCollisionShape3D(heading('CollisionShape3D', { name: 'Col' }), {
      debug_color: 'Color(1, 0.5, 0, 0.25)',
      debug_fill: 'false',
    });
    expect(props.debugLook).toEqual({ color: { r: 1, g: 0.5, b: 0, a: 0.25 }, isFilled: false });
  });

  it('has no key for a debug property the node does not store', () => {
    const props = parseCollisionShape3D(heading('CollisionShape3D', { name: 'Col' }), {});
    expect(Object.keys(props.debugLook)).toEqual([]);
    expect(props.debugLookWrites).toEqual([]);
  });

  it('keeps the write of an override after the one of the scene it instances', () => {
    const col = heading('CollisionShape3D', { name: 'Col' });
    const held = parseCollisionShape3D(col, { debug_fill: 'false' });
    const written = { debug_fill: 'true' };
    const props = parseCollisionShape3D(col, written, { held, written, line: 7 });
    expect(props.debugLook).toEqual({ isFilled: true });
    expect(props.debugLookWrites.map(({ look, line }) => [look, line])).toEqual([
      [{ isFilled: false }, Infinity],
      [{ isFilled: true }, 7],
    ]);
  });
});
