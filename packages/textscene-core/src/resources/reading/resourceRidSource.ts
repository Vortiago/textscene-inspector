import { dpiSizeAtLoad } from '../textures/texture2d/dpiSizeAtLoad';
import { ridFromProperty, ridProperty, type RidSource } from '../../godot/variant/resourceRid';
import { readVariant } from '../../godot/variant/strToVar';
import { IMPORTED_FILE, type ResourceKind } from './read';

// Resolve the handle in the holder's scope, including each AtlasTexture in a nested chain.
export const RESOURCE_RID_SOURCE: ResourceKind<{ owner: RidSource }> = {
  name: 'Resource RID source',
  accepts: (type) => type === IMPORTED_FILE || ridProperty(type) !== undefined,
  decode({ type, properties }, follow) {
    if (type === 'DPITexture') {
      const size = dpiSizeAtLoad(properties);
      return { owner: size && (!size.x || !size.y) ? null : 'self' };
    }
    if (type === IMPORTED_FILE) return { owner: 'self' };
    const raw = properties[ridProperty(type)!];
    const parsed = raw === undefined ? undefined : readVariant(raw, follow.variantReading);
    const value = parsed && 'value' in parsed ? parsed.value : undefined;
    return { owner: ridFromProperty(type, value, follow.variantReading.ridSourceOf) };
  },
};
