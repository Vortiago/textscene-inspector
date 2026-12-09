import { describe, expect, it } from 'vitest';
import { shadowPassHooks } from './shadowPassHooks.js';

describe('the plain shadow pass hooks', () => {
  it('draw nothing into the atlas for a caster with no depth variant, which Godot never draws', () => {
    const depth = shadowPassHooks().depthMaterial('sun');
    expect([depth.colorWrite, depth.depthWrite]).toEqual([false, false]);
  });
});
