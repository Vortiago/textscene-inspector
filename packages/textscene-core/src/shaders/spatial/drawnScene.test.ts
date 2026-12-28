import { describe, expect, it } from 'vitest';
import { normalRoughnessDrawOf } from '../pipeline/normalRoughnessDraws.js';
import { separateSpecularDrawOf } from '../pipeline/separateSpecularDraws.js';
import { surfaceCasterOf } from '../pipeline/shadowCasters.js';
import { spatialPassKind } from './drawnScene.js';
import { SHADOW, SUN } from './sceneFeatures.testkit.js';
import { specialiseSpatial } from './spatialBindings.js';
import { PassView } from '../../testing/spatialPass.testkit.js';

describe('the scene pass of a material', () => {
  it('keeps the added light of a transparent Compatibility surface in the alpha pass', () => {
    const shader = 'shader_type spatial; render_mode blend_mul; void fragment() { ALPHA = 0.5; }';
    const spatial = new PassView().directSurface(shader, 'gl_compatibility');
    const sun = { ...SUN, shadow: SHADOW };
    specialiseSpatial(spatial, {
      directionalLights: [sun, sun],
      drawsDirectionalSoftShadows: false,
      holdsReflectionProbes: false,
    });
    expect(spatialPassKind(spatial, spatial.material)).toBe('alpha');
    expect(spatial.addedPassMaterial).toBeDefined();
    expect(spatialPassKind(spatial, spatial.addedPassMaterial!)).toBe('alpha');
  });

  it('distinguishes a shadow caster from the depth draw of the same surface', () => {
    const spatial = new PassView().directSurface();
    const depth = normalRoughnessDrawOf(spatial.material)!.material;
    const caster = surfaceCasterOf(spatial.material, {
      atlasColour: 'float',
      paraboloidSide: 0,
      usesPancake: true,
    })!;
    expect(spatialPassKind(spatial, depth)).toBe('depth');
    expect(spatialPassKind(spatial, caster)).toBe('shadow');
  });

  it('distinguishes separate specular light from the opaque draw', () => {
    const shader = 'shader_type spatial; void fragment() { SSS_STRENGTH = 0.5; }';
    const spatial = new PassView().directSurface(shader);
    const specular = separateSpecularDrawOf(spatial.material)!.material;
    expect(spatialPassKind(spatial, spatial.material)).toBe('opaque');
    expect(spatialPassKind(spatial, specular)).toBe('specular');
  });
});
