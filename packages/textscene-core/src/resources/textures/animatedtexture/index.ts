import { registerResourceSlice } from '../../sliceRegistration.js';
import { ANIMATED_TEXTURE_TYPE } from './types.js';

registerResourceSlice({
  slice: 'animatedtexture',
  kind: 'godot-text',
  typeNames: [ANIMATED_TEXTURE_TYPE],
  busType: 'resource',
});

export * from './decode.js';
export * from './types.js';
