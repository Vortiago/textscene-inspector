/**
 * CameraAttributes resource decode: `CameraAttributesPractical` and `CameraAttributesPhysical`, which
 * share `exposure_multiplier` (`scene/resources/camera_attributes.cpp:128`) and the auto exposure
 * (`:130-133`). The luminance bounds are the ones each class hands the renderer
 * (`camera_attributes.cpp:247-255`, `:444-452`).
 */
import { describe, expect, it } from 'vitest';
import { decodeCameraAttributes } from './decode';

const PRACTICAL = 'CameraAttributesPractical';
const PHYSICAL = 'CameraAttributesPhysical';

describe('decodeCameraAttributes — the exposure multiplier', () => {
  it('reads an authored exposure_multiplier', () => {
    expect(decodeCameraAttributes(PRACTICAL, { exposure_multiplier: '2.5' }).exposureMultiplier).toBe(2.5);
  });

  it('defaults a bare resource to the multiplier 1', () => {
    expect(decodeCameraAttributes(PRACTICAL, {}).exposureMultiplier).toBe(1);
  });

  it('keeps a multiplier of 0, which darkens the frame to black', () => {
    expect(decodeCameraAttributes(PRACTICAL, { exposure_multiplier: '0' }).exposureMultiplier).toBe(0);
  });

  it('keeps a negative multiplier, which the setter does not clamp', () => {
    expect(decodeCameraAttributes(PRACTICAL, { exposure_multiplier: '-1.5' }).exposureMultiplier).toBe(-1.5);
  });

  it('reads an unreadable multiplier as the default', () => {
    expect(decodeCameraAttributes(PRACTICAL, { exposure_multiplier: 'bright' }).exposureMultiplier).toBe(1);
  });
});

describe('decodeCameraAttributes — the auto exposure', () => {
  it('is off for a bare resource and for auto_exposure_enabled = false', () => {
    expect(decodeCameraAttributes(PRACTICAL, {}).autoExposure).toBeNull();
    expect(decodeCameraAttributes(PRACTICAL, { auto_exposure_enabled: 'false' }).autoExposure).toBeNull();
  });

  it('turns a Practical resource on with Godot’s scale and ISO range', () => {
    // 0 and 800 ISO at the default sensitivity 100: ISO × (12.5 / 100) / 100.
    expect(decodeCameraAttributes(PRACTICAL, { auto_exposure_enabled: 'true' }).autoExposure).toEqual({
      scale: 0.4,
      minLuminance: 0,
      maxLuminance: 1,
      speed: 0.5,
    });
  });

  it('turns a Physical resource on with Godot’s scale and EV100 range', () => {
    // 2^-8 and 2^10 EV100 at the default sensitivity 100: 2^EV × 12.5 / 100.
    expect(decodeCameraAttributes(PHYSICAL, { auto_exposure_enabled: 'true' }).autoExposure).toEqual({
      scale: 0.4,
      minLuminance: 0.00048828125,
      maxLuminance: 128,
      speed: 0.5,
    });
  });

  it('converts an authored ISO range and scale for Practical', () => {
    expect(
      decodeCameraAttributes(PRACTICAL, {
        auto_exposure_enabled: 'true',
        auto_exposure_scale: '1.5',
        auto_exposure_min_sensitivity: '400',
        auto_exposure_max_sensitivity: '1600',
      }).autoExposure
    ).toEqual({ scale: 1.5, minLuminance: 0.5, maxLuminance: 2, speed: 0.5 });
  });

  it('converts an authored EV100 range for Physical', () => {
    expect(
      decodeCameraAttributes(PHYSICAL, {
        auto_exposure_enabled: 'true',
        auto_exposure_min_exposure_value: '-2',
        auto_exposure_max_exposure_value: '3',
      }).autoExposure
    ).toEqual({ scale: 0.4, minLuminance: 0.03125, maxLuminance: 1, speed: 0.5 });
  });

  it('ignores the range keys of the other class', () => {
    expect(
      decodeCameraAttributes(PRACTICAL, {
        auto_exposure_enabled: 'true',
        auto_exposure_min_exposure_value: '5',
      }).autoExposure
    ).toEqual({ scale: 0.4, minLuminance: 0, maxLuminance: 1, speed: 0.5 });
    expect(
      decodeCameraAttributes(PHYSICAL, {
        auto_exposure_enabled: 'true',
        auto_exposure_min_sensitivity: '400',
      }).autoExposure
    ).toEqual({ scale: 0.4, minLuminance: 0.00048828125, maxLuminance: 128, speed: 0.5 });
  });

  it('reads the speed, which paces the luminance towards the frame', () => {
    const slow = decodeCameraAttributes(PRACTICAL, {
      auto_exposure_enabled: 'true',
      auto_exposure_speed: '0.01',
    });
    expect(slow.autoExposure?.speed).toBe(0.01);
  });

  it('keeps a negative bound and a scale of 0, which no setter clamps', () => {
    expect(
      decodeCameraAttributes(PRACTICAL, {
        auto_exposure_enabled: 'true',
        auto_exposure_scale: '0',
        auto_exposure_min_sensitivity: '-50',
      }).autoExposure
    ).toEqual({ scale: 0, minLuminance: -0.0625, maxLuminance: 1, speed: 0.5 });
  });

  it('keeps a minimum above the maximum, which the clamp resolves', () => {
    expect(
      decodeCameraAttributes(PRACTICAL, {
        auto_exposure_enabled: 'true',
        auto_exposure_min_sensitivity: '800',
        auto_exposure_max_sensitivity: '100',
      }).autoExposure
    ).toEqual({ scale: 0.4, minLuminance: 1, maxLuminance: 0.125, speed: 0.5 });
  });

  it('reads an unreadable scale as the default', () => {
    expect(
      decodeCameraAttributes(PRACTICAL, { auto_exposure_enabled: 'true', auto_exposure_scale: 'grey' })
        .autoExposure?.scale
    ).toBe(0.4);
  });
});

describe('decodeCameraAttributes — the sensitivity the luminance range converts with', () => {
  // `set_exposure_sensitivity` does not update the auto exposure (`camera_attributes.cpp:46-50`), so
  // only a sensitivity set before the last auto_exposure_* property reaches the range.
  it('converts with a sensitivity set before the auto exposure properties', () => {
    expect(
      decodeCameraAttributes(PRACTICAL, {
        exposure_sensitivity: '200',
        auto_exposure_enabled: 'true',
        auto_exposure_min_sensitivity: '400',
      }).autoExposure
    ).toEqual({ scale: 0.4, minLuminance: 0.25, maxLuminance: 0.5, speed: 0.5 });
  });

  it('converts a Physical range with it too', () => {
    expect(
      decodeCameraAttributes(PHYSICAL, {
        exposure_sensitivity: '200',
        auto_exposure_enabled: 'true',
        auto_exposure_min_exposure_value: '0',
        auto_exposure_max_exposure_value: '1',
      }).autoExposure
    ).toEqual({ scale: 0.4, minLuminance: 0.0625, maxLuminance: 0.125, speed: 0.5 });
  });

  it('keeps the default sensitivity when the property comes after the last auto exposure property', () => {
    expect(
      decodeCameraAttributes(PRACTICAL, {
        auto_exposure_enabled: 'true',
        auto_exposure_min_sensitivity: '400',
        exposure_sensitivity: '200',
      }).autoExposure
    ).toEqual({ scale: 0.4, minLuminance: 0.5, maxLuminance: 1, speed: 0.5 });
  });
});

describe('the physical frustum', () => {
  it.each([
    [{}, 37.849, 0.05, 4000],
    [{ frustum_focal_length: '50', frustum_near: '4', frustum_far: '250' }, 26.991, 4, 250],
    [{ frustum_focal_length: '20' }, 61.928, 0.05, 4000],
    [{ frustum_focal_length: '1' }, 170.473, 0.05, 4000],
    [{ frustum_focal_length: '"50"', frustum_near: '"12.5suffix"', frustum_far: '"8"' }, 26.991, 12.5, 8],
    [{ frustum_focal_length: '""', frustum_near: 'null', frustum_far: '&"99"' }, 180, 0, 0],
    [{ frustum_focal_length: '6.1e-', frustum_near: 'Vector2(1, 2)', frustum_far: 'true' }, 22.258, 0, 1],
    [{ frustum_focal_length: '800' }, 1.719, 0.05, 4000],
    [{ frustum_focal_length: '"1e400"', frustum_near: '1e39', frustum_far: '"-1e39"' }, 37.849, 0.05, 4000],
    [
      {
        frustum_focal_length: 'SubResource(1)',
        frustum_near: 'ExtResource(2)',
        frustum_far: 'SubResource("1")',
      },
      180,
      0,
      0,
    ],
    [{ frustum_focal_length: 'nan', frustum_near: 'inf', frustum_far: '-inf' }, 37.849, 0.05, 4000],
    [{ frustum_focal_length: 'bad', frustum_near: 'bad', frustum_far: 'bad' }, 37.849, 0.05, 4000],
  ] as const)('decodes %o', (data, fov, near, far) => {
    const frustum = decodeCameraAttributes(PHYSICAL, data).frustum;
    expect(frustum?.fov).toBeCloseTo(fov, 2);
    expect(frustum).toMatchObject({ near, far });
  });

  it('leaves a practical camera lens alone', () => {
    expect(decodeCameraAttributes(PRACTICAL, { frustum_near: '4' }).frustum).toBeNull();
  });
});

describe('decodeCameraAttributes — the depth of field', () => {
  it('blurs nothing for a bare Practical resource, with Godot’s distances', () => {
    expect(decodeCameraAttributes(PRACTICAL, {}).dofBlur).toEqual({
      farEnabled: false,
      farDistance: 10,
      farTransition: 5,
      nearEnabled: false,
      nearDistance: 2,
      nearTransition: 1,
      amount: 0.1,
    });
  });

  it('reads each authored Practical blur property', () => {
    const blur = decodeCameraAttributes(PRACTICAL, {
      dof_blur_far_enabled: 'true',
      dof_blur_far_distance: '20',
      dof_blur_far_transition: '-1',
      dof_blur_near_enabled: 'true',
      dof_blur_near_distance: '0.5',
      dof_blur_near_transition: '0.25',
      dof_blur_amount: '0.3',
    }).dofBlur;
    expect(blur).toEqual({
      farEnabled: true,
      farDistance: 20,
      farTransition: -1,
      nearEnabled: true,
      nearDistance: 0.5,
      nearTransition: 0.25,
      amount: 0.3,
    });
  });

  it('derives a Physical blur from its lens, focused at the focus distance', () => {
    const blur = decodeCameraAttributes(PHYSICAL, {
      frustum_focus_distance: '2',
      exposure_aperture: '2',
    }).dofBlur;
    expect(blur).toMatchObject({ farEnabled: true, nearEnabled: true, farDistance: 2, farTransition: -1 });
  });

  it('ignores the Practical blur keys on a Physical resource (edge case)', () => {
    expect(decodeCameraAttributes(PHYSICAL, { dof_blur_amount: '1' }).dofBlur.amount).toBeLessThan(0.01);
  });
});

describe('physical exposure', () => {
  it('uses aperture, shutter speed and sensitivity', () => {
    expect(decodeCameraAttributes(PHYSICAL, {}, true).exposureNormalization).toBe(1 / 30720);
    const data = { exposure_aperture: '8', exposure_shutter_speed: '50', exposure_sensitivity: '200' };
    expect(decodeCameraAttributes(PHYSICAL, data, true).exposureNormalization).toBe(1 / 1920);
    expect(decodeCameraAttributes(PHYSICAL, data, false).exposureNormalization).toBe(1);
  });
  it('normalizes Practical by sensitivity alone', () => {
    expect(
      decodeCameraAttributes(PRACTICAL, { exposure_sensitivity: '200' }, true).exposureNormalization
    ).toBe(200 / 3072007);
    expect(decodeCameraAttributes(PRACTICAL, {}, false).exposureNormalization).toBe(1);
  });
});
