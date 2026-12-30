import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DirectionalLight } from './directionalLights.js';
import type { TranspiledSpatial } from './transpileSpatial.js';
import { frameOf, SHADOW, SUN } from './sceneFeatures.testkit.js';
import { specialiseSpatial, writeSpatialBindings } from './spatialBindings.js';
import { LIT, PassView } from '../../testing/spatialPass.testkit.js';

function enableShadows(spatial: TranspiledSpatial, directionalLights: readonly DirectionalLight[]): void {
  specialiseSpatial(spatial, {
    directionalLights,
    drawsDirectionalSoftShadows: true,
    holdsReflectionProbes: false,
  });
}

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
      enableShadows(surface, directionalLights);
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

  it.each(['forward_plus', 'mobile'] as const)(
    'clears and restores the %s directional light rows when the last sun leaves and returns',
    (renderer) => {
      const surface = new PassView().directSurface(LIT, renderer);
      const lights = [{ ...SUN, shadow: SHADOW }];
      enableShadows(surface, lights);
      const words = (directionalLights: readonly DirectionalLight[]) => {
        writeSpatialBindings(surface, frameOf({ directionalLights }));
        return surface.blocks.get('directional_lights')!.words().words.slice();
      };
      const unlit = words([]);
      const lit = words(lights);
      expect(lit).not.toEqual(unlit);
      expect(words([])).toEqual(unlit);
      expect(words(lights)).toEqual(lit);
    }
  );

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'keeps both %s suns when a getter on the second sun writes another view',
    (renderer) => {
      const view = new PassView();
      const outer = view.directSurface(LIT, renderer);
      const inner = view.directSurface(LIT, renderer);
      const nested = frameOf({ directionalLights: [{ ...SUN, color: new THREE.Color(0, 1, 0) }] });
      nested.camera.rotateY(Math.PI / 2);
      const block = renderer === 'gl_compatibility' ? 'DirectionalLights' : 'directional_lights';
      const unwritten = inner.blocks.get(block)!.words().words.slice();
      const first = { ...SUN, direction: new THREE.Vector3(1, 0, 0), color: new THREE.Color(1, 0, 0) };
      const words = (second: typeof SUN) => {
        writeSpatialBindings(outer, frameOf({ directionalLights: [first, second] }));
        return outer.blocks.get(block)!.words().words.slice();
      };
      const before = words(SUN);
      const after = words({
        ...SUN,
        get direction() {
          writeSpatialBindings(inner, nested);
          return SUN.direction;
        },
        get color() {
          writeSpatialBindings(inner, nested);
          return SUN.color;
        },
      });
      expect(inner.blocks.get(block)!.words().words).not.toEqual(unwritten);
      expect(after).toEqual(before);
    }
  );

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'keeps both %s shadow rows when splitMatrix writes another view',
    (renderer) => {
      const view = new PassView();
      const outer = view.directSurface(LIT, renderer);
      const inner = view.directSurface(LIT, renderer);
      const nested = frameOf({ directionalLights: [{ ...SUN, shadow: SHADOW }] });
      nested.camera.position.x = 10;
      enableShadows(inner, nested.directionalLights);
      const block = renderer === 'gl_compatibility' ? 'DirectionalShadows' : 'directional_lights';
      const unwritten = inner.blocks.get(block)!.words().words.slice();
      const words = (shadow: typeof SHADOW) => {
        const directionalLights = [
          { ...SUN, shadow },
          { ...SUN, shadow },
        ];
        enableShadows(outer, directionalLights);
        writeSpatialBindings(outer, frameOf({ directionalLights }));
        return outer.blocks.get(block)!.words().words.slice();
      };
      const before = words(SHADOW);
      const after = words({
        ...SHADOW,
        splitMatrix(split) {
          writeSpatialBindings(inner, nested);
          return SHADOW.splitMatrix(split);
        },
      });
      expect(inner.blocks.get(block)!.words().words).not.toEqual(unwritten);
      expect(after).toEqual(before);
    }
  );

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'keeps the split matrices and biases of each %s material until it draws',
    (renderer) => {
      const view = new PassView();
      function write(shadow: typeof SHADOW) {
        const surface = view.directSurface(LIT, renderer);
        const directionalLights = [{ ...SUN, shadow }];
        enableShadows(surface, directionalLights);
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
