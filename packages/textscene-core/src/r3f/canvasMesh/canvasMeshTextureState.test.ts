import { describe, expect, it } from 'vitest';
import { textureState } from './canvasMeshTextureState';

const NOTHING = { missing: false, isCyclic: false, isArriving: false, hasSource: false };

describe('textureState', () => {
  it('is none for a slot that names no texture', () => {
    expect(textureState(NOTHING)).toBe('none');
  });

  it('is ready once a source is here', () => {
    expect(textureState({ ...NOTHING, hasSource: true })).toBe('ready');
  });

  it('is arriving while the loader reports the texture in flight', () => {
    expect(textureState({ ...NOTHING, isArriving: true })).toBe('arriving');
  });

  it('keeps the current source while the loader fetches a replacement', () => {
    expect(textureState({ ...NOTHING, hasSource: true, isArriving: true })).toBe('ready');
  });

  it('is missing for a failed texture, whatever else holds', () => {
    expect(textureState({ ...NOTHING, missing: true, isArriving: true, hasSource: true })).toBe('missing');
  });

  it('is cyclic for a ViewportTexture whose target sits in a pass cycle', () => {
    expect(textureState({ ...NOTHING, missing: true, isCyclic: true })).toBe('cyclic');
  });
});
