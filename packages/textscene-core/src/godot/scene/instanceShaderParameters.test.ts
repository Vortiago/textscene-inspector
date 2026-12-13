import { describe, expect, it } from 'vitest';
import { instanceShaderParameters, NO_INSTANCE_VALUES } from './instanceShaderParameters';
import { geometryInstanceProperty } from './geometryInstanceProperty';

describe('instanceShaderParameters', () => {
  it('reads each value by its uniform name', () => {
    const values = instanceShaderParameters({
      'instance_shader_parameters/tint': 'Color(1, 0, 0, 1)',
      scale: '2',
    });

    expect(values).toEqual({ tint: 'Color(1, 0, 0, 1)' });
  });

  it('reads the legacy spelling a GeometryInstance3D also reads', () => {
    expect(instanceShaderParameters({ 'shader_uniforms/speed': '4.0' }, geometryInstanceProperty)).toEqual({
      speed: '4.0',
    });
  });

  it('ignores the legacy spelling for a node that does not read it (edge case)', () => {
    expect(instanceShaderParameters({ 'shader_uniforms/speed': '4.0' })).toEqual({});
  });

  it('shares the empty input across unrelated edits and reads a new value on the same object', () => {
    const properties: Record<string, string> = { visible: 'true' };
    expect(instanceShaderParameters(properties)).toBe(NO_INSTANCE_VALUES);
    properties.visible = 'false';
    expect(instanceShaderParameters(properties, geometryInstanceProperty)).toBe(NO_INSTANCE_VALUES);
    properties['instance_shader_parameters/layers'] = '17';
    expect(instanceShaderParameters(properties)).toEqual({ layers: '17' });
  });

  it('keeps names from the file even when they are object keys and ignores inherited fields', () => {
    const properties = Object.create({ 'instance_shader_parameters/inherited': '4' });
    properties['instance_shader_parameters/__proto__'] = '2';
    properties['instance_shader_parameters/constructor'] = '3';
    expect(instanceShaderParameters(properties)).toEqual({ ['__proto__']: '2', constructor: '3' });
  });
});
