import { describe, expect, it } from 'vitest';
import { propertyFloatWidth } from './propertyFloatWidth';

describe('propertyFloatWidth', () => {
  it('finds a double setter of the class itself', () => {
    expect(propertyFloatWidth('Timer', 'wait_time')).toBe('float64');
  });

  it('finds a double setter of a base class', () => {
    expect(propertyFloatWidth('HSlider', 'max_value')).toBe('float64');
  });

  it('answers float32 for a float setter and an unknown class', () => {
    expect(propertyFloatWidth('Camera3D', 'near')).toBe('float32');
    expect(propertyFloatWidth('NoSuchClass', 'wait_time')).toBe('float32');
  });
});
