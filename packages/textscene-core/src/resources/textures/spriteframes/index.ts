import { registerResourceSlice } from '../../sliceRegistration';

registerResourceSlice({
  slice: 'spriteframes',
  kind: 'godot-text',
  typeNames: ['SpriteFrames'],
  busType: 'resource',
});

export * from './decode';
export * from './playback';
export * from './types';
