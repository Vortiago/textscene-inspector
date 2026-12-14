import {
  CAMERA_ATTRIBUTES_DEFAULTS,
  exposureNormalization,
  physicalFrustumFov,
} from '../../godot/scene/cameraAttributes';
import { boolOr, drawableFileReal, floatOr } from '../../parser/valueParsers';
import {
  physicalDofBlur,
  PRACTICAL_DOF_DEFAULTS,
  type DofBlur,
} from '../../godot/rendering/environment/depthOfField';
import type { AutoExposure, CameraAttributes } from './types';

export function decodeCameraAttributes(
  type: string,
  data: Record<string, string>,
  usesPhysicalLightUnits = false
): CameraAttributes {
  return {
    frustum:
      type === 'CameraAttributesPhysical'
        ? {
            fov: physicalFrustumFov(
              floatOr(
                data.frustum_focal_length,
                CAMERA_ATTRIBUTES_DEFAULTS.focalLength,
                'frustum_focal_length',
                drawableFileReal
              )
            ),
            near: floatOr(
              data.frustum_near,
              CAMERA_ATTRIBUTES_DEFAULTS.near,
              'frustum_near',
              drawableFileReal
            ),
            far: floatOr(data.frustum_far, CAMERA_ATTRIBUTES_DEFAULTS.far, 'frustum_far', drawableFileReal),
          }
        : null,
    exposureNormalization: usesPhysicalLightUnits
      ? exposureNormalization(
          readFloat(data, 'exposure_sensitivity', CAMERA_ATTRIBUTES_DEFAULTS.exposureSensitivity),
          type === 'CameraAttributesPhysical'
            ? {
                aperture: readFloat(data, 'exposure_aperture', CAMERA_ATTRIBUTES_DEFAULTS.aperture),
                shutterSpeed: readFloat(
                  data,
                  'exposure_shutter_speed',
                  CAMERA_ATTRIBUTES_DEFAULTS.shutterSpeed
                ),
              }
            : undefined
        )
      : 1,
    exposureMultiplier: readFloat(data, 'exposure_multiplier', CAMERA_ATTRIBUTES_DEFAULTS.exposureMultiplier),
    autoExposure: decodeAutoExposure(type, data),
    dofBlur: type === 'CameraAttributesPhysical' ? decodePhysicalDofBlur(data) : decodePracticalDofBlur(data),
  };
}

function decodePracticalDofBlur(data: Record<string, string>): DofBlur {
  const flag = (key: string, fallback: boolean) => boolOr(data[key], fallback, `CameraAttributes ${key}`);
  const defaults = PRACTICAL_DOF_DEFAULTS;
  return {
    farEnabled: flag('dof_blur_far_enabled', defaults.farEnabled),
    farDistance: readFloat(data, 'dof_blur_far_distance', defaults.farDistance),
    farTransition: readFloat(data, 'dof_blur_far_transition', defaults.farTransition),
    nearEnabled: flag('dof_blur_near_enabled', defaults.nearEnabled),
    nearDistance: readFloat(data, 'dof_blur_near_distance', defaults.nearDistance),
    nearTransition: readFloat(data, 'dof_blur_near_transition', defaults.nearTransition),
    amount: readFloat(data, 'dof_blur_amount', defaults.amount),
  };
}

function decodePhysicalDofBlur(data: Record<string, string>): DofBlur {
  const defaults = CAMERA_ATTRIBUTES_DEFAULTS;
  return physicalDofBlur({
    focalLength: readFloat(data, 'frustum_focal_length', defaults.focalLength),
    focusDistance: readFloat(data, 'frustum_focus_distance', defaults.focusDistance),
    aperture: readFloat(data, 'exposure_aperture', defaults.aperture),
    near: readFloat(data, 'frustum_near', defaults.near),
    far: readFloat(data, 'frustum_far', defaults.far),
  });
}

function readFloat(data: Record<string, string>, key: string, fallback: number): number {
  return floatOr(data[key], fallback, `CameraAttributes ${key}`);
}

/** The keys, defaults and conversion of one class's auto exposure range. */
interface LuminanceRange {
  minKey: string;
  maxKey: string;
  minDefault: number;
  maxDefault: number;
  toLuminance: (value: number, sensitivity: number) => number;
}

/** ISO to luminance, as `CameraAttributesPractical::_update_auto_exposure` converts (`:247-255`). */
const PRACTICAL_RANGE: LuminanceRange = {
  minKey: 'auto_exposure_min_sensitivity',
  maxKey: 'auto_exposure_max_sensitivity',
  minDefault: CAMERA_ATTRIBUTES_DEFAULTS.practicalMinSensitivity,
  maxDefault: CAMERA_ATTRIBUTES_DEFAULTS.practicalMaxSensitivity,
  toLuminance: (iso, sensitivity) => iso * (12.5 / 100 / sensitivity),
};

/** EV100 to luminance, as `CameraAttributesPhysical::_update_auto_exposure` converts (`:444-452`). */
const PHYSICAL_RANGE: LuminanceRange = {
  minKey: 'auto_exposure_min_exposure_value',
  maxKey: 'auto_exposure_max_exposure_value',
  minDefault: CAMERA_ATTRIBUTES_DEFAULTS.physicalMinExposureValue,
  maxDefault: CAMERA_ATTRIBUTES_DEFAULTS.physicalMaxExposureValue,
  toLuminance: (exposureValue, sensitivity) => 2 ** exposureValue * (12.5 / sensitivity),
};

function decodeAutoExposure(type: string, data: Record<string, string>): AutoExposure | null {
  if (!boolOr(data.auto_exposure_enabled, false, 'CameraAttributes auto_exposure_enabled')) return null;
  const sensitivity = sensitivityOfLastUpdate(data);
  const range = type === 'CameraAttributesPhysical' ? PHYSICAL_RANGE : PRACTICAL_RANGE;
  return {
    scale: readFloat(data, 'auto_exposure_scale', CAMERA_ATTRIBUTES_DEFAULTS.autoExposureScale),
    speed: readFloat(data, 'auto_exposure_speed', CAMERA_ATTRIBUTES_DEFAULTS.autoExposureSpeed),
    minLuminance: range.toLuminance(readFloat(data, range.minKey, range.minDefault), sensitivity),
    maxLuminance: range.toLuminance(readFloat(data, range.maxKey, range.maxDefault), sensitivity),
  };
}

/**
 * The sensitivity the last `auto_exposure_*` setter converts with: `set_exposure_sensitivity` does
 * not update the auto exposure (`camera_attributes.cpp:46-50`), so a sensitivity that follows every
 * `auto_exposure_*` property never reaches the range. Object keys keep the order the file wrote them.
 */
function sensitivityOfLastUpdate(data: Record<string, string>): number {
  const keys = Object.keys(data);
  const lastAutoExposure = keys.reduce(
    (last, key, index) => (key.startsWith('auto_exposure_') ? index : last),
    -1
  );
  return keys.indexOf('exposure_sensitivity') < lastAutoExposure
    ? readFloat(data, 'exposure_sensitivity', CAMERA_ATTRIBUTES_DEFAULTS.exposureSensitivity)
    : CAMERA_ATTRIBUTES_DEFAULTS.exposureSensitivity;
}
