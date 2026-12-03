/**
 * Camera3D parser: parses Camera3D TSCN properties.
 */

import type { ParsedHeading } from '../../../parser/utils';
import { strToVar } from '../../../godot/variant/strToVar.js';
import { VARIANT_TYPE } from '../../../godot/variant/variantType.js';
import { STRING_LITERAL_RE, stringToFloat } from '../../../godot/string/string.js';
import { propertyWrites } from '../../../parser/overridePropertyWrites.js';
import type { OverrideLayer } from '../../../core/NodeRegistry.js';
import type { Camera3DProperties, CameraLensAssignment } from './types';
import { parseNode3D } from '../../base/node3d/parser';
import { floatOr, intOr, vec2Or } from '../../../parser/valueParsers';
import { storedReal } from '../../../godot/math/real.js';
import { slotInt } from '../../../godot/variant/intSlots.js';
import { boolSlotValue, scalarSlotValue } from '../../../godot/variant/variantBool.js';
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
    near: floatOr(properties.near, 0.05, 'near'),
    far: floatOr(properties.far, 4000.0, 'far'),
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

// A FLOAT argument takes a scalar, a String's numeric prefix, or zero (variant.h:380-396).
function cameraFovValue(raw: string): number {
  const scalar = scalarSlotValue(raw);
  if (scalar !== null) return Number.isNaN(scalar) ? floatOr(raw, CAMERA_3D_DEFAULT_FOV, 'fov') : scalar;
  const text = raw.trim();
  if (!STRING_LITERAL_RE.test(text)) return floatOr(raw, 0, 'fov');
  const string = strToVar(text);
  return string.type === VARIANT_TYPE.STRING ? stringToFloat(string.value) : 0;
}

const NO_LENS_WRITES = { fov: false, near: false, far: false };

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
      const valueInDegrees = cameraFovValue(value);
      if (!acceptsCameraFov(storedReal(valueInDegrees))) continue;
      fov = valueInDegrees;
    }
    if (key === 'attributes') {
      if (attributes) previousLens = { attributes, writtenAfterAttributes, previousLens };
      attributes = value;
      writtenAfterAttributes = NO_LENS_WRITES;
    } else if (
      attributes &&
      (key === 'fov' || key === 'near' || key === 'far') &&
      !writtenAfterAttributes[key]
    ) {
      writtenAfterAttributes = { ...writtenAfterAttributes, [key]: true };
    }
  }
  return { fov, attributes, writtenAfterAttributes, previousLens };
}
