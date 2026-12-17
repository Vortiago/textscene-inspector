import type { ResourceKind } from '../../reading';
import { VIEWPORT_TEXTURE_TYPE } from './types';

/** Declines a ViewportTexture a holder leaves unset up (`core/io/resource.cpp:497-503`). */
export const SET_UP_VIEWPORT_PATH: ResourceKind<string> = {
  name: 'Set-up ViewportTexture path',
  accepts: (type) => type === VIEWPORT_TEXTURE_TYPE,
  decode: ({ properties, isLocalToScene, isHeldLocally }) =>
    isLocalToScene && isHeldLocally ? (properties.viewport_path ?? '') : null,
};
