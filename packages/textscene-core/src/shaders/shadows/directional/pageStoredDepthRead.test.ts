import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { directionalShadowAtlasColour } from './shadowAtlas.js';
import { setStoredDepthRead, storedDepthReadFor } from './pageStoredDepthRead.js';

afterEach(() => setStoredDepthRead('fetched'));

describe('setStoredDepthRead', () => {
  it("gives the sun atlas's colour the format the read takes, so the casters write what surfaces read", () => {
    setStoredDepthRead('float');
    const colour = directionalShadowAtlasColour();
    expect([colour.format, colour.type]).toEqual([THREE.RedFormat, THREE.FloatType]);
  });
});

describe('storedDepthReadFor', () => {
  it("takes the page's read where a surface names none", () => {
    setStoredDepthRead('sampled');
    expect(storedDepthReadFor(undefined)).toBe('sampled');
  });

  it("refuses a surface read whose colour is not the page's", () => {
    setStoredDepthRead('fetched');
    expect(() => storedDepthReadFor('float')).toThrow(/expected a stored depth read of the page's colour/);
  });
});
