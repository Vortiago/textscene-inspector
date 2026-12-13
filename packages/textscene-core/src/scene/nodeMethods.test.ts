import { describe, expect, it } from 'vitest';
import { accessorOf } from '../godot/classdb/propertyMethod';
import { findPortedAccessor } from './nodeMethods';

const ACCESSORS = [
  ['Camera3D', 'setter', 'current'],
  ['Camera3D', 'getter', 'current'],
  ['Camera2D', 'setter', 'enabled'],
] as const;

describe('a ported setter or getter', () => {
  it('uses the same method entry for repeated lookups with the same role', () => {
    const setter = findPortedAccessor('Camera3D', 'setter', 'current');
    expect(setter?.name).toBe('set_current');
    expect(findPortedAccessor('Camera3D', 'setter', 'current')).toBe(setter);
    expect(findPortedAccessor('Camera3D', 'getter', 'current')).not.toBe(setter);
    expect(findPortedAccessor('Camera2D', 'getter', 'current')).toBeUndefined();
  });

  it.each(['constructor', '__proto__', 'instance_shader_parameters/strength'])(
    'leaves %s to property handling',
    (key) => {
      expect(findPortedAccessor('MeshInstance3D', 'getter', key)).toBeUndefined();
      expect(findPortedAccessor('MeshInstance3D', 'setter', key)).toBeUndefined();
    }
  );

  it.each(ACCESSORS)('of %s, the %s of %s, is the method ClassDB names', (className, role, property) => {
    expect(findPortedAccessor(className, role, property)?.name).toBe(accessorOf(role, className, property));
  });
});
