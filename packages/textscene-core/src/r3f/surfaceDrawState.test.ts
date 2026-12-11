import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { followSurfaceDrawState, SURFACE_DRAW_STATE } from './surfaceDrawState';
import { instanceUniformsLocationOf, setInstanceUniforms } from '../shaders/uniforms/instanceSlots';
import { instanceFadeOf, setInstanceFade } from './materials/instanceFade';

describe('followSurfaceDrawState', () => {
  it("reads the holder's instance uniform slots at each draw, so new slots reach the draw", () => {
    const holder = new THREE.Mesh();
    const draw = new THREE.Mesh();
    setInstanceUniforms(holder, { location: 16 });
    followSurfaceDrawState(draw, holder, SURFACE_DRAW_STATE);
    setInstanceUniforms(holder, { location: 32 });

    expect(instanceUniformsLocationOf(draw)).toBe(32);
  });

  it("reads the holder's draw state at each draw", () => {
    const holder = new THREE.Mesh();
    const draw = new THREE.Mesh();
    followSurfaceDrawState(draw, holder, SURFACE_DRAW_STATE);
    holder.castShadow = true;

    expect(draw.castShadow).toBe(true);
  });

  it("reads the holder's instance fade at each draw", () => {
    const holder = new THREE.Mesh();
    const draw = new THREE.Points();
    followSurfaceDrawState(draw, holder, SURFACE_DRAW_STATE);
    setInstanceFade(holder, 0.25);

    expect(instanceFadeOf(draw)).toBe(0.25);
  });

  it('gives a draw of a holder with no slots none (edge case)', () => {
    const draw = new THREE.Mesh();
    followSurfaceDrawState(draw, new THREE.Mesh(), SURFACE_DRAW_STATE);

    expect(instanceUniformsLocationOf(draw)).toBe(-1);
  });
});
