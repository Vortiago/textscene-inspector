import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { copySurfaceDrawState } from './surfaceDrawState';
import { instanceUniformsLocationOf, setInstanceUniforms } from '../shaders/uniforms/instanceSlots';

describe('copySurfaceDrawState', () => {
  it("reads the holder's instance uniform slots at each draw, so new slots reach the copy", () => {
    const holder = new THREE.Mesh();
    const draw = new THREE.Mesh();
    setInstanceUniforms(holder, { location: 16 });
    copySurfaceDrawState(draw, holder);
    setInstanceUniforms(holder, { location: 32 });

    expect(instanceUniformsLocationOf(draw)).toBe(32);
  });

  it('copies onto the same draw again', () => {
    const holder = new THREE.Mesh();
    const draw = new THREE.Mesh();
    copySurfaceDrawState(draw, holder);
    setInstanceUniforms(holder, { location: 48 });
    copySurfaceDrawState(draw, holder);

    expect(instanceUniformsLocationOf(draw)).toBe(48);
  });

  it('gives a copy of a holder with no slots none (edge case)', () => {
    const draw = new THREE.Mesh();
    copySurfaceDrawState(draw, new THREE.Mesh());

    expect(instanceUniformsLocationOf(draw)).toBe(-1);
  });
});
