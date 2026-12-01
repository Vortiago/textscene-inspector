import { optionalReference, type ResourceKind } from '../../reading/read';
import { decodeStyleBoxLine } from './line';
import { decodeStyleBoxTexture } from './texture';
import { styleBoxLineBox, styleBoxTextureBox, type ResolvedStyleBox } from './resolved';
import { decodeStyleBox } from './decode';

const STYLE_BOX_CLASSES: ReadonlySet<string> = new Set([
  'StyleBoxFlat',
  'StyleBoxLine',
  'StyleBoxTexture',
  'StyleBoxEmpty',
]);

/** @canonical The StyleBox a Control override or a Theme names */
export const STYLE_BOX: ResourceKind<ResolvedStyleBox> = {
  name: 'StyleBox',
  accepts: (type) => STYLE_BOX_CLASSES.has(type),
  decode({ type, properties }, follow) {
    if (type === 'StyleBoxLine') return styleBoxLineBox(decodeStyleBoxLine(properties));
    if (type === 'StyleBoxTexture') {
      const texture = optionalReference(follow, properties.texture);
      return styleBoxTextureBox(decodeStyleBoxTexture(properties, texture));
    }
    return decodeStyleBox(type, properties);
  },
};
