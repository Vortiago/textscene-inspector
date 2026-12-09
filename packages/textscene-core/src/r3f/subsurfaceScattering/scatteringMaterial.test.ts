import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GODOT_SUBSURFACE_SCATTERING, scatteringStrengthOf, scatteringUserData } from './scatteringMaterial';
import { drawsSeparateSpecular, separateSpecularDrawOf } from '../../shaders/pipeline/separateSpecularDraws';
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

describe('the separate-specular draw of a scattering material', () => {
  it('holds from its first compile until the material is disposed', () => {
    const material = new THREE.MeshStandardMaterial();
    compile(material);

    expect(drawsSeparateSpecular()).toBe(true);
    material.dispose();
    expect(drawsSeparateSpecular()).toBe(false);
  });

  it('draws the material itself over the frame depth', () => {
    const material = new THREE.MeshStandardMaterial({
      userData: scatteringUserData({ strength: 0.4, isSkin: false }),
    });
    compile(material);
    const states: object[] = [];

    separateSpecularDrawOf(material)!.around!(() =>
      states.push({ depthFunc: material.depthFunc, depthWrite: material.depthWrite })
    );

    expect(states).toEqual([{ depthFunc: THREE.LessEqualDepth, depthWrite: false }]);
    expect(material.depthWrite).toBe(true);
    material.dispose();
  });

  it('draws nothing once the material records no strength (edge case)', () => {
    const material = new THREE.MeshStandardMaterial();
    compile(material);
    const draw = vi.fn();

    separateSpecularDrawOf(material)!.around!(draw);

    expect(draw).not.toHaveBeenCalled();
    material.dispose();
  });
});
