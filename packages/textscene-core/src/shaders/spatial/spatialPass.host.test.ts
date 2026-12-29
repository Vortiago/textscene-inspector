import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_LIGHTMAPS } from '../../godot/rendering/forwardClustered.js';
import { GLES3_LIGHT_DATA_ROW } from '../../godot/rendering/lightData.js';
import { comparedTextureOf } from '../language/comparedTextures.js';
import { withGodotAttributes } from './meshAttributes.js';
import { positionalLightWords } from './positionalLights.js';
import { boundSceneElements, showSceneElements } from './sceneElements.js';
import { sampledTextures } from '../generatedShader.testkit.js';
import { FrameRowStore } from '../template/rowStore.js';
import { RowBlock } from '../template/rowBlock.js';
import { LIT_BUILDS_TIMEOUT_MS } from './textureUnitFit.testkit.js';
import { lightAt } from './positionalLights.testkit.js';
import { frameOf, SUN } from './sceneFeatures.testkit.js';
import { beforeEachDraw, specialiseSpatial, writeSpatialBindings } from './spatialBindings.js';
import { LIT, PassView } from '../../testing/spatialPass.testkit.js';

function withOmni(view: PassView) {
  const spatial = view.surface(LIT, 'gl_compatibility');
  specialiseSpatial(spatial, {
    directionalLights: view.scene.directionalLights,
    holdsReflectionProbes: false,
    drawsDirectionalSoftShadows: false,
    heldLights: { omni: true, spot: false },
  });
  spatial.material.customProgramCacheKey();
  return spatial;
}

function clearRed(spatial: ReturnType<typeof withOmni>, afterEdit?: () => void) {
  const block = spatial.blocks.get('OmniLightData')!;
  const previous = block.node.wordsOf;
  block.readEachDraw((frame) => {
    const rows = previous(frame)!;
    expect(rows.setWord(GLES3_LIGHT_DATA_ROW.color, 0)).toBe(true);
    rows.commitChanges();
    afterEdit?.();
    return rows;
  });
}

describe('host reads and writes in a spatial pass', () => {
  it.each([false, true])('keeps the Forward+ light rows through a nested draw (same material %s)', (same) => {
    const outer = new PassView();
    const inner = new PassView();
    const surface = outer.surface();
    const other = same ? surface : inner.surface();
    inner.scene.camera.position.x = 100;
    inner.scene.camera.updateMatrixWorld();
    const far = lightAt(102, 0, -10);
    const near = lightAt(1, 0, -10);
    const second = lightAt(-2, 0, -10);
    inner.scene.positionalLights = [far];
    const expected = positionalLightWords([near, second], outer.scene.camera.matrixWorld);
    const inside = positionalLightWords([far], inner.scene.camera.matrixWorld);
    let reads = 0;
    outer.scene.positionalLights = [
      {
        ...near,
        get color() {
          reads++;
          const scene = outer.scene;
          outer.scene = inner.scene;
          try {
            inner.render(() => {
              inner.draw(other);
              expect(boundSceneElements().lights.omni).toEqual(inside.omni);
            });
          } finally {
            outer.scene = scene;
          }
          return near.color;
        },
      },
      second,
    ];
    outer.render(() => {
      outer.draw(surface);
      expect(reads).toBeGreaterThan(0);
      expect(boundSceneElements().lights.omni).toEqual(expected.omni);
      expect(boundSceneElements().lights.boxes).toEqual(expected.boxes);
      outer.draw(surface);
      expect(boundSceneElements().lights.omni).toEqual(expected.omni);
    });
  });

  it.each([false, true])('keeps the outer light rows through a later hook (inner failure %s)', (fails) => {
    const outer = new PassView();
    const inner = new PassView();
    const surface = outer.surface();
    const other = inner.surface();
    const here = lightAt(1, 0, -4);
    const there = lightAt(3, 0, -8);
    outer.scene.positionalLights = [here];
    inner.scene.positionalLights = [there];
    const failure = new Error('The host stopped the inner render');
    const render = () =>
      inner.render(() => {
        inner.draw(other);
        expect(boundSceneElements().lights.omniLights).toEqual([there]);
        if (fails) throw failure;
      });
    beforeEachDraw(surface, () => {
      expect(boundSceneElements().lights.omniLights).toEqual([here]);
      if (fails) expect(render).toThrow(failure);
      else render();
      expect(boundSceneElements().lights.omniLights).toEqual([here]);
    });
    outer.render(() => outer.draw(surface));
  });

  it('keeps the outer rows when a light getter writes a second view outside a render', () => {
    const view = new PassView();
    const first = view.directSurface();
    const second = view.directSurface();
    const light = lightAt(1, 0, -4);
    const other = frameOf({ positionalLights: [lightAt(4, 0, -5)] });
    const nested = {
      ...light,
      get color() {
        writeSpatialBindings(second, other);
        expect(boundSceneElements().lights.omniLights).toEqual(other.positionalLights);
        return light.color;
      },
    };
    writeSpatialBindings(first, frameOf({ positionalLights: [nested] }));
    expect(boundSceneElements().lights.omniLights).toEqual([nested]);
  });

  it('binds the last good view again after a light getter throws', () => {
    const view = new PassView();
    const first = view.directSurface();
    const firstLight = lightAt(1, 0, -4);
    const scene = frameOf({ positionalLights: [firstLight] });
    writeSpatialBindings(first, scene);
    const expected = boundSceneElements().lights.omni.slice();
    const failure = new Error('The host stopped the light read');
    const badLight = {
      ...lightAt(4, 0, -10),
      get color(): THREE.Color {
        throw failure;
      },
    };
    const broken = frameOf({ positionalLights: [badLight] });
    expect(() => writeSpatialBindings(first, broken)).toThrow(failure);
    writeSpatialBindings(first, scene);
    expect(boundSceneElements().lights.omni).toEqual(expected);
    expect(boundSceneElements().lights.omniLights).toEqual([firstLight]);
  });

  it(
    'samples the outer cluster after a lightmap getter draws the same material',
    () => {
      const outer = new PassView();
      const inner = new PassView();
      const spatial = outer.surface();
      outer.scene.positionalLights = [lightAt(1, 0, -4)];
      inner.scene.positionalLights = [lightAt(4, 0, -4)];
      const fog = new FrameRowStore();
      const cluster = new RowBlock([], 'std430', () => undefined, fog);
      showSceneElements(new Map([['cluster_buffer', cluster]]), outer.scene);
      let reads = 0;
      const scene = outer.scene;
      const lightmap = new THREE.DataArrayTexture();
      const mask = new THREE.DataArrayTexture();
      scene.drawnLightmap = {
        lightmap,
        get shadowmask() {
          reads++;
          outer.scene = inner.scene;
          try {
            inner.render(() => inner.draw(spatial));
          } finally {
            outer.scene = scene;
          }
          return mask;
        },
      };
      outer.render(() => outer.draw(spatial));
      expect(reads).toBeGreaterThan(0);
      const geometry = withGodotAttributes(new THREE.PlaneGeometry());
      const sampled = sampledTextures(spatial.material, 'fragment', 'texelFetch', geometry);
      expect(spatial.textures.get('lightmap_textures[0]')?.value).toBe(lightmap);
      expect(spatial.textures.get(`lightmap_textures[${MAX_LIGHTMAPS}]`)?.value).toBe(mask);
      expect(sampled.some((node) => node.value === fog.node.value)).toBe(true);
    },
    LIT_BUILDS_TIMEOUT_MS
  );

  it('keeps the host brightness of each Compatibility material while the pass supplies exposure', () => {
    const view = new PassView();
    const left = view.surface(LIT, 'gl_compatibility');
    const right = view.surface(LIT, 'gl_compatibility');
    const reference = view.directSurface(LIT, 'gl_compatibility');
    function setBrightness(surface: typeof left, brightness: number) {
      const member = surface.uniforms.get('TonemapData.brightness')!;
      if (!('value' in member)) throw new Error('Expected a brightness value');
      member.value = brightness;
    }
    function expected(brightness: number) {
      setBrightness(reference, brightness);
      writeSpatialBindings(reference, view.scene);
      return reference.blocks.get('TonemapData')!.words().words.slice();
    }
    const dim = expected(0.25);
    const bright = expected(1.5);
    expect(dim).not.toEqual(bright);
    setBrightness(left, 0.25);
    let first = true;
    beforeEachDraw(right, () => {
      if (first) setBrightness(right, 1.5);
      first = false;
    });
    for (let i = 0; i < 2; i++) {
      view.render(() => {
        view.draw(left);
        expect(view.bound(left, 'TonemapData').words).toEqual(dim);
        view.draw(right);
        expect(view.bound(right, 'TonemapData').words).toEqual(bright);
        view.draw(left);
        expect(view.bound(left, 'TonemapData').words).toEqual(dim);
      });
    }
  });

  it('keeps an unbound eye offset across draws while the pass updates the camera', () => {
    const view = new PassView();
    const left = view.surface();
    const right = view.surface();
    const reference = view.directSurface();
    function offsets(spatial: typeof left) {
      const member = spatial.uniforms.get('scene_data_block.data.eye_offset')!;
      if (!('array' in member)) throw new Error('Expected an array of eye offsets');
      return member.array;
    }
    const held = offsets(left);
    const eye = new THREE.Vector4(1, 0, 0, 0);
    held[0] = eye;
    function expected(offset?: THREE.Vector4) {
      offsets(reference)[0] = offset;
      writeSpatialBindings(reference, view.scene);
      return reference.blocks.get('scene_data_block')!.words().words.slice();
    }
    for (const x of [1, 2]) {
      eye.x = x;
      view.scene.camera.position.x = x;
      const custom = expected(eye);
      const normal = expected();
      expect(custom).not.toEqual(normal);
      view.render(() => {
        expect(view.draw(left).words).toEqual(custom);
        expect(view.draw(right).words).toEqual(normal);
        expect(view.draw(left).words).toEqual(custom);
      });
      expect(held[0]).toBe(eye);
    }
  });

  it.each([false, true])(
    'keeps all blocks current when a later hook installs a reader (nested %s)',
    (nested) => {
      const view = new PassView();
      const inner = new PassView();
      const spatial = view.surface();
      const direct = view.surface();
      const lights = spatial.blocks.get('directional_lights')!;
      const replacement = lights.sameLayout().words();
      let custom = false;
      beforeEachDraw(spatial, (drawn) => {
        if (drawn.scene !== view.world) return;
        if (nested) {
          const outer = view.scene;
          view.scene = inner.scene;
          inner.render(() => {
            inner.draw(spatial);
            for (const [name, words] of expected)
              expect(inner.bound(spatial, name).words, name).not.toEqual(words);
          });
          view.scene = outer;
        }
        lights.readEachDraw(() => (custom ? replacement : lights.words()));
      });
      view.scene.time = 2;
      view.scene.positionalLights = [lightAt(1, 1, 1)];
      inner.scene = frameOf({
        camera: new THREE.PerspectiveCamera(55, 2, 0.5, 300),
        width: 1280,
        directionalLights: [{ ...SUN, energy: 5, direction: new THREE.Vector3(1, 0, 0) }],
      });
      writeSpatialBindings(direct, view.scene);
      const expected = new Map(
        ['scene_data_block', 'implementation_data_block', 'directional_lights'].map(
          (name) => [name, direct.blocks.get(name)!.words().words.slice()] as const
        )
      );
      view.render(() => {
        view.draw(spatial);
        for (const [name, words] of expected) expect(view.bound(spatial, name).words, name).toEqual(words);
        custom = true;
        expect(view.bound(spatial, 'directional_lights')).toBe(replacement);
      });
    }
  );

  it('keeps an outer copy intact when the reader itself draws an inner view', () => {
    const outer = new PassView();
    const inner = new PassView();
    const spatial = outer.surface();
    const direct = outer.surface();
    const scene = spatial.blocks.get('scene_data_block')!;
    outer.scene.time = 4;
    inner.scene = frameOf({ camera: new THREE.PerspectiveCamera(42, 2, 1, 500) });
    writeSpatialBindings(direct, outer.scene);
    const expected = direct.blocks.get('scene_data_block')!.words().words;
    scene.readEachDraw((frame) => {
      const copy = scene.words();
      if (frame === outer.frame) {
        const nested = inner.render(() => inner.draw(spatial));
        expect(nested.words).not.toEqual(expected);
        expect(copy.words).toEqual(expected);
        expect(scene.words().words).toEqual(expected);
      }
      return copy;
    });
    expect(outer.render(() => outer.draw(spatial)).words).toEqual(expected);
  });

  it.each([false, true])('keeps the sun of a reader while a nested view draws (same material %s)', (same) => {
    const outer = new PassView();
    const inner = new PassView();
    const spatial = outer.surface();
    const second = same ? spatial : inner.surface();
    const lights = spatial.blocks.get('directional_lights')!;
    inner.scene.directionalLights = [{ ...SUN, direction: new THREE.Vector3(1, 0, 0) }];
    let edited: Uint32Array | undefined;
    const direction = spatial.uniforms.get('directional_lights.data.direction')!;
    if (!('array' in direction)) throw new Error('Expected the sun directions');
    const directions = direction.array;
    lights.readEachDraw((frame) => {
      if (frame === outer.frame) {
        const sun = directions[0] as THREE.Vector3;
        expect(sun.angleTo(SUN.direction)).toBeCloseTo(0);
        sun.set(0, 0, 1);
        const expected = lights.words().words.slice();
        edited = expected;
        const original = outer.scene;
        outer.scene = inner.scene;
        inner.render(() => {
          inner.draw(second);
          expect(inner.bound(second, 'directional_lights').words).not.toEqual(expected);
        });
        outer.scene = original;
        expect(lights.words().words).toEqual(expected);
        expect(directions[0]).toBe(sun);
        expect(sun.toArray()).toEqual([0, 0, 1]);
      }
      return lights.words();
    });
    outer.render(() => {
      outer.draw(spatial);
      const bound = outer.bound(spatial, 'directional_lights');
      expect(edited).toBeDefined();
      expect(bound.words).toEqual(edited);
    });
  });

  it('never takes a vector supplied by the host as scratch for the next draw', () => {
    const view = new PassView();
    const spatial = view.surface();
    const lights = spatial.blocks.get('directional_lights')!;
    const direction = spatial.uniforms.get('directional_lights.data.direction')!;
    if (!('array' in direction)) throw new Error('Expected the sun directions');
    const directions = direction.array;
    const replacement = new THREE.Vector3(1, 0, 0);
    let edit = true;
    lights.readEachDraw(() => {
      if (edit) directions[0] = replacement;
      expect(directions[0]).toBe(direction.array[0]);
      return lights.words();
    });
    view.render(() => {
      view.draw(spatial);
      const edited = view.bound(spatial, 'directional_lights').words.slice();
      edit = false;
      view.draw(spatial);
      expect(view.bound(spatial, 'directional_lights').words).not.toEqual(edited);
      expect(replacement.toArray()).toEqual([1, 0, 0]);
    });
  });

  it('deletes an array member in the active draw and keeps the direct input', () => {
    const view = new PassView();
    const spatial = view.surface();
    const lights = spatial.blocks.get('directional_lights')!;
    const member = spatial.uniforms.get('directional_lights.data.energy')!;
    if (!('array' in member)) throw new Error('Expected the sun energies');
    const energies = member.array;
    energies[0] = 7;
    const reference = view.surface();
    writeSpatialBindings(reference, { ...view.scene, directionalLights: [{ ...SUN, energy: 0 }] });
    const off = reference.blocks.get('directional_lights')!.words().words.slice();
    lights.readEachDraw(() => {
      expect(energies[0]).not.toBe(0);
      delete energies[0];
      expect(energies[0]).toBeUndefined();
      expect(0 in energies).toBe(false);
      expect(Object.keys(energies)).not.toContain('0');
      return lights.words();
    });
    view.render(() => {
      view.draw(spatial);
      expect(view.bound(spatial, 'directional_lights').words).toEqual(off);
    });
    expect(energies[0]).toBe(7);
  });

  it.each([false, true])(
    'restores the outer sun when an inner view first asks for the array (one renderer %s)',
    (same) => {
      const view = new PassView();
      const inner = same ? view : new PassView();
      const spatial = view.surface();
      const lights = spatial.blocks.get('directional_lights')!;
      const member = spatial.uniforms.get('directional_lights.data.energy')!;
      if (!('array' in member)) throw new Error('Expected the sun energies');
      const direct = view.surface();
      writeSpatialBindings(direct, { ...view.scene, directionalLights: [{ ...SUN, energy: 0 }] });
      const off = direct.blocks.get('directional_lights')!.words().words.slice();
      const outer = view.scene;
      const nested = frameOf({ directionalLights: [{ ...SUN, energy: 3 }] });
      lights.readEachDraw(() => {
        if (view.scene === nested) {
          expect(member.array[0]).toBeCloseTo(3 * Math.PI);
          return lights.words();
        }
        view.scene = nested;
        inner.scene = nested;
        inner.render(() => {
          inner.draw(spatial);
          expect(inner.bound(spatial, 'directional_lights').words).not.toEqual(off);
        });
        view.scene = outer;
        expect(member.array[0]).toBeCloseTo(SUN.energy * Math.PI);
        member.array[0] = 0;
        return lights.words();
      });
      view.render(() => {
        view.draw(spatial);
        expect(view.bound(spatial, 'directional_lights').words).toEqual(off);
      });
      expect(member.array[0]).toBeUndefined();
    }
  );

  it('keeps a sealed array readable and writable across draws', () => {
    const view = new PassView();
    const spatial = view.surface();
    const other = view.surface();
    const lights = spatial.blocks.get('directional_lights')!;
    const member = spatial.uniforms.get('directional_lights.data.energy')!;
    if (!('array' in member)) throw new Error('Expected the sun energies');
    const energies = Object.seal(member.array);
    const keys = Object.keys(energies);
    let edit = true;
    lights.readEachDraw(() => {
      expect(Object.keys(energies)).toEqual(keys);
      expect(Object.isSealed(energies)).toBe(true);
      expect(energies[0]).toBeCloseTo(SUN.energy * Math.PI);
      if (edit) energies[0] = 0;
      return lights.words();
    });
    view.render(() => {
      view.draw(other);
      const original = view.bound(other, 'directional_lights').words.slice();
      view.draw(spatial);
      expect(view.bound(spatial, 'directional_lights').words).not.toEqual(original);
      edit = false;
      view.draw(spatial);
      expect(view.bound(spatial, 'directional_lights').words).toEqual(original);
    });
  });

  it('keeps a host edit to its fallback out of the other materials of the pass', () => {
    const view = new PassView();
    const spatial = view.surface();
    const other = view.surface();
    const scene = spatial.blocks.get('scene_data_block')!;
    scene.readEachDraw(() => {
      const words = scene.words();
      words.setWord(0, 42);
      words.commitChanges();
      return words;
    });
    view.render(() => {
      const shared = view.draw(other);
      const original = shared.words.slice();
      const edited = view.draw(spatial);
      expect(edited.words[0]).toBe(42);
      expect(edited.words.subarray(1)).toEqual(original.subarray(1));
      expect(view.draw(other).words).toEqual(original);
    });
  });

  it('allows a reader to delegate to a saved default or custom reader', () => {
    const view = new PassView();
    const spatial = view.surface();
    const other = view.surface();
    const scene = spatial.blocks.get('scene_data_block')!;
    const original = scene.node.wordsOf;
    const custom = scene.sameLayout().words();
    let useOriginal = true;
    scene.readEachDraw((frame) => (useOriginal ? original(frame) : custom));
    const prior = scene.node.wordsOf;
    scene.readEachDraw((frame) => prior(frame));
    view.scene.time = 2;
    view.render(() => {
      expect(view.draw(spatial).words).toEqual(view.draw(other).words);
      useOriginal = false;
      expect(view.draw(spatial)).toBe(custom);
    });
  });

  it('reads the time of the pass just once, including the private fallback', () => {
    const view = new PassView();
    const spatial = view.surface();
    const other = view.surface();
    const scene = spatial.blocks.get('scene_data_block')!;
    let reads = 0;
    view.scene = {
      ...view.scene,
      get time() {
        return ++reads;
      },
    };
    scene.readEachDraw(() => scene.words());
    view.render(() => {
      const words = view.draw(spatial);
      expect(words.words).toEqual(view.draw(other).words);
      expect(reads).toBe(1);
    });
  });

  it.each(['reader', 'hook', 'hook without reader'])(
    'applies an edit in a %s to just the material of that draw',
    (when) => {
      const view = new PassView();
      const spatial = view.surface();
      const reference = view.surface();
      const other = view.surface();
      const scene = spatial.blocks.get('scene_data_block')!;
      const time = spatial.uniforms.get('scene_data_block.data.time')!;
      if (!('value' in time)) throw new Error('Expected a time uniform');
      let edit = true;
      const editTime = () => {
        expect(time.value).toBe(2);
        if (edit) time.value = 4;
      };
      if (when === 'reader') {
        scene.readEachDraw(() => {
          editTime();
          return scene.words();
        });
      } else {
        beforeEachDraw(spatial, () => {
          editTime();
          if (when === 'hook') scene.readEachDraw(() => scene.words());
        });
      }
      view.scene.time = 2;
      writeSpatialBindings(reference, { ...view.scene, time: 4 });
      const changed = reference.blocks.get('scene_data_block')!.words().words.slice();
      view.render(() => {
        expect(view.draw(spatial).words).toEqual(changed);
        const unedited = view.draw(other).words;
        expect(unedited).not.toEqual(changed);
        edit = false;
        expect(view.draw(spatial).words).toEqual(unedited);
      });
    }
  );

  it.each(['forward_plus', 'mobile'] as const)(
    'restores a %s scene texture and keeps a material texture on the next draw',
    (renderer) => {
      const view = new PassView();
      const spatial = view.surface(LIT, renderer);
      const sky = spatial.textures.get('radiance_octmap')!;
      const dfg = spatial.textures.get('dfg')!;
      const custom = new THREE.DataArrayTexture();
      const table = new THREE.Texture();
      const original = new THREE.DataArrayTexture();
      view.scene.sky = {
        layers: original,
        layerEnergies: [1],
        pixelSize: 1 / 64,
        borderSize: 0,
        worldToSky: new THREE.Matrix3(),
        energyMultiplier: 1,
        ambientContribution: 1,
        isAmbientSource: true,
        isReflected: true,
      };
      let first = true;
      beforeEachDraw(spatial, () => {
        if (!first) return;
        first = false;
        expect(sky.value).toBe(original);
        sky.value = custom;
        dfg.value = table;
      });
      view.render(() => {
        view.draw(spatial);
        expect(sky.value).toBe(custom);
        expect(dfg.value).toBe(table);
        view.draw(spatial);
        expect(sky.value).toBe(original);
        expect(dfg.value).toBe(table);
      });
    }
  );

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'restores the %s screen texture on the next draw and follows a live clamped copy',
    (renderer) => {
      const view = new PassView();
      const spatial = view.surface(
        `shader_type spatial;
render_mode unshaded;
uniform sampler2D screen : hint_screen_texture, filter_nearest;
uniform sampler2D clamped : hint_screen_texture, filter_linear_mipmap_anisotropic, repeat_disable;
void fragment() { ALBEDO = texture(screen, SCREEN_UV).rgb + texture(clamped, SCREEN_UV).rgb; }`,
        renderer
      );
      const ordinary = spatial.parameters.get('screen')!.textureNodes![0]!;
      const twin = spatial.parameters.get('clamped')!.textureNodes![0]!;
      const color = new THREE.Texture();
      const changed = new THREE.Texture();
      const live = { texture: new THREE.Texture() };
      const other = { texture: null };
      view.scene.backBuffers = {
        color,
        depth: null,
        normalRoughness: null,
        clamped: { color: live, depth: other, normalRoughness: other },
      };
      let first = true;
      beforeEachDraw(spatial, () => {
        if (!first) return;
        first = false;
        expect(ordinary.value).toBe(color);
        expect(twin.value).toBe(live.texture);
        ordinary.value = changed;
        twin.value = changed;
      });
      view.render(() => {
        view.draw(spatial);
        expect(ordinary.value).toBe(changed);
        expect(twin.value).toBe(changed);
        view.draw(spatial);
        expect(ordinary.value).toBe(color);
        expect(twin.value).toBe(live.texture);
        live.texture = new THREE.Texture();
        view.draw(spatial);
        expect(twin.value).toBe(live.texture);
      });
    }
  );

  describe.each(['hook', 'reader'])('nested view in a %s', (place) => {
    it.each(['empty', 'other material', 'same material', 'other renderer'])(
      'runs the hook once across two blocks and a nested render (%s)',
      (caseName) => {
        const outer = new PassView();
        const inner = caseName === 'other renderer' ? new PassView() : outer;
        const spatial = outer.surface();
        const other = caseName === 'other material' ? inner.surface() : spatial;
        let draws = 0;
        let nested = false;
        function inside() {
          nested = true;
          const initial = outer.frame.renderId;
          inner.render(() => {
            if (caseName !== 'empty') inner.draw(other);
          });
          nested = false;
          if (inner === outer) expect(outer.frame.renderId).toBeGreaterThan(initial);
        }
        beforeEachDraw(spatial, () => {
          if (nested) return;
          draws++;
          if (place === 'hook' && draws === 1) inside();
        });
        if (place === 'reader') {
          const scene = spatial.blocks.get('scene_data_block')!;
          scene.readEachDraw(() => {
            if (!nested && draws === 1) inside();
            return scene.words();
          });
        }
        outer.render(() => {
          outer.draw(spatial);
          spatial.blocks.get('directional_lights')!.node.beforeDraw(outer.frame);
          expect(draws).toBe(1);
          outer.draw(spatial);
          expect(draws).toBe(2);
        });
      }
    );
  });

  it('keeps a live screen sampler after a nested draw fails while it binds the same hint', () => {
    const outer = new PassView();
    const inner = new PassView();
    const spatial = outer.surface(`shader_type spatial;
render_mode unshaded;
uniform sampler2D screen : hint_screen_texture, filter_linear_mipmap_anisotropic, repeat_disable;
void fragment() { ALBEDO = texture(screen, SCREEN_UV).rgb; }`);
    const screen = spatial.parameters.get('screen')!.textureNodes![0]!;
    const first = new THREE.Texture();
    const second = new THREE.Texture();
    const empty = { texture: null };
    const buffers = { color: null, depth: null, normalRoughness: null };
    const color = { texture: first };
    outer.scene.backBuffers = { ...buffers, clamped: { color, depth: empty, normalRoughness: empty } };
    const failure = new Error('Cannot read inner screen');
    let reads = 0;
    const broken = {
      get texture() {
        if (++reads === 1) throw failure;
        return second;
      },
    };
    inner.scene.backBuffers = {
      ...buffers,
      clamped: { color: broken, depth: empty, normalRoughness: empty },
    };
    let nested = false;
    beforeEachDraw(spatial, (draw) => {
      if (nested || draw.scene !== outer.world) return;
      nested = true;
      const scene = outer.scene;
      outer.scene = inner.scene;
      expect(() => inner.render(() => inner.draw(spatial))).toThrow(failure);
      outer.scene = scene;
    });
    outer.render(() => {
      outer.draw(spatial);
      expect(screen.value).toBe(first);
      color.texture = new THREE.Texture();
      outer.draw(spatial);
      expect(screen.value).toBe(color.texture);
    });
  });

  it.each([true, false])('keeps an edited light row through a nested draw (one renderer %s)', (same) => {
    const outer = new PassView();
    const inner = same ? outer : new PassView();
    outer.scene.positionalLights = [lightAt(1, 1, -3)];
    inner.scene = outer.scene;
    const spatial = withOmni(outer);
    const red = GLES3_LIGHT_DATA_ROW.color;
    outer.render(() => {
      outer.draw(spatial);
      const original = outer.bound(spatial, 'OmniLightData').words[red];
      expect(original).not.toBe(0);
      clearRed(spatial, () => {
        inner.render(() => {
          inner.draw(spatial);
          expect(inner.bound(spatial, 'OmniLightData').words[red]).toBe(original);
        });
      });
      expect(outer.bound(spatial, 'OmniLightData').words[red]).toBe(0);
      outer.draw(spatial);
      expect(outer.bound(spatial, 'OmniLightData').words[red]).toBe(original);
    });
  });

  it('fills a spot light block that the inner view declares while the outer view reads an omni light', () => {
    const outer = new PassView();
    const inner = new PassView();
    const spatial = withOmni(outer);
    const omni = lightAt(1, 1, -3);
    outer.scene.positionalLights = [omni, lightAt(2, 1, -3, { isSpot: true })];
    inner.scene.positionalLights = [omni, lightAt(3, 1, -3, { isSpot: true })];
    const red = GLES3_LIGHT_DATA_ROW.color;
    const spotX = (view: PassView) =>
      view.bound(spatial, 'SpotLightData').floats[GLES3_LIGHT_DATA_ROW.position];
    beforeEachDraw(spatial, (draw) => {
      if (draw.scene !== inner.world) return;
      specialiseSpatial(spatial, {
        directionalLights: inner.scene.directionalLights,
        holdsReflectionProbes: false,
        drawsDirectionalSoftShadows: false,
        heldLights: { omni: true, spot: true },
      });
      spatial.material.customProgramCacheKey();
    });
    outer.render(() => {
      outer.draw(spatial);
      expect(spatial.blocks.has('SpotLightData')).toBe(false);
      clearRed(spatial, () => {
        const scene = outer.scene;
        outer.scene = inner.scene;
        inner.render(() => {
          inner.draw(spatial);
          expect(spotX(inner)).toBe(3);
        });
        outer.scene = scene;
      });
      expect(outer.bound(spatial, 'OmniLightData').words[red]).toBe(0);
      expect(spotX(outer)).toBe(2);
    });
  });

  it.each(['direct', 'another material', 'next pass'] as const)(
    'restores an edited light row and its full length on the next write (%s)',
    (when) => {
      const view = new PassView();
      view.scene.positionalLights = [lightAt(1, 1, -3)];
      const first = withOmni(view);
      const next = when === 'another material' ? withOmni(view) : first;
      const draw = (surface: typeof first) => {
        if (when === 'direct') writeSpatialBindings(surface, view.scene);
        else if (when === 'next pass')
          return view.render(() => {
            view.draw(surface);
            return view.bound(surface, 'OmniLightData');
          });
        else view.draw(surface);
        return view.bound(surface, 'OmniLightData');
      };
      const red = GLES3_LIGHT_DATA_ROW.color;
      const x = GLES3_LIGHT_DATA_ROW.position;
      const check = () => {
        const original = draw(first).words.slice();
        expect(original[red]).not.toBe(0);
        clearRed(first);
        expect(view.bound(first, 'OmniLightData').words[red]).toBe(0);
        if (when === 'direct') view.scene.camera.position.x += 1;
        const restored = draw(next);
        if (when === 'direct') expect(restored.words[x]).not.toBe(original[x]);
        expect(restored.words[red]).toBe(original[red]);
        restored.write(new Uint32Array(0));
        const full = draw(next);
        expect(full.filledWords).toBe(original.length);
        expect(full.words[red]).toBe(original[red]);
      };
      if (when === 'another material') view.render(check);
      else check();
    }
  );

  it('keeps an independent light reader when a Compatibility scene reader uses its fallback', () => {
    const view = new PassView();
    view.scene.positionalLights = [lightAt(1, 1, 0)];
    const spatial = withOmni(view);
    const scene = spatial.blocks.get('scene_data_block')!;
    const lights = spatial.blocks.get('OmniLightData')!;
    const override = lights.sameLayout().words();
    const time = spatial.uniforms.get('scene_data_block.data.time')!;
    if (!('value' in time)) throw new Error('Expected a time uniform');
    beforeEachDraw(spatial, () => {
      lights.readEachDraw(() => (time.value === 2 ? override : lights.words()));
      scene.readEachDraw(() => scene.words());
    });
    view.render(() => {
      view.scene.time = 2;
      view.draw(spatial);
      expect(view.bound(spatial, 'OmniLightData')).toBe(override);
      view.scene = { ...view.scene, time: 3 };
      view.draw(spatial);
      expect(view.bound(spatial, 'OmniLightData')).not.toBe(override);
    });
  });

  it('restores the full upload after a host supplies a short block', () => {
    const view = new PassView();
    const spatial = view.surface();
    const lights = spatial.blocks.get('directional_lights')!;
    let shorten = true;
    lights.readEachDraw(() => {
      const words = lights.words();
      if (shorten) words.write(new Uint32Array(0));
      return words;
    });
    const draw = () =>
      view.render(() => {
        view.draw(spatial);
        return view.bound(spatial, 'directional_lights');
      });
    expect(draw().filledWords).toBe(0);
    shorten = false;
    const full = draw();
    expect(full.filledWords).toBe(full.words.length);
  });

  it.each(['before', 'after'])(
    'honours a host reader set %s the first draw, including its fallback',
    (when) => {
      const view = new PassView();
      const spatial = view.surface();
      const other = view.surface();
      const scene = spatial.blocks.get('scene_data_block')!;
      if (when === 'after') view.render(() => view.draw(spatial));
      let override: ReturnType<typeof scene.words> | undefined;
      scene.readEachDraw(() => override ?? scene.words());
      for (const time of [2, 3]) {
        view.scene.time = time;
        view.render(() => {
          const own = view.draw(spatial);
          expect(own.words).toEqual(view.draw(other).words);
          override = scene.sameLayout().words();
          expect(view.draw(spatial)).toBe(override);
          expect(view.draw(other)).not.toBe(override);
          override = undefined;
        });
      }
    }
  );

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'allows a host to write the %s bindings directly with just the surface and scene',
    (renderer) => {
      const view = new PassView();
      const spatial = view.surface(LIT, renderer);
      const other = view.surface(LIT, renderer);
      view.scene.time = 2;
      spatial.bindings.write(spatial, view.scene);
      const scene = spatial.blocks.get('scene_data_block')!.words();
      expect(scene.words).toEqual(view.render(() => view.draw(other)).words);
    }
  );

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'keeps the direct scene and the shared one apart for %s',
    (renderer) => {
      const view = new PassView();
      const shared = view.surface(LIT, renderer);
      const direct = view.directSurface(LIT, renderer);
      const lightBlock = renderer === 'gl_compatibility' ? 'DirectionalLights' : 'directional_lights';
      view.scene.time = 2;
      writeSpatialBindings(direct, {
        ...view.scene,
        time: 7,
        width: 1280,
        height: 720,
        directionalLights: [{ ...SUN, direction: new THREE.Vector3(1, 0, 0) }],
      });
      const expected = direct.blocks.get('scene_data_block')!.words().words.slice();
      const sun = direct.blocks.get(lightBlock)!.words().words.slice();
      view.render(() => {
        const active = view.draw(shared);
        expect(active.words).not.toEqual(expected);
        expect(view.bound(shared, lightBlock).words).not.toEqual(sun);
        expect(view.draw(direct).words).toEqual(expected);
        expect(view.bound(direct, lightBlock).words).toEqual(sun);
        expect(view.draw(shared)).toBe(active);
      });
    }
  );

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'reads edits to the same %s scene between draws by default',
    (renderer) => {
      const view = new PassView();
      const surface = view.directSurface(LIT, renderer);
      const reference = view.directSurface(LIT, renderer);
      const direction = SUN.direction.clone();
      view.scene = frameOf({ directionalLights: [{ ...SUN, direction }] });
      const lightBlock = renderer === 'gl_compatibility' ? 'DirectionalLights' : 'directional_lights';
      beforeEachDraw(surface, () => writeSpatialBindings(surface, view.scene));
      view.render(() => {
        for (const x of [0, 1]) {
          view.scene.time = x + 2;
          view.scene.camera.position.x = x;
          direction.set(x, 1, 0).normalize();
          view.draw(surface);
          writeSpatialBindings(reference, view.scene);
          for (const name of ['scene_data_block', lightBlock])
            expect(view.bound(surface, name).words, name).toEqual(reference.blocks.get(name)!.words().words);
        }
      });
    }
  );

  it('reads a changed Compatibility light transform between draws by default', () => {
    const view = new PassView();
    const surface = view.surface(LIT, 'gl_compatibility');
    const light = lightAt(1, 0, -3);
    view.scene = frameOf({ positionalLights: [light] });
    specialiseSpatial(surface, {
      directionalLights: [],
      holdsReflectionProbes: false,
      drawsDirectionalSoftShadows: false,
      heldLights: { omni: true, spot: false },
    });
    surface.material.customProgramCacheKey();
    view.render(() => {
      view.draw(surface);
      expect(view.bound(surface, 'OmniLightData').floats[0]).toBe(1);
      light.transform.setPosition(2, 0, -3);
      view.draw(surface);
      expect(view.bound(surface, 'OmniLightData').floats[0]).toBe(2);
    });
  });

  it('binds a replacement depth texture on the same scene between draws by default', () => {
    const view = new PassView();
    const surface = view.surface();
    const atlas = { depth: new THREE.DepthTexture(64, 64), colour: new THREE.Texture() };
    view.scene = frameOf({ directionalShadowAtlas: atlas });
    const shadow = comparedTextureOf(surface.textures.get('directional_shadow_atlas')!);
    view.render(() => {
      view.draw(surface);
      expect(shadow.value).toBe(atlas.depth);
      atlas.depth = new THREE.DepthTexture(64, 64);
      view.draw(surface);
      expect(shadow.value).toBe(atlas.depth);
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
