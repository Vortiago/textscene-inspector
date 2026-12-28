import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { frameOf, SHADOW, SUN } from './sceneFeatures.testkit.js';
import { specialiseSpatial, writeSpatialBindings } from './spatialBindings.js';
import { LIT, PassView } from '../../testing/spatialPass.testkit.js';

describe('direct writes outside a spatial draw', () => {
  it.each([
    ['forward_plus', 'directionalShadowAtlas'],
    ['mobile', 'directionalShadowAtlas'],
    ['gl_compatibility', 'directionalShadowAtlas'],
    ['forward_plus', 'positionalShadowAtlas'],
    ['mobile', 'positionalShadowAtlas'],
  ] as const)('keeps the %s pixel size when only the %s changes', (renderer, atlas) => {
    const view = new PassView();
    const directionalLights = [{ ...SUN, shadow: SHADOW }];
    const scene = frameOf({ directionalLights });
    function write(width: number) {
      const surface = view.directSurface(LIT, renderer);
      specialiseSpatial(surface, {
        directionalLights,
        drawsDirectionalSoftShadows: true,
        holdsReflectionProbes: false,
      });
      const depth = new THREE.DepthTexture(atlas === 'positionalShadowAtlas' ? width : 512, 512);
      const colour = new THREE.Texture({ width: atlas === 'directionalShadowAtlas' ? width : 512 });
      writeSpatialBindings(surface, { ...scene, [atlas]: { depth, colour } });
      const name = renderer === 'gl_compatibility' ? 'DirectionalShadows' : 'scene_data_block';
      return surface.blocks.get(name)!;
    }
    const first = write(256);
    const before = first.words().words.slice();
    expect(write(1024).words().words).not.toEqual(before);
    expect(first.words().words).toEqual(before);
  });

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'keeps the sky and light values of two direct %s materials separate',
    (renderer) => {
      const view = new PassView();
      const first = view.directSurface(LIT, renderer);
      const second = view.directSurface(LIT, renderer);
      const sky = {
        layers: new THREE.DataArrayTexture(),
        layerEnergies: [1],
        pixelSize: 1 / 256,
        borderSize: 0,
        worldToSky: new THREE.Matrix3().makeRotation(0.5),
        energyMultiplier: 2,
        ambientContribution: 0.25,
        isAmbientSource: true,
        isReflected: true,
      };
      const sun = { ...SUN, color: SUN.color.clone(), direction: SUN.direction.clone() };
      const one = frameOf({
        sky,
        hasEnvironment: true,
        ambientLight: new THREE.Color(1, 0.5, 0),
        directionalLights: [sun],
      });
      writeSpatialBindings(first, one);
      const block = 'scene_data_block';
      const before = first.blocks.get(block)!.words().words.slice();
      const light = renderer === 'gl_compatibility' ? 'DirectionalLights' : 'directional_lights';
      const row = first.blocks.get(light)!.words().words.slice();
      one.camera.position.set(1, 2, 3);
      sun.color.setRGB(0.8, 0.7, 0.3);
      sun.direction.set(1, 0, 0);
      const two = frameOf({ camera: one.camera, directionalLights: [sun], hasEnvironment: true });
      writeSpatialBindings(second, two);
      expect(second.blocks.get(block)!.words().words).not.toEqual(before);
      expect(second.blocks.get(light)!.words().words).not.toEqual(row);
      expect(first.blocks.get(block)!.words().words).toEqual(before);
      expect(first.blocks.get(light)!.words().words).toEqual(row);
    }
  );

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'keeps the split matrices and biases of each %s material until it draws',
    (renderer) => {
      const view = new PassView();
      function write(shadow: typeof SHADOW) {
        const surface = view.directSurface(LIT, renderer);
        const directionalLights = [{ ...SUN, shadow }];
        specialiseSpatial(surface, {
          directionalLights,
          drawsDirectionalSoftShadows: true,
          holdsReflectionProbes: false,
        });
        writeSpatialBindings(surface, frameOf({ directionalLights }));
        const block = renderer === 'gl_compatibility' ? 'DirectionalShadows' : 'directional_lights';
        return surface.blocks.get(block)!;
      }
      const first = write(SHADOW);
      const before = first.words().words.slice();
      const second = write({
        ...SHADOW,
        normalBiases: [0.5, 1, 1.5, 2],
        splitMatrix: () => new THREE.Matrix4().makeScale(0.2, 0.75, 1),
      });
      expect(second.words().words).not.toEqual(before);
      expect(first.words().words).toEqual(before);
    }
  );
});
