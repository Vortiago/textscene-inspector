/**
 * Camera3D parser: parses Camera3D TSCN properties.
 */

import { warn } from '@textscene/utils/logger';
import type { ParsedHeading } from '../../../parser/utils';
import { fileFloatArgument } from '../../../godot/variant/variantParser.js';
import { propertyWrites } from '../../../parser/overridePropertyWrites.js';
import type { OverrideLayer } from '../../../core/NodeRegistry.js';
import type { Camera3DProperties, CameraLensAssignment } from './types';
import { parseNode3D } from '../../base/node3d/parser';
import { drawableFileReal, floatOr, intOr, vec2Or } from '../../../parser/valueParsers';
import { storedReal } from '../../../godot/math/real.js';
import { slotInt } from '../../../godot/variant/intSlots.js';
import { boolSlotValue } from '../../../godot/variant/variantBool.js';
import { GODOT_EDITOR_LAYERS_MASK } from '../../../godot/scene/visualLayers.js';
import {
  acceptsCameraFov,
  CAMERA_3D_DEFAULT_FOV,
  Camera3DProjectionType,
  Camera3DKeepAspect,
} from '../../../godot/scene/camera3d';
import type { EnumValue } from '../../../godot/classdb/enumNames.js';

export function parseCamera3D(
  heading: ParsedHeading,
  properties: Record<string, string>,
  override?: OverrideLayer<Camera3DProperties>
): Camera3DProperties {
  const baseProps = parseNode3D(heading, properties);

  return {
    ...baseProps,
    projection: parseProjectionMode(properties.projection),
    size: floatOr(properties.size, 1.0, 'size'),
    near: floatOr(properties.near, 0.05, 'near', drawableFileReal),
    far: floatOr(properties.far, 4000, 'far', drawableFileReal),
    keep_aspect: parseKeepAspectMode(properties.keep_aspect),
    h_offset: floatOr(properties.h_offset, 0.0, 'h_offset'),
    v_offset: floatOr(properties.v_offset, 0.0, 'v_offset'),
    frustum_offset: vec2Or(properties.frustum_offset, { x: 0, y: 0 }, 'frustum_offset'),
    current: boolSlotValue(properties.current) === true,
    ...lensAssignment(properties, override),
    environment: properties.environment,
    cull_mask: intOr(properties.cull_mask, GODOT_EDITOR_LAYERS_MASK, 'cull_mask', 'uint32'),
    doppler_tracking: intOr(properties.doppler_tracking, 0, 'doppler_tracking'),
  };
}

function parseProjectionMode(value: string | undefined): EnumValue<typeof Camera3DProjectionType> {
  const num = slotInt(value);
  if (num === null) return Camera3DProjectionType.PERSPECTIVE;
  if (num === 1) return Camera3DProjectionType.ORTHOGONAL;
  if (num === 2) return Camera3DProjectionType.FRUSTUM;
  return Camera3DProjectionType.PERSPECTIVE;
}

/**
 * `set_keep_aspect_mode` bare-assigns, and `_update_camera_mode` then treats
 * anything that is not KEEP_WIDTH as KEEP_HEIGHT, so an out-of-range value loads and behaves as
 * KEEP_HEIGHT. There is no third mode: `camera_3d.h:50-53` declares two.
 */
function parseKeepAspectMode(value: string | undefined): EnumValue<typeof Camera3DKeepAspect> {
  return slotInt(value) === 0 ? Camera3DKeepAspect.KEEP_WIDTH : Camera3DKeepAspect.KEEP_HEIGHT;
}

const NO_LENS_WRITES: NonNullable<CameraLensAssignment['writtenAfterAttributes']> = {
  fov: false,
  near: false,
  far: false,
};

// camera_3d.cpp:532-569, packed_scene.cpp:492
function lensAssignment(
  properties: Record<string, string>,
  override?: OverrideLayer<Camera3DProperties>
): CameraLensAssignment & { fov: number } {
  if (!properties.attributes && properties.fov === undefined) {
    return { fov: CAMERA_3D_DEFAULT_FOV, writtenAfterAttributes: NO_LENS_WRITES };
  }
  const held = override?.held;
  let fov = held?.fov ?? CAMERA_3D_DEFAULT_FOV;
  let attributes = held?.attributes;
  let previousLens = held?.previousLens;
  let writtenAfterAttributes = held?.writtenAfterAttributes ?? NO_LENS_WRITES;
  for (const [key, value] of propertyWrites(override?.written ?? properties)) {
    if (key === 'fov') {
      const number = fileFloatArgument(value);
      if (number === undefined) {
        warn(`fov: invalid float "${value}", keeping the previous field of view`);
        continue;
      }
      const valueInDegrees = Number.isNaN(number) ? CAMERA_3D_DEFAULT_FOV : number;
      if (!acceptsCameraFov(storedReal(valueInDegrees))) continue;
      fov = valueInDegrees;
    }
    if (key === 'attributes') {
      if (attributes) previousLens = { attributes, writtenAfterAttributes, previousLens };
      attributes = value;
      writtenAfterAttributes = NO_LENS_WRITES;
    } else if (
      attributes &&
      (key === 'fov' || key === 'near' || key === 'far' || key === 'keep_aspect') &&
      !writtenAfterAttributes[key]
    ) {
      writtenAfterAttributes = { ...writtenAfterAttributes, [key]: true };
    }
  }
  return { fov, attributes, writtenAfterAttributes, previousLens };
}
