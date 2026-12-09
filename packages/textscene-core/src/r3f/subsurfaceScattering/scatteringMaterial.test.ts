import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  GODOT_SUBSURFACE_SCATTERING,
  drawsScatteringMaterials,
  scatteringStrengthOf,
  scatteringUserData,
} from './scatteringMaterial';
import type { ProgramShader } from '../materialProgramInputs';

const compile = (material: THREE.Material) =>
  GODOT_SUBSURFACE_SCATTERING.onBeforeCompile.call(material, {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  } as unknown as ProgramShader);

describe('scatteringStrengthOf', () => {
  it('reads the strength a material records', () => {
    const material = new THREE.MeshStandardMaterial({
      userData: scatteringUserData({ strength: 0.4, isSkin: false }),
    });

    expect(scatteringStrengthOf(material)).toBe(0.4);
  });

  it('negates the strength of skin, which picks the skin kernel', () => {
    const material = new THREE.MeshStandardMaterial({
      userData: scatteringUserData({ strength: 0.4, isSkin: true }),
    });

    expect(scatteringStrengthOf(material)).toBe(-0.4);
  });

  it('reads null for a material that scatters nothing', () => {
    expect(scatteringStrengthOf(new THREE.MeshStandardMaterial())).toBeNull();
  });
});

describe('drawsScatteringMaterials', () => {
  it('holds a material from its first compile until it is disposed', () => {
    const material = new THREE.MeshStandardMaterial();
    compile(material);

    expect(drawsScatteringMaterials()).toBe(true);
    material.dispose();
    expect(drawsScatteringMaterials()).toBe(false);
  });
});
