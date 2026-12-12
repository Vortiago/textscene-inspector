import { registerResourceSlice } from '../../sliceRegistration';

registerResourceSlice({
  slice: 'gradienttexture1d',
  kind: 'godot-text',
  typeNames: ['GradientTexture1D'],
  busType: 'resource',
});
