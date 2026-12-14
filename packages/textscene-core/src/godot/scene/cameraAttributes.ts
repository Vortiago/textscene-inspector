import { radToDeg } from '../math/math.js';

/**
 * `CameraAttributes`'s defaults (`scene/resources/camera_attributes.h:46-54`). The auto exposure
 * range starts at 0 and 800 ISO for Practical (`camera_attributes.cpp:309-310`) and at -8 and 10
 * EV100 for Physical (`:504-505`).
 */
export const CAMERA_ATTRIBUTES_DEFAULTS = {
  // camera_attributes.h:133-140
  focalLength: 35,
  focusDistance: 10,
  aperture: 16,
  shutterSpeed: 100,
  near: 0.05,
  far: 4000,
  exposureMultiplier: 1,
  exposureSensitivity: 100,
  autoExposureScale: 0.4,
  autoExposureSpeed: 0.5,
  practicalMinSensitivity: 0,
  practicalMaxSensitivity: 800,
  physicalMinExposureValue: -8,
  physicalMaxExposureValue: 10,
} as const;

/**
 * The concrete classes of CameraAttributes, which `WorldEnvironment.camera_attributes` and
 * `Camera3D.attributes` accept (`world_environment.cpp:217`, `camera_3d.cpp:675`).
 *
 * @canonical The classes a CameraAttributes slot accepts
 */
export const CAMERA_ATTRIBUTES_TYPES: readonly string[] = [
  'CameraAttributesPractical',
  'CameraAttributesPhysical',
];

// The sensor height that CameraAttributesPhysical uses to compute vertical FOV (camera_attributes.cpp:384).
const SENSOR_HEIGHT_MM = 24;

// camera_attributes.cpp:382-386
export function physicalFrustumFov(focalLength: number): number {
  return radToDeg(2 * Math.atan(SENSOR_HEIGHT_MM / (2 * focalLength)));
}

// camera_attributes.cpp:225-227,421-424
export function exposureNormalization(
  sensitivity: number,
  physical?: { aperture: number; shutterSpeed: number }
): number {
  if (!physical) return sensitivity / 3072007;
  return 1 / (physical.aperture ** 2 * physical.shutterSpeed * (100 / sensitivity) * 1.2);
}
