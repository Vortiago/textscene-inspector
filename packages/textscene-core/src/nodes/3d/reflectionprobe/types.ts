/**
 * ReflectionProbe types. Godot's ReflectionProbe captures the scene around it into a cube and
 * hands it to the surfaces inside its box as their reflections and, by its ambient mode, their
 * ambient light.
 */

import type {
  ReflectionProbeAmbientMode,
  ReflectionProbeUpdateMode,
} from '../../../godot/rendering/environment/reflectionProbe';
import type { Vector3 } from '../../../godot/math/vector';
import type { VisualInstance3DProperties } from '../visualinstance3d/types';
import type { Rgba } from '../../../godot/math/math';
import type { EnumValue } from '../../../godot/classdb/enumNames.js';

export interface ReflectionProbeProperties extends VisualInstance3DProperties {
  updateMode: EnumValue<typeof ReflectionProbeUpdateMode>;
  intensity: number;
  blendDistance: number;
  maxDistance: number;
  /** The screen error in pixels a mesh LOD may show in the capture. */
  meshLodThreshold: number;
  /** The full size of the box in local units. */
  size: Vector3;
  /** The capture's origin in the box, as Godot holds it after its setters clamp it. */
  originOffset: Vector3;
  boxProjection: boolean;
  interior: boolean;
  enableShadows: boolean;
  /** The layers the capture draws. */
  cullMask: number;
  /** The layers whose surfaces read the probe. */
  reflectionMask: number;
  ambientMode: EnumValue<typeof ReflectionProbeAmbientMode>;
  /** As written, in sRGB. */
  ambientColor: Rgba;
  ambientColorEnergy: number;
}
