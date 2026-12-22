import { registerResourceSlice } from '../../sliceRegistration';

registerResourceSlice({
  slice: 'standardmaterial3d',
  kind: 'godot-text',
  // No extension: several slices read `.tres`, so the `[gd_resource type=…]` header recognises its files.
  typeNames: ['StandardMaterial3D', 'ShaderMaterial'],
  busType: 'resource',
});
