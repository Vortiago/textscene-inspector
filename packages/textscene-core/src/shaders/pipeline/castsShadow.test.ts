import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { castsShadowOf, castsShadowUserData } from './castsShadow';

describe('castsShadowOf', () => {
  it('reads the shadow pass a material records for itself', () => {
    const material = new THREE.MeshBasicMaterial({ userData: castsShadowUserData(false) });

    expect(castsShadowOf(material)).toBe(false);
  });

  it("is true for a material that records nothing, as Godot's default surface casts", () => {
    expect(castsShadowOf(new THREE.MeshBasicMaterial())).toBe(true);
  });
});
