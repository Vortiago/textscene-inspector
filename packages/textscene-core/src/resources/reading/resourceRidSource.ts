import { dpiTextureInput } from '../../godot/rendering/dpiTexture';
import type { VariantValue } from '../../godot/variant/variantValue';
import type { Texture2DSize } from '../texture2DSize';
import { dpiSizeAtLoad, dpiTextureSize } from '../textures/texture2d/dpiSizeAtLoad';
import { ridFromProperty, ridProperty, type RidSource } from '../../godot/variant/resourceRid';
import { readVariant } from '../../godot/variant/strToVar';
import { IMPORTED_FILE, type ResourceKind } from './read';

function dpiRidSource(size: Texture2DSize | null): RidSource {
  return size && (!size.x || !size.y) ? null : 'self';
}

export function inlineDpiRidSource(writes: readonly (readonly [string, VariantValue])[]): RidSource {
  const input = dpiTextureInput(writes);
  return dpiRidSource(input && dpiTextureSize(input));
}

// Resolve the handle in the holder's scope, including each AtlasTexture in a nested chain.
export const RESOURCE_RID_SOURCE: ResourceKind<{ owner: RidSource }> = {
  name: 'Resource RID source',
  accepts: (type) => type === IMPORTED_FILE || ridProperty(type) !== undefined,
  decode({ type, properties }, follow) {
    if (type === 'DPITexture') {
      return { owner: dpiRidSource(dpiSizeAtLoad(properties)) };
    }
    if (type === IMPORTED_FILE) return { owner: 'self' };
    const raw = properties[ridProperty(type)!];
    const parsed = raw === undefined ? undefined : readVariant(raw, follow.variantReading);
    const value = parsed && 'value' in parsed ? parsed.value : undefined;
    return { owner: ridFromProperty(type, value, follow.variantReading.ridSourceOf) };
  },
};
