import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SceneDataFlag } from '../../godot/rendering/sceneDataFlags.js';
import { collectGarbage } from '../../utils/collectGarbage.testkit.js';
import { comparedTextureOf } from '../language/comparedTextures.js';
import { normalRoughnessDrawOf } from '../pipeline/normalRoughnessDraws.js';
import { separateSpecularDrawOf } from '../pipeline/separateSpecularDraws.js';
import { surfaceCasterOf, type ShadowCast } from '../pipeline/shadowCasters.js';
import { TemplateBlock } from '../template/templateBlock.js';
import { TemplateUniforms } from '../template/templateUniforms.js';
import { SCENE_DATA } from './sceneDataBlock.js';
import { lightAt } from './positionalLights.testkit.js';
import { frameOf, SUN } from './sceneFeatures.testkit.js';
import { beforeEachDraw, specialiseSpatial, writeSpatialBindings } from './spatialBindings.js';
import { linkSpatialBlocks, spatialPassOf, writeScenePass } from './spatialPass.js';
import { LIT, PassView } from '../../testing/spatialPass.testkit.js';
import { disposeSpatial, transpileSpatial } from './transpileSpatial.js';

const ALPHA = 'shader_type spatial; void fragment() { ALPHA = 0.5; }';
const CAST: ShadowCast = { atlasColour: 'float', paraboloidSide: 0, usesPancake: true };

/** A block with only TIME lets the test read it without assuming an offset in Godot's templates. */
function timeSurface(view: PassView) {
  const uniforms = new TemplateUniforms();
  const block = new TemplateBlock(
    SCENE_DATA,
    [{ name: 'time', type: 'float' }],
    () => undefined,
    uniforms.drawHooks
  );
  uniforms.blocks.set('scene_data_block', block);
  for (const [key, writer] of block.writers) uniforms.byName.set(key, writer);
  const spatial = {
    ...view.directSurface(),
    drawHooks: uniforms.drawHooks,
    blocks: uniforms.blocks,
    uniforms: uniforms.byName,
  };
  linkSpatialBlocks(uniforms, spatial);
  beforeEachDraw(spatial, () => writeScenePass(spatial, view.scene));
  return spatial;
}

describe('linking the scene block of a program', () => {
  it('shares the same upload between programs in a pass', () => {
    const view = new PassView();
    const left = timeSurface(view);
    const right = timeSurface(view);
    view.scene.time = 6;
    view.render(() => {
      const first = view.draw(left);
      const pass = spatialPassOf(view.frame, left);
      expect(pass?.kind).toBe('opaque');
      expect(first.floats[0]).toBe(6);
      expect(view.draw(right)).toBe(first);
      expect(spatialPassOf(view.frame, right)).toBe(pass);
      expect(view.packedBlocks).toBe(1);
    });
  });

  it('keeps the private write until the program draws and returns to it after the render', () => {
    const view = new PassView();
    const late = timeSurface(view);
    const first = timeSurface(view);
    writeScenePass(late, { ...view.scene, time: 2 });
    const privateTime = () => view.bound(late, 'scene_data_block').floats[0];
    view.scene.time = 8;
    view.render(() => {
      view.draw(first);
      expect(privateTime()).toBe(2);
      expect(view.draw(late).floats[0]).toBe(8);
    });
    expect(spatialPassOf(view.frame, late)).toBeNull();
    expect(privateTime()).toBe(2);
  });

  it('unlinks earlier programs when the host replaces the record in the same pass', () => {
    const view = new PassView();
    const left = timeSurface(view);
    const right = timeSurface(view);
    writeScenePass(left, { ...view.scene, time: 1 });
    view.scene.time = 3;
    view.render(() => {
      expect(view.draw(left).floats[0]).toBe(3);
      const pass = spatialPassOf(view.frame, left);
      expect(pass).toBeTruthy();
      view.scene = { ...view.scene, time: 4 };
      const replacement = view.draw(right);
      expect(spatialPassOf(view.frame, right)).toBe(pass);
      expect(replacement.floats[0]).toBe(4);
      expect(view.bound(left, 'scene_data_block').floats[0]).toBe(1);
      expect(view.draw(left)).toBe(replacement);
      expect(view.packedBlocks).toBe(2);
    });
  });
});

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
    expect(view.packedBlocks).toBe(7 * 3);
    for (const pass of passes) expect(new Set(pass).size).toBe(1);
    expect(new Set(passes.flat()).size).toBe(7);
  });

  it.each(['opaque', 'transparent'])(
    'applies the roughness limiter only to opaque colour (%s first in the prepass)',
    (order) => {
      const view = new PassView();
      const opaque = view.surface();
      const transparent = view.surface(
        'shader_type spatial; render_mode depth_prepass_alpha; void fragment() { ALPHA = 1.0; }'
      );
      expect(transparent.material.transparent).toBe(true);
      view.render(() => {
        const colour = view.draw(opaque).words;
        const alpha = view.draw(transparent).words;
        const differences = colour.filter((word, index) => word !== alpha[index]);
        expect(differences).toHaveLength(1);
        const flags = colour.findIndex((word, index) => word !== alpha[index]);
        const limiter = SceneDataFlag.USE_ROUGHNESS_LIMITER;
        expect(colour[flags]! ^ alpha[flags]!).toBe(limiter);
        expect(colour[flags]! & limiter).toBe(limiter);
        const surfaces = order === 'opaque' ? [opaque, transparent] : [transparent, opaque];
        const depth = surfaces.map((surface) =>
          view.draw(surface, normalRoughnessDrawOf(surface.material)!.material)
        );
        expect(depth[0]).toBe(depth[1]);
        expect(depth[0]!.words[flags]! & limiter).toBe(0);
        const shadow = view.draw(opaque, surfaceCasterOf(opaque.material, CAST)!);
        expect(shadow.words[flags]! & limiter).toBe(0);
      });
    }
  );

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
          view.scene = frameOf({
            camera: new THREE.PerspectiveCamera(40, 77 / 113, 0.5, 250),
            width: 77,
            height: 113,
          });
          view.scene.camera.position.x = 3;
          const inner = view.draw(surface);
          expect(inner).not.toBe(before);
          expect(inner.words).not.toEqual(sceneWords);
          const reference = view.surface(LIT, renderer);
          writeSpatialBindings(reference, view.scene);
          expect(inner.words).toEqual(reference.blocks.get('scene_data_block')!.words().words);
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

  it('restores the shadow sampler if a draw resumes outside its hook', () => {
    const view = new PassView();
    const spatial = view.surface();
    const depth = new THREE.DepthTexture(64, 64);
    view.scene.directionalShadowAtlas = { depth, colour: new THREE.Texture() };
    view.render(() => {
      view.draw(spatial);
      const shadow = comparedTextureOf(spatial.textures.get('directional_shadow_atlas')!);
      expect(shadow.value).toBe(depth);
      shadow.value = new THREE.DepthTexture(128, 128);
      spatial.drawHooks.refreshBlocks(true);
      expect(shadow.value).toBe(depth);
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
      comparedTextureOf(first.textures.get('directional_shadow_atlas')!).value = inner;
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

  it('can release the first program while later draws still use the shared blocks', async () => {
    const view = new PassView();
    const next = view.surface();
    function firstProgram() {
      const first = transpileSpatial(LIT);
      beforeEachDraw(first, () => writeSpatialBindings(first, view.scene));
      const block = view.render(() => view.draw(first));
      const material = new WeakRef(first.material);
      disposeSpatial(first);
      return { block, material };
    }
    const { block, material } = firstProgram();
    expect(view.render(() => view.draw(next))).toBe(block);
    await collectGarbage([material]);
    expect(material.deref()).toBeUndefined();
    expect(view.render(() => view.draw(next))).toBe(block);
  });

  it('releases the lights of a discarded Compatibility view when the new scene skips alpha', async () => {
    const view = new PassView();
    const opaque = view.surface(LIT, 'gl_compatibility');
    const alpha = view.surface(ALPHA, 'gl_compatibility');
    for (const surface of [opaque, alpha]) {
      specialiseSpatial(surface, {
        directionalLights: [SUN],
        holdsReflectionProbes: false,
        drawsDirectionalSoftShadows: false,
        heldLights: { omni: true, spot: false },
      });
    }
    function previousScene() {
      const sun = { ...SUN };
      const omni = lightAt(1, 0, -3);
      view.scene = frameOf({ directionalLights: [sun], positionalLights: [omni] });
      view.render(() => {
        view.draw(opaque);
        view.draw(alpha);
      });
      return [new WeakRef(sun), new WeakRef(omni)];
    }
    const previous = previousScene();
    view.scene = frameOf();
    view.render(() => view.draw(opaque));
    await collectGarbage(previous);
    for (const light of previous) expect(light.deref()).toBeUndefined();
    view.render(() => view.draw(alpha));
  });

  it.each(['forward_plus', 'mobile'] as const)(
    'keeps the right cluster layout when %s draws first in a mixed view',
    (first) => {
      const view = new PassView();
      view.scene.positionalLights = [lightAt(1, 1, 1)];
      view.scene.fitsClusterMasks = true;
      const second = first === 'mobile' ? 'forward_plus' : 'mobile';
      const block = 'implementation_data_block';
      view.render(() => {
        for (const method of [first, second, first] as const) {
          const spatial = view.surface(LIT, method);
          const reference = view.surface(LIT, method);
          writeSpatialBindings(reference, view.scene);
          view.draw(spatial);
          expect(view.bound(spatial, block).words, method).toEqual(
            reference.blocks.get(block)!.words().words
          );
        }
      });
    }
  );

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
    const source = 'shader_type spatial; void fragment() { SSS_STRENGTH = 0.5; }';
    const spatial = view.surface(source);
    const reference = view.surface(source);
    writeSpatialBindings(reference, view.scene);
    const expected = reference.blocks.get('implementation_data_block')!.words().words;
    const specular = separateSpecularDrawOf(spatial.material)!.material;
    view.render(() => {
      view.draw(spatial);
      const first = view.bound(spatial, 'implementation_data_block');
      view.draw(spatial, specular);
      const next = view.bound(spatial, 'implementation_data_block');
      expect(next).not.toBe(first);
      expect(first.words).toEqual(expected);
      expect(next.words).toEqual(expected);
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
});
