import { registerResourceSlice } from '../../sliceRegistration';

registerResourceSlice({
  slice: 'curvetexture',
  kind: 'godot-text',
  typeNames: ['CurveTexture', 'CurveXYZTexture'],
  busType: 'resource',
});
