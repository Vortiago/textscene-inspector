/**
 * The probes a scene draws with, packed as the texels each lit fragment fetches: Godot's
 * `ReflectionData` (`light_storage.cpp:1785-1824`), one row of `SCENE_ROW_TEXELS` per probe.
 */

import type * as THREE from 'three';
import type { ReflectionProbeAmbientMode } from '../../godot/rendering/environment/reflectionProbe.js';
import type { Vector3 } from '../../godot/math/vector.js';
import { sRGBToLinearRGB } from '../../utils/colorSpace.js';
import type { Rgba } from '../../godot/math/math.js';
import type { EnumValue } from '../../godot/classdb/enumNames.js';
import { RowBuffer } from '../rowTexture/packedRows.js';
import {
  highMaskHalf,
  lowMaskHalf,
  SCENE_ROW_TEXELS,
  setMatrixRows,
  setTexel,
} from '../sceneRows/sceneRowTexels.js';

/** What the shader reads of one probe. */
export interface DrawnProbe {
  /** The inverse of the probe's world transform, its scale dropped as Godot's probe disables it. */
  worldToLocal: THREE.Matrix4;
  size: Vector3;
  blendDistance: number;
  originOffset: Vector3;
  intensity: number;
  ambientMode: EnumValue<typeof ReflectionProbeAmbientMode>;
  ambientColor: Rgba;
  ambientColorEnergy: number;
  reflectionMask: number;
  boxProjection: boolean;
  atlasLayer: number;
  /**
   * The exposure the probe captured at, 1 for a capture with none. A render shows the capture and
   * the ambient it gives at its own exposure over this one (`light_storage.cpp:1810-1814`).
   */
  capturedExposure: number;
}

/**
 * The rows of the drawn probes, rewritten in place by each `pack`. The texels of one probe: the
 * world-to-local matrix's rows, the half size and the blend distance, the origin offset and the
 * intensity, the ambient and its mode, then the mask, the box projection and the atlas layer, then
 * the captured exposure. The mask goes in two 16-bit halves, as a float holds 24 bits exactly.
 */
export class ProbeRows extends RowBuffer {
  /** The row being packed, as wide as a decal's, whose extra texels stay zero. */
  private readonly row = new Float32Array(SCENE_ROW_TEXELS * 4);

  constructor() {
    super(SCENE_ROW_TEXELS * 4);
  }

  /** Packs `probes` in order, and answers whether any row changed. */
  pack(probes: readonly DrawnProbe[]): boolean {
    this.begin();
    for (const probe of probes) {
      setProbeTexels(this.row, probe);
      this.append(this.row);
    }
    return this.finish();
  }
}

/** @perFrame */
function setProbeTexels(row: Float32Array, probe: DrawnProbe): void {
  const { size, originOffset, ambientColor: colour, ambientColorEnergy: energy, reflectionMask } = probe;
  // Godot stores the ambient colour in linear, times its energy (`light_storage.cpp:1817-1822`).
  setMatrixRows(row, 0, probe.worldToLocal.elements);
  setTexel(row, 3, size.x / 2, size.y / 2, size.z / 2, probe.blendDistance);
  setTexel(row, 4, originOffset.x, originOffset.y, originOffset.z, probe.intensity);
  const linear = sRGBToLinearRGB(colour.r, colour.g, colour.b);
  setTexel(row, 5, linear[0] * energy, linear[1] * energy, linear[2] * energy, probe.ambientMode);
  setTexel(
    row,
    6,
    lowMaskHalf(reflectionMask),
    highMaskHalf(reflectionMask),
    probe.boxProjection ? 1 : 0,
    probe.atlasLayer
  );
  setTexel(row, 7, probe.capturedExposure, 0, 0, 0);
}
