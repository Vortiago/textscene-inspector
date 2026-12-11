import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyShadowCasting, shadowCastingEffects } from './shadowCasting';
import { castsShadowUserData } from '../shaders/pipeline/castsShadow';
import { ShadowCastingSetting } from '../godot/rendering/rendering';
import {
  castsFrom,
  drawShadowGroup,
  drawsColour,
  TEST_CAMERA as camera,
  TEST_SHADOW_CAMERA as shadowCamera,
} from './testing/threePasses';

const CASTING = 0;
const NOT_CASTING = 1;

/** One draw group per shadow-pass membership: a surface that casts, then one that records no shadow pass. */
function surfacesMesh(castShadow: number | undefined = ShadowCastingSetting.ON): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  const materials = [
    new THREE.MeshStandardMaterial(),
    new THREE.MeshStandardMaterial({ userData: castsShadowUserData(false) }),
  ];
  materials.forEach((_material, i) => geometry.addGroup(i * 6, 6, i));
  const mesh = new THREE.Mesh(geometry, materials);
  applyShadowCasting(mesh, shadowCastingEffects(castShadow));
  return mesh;
}

describe('surfaceDrawHooks — shadow pass membership', () => {
  it('draws nothing into the shadow map for a surface that records no shadow pass', () => {
    expect(castsFrom(surfacesMesh(), NOT_CASTING)).toBe(false);
  });

  it('draws a surface that records no membership, as an opaque one', () => {
    expect(castsFrom(surfacesMesh(), CASTING)).toBe(true);
  });

  it('hands the shared geometry back with its draw range', () => {
    const mesh = surfacesMesh();
    const count = mesh.geometry.drawRange.count;
    castsFrom(mesh, NOT_CASTING);
    expect(mesh.geometry.drawRange.count).toBe(count);
  });
});

describe('surfaceDrawHooks — cast_shadow', () => {
  it('keeps DOUBLE_SIDED forcing both faces into the depth pass', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.DOUBLE_SIDED);
    const side = drawShadowGroup(mesh, camera, shadowCamera, CASTING, (s) => s.depthMaterial!.side);
    expect(side).toBe(THREE.DoubleSide);
  });

  it('keeps the material cull for ON', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.ON);
    const side = drawShadowGroup(mesh, camera, shadowCamera, CASTING, (s) => s.depthMaterial!.side);
    expect(side).toBe(THREE.FrontSide);
  });

  it('SHADOWS_ONLY draws nothing in the colour pass', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.SHADOWS_ONLY);
    expect(drawsColour(mesh, CASTING)).toBe(false);
  });

  it('SHADOWS_ONLY hands the shared geometry back with its draw range', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.SHADOWS_ONLY);
    const count = mesh.geometry.drawRange.count;
    drawsColour(mesh, CASTING);
    expect(mesh.geometry.drawRange.count).toBe(count);
  });

  it('SHADOWS_ONLY still casts from a casting group', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.SHADOWS_ONLY);
    expect(castsFrom(mesh, CASTING)).toBe(true);
  });

  it('ON draws the colour pass', () => {
    const mesh = surfacesMesh(ShadowCastingSetting.ON);
    expect(drawsColour(mesh, CASTING)).toBe(true);
  });
});

describe('surfaceDrawHooks — identity', () => {
  it('returns the same hooks for the same cast_shadow, so a mesh prop never churns', () => {
    const first = shadowCastingEffects(ShadowCastingSetting.ON);
    const second = shadowCastingEffects(ShadowCastingSetting.ON);
    expect(second.onBeforeRender).toBe(first.onBeforeRender);
    expect(second.onBeforeShadow).toBe(first.onBeforeShadow);
  });
});
