import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GODOT_SUBSURFACE_SCATTERING, scatteringUserData } from './scatteringMaterial';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState';
import { drawsSeparateSpecular, separateSpecularDrawOf } from '../../shaders/pipeline/separateSpecularDraws';
import type { ProgramShader } from '../materialProgramInputs';

const compile = (material: THREE.Material) =>
  GODOT_SUBSURFACE_SCATTERING.onBeforeCompile.call(material, {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  } as unknown as ProgramShader);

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

  it.each([
    [false, 0.4],
    [true, -0.4],
  ])('draws with the signed strength the material records, skin %s', (isSkin, signed) => {
    const material = new THREE.MeshStandardMaterial({
      userData: scatteringUserData({ strength: 0.4, isSkin }),
    });
    compile(material);
    const strengths: number[] = [];

    separateSpecularDrawOf(material)!.around!(() =>
      strengths.push(screenSpaceState[SCREEN_SPACE_STATE.scatteringStrength]!)
    );

    expect(strengths).toEqual([expect.closeTo(signed)]);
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
