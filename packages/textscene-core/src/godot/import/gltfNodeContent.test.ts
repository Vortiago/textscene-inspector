import { describe, expect, it } from 'vitest';
import { cameraContent, lightContent } from './gltfNodeContent';

const OMNI_BARE = { omni_range: '4096.0', omni_attenuation: '2.0' };
const SPOT_BARE = { spot_range: '4096.0', spot_attenuation: '2.0' };
const CONE_02_07 = { spot_angle: '40.107044', spot_angle_attenuation: '0.17999999' };
const spot = (innerConeAngle?: number, outerConeAngle?: number) => ({
  type: 'spot',
  spot: { innerConeAngle, outerConeAngle },
});

describe('lightContent, against the values a Godot 4.6.3 headless import stores', () => {
  it.each([
    [
      'a full point light',
      { type: 'point', intensity: 50, color: [1, 0.5, 0.2], range: 7 },
      {
        light_color: 'Color(1, 0.735357, 0.48452926, 1)',
        light_energy: '50.0',
        omni_range: '7.0',
        omni_attenuation: '2.0',
      },
    ],
    ['a point light with no field', { type: 'point' }, OMNI_BARE],
    ['a range below 0', { type: 'point', range: -3 }, { ...OMNI_BARE, omni_range: '0.0' }],
    ['a range over 4096', { type: 'point', range: 5000 }, OMNI_BARE],
    ['a range that float32 rounds', { type: 'point', range: 3.3 }, { ...OMNI_BARE, omni_range: '3.3' }],
    ['a colour of two parts', { type: 'point', color: [0.5, 0.25] }, OMNI_BARE],
    [
      'a colour channel over 1 and one below the sRGB knee',
      { type: 'point', color: [2, 0.002, 1] },
      { ...OMNI_BARE, light_color: 'Color(1.353256, 0.025840001, 1, 1)' },
    ],
    ['a negative intensity', { type: 'point', intensity: -2 }, { ...OMNI_BARE, light_energy: '-2.0' }],
  ])('gives %s an OmniLight3D', (_, light, properties) => {
    expect(lightContent(light)).toEqual({ className: 'OmniLight3D', properties });
  });

  it.each([
    [
      'its colour and intensity',
      { type: 'directional', intensity: 3, color: [0.2, 0.4, 1] },
      { light_color: 'Color(0.48452926, 0.6651851, 1, 1)', light_energy: '3.0' },
    ],
    ['no value of its own', { type: 'directional' }, {}],
    ['no range', { type: 'directional', range: 9 }, {}],
  ])('gives a directional light %s', (_, light, properties) => {
    expect(lightContent(light)).toEqual({ className: 'DirectionalLight3D', properties });
  });

  it.each([
    [
      'a full spot light',
      { ...spot(0.3, 0.6), intensity: 20, range: 12 },
      {
        light_energy: '20.0',
        spot_range: '12.0',
        spot_attenuation: '2.0',
        spot_angle: '34.37747',
        spot_angle_attenuation: '0.3',
      },
    ],
    [
      'equal cones',
      { ...spot(0.5, 0.5), intensity: 0 },
      { ...SPOT_BARE, light_energy: '0.0', spot_angle: '28.647888', spot_angle_attenuation: 'inf' },
    ],
    ['a cone Godot rounds', spot(0.2, 0.7), { ...SPOT_BARE, ...CONE_02_07 }],
    ['the default cone', spot(0, Math.PI / 4), { ...SPOT_BARE, spot_angle_attenuation: '0.1' }],
    [
      'a cone over 90 degrees',
      spot(0.2, 2.5),
      { ...SPOT_BARE, spot_angle: '143.23944', spot_angle_attenuation: '0.1173913' },
    ],
    [
      'an outer cone alone',
      spot(undefined, 0.4),
      { ...SPOT_BARE, spot_angle: '22.91831', spot_angle_attenuation: '0.1' },
    ],
    ['an inner cone alone', spot(0.4), { ...SPOT_BARE, spot_angle: '0.0', spot_angle_attenuation: '-0.1' }],
    [
      'an inner cone over the outer',
      spot(0.8, 0.4),
      { ...SPOT_BARE, spot_angle: '22.91831', spot_angle_attenuation: '-0.3' },
    ],
    ['no cone', { type: 'spot' }, { ...SPOT_BARE, spot_angle: '0.0', spot_angle_attenuation: 'nan' }],
  ])('gives %s a SpotLight3D', (_, light, properties) => {
    expect(lightContent(light)).toEqual({ className: 'SpotLight3D', properties });
  });

  it.each([
    ['an unknown type', { type: 'area', intensity: 2 }],
    ['no type', { intensity: 2 }],
    ['no entry in the list', undefined],
  ])('builds no light for %s', (_, light) => {
    expect(lightContent(light)).toBeNull();
  });
});

describe('cameraContent, against the values a Godot 4.6.3 headless import stores', () => {
  const perspective = (values?: object) => ({ type: 'perspective', perspective: values });
  const orthographic = (values?: object) => ({ type: 'orthographic', orthographic: values });

  it.each([
    [
      'a full perspective camera',
      perspective({ aspectRatio: 2, yfov: 0.7, znear: 0.1, zfar: 50 }),
      { fov: '40.107044', near: '0.1', far: '50.0' },
    ],
    ['no zfar', perspective({ yfov: 1.2, znear: 0.01 }), { fov: '68.75494', near: '0.01' }],
    [
      'a zfar of 0',
      perspective({ yfov: 0.7, znear: 0.1, zfar: 0 }),
      { fov: '40.107044', near: '0.1', far: '0.0' },
    ],
    ['no yfov', perspective({ znear: 0.1, zfar: 50 }), { near: '0.1', far: '50.0' }],
    ['no znear', perspective({ yfov: 0.7, zfar: 50 }), { fov: '40.107044', near: '0.0', far: '50.0' }],
    ['no perspective', perspective(), {}],
    ['an empty perspective', perspective({}), { near: '0.0' }],
    ['an unknown type', { type: 'fisheye' }, {}],
    [
      'a full orthographic camera',
      orthographic({ xmag: 2, ymag: 1.5, znear: 0.2, zfar: 30 }),
      { projection: '1', size: '3.0', near: '0.2', far: '30.0' },
    ],
    [
      'an orthographic camera with no ymag',
      orthographic({ xmag: 2, znear: 0.2, zfar: 30 }),
      { projection: '1', near: '0.2', far: '30.0' },
    ],
    [
      'an orthographic camera with no zfar',
      orthographic({ ymag: 1.5, znear: 0.2 }),
      { projection: '1', size: '3.0', near: '0.2', far: '0.0' },
    ],
    ['no orthographic', orthographic(), { projection: '1' }],
    ['an empty orthographic', orthographic({}), { projection: '1', near: '0.0', far: '0.0' }],
  ])('gives %s a Camera3D', (_, camera, properties) => {
    expect(cameraContent(camera)).toEqual({ className: 'Camera3D', properties });
  });

  it.each([
    ['no type', { perspective: { yfov: 0.7, znear: 0.1 } }],
    ['no entry in the list', undefined],
  ])('builds no camera for %s', (_, camera) => {
    expect(cameraContent(camera)).toBeNull();
  });
});
