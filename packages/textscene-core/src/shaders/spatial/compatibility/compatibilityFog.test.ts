import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FogMode } from '../../../godot/rendering/environment/depthFog.js';
import type { EnvironmentFog } from '../../pipeline/environmentFog.js';
import { Specialisation } from '../../template/specialisation.js';
import type { DirectionalLight } from '../directionalLights.js';
import { addedPassFogDefines, basePassFogDefines, specialiseFog } from './compatibilityFog.js';

const FOG: EnvironmentFog = {
  lightColor: new THREE.Color(0.5, 0.6, 0.7),
  lightEnergy: 1,
  mode: FogMode.EXPONENTIAL,
  density: 0.01,
  height: 0,
  heightDensity: 0,
  depthCurve: 1,
  depthBegin: 10,
  depthEnd: 100,
  sunScatter: 0,
  skyAffect: 1,
  aerialPerspective: 0,
};

const SUN = { energy: 1 } as DirectionalLight;

function specialised(
  fog: EnvironmentFog | undefined,
  suns: readonly DirectionalLight[] = [],
  definesOf = basePassFogDefines
) {
  const specialisations = new Map([
    ['use_depth_fog', new Specialisation('bool', false)],
    ['use_sun_scatter', new Specialisation('bool', false)],
  ]);
  specialiseFog(specialisations, { fog, directionalLights: suns });
  return definesOf(specialisations);
}

describe('basePassFogDefines', () => {
  it('defines nothing for exponential fog with no sun scatter', () => {
    expect(specialised(FOG, [SUN])).toBe('');
  });

  it('defines USE_DEPTH_FOG for depth fog', () => {
    expect(specialised({ ...FOG, mode: FogMode.DEPTH })).toBe('#define USE_DEPTH_FOG\n');
  });

  it('defines USE_SUN_SCATTER for sun scatter with a sun', () => {
    expect(specialised({ ...FOG, sunScatter: 0.5 }, [SUN])).toBe('#define USE_SUN_SCATTER\n');
  });

  it('scatters no sun with no sun in the scene', () => {
    expect(specialised({ ...FOG, sunScatter: 0.5 })).toBe('');
  });

  it('defines nothing with no Environment', () => {
    expect(specialised(undefined, [SUN])).toBe('');
  });
});

describe('addedPassFogDefines', () => {
  it('keeps depth fog, as every light pass blends its fog alpha', () => {
    expect(specialised({ ...FOG, mode: FogMode.DEPTH }, [SUN], addedPassFogDefines)).toBe(
      '#define USE_DEPTH_FOG\n'
    );
  });

  it('scatters no sun, which only the base pass does', () => {
    expect(specialised({ ...FOG, sunScatter: 0.5 }, [SUN], addedPassFogDefines)).toBe('');
  });
});
