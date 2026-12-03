/**
 * `FogMaterial`, the material a FogVolume fills its shape with. Godot's built-in fog shader reads
 * these terms (`scene/resources/3d/fog_material.cpp:149-163`).
 */

import type { Rgba } from '../../../godot/math/math';
import type { ScopedReference } from '../../reading';
import type { ShaderText } from '../shadermaterial/types';

export interface FogMaterialData {
  /** The density the volume adds. A negative one removes fog. */
  density: number;
  /** The colour the fog scatters light in, as authored (sRGB). */
  albedo: Rgba;
  /** The light the fog gives off, as authored (sRGB). */
  emission: Rgba;
  /** How fast the density halves per unit above the volume's origin. */
  heightFalloff: number;
  /** The exponent of the fade from the shape's edge towards its middle. */
  edgeFade: number;
}

/** What fills a FogVolume: anything but a fog shader or FogMaterial runs the default (fog.cpp:674). */
export type FogVolumeMaterial =
  | { kind: 'material'; material: FogMaterialData; densityTexture: ScopedReference | null }
  | { kind: 'shader'; shader: ShaderText }
  /** A fog VisualShader, which the previewer does not run. `shader` is the reference as written. */
  | { kind: 'visual'; shader: string }
  | { kind: 'default' };
