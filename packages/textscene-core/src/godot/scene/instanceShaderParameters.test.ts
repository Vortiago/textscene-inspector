import { describe, expect, it } from 'vitest';
import { instanceShaderParameters, LEGACY_3D_PREFIX } from './instanceShaderParameters';

describe('instanceShaderParameters', () => {
  it('reads each value by its uniform name', () => {
    const values = instanceShaderParameters({
      'instance_shader_parameters/tint': 'Color(1, 0, 0, 1)',
      scale: '2',
    });

    expect(values).toEqual({ tint: 'Color(1, 0, 0, 1)' });
  });

  it('reads the legacy spelling a GeometryInstance3D also reads', () => {
    expect(instanceShaderParameters({ 'shader_uniforms/speed': '4.0' }, LEGACY_3D_PREFIX)).toEqual({
      speed: '4.0',
    });
  });

  it('ignores the legacy spelling for a node that does not read it (edge case)', () => {
    expect(instanceShaderParameters({ 'shader_uniforms/speed': '4.0' })).toEqual({});
  });
});
