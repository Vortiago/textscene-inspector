import { describe, expect, it } from 'vitest';
import { formatterOf } from './index';
import { formatDirectionalLight2DProperties } from './2d/directionallight2d/propertyFormatter';
import { formatAudioStreamPlayerProperties } from './audio/audiostreamplayer/propertyFormatter';
import { formatAudioStreamPlayer2DProperties } from './audio/audiostreamplayer2d/propertyFormatter';
import { formatVehicleWheel3DProperties } from './physics/3d/vehiclewheel3d/propertyFormatter';

describe('formatterOf', () => {
  it.each([
    ['DirectionalLight2D', formatDirectionalLight2DProperties],
    ['AudioStreamPlayer', formatAudioStreamPlayerProperties],
    ['AudioStreamPlayer2D', formatAudioStreamPlayer2DProperties],
    ['VehicleWheel3D', formatVehicleWheel3DProperties],
  ])('gives the inspector the formatter of %s', (className, formatter) => {
    expect(formatterOf(className)).toBe(formatter);
  });

  it('gives nothing for a class with no sections of its own (edge case)', () => {
    expect(formatterOf('Node')).toBeUndefined();
  });
});
