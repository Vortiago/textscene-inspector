import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SceneDataFlag } from '../../godot/rendering/sceneDataFlags.js';
import { comparedTextureOf } from '../language/comparedTextures.js';
import { normalRoughnessDrawOf } from '../pipeline/normalRoughnessDraws.js';
import { separateSpecularDrawOf } from '../pipeline/separateSpecularDraws.js';
import { surfaceCasterOf, type ShadowCast } from '../pipeline/shadowCasters.js';
import { lightAt } from './positionalLights.testkit.js';
import { frameOf } from './sceneFeatures.testkit.js';
import { specialiseSpatial, writeSpatialBindings } from './spatialBindings.js';
import { LIT, PassView } from './spatialPass.testkit.js';

const ALPHA = 'shader_type spatial; void fragment() { ALPHA = 0.5; }';
const CAST: ShadowCast = { atlasColour: 'float', paraboloidSide: 0, usesPancake: true };

describe('the scene words of a translated surface', () => {
  it('writes one copy for ten materials in each shadow split, depth, opaque and alpha pass', () => {
    const view = new PassView();
    let writes = 0;
    view.scene = {
      ...view.scene,
      get time() {
        return ++writes;
      },
    };
    const opaque = Array.from({ length: 10 }, () => view.surface());
    const alpha = Array.from({ length: 10 }, () => view.surface(ALPHA));
    const casters = opaque.map(({ material }) => surfaceCasterOf(material, CAST)!);
    const prepass = opaque.map(({ material }) => normalRoughnessDrawOf(material)!.material);
    const passes = view.render(() => {
      const words = [];
      for (let split = 0; split < 4; split++) {
        view.scene.camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 1, 50 + split);
        words.push(opaque.map((spatial, index) => view.draw(spatial, casters[index]!)));
      }
      view.scene.camera = new THREE.PerspectiveCamera();
      words.push(opaque.map((spatial, index) => view.draw(spatial, prepass[index]!)));
      words.push(opaque.map((spatial) => view.draw(spatial)));
      words.push(alpha.map((spatial) => view.draw(spatial)));
      return words;
    });
    expect(writes).toBe(7);
    for (const pass of passes) expect(new Set(pass).size).toBe(1);
    expect(new Set(passes.flat()).size).toBe(7);
  });

  it('changes only the limiter bit for alpha and leaves it off in depth and shadow passes', () => {
    const view = new PassView();
    const opaque = view.surface();
    const alpha = view.surface(ALPHA);
    view.render(() => {
      const first = view.draw(opaque).words;
      const second = view.draw(alpha).words;
      const differences = first.filter((word, index) => word !== second[index]);
      expect(differences).toHaveLength(1);
      const index = first.findIndex((word, index) => word !== second[index]);
      expect(first[index]! ^ second[index]!).toBe(SceneDataFlag.USE_ROUGHNESS_LIMITER);
      expect(first[index]! & SceneDataFlag.USE_ROUGHNESS_LIMITER).toBeTruthy();
      const depth = normalRoughnessDrawOf(opaque.material)!.material;
      const caster = surfaceCasterOf(opaque.material, CAST)!;
      for (const material of [depth, caster]) {
        const flags = view.draw(opaque, material).words[index]!;
        expect(flags & SceneDataFlag.USE_ROUGHNESS_LIMITER).toBe(0);
      }
    });
  });

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'restores a %s pass after a nested view with its own lens, size and sun',
    (renderer) => {
      const view = new PassView();
      const surface = view.surface(LIT, renderer);
      const sun = renderer === 'gl_compatibility' ? 'DirectionalLights' : 'directional_lights';
      view.render(() => {
        const outer = view.scene;
        const before = view.draw(surface);
        const light = view.bound(surface, sun);
        const sceneWords = before.words.slice();
        const lightWords = light.words.slice();
        view.render(() => {
          view.scene = frameOf({ width: 77, height: 113 });
          view.scene.camera.position.x = 3;
          const inner = view.draw(surface);
          expect(inner).not.toBe(before);
          expect(inner.words).not.toEqual(sceneWords);
          expect(view.bound(surface, sun).words).not.toEqual(lightWords);
        });
        view.scene = outer;
        expect(view.bound(surface, 'scene_data_block')).toBe(before);
        expect(view.draw(surface)).toBe(before);
        expect(before.words).toEqual(sceneWords);
        expect(view.bound(surface, sun)).toBe(light);
        expect(light.words).toEqual(lightWords);
      });
    }
  );

  it('keeps the same material and scene record apart on two renderers', () => {
    const left = new PassView();
    const right = new PassView();
    right.scene = left.scene;
    const spatial = left.surface();
    left.render(() => {
      const words = left.draw(spatial);
      const other = right.render(() => right.draw(spatial));
      expect(words).not.toBe(other);
      expect(words.words).toEqual(other.words);
      expect(left.bound(spatial, 'scene_data_block')).toBe(words);
    });
  });

  it('takes the shadow texture once per material and refreshes it after a nested view', () => {
    const view = new PassView();
    const first = view.surface();
    const other = view.surface();
    const colour = new THREE.Texture();
    const outer = new THREE.DepthTexture(64, 64);
    const inner = new THREE.DepthTexture(128, 128);
    let reads = 0;
    view.scene.directionalShadowAtlas = {
      colour,
      get depth() {
        reads++;
        return outer;
      },
    };
    const shadow = (spatial: typeof first) => {
      view.draw(spatial);
      return comparedTextureOf(spatial.textures.get('directional_shadow_atlas')!).value;
    };
    view.render(() => {
      expect(shadow(first)).toBe(outer);
      expect(shadow(other)).toBe(outer);
      expect(shadow(first)).toBe(outer);
      expect(reads).toBe(2);
      const saved = view.scene;
      view.render(() => {
        view.scene = frameOf({ directionalShadowAtlas: { depth: inner, colour } });
        expect(shadow(first)).toBe(inner);
      });
      view.scene = saved;
      expect(shadow(first)).toBe(outer);
      expect(shadow(other)).toBe(outer);
      expect(reads).toBe(3);
    });
  });

  it('lets each object pair with its own lights in the Compatibility pass', () => {
    const view = new PassView();
    view.scene.positionalLights = [lightAt(1, 1, 0, { cullMask: 1 })];
    const object = {
      box: new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(2, 2, 2)),
      layers: 1,
      lightsBefore: 0,
    };
    view.scene.pairedObject = object;
    const spatial = view.surface(LIT, 'gl_compatibility');
    specialiseSpatial(spatial, {
      directionalLights: view.scene.directionalLights,
      holdsReflectionProbes: false,
      drawsDirectionalSoftShadows: false,
      heldLights: { omni: true, spot: false },
    });
    spatial.material.customProgramCacheKey();
    const count = () => spatial.uniforms.get('omni_light_count');
    view.render(() => {
      const words = view.draw(spatial);
      expect(count()).toMatchObject({ value: 1 });
      object.layers = 2;
      expect(view.draw(spatial)).toBe(words);
      expect(count()).toMatchObject({ value: 0 });
      object.layers = 1;
      expect(view.draw(spatial)).toBe(words);
      expect(count()).toMatchObject({ value: 1 });
    });
  });

  it('packs the cluster for separate specular light as well as for the surface', () => {
    const view = new PassView();
    view.scene.positionalLights = [lightAt(0, 1, 1)];
    const spatial = view.surface('shader_type spatial; void fragment() { SSS_STRENGTH = 0.5; }');
    const specular = separateSpecularDrawOf(spatial.material)!.material;
    view.render(() => {
      view.draw(spatial);
      const first = view.bound(spatial, 'implementation_data_block');
      view.draw(spatial, specular);
      const next = view.bound(spatial, 'implementation_data_block');
      expect(next).not.toBe(first);
      expect(next.words).toEqual(first.words);
    });
  });

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'matches the independent %s bindings across objects, materials and lightmaps',
    (renderer) => {
      const view = new PassView();
      view.scene.positionalLights = [lightAt(1, 1, 1)];
      view.scene.fitsClusterMasks = true;
      const unlit = view.surface('shader_type spatial; render_mode unshaded;', renderer);
      const lit = view.surface(LIT, renderer);
      const compare = view.surface(LIT, renderer);
      view.render(() => {
        const words = view.draw(unlit);
        view.scene.drawnLightmap = { lightmap: new THREE.DataArrayTexture(), shadowmask: null };
        view.scene.drawsLightmap = true;
        view.scene.pairedObject = { box: new THREE.Box3(), layers: 3, lightsBefore: 0 };
        expect(view.draw(lit)).toBe(words);
        writeSpatialBindings(compare, view.scene);
        const blocks =
          renderer === 'gl_compatibility'
            ? ['scene_data_block', 'DirectionalLights', 'TonemapData']
            : ['scene_data_block', 'implementation_data_block', 'directional_lights'];
        for (const name of blocks) {
          const block = compare.blocks.get(name);
          expect(block, name).toBeDefined();
          const bound = view.bound(lit, name);
          expect(bound, name).toBe(view.bound(unlit, name));
          expect(bound.words, name).toEqual(block!.words().words);
        }
      });
    }
  );

  it('preserves a block reader supplied by the host before the first draw', () => {
    const view = new PassView();
    const spatial = view.surface();
    const scene = spatial.blocks.get('scene_data_block')!;
    const custom = scene.sameLayout().words();
    scene.readEachDraw(() => custom);
    view.render(() => {
      expect(view.draw(spatial)).toBe(custom);
      expect(view.draw(view.surface())).not.toBe(custom);
    });
  });

  it('honours a new record in the same pass and a live edit of that record in the next render', () => {
    const view = new PassView();
    const surface = view.surface();
    const changed = view.render(() => {
      const first = view.draw(surface).words.slice();
      view.scene = { ...view.scene, time: 2 };
      const second = view.draw(surface).words.slice();
      expect(second).not.toEqual(first);
      return second;
    });
    view.scene.time = 3;
    expect(view.render(() => view.draw(surface).words)).not.toEqual(changed);
    view.scene.time = 4;
    writeSpatialBindings(surface, view.scene);
    expect(view.bound(surface, 'scene_data_block').words).toEqual(
      surface.blocks.get('scene_data_block')!.words().words
    );
  });
});
