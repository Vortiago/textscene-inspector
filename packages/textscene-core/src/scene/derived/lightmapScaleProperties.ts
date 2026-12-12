import type { VariantValue } from '../../godot/variant/variantValue.js';
import type { DerivedProperties, NodeReads, StoredWrite } from './derivedProperty.js';
import { intValue, numberOf, realValue } from './valueOf.js';
import { LIGHTMAP_SCALE_TEXEL_SCALES } from '../../godot/scene/geometryInstance.js';

/** GeometryInstance3D's deprecated `gi_lightmap_scale`, over the stored `gi_lightmap_texel_scale`. */
export class LightmapScaleProperties implements DerivedProperties {
  /** The closest step, as `get_lightmap_scale` rounds it (`visual_instance_3d.cpp:458-469`). */
  get(property: string, { stored }: NodeReads): VariantValue | undefined {
    if (property !== 'gi_lightmap_scale') return undefined;
    const texelScale = numberOf(stored('gi_lightmap_texel_scale'));
    if (texelScale < 1.5) return intValue(0);
    if (texelScale < 3) return intValue(1);
    return intValue(texelScale < 6 ? 2 : 3);
  }

  /** A step outside the enum fails `ERR_FAIL_INDEX` and leaves the scale as it was. */
  set(property: string, value: VariantValue): readonly StoredWrite[] | undefined {
    if (property !== 'gi_lightmap_scale') return undefined;
    const texelScale = LIGHTMAP_SCALE_TEXEL_SCALES[numberOf(value)];
    return texelScale === undefined ? [] : [['gi_lightmap_texel_scale', realValue(texelScale)]];
  }
}
