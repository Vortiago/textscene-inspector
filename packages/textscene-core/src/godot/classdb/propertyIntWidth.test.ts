import { describe, expect, it } from 'vitest';
import { propertyIntWidth } from './propertyIntWidth';

describe('propertyIntWidth', () => {
  it('finds the width of a setter of the class itself', () => {
    expect(propertyIntWidth('GLTFBufferView', 'byte_length')).toBe('int64');
    expect(propertyIntWidth('CPUParticles3D', 'seed')).toBe('uint32');
  });

  it('finds the width of a BitField setter of a base class, the 32 bits its enum keeps', () => {
    expect(propertyIntWidth('InputEventMouseButton', 'button_mask')).toBe('uint32');
  });

  it('answers int32 for an int setter and an unknown class', () => {
    expect(propertyIntWidth('AudioStreamWAV', 'loop_begin')).toBe('int32');
    expect(propertyIntWidth('NoSuchClass', 'seed')).toBe('int32');
  });
});
