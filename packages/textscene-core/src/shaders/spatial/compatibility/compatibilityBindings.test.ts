import * as THREE from 'three';
import { installMaskHost, withMask } from '../../shadows/shadowPassHooks.testkit.js';
import type { NodeFrame, UniformNode } from 'three/webgpu';
import { describe, expect, it, onTestFinished } from 'vitest';
import { PassView } from '../../../testing/spatialPass.testkit.js';
import { beforeEachDraw, specialiseSpatial, writeSpatialBindings } from '../spatialBindings.js';
import { transpileSpatial, type TranspiledSpatial } from '../transpileSpatial.js';
import type {
  DirectionalLight,
  DirectionalShadow,
  DirectionalShadowAtlasTextures,
} from '../directionalLights.js';
import type { PositionalLight } from '../positionalLights.js';
import { lightAt } from '../positionalLights.testkit.js';
import type { EnvironmentFog } from '../../pipeline/environmentFog.js';
import type { SceneSky } from '../sceneSky.js';
import type { ShadowCast } from '../../pipeline/shadowCasters.js';
import { generatedMaterialProgram } from '../../generatedShader.testkit.js';

const LIT = 'shader_type spatial;\nvoid fragment() {\n\tALBEDO = vec3(0.5);\n}\n';

const FOG: EnvironmentFog = {
  lightColor: new THREE.Color(0.8, 0.3, 0.2),
  lightEnergy: 1,
  mode: 0,
  density: 0.3,
  height: 0,
  heightDensity: 0,
  depthCurve: 1,
  depthBegin: 10,
  depthEnd: 100,
  sunScatter: 0,
  skyAffect: 1,
  aerialPerspective: 0,
};

const SUN: DirectionalLight = {
  direction: new THREE.Vector3(0, 1, 0),
  energy: 2,
  color: new THREE.Color(1, 0.5, 0.25),
  specular: 0.5,
  size: 0,
  cullMask: 0xfffff,
  bakeMode: 2,
  volumetricFogEnergy: 1,
};

const splitMatrix = (split: number) =>
  new THREE.Matrix4().makeScale(0.5, 0.25, 0.125).setPosition(split * 0.25, 0.5, 0.5);

const SHADOW: DirectionalShadow = {
  opacity: 0.75,
  softShadowScale: 3,
  softShadowAngle: 0,
  blendSplits: true,
  fade: { from: 80, to: 100 },
  splitEnds: [10, 25, 60, 100],
  depthBiases: [0.1, 0.2, 0.3, 0.4],
  normalBiases: [0.01, 0.02, 0.03, 0.04],
  transmittanceBiases: [0, 0, 0, 0],
  rangeBegins: [0, 0, 0, 0],
  zRanges: [1, 1, 1, 1],
  splitMatrix,
};

const SHADOWED_SUN: DirectionalLight = { ...SUN, energy: 3, shadow: SHADOW };
const ORTHOGONAL_SUN: DirectionalLight = {
  ...SUN,
  energy: 4,
  shadow: { ...SHADOW, blendSplits: false, splitEnds: [10, 10, 10, 10] },
};

const OMNI = lightAt(1, 2, 0, {
  energy: 2,
  color: new THREE.Color(1, 0.5, 0.25),
  range: 4,
  attenuation: 1.5,
  size: 0.25,
  specular: 0.75,
});

function copySpecialisations(from: TranspiledSpatial, to: TranspiledSpatial): void {
  for (const [name, setting] of from.specialisations) to.specialisations.get(name)!.value = setting.value;
}

function selectLights(spatial: TranspiledSpatial, directionalLights: readonly DirectionalLight[]): void {
  specialiseSpatial(spatial, {
    directionalLights,
    holdsReflectionProbes: false,
    drawsDirectionalSoftShadows: false,
    heldLights: { omni: true, spot: false },
  });
  spatial.material.customProgramCacheKey();
}

function written(
  directionalLights: readonly DirectionalLight[],
  hasEnvironment = true,
  fog?: EnvironmentFog,
  positionalLights: readonly PositionalLight[] = [],
  directionalShadowAtlas?: DirectionalShadowAtlasTextures
) {
  const spatial = transpileSpatial(LIT, { renderingMethod: 'gl_compatibility' });
  const camera = new THREE.PerspectiveCamera(75, 2, 0.05, 4000);
  camera.position.set(0, 1, 3);
  const scene = {
    camera,
    width: 128,
    height: 64,
    time: 2.5,
    ambientLight: new THREE.Color(0.1, 0.2, 0.3),
    emissiveExposure: 1,
    directionalLights,
    positionalLights,
    hasEnvironment,
    fog,
    directionalShadowAtlas,
  };
  // The key picks the light passes, whose program declares the shadow rows the frame fills.
  specialiseSpatial(spatial, {
    fog,
    drawsDirectionalSoftShadows: false,
    holdsReflectionProbes: false,
    directionalLights,
  });
  writeSpatialBindings(spatial, scene);
  const value = (name: string) => (spatial.uniforms.get(name) as UniformNode<unknown>).value;
  const array = (name: string) => (spatial.uniforms.get(name) as { array: unknown[] }).array;
  const specialisation = (name: string) => spatial.specialisations.get(name)!.value;
  return { spatial, scene, camera, value, array, specialisation };
}

describe('writeSpatialBindings in a gl_compatibility project', () => {
  it("writes Godot's projection: y flipped, depth reversed but not remapped", () => {
    const { camera, value } = written([]);
    const projection = value('scene_data_block.data.projection_matrix') as THREE.Matrix4;
    const near = new THREE.Vector4(0, 0, -camera.near, 1).applyMatrix4(projection);
    const above = new THREE.Vector4(0, 1, -1, 1).applyMatrix4(projection);

    expect(near.z / near.w).toBeCloseTo(1);
    expect(above.y).toBeLessThan(0);
  });

  it('keeps each view matrix and both viewport sizes after the last scene write', () => {
    const { value } = written([]);
    const inverse = value('scene_data_block.data.inv_view_matrix') as THREE.Matrix4;
    const view = value('scene_data_block.data.view_matrix') as THREE.Matrix4;
    const main = value('scene_data_block.data.main_cam_inv_view_matrix') as THREE.Matrix4;
    expect(new THREE.Vector3().setFromMatrixPosition(inverse)).toEqual(new THREE.Vector3(0, 1, 3));
    expect(new THREE.Vector3().setFromMatrixPosition(view)).toEqual(new THREE.Vector3(0, -1, -3));
    expect(main).toEqual(inverse);
    expect(value('scene_data_block.data.viewport_size')).toEqual(new THREE.Vector2(128, 64));
    expect(value('scene_data_block.data.screen_pixel_size')).toEqual(new THREE.Vector2(1 / 128, 1 / 64));
  });

  it('writes the layers its camera shows', () => {
    installMaskHost(onTestFinished);
    const { spatial, scene, camera, value } = written([]);
    withMask(camera, 2);
    writeSpatialBindings(spatial, scene);
    expect(value('scene_data_block.data.camera_visible_layers')).toBe(2);
  });

  // rasterizer_scene_gles3.h:113
  it('writes every layer in a shadow draw', () => {
    installMaskHost(onTestFinished);
    const { spatial, scene, camera, value } = written([]);
    withMask(camera, 2);
    const shadowCast: ShadowCast = { atlasColour: 'bytes', paraboloidSide: 1, usesPancake: false };
    writeSpatialBindings(spatial, { ...scene, shadowCast });
    expect(value('scene_data_block.data.camera_visible_layers')).toBe(0xffffffff);
  });

  it("writes an Environment's ambient light", () => {
    const { value } = written([]);

    expect(value('scene_data_block.data.use_ambient_light')).toBe(true);
    expect(value('scene_data_block.data.ambient_light_color_energy')).toEqual(
      new THREE.Vector4(0.1, 0.2, 0.3, 1)
    );
  });

  it('lights no ambient with no Environment', () => {
    const { value } = written([], false);

    expect(value('scene_data_block.data.use_ambient_light')).toBe(false);
    expect(value('scene_data_block.data.ambient_light_color_energy')).toEqual(new THREE.Vector4(0, 0, 0, 0));
  });

  it("turns on an Environment's fog and writes its density", () => {
    const { value } = written([], true, FOG);

    expect(value('scene_data_block.data.fog_enabled')).toBe(true);
    expect(value('scene_data_block.data.fog_density')).toBe(0.3);
  });

  it.each([false, true])(
    'adds shadow rows for a later lit program without rewriting the scene (retry %s)',
    (retry) => {
      const view = new PassView();
      let reads = 0;
      const directionalLights = [SHADOWED_SUN, ORTHOGONAL_SUN];
      let fail = false;
      const scene = { ...view.scene, directionalLights };
      view.scene = {
        ...scene,
        get directionalShadowAtlas() {
          if (fail) throw new Error('The atlas is unavailable');
          return scene.directionalShadowAtlas;
        },
        get time() {
          return ++reads;
        },
      };
      const unlit = view.surface('shader_type spatial; render_mode unshaded;', 'gl_compatibility');
      const lit = () => {
        const spatial = view.surface(LIT, 'gl_compatibility');
        specialiseSpatial(spatial, {
          directionalLights,
          holdsReflectionProbes: false,
          drawsDirectionalSoftShadows: false,
        });
        spatial.material.customProgramCacheKey();
        return spatial;
      };
      const direct = lit();
      writeSpatialBindings(direct, scene);
      const surfaces = [lit(), lit()];
      view.render(() => {
        const first = view.draw(unlit);
        if (retry) {
          fail = true;
          expect(() => view.draw(surfaces[0]!)).toThrow('The atlas is unavailable');
          fail = false;
        }
        const rows = surfaces.map((spatial) => {
          expect(view.draw(spatial)).toBe(first);
          return view.bound(spatial, 'DirectionalShadows');
        });
        expect(rows[0]).toBe(rows[1]);
        expect(rows[0]!.words).toEqual(direct.blocks.get('DirectionalShadows')!.words().words);
      });
      expect(reads).toBe(1);
      expect(view.packedBlocks).toBe(4);
    }
  );

  it.each(['in the hook', 'before the upload', 'by direct specialisation', 'after a failed read'] as const)(
    'fills shadow rows declared %s without reading the scene again',
    (when) => {
      const view = new PassView();
      const spatial = view.surface(LIT, 'gl_compatibility');
      const reference = view.directSurface(LIT, 'gl_compatibility');
      const directionalLights = [SHADOWED_SUN, ORTHOGONAL_SUN];
      const scene = { ...view.scene, directionalLights };
      let reads = 0;
      let fail = false;
      view.scene = {
        ...scene,
        get positionalLights() {
          if (fail) throw new Error('The light list is unavailable');
          return scene.positionalLights;
        },
        get time() {
          reads++;
          return scene.time;
        },
      };
      function select(material: typeof spatial) {
        specialiseSpatial(material, {
          directionalLights,
          holdsReflectionProbes: false,
          drawsDirectionalSoftShadows: false,
        });
        material.material.customProgramCacheKey();
      }
      select(reference);
      writeSpatialBindings(reference, scene);
      const expected = reference.blocks.get('DirectionalShadows')!.words().words;
      expect(expected.some(Boolean)).toBe(true);
      expect(spatial.blocks.has('DirectionalShadows')).toBe(false);
      if (when === 'in the hook') {
        beforeEachDraw(spatial, () => {
          select(spatial);
          const rows = spatial.blocks.get('DirectionalShadows')!;
          expect(rows.words().words).toEqual(expected);
        });
      }
      view.render(() => {
        view.draw(spatial);
        if (when === 'before the upload') select(spatial);
        if (when === 'after a failed read') {
          fail = true;
          expect(() => select(spatial)).toThrow('The light list is unavailable');
          fail = false;
        }
        if (when === 'by direct specialisation') {
          copySpecialisations(reference, spatial);
          spatial.material.customProgramCacheKey();
        }
        const uploaded = view.bound(spatial, 'DirectionalShadows');
        expect(uploaded.words).toEqual(expected);
        for (const name of ['directional_shadow_index', 'directional_pass_1.shadow_matrix1']) {
          const direct = reference.uniforms.get(name) as UniformNode<unknown>;
          const active = spatial.uniforms.get(name) as UniformNode<unknown>;
          expect(active.value).toEqual(direct.value);
        }
        view.draw(spatial);
        expect(view.bound(spatial, 'DirectionalShadows').words).toEqual(expected);
        expect(view.packedBlocks).toBe(4);
        expect(reads).toBe(1);
      });
    }
  );

  it('publishes the whole shadow block to a reader that first takes its array during binding', () => {
    const view = new PassView();
    const spatial = view.surface(LIT, 'gl_compatibility');
    const reference = view.directSurface(LIT, 'gl_compatibility');
    const directionalLights = [SHADOWED_SUN, ORTHOGONAL_SUN];
    const scene = { ...view.scene, directionalLights };
    const field = 'DirectionalShadows.directional_shadows.fade_from';
    function fades(surface: TranspiledSpatial) {
      const member = surface.uniforms.get(field)!;
      if (!('array' in member)) throw new Error('Expected a shadow fade array');
      return member.array;
    }
    selectLights(reference, directionalLights);
    writeSpatialBindings(reference, scene);
    const expected = reference.blocks.get('DirectionalShadows')!.words().words;
    expect(fades(reference)).toContain(-SHADOW.fade.from);
    let retained: unknown[] | undefined;
    const fade = {
      from: SHADOW.fade.from,
      get to() {
        retained ??= fades(spatial);
        return SHADOW.fade.to;
      },
    };
    const sun = { ...SHADOWED_SUN, shadow: { ...SHADOW, fade } };
    view.scene = { ...scene, directionalLights: [sun, ORTHOGONAL_SUN] };
    beforeEachDraw(spatial, () => {
      expect(spatial.blocks.has('DirectionalShadows')).toBe(false);
      selectLights(spatial, directionalLights);
      expect(fades(spatial)).toBe(retained);
      expect(retained).toEqual(fades(reference));
    });
    view.render(() => {
      view.draw(spatial);
      expect(view.bound(spatial, 'DirectionalShadows').words).toEqual(expected);
      expect(view.packedBlocks).toBe(4);
    });
  });

  it('keeps a hook edit to shadow rows that a direct specialisation declares in that hook', () => {
    const view = new PassView();
    const spatial = view.surface(LIT, 'gl_compatibility');
    const directionalLights = [SHADOWED_SUN, ORTHOGONAL_SUN];
    view.scene = { ...view.scene, directionalLights };
    const { spatial: reference, array } = written(directionalLights);
    writeSpatialBindings(reference, view.scene);
    const field = 'DirectionalShadows.directional_shadows.fade_from';
    const fade = array(field);
    const slot = fade.indexOf(-SHADOW.fade.from);
    expect(slot).toBeGreaterThanOrEqual(0);
    const block = reference.blocks.get('DirectionalShadows')!;
    const normal = block.words().words.slice();
    fade[slot] = -50;
    const edited = block.words().words.slice();
    expect(edited).not.toEqual(normal);
    let first = true;
    beforeEachDraw(spatial, () => {
      if (!first) return;
      first = false;
      expect(spatial.blocks.has('DirectionalShadows')).toBe(false);
      copySpecialisations(reference, spatial);
      const member = spatial.uniforms.get(field)!;
      if (!('array' in member)) throw new Error('Expected a shadow fade array');
      expect(member.array[slot]).toBe(-SHADOW.fade.from);
      member.array[slot] = -50;
    });
    view.render(() => {
      view.draw(spatial);
      expect(view.bound(spatial, 'DirectionalShadows').words).toEqual(edited);
      view.draw(spatial);
      expect(view.bound(spatial, 'DirectionalShadows').words).toEqual(normal);
    });
  });

  it('keeps the light reader of the hook when a third sun adds uniforms', () => {
    const view = new PassView();
    const spatial = view.surface(LIT, 'gl_compatibility');
    const directionalLights = [SHADOWED_SUN, ORTHOGONAL_SUN, SHADOWED_SUN];
    view.scene = { ...view.scene, directionalLights, positionalLights: [OMNI] };
    selectLights(spatial, directionalLights.slice(0, 2));
    const lights = spatial.blocks.get('OmniLightData')!;
    const override = lights.sameLayout().words();
    const matrix = 'directional_pass_2.shadow_matrix1';
    expect(spatial.uniforms.has(matrix)).toBe(false);
    let first = true;
    beforeEachDraw(spatial, () => {
      if (!first) return;
      first = false;
      lights.readEachDraw(() => override);
      selectLights(spatial, directionalLights);
    });
    view.render(() => {
      view.draw(spatial);
      expect(spatial.uniforms.has(matrix)).toBe(true);
      expect(view.bound(spatial, 'OmniLightData')).toBe(override);
      view.draw(spatial);
      const normal = view.bound(spatial, 'OmniLightData');
      expect(normal).not.toBe(override);
      expect(normal.words.some(Boolean)).toBe(true);
    });
  });

  it('reads an in-place change to the light transform on the next render', () => {
    const view = new PassView();
    const spatial = view.surface(LIT, 'gl_compatibility');
    selectLights(spatial, []);
    const light = lightAt(1, 0, -3);
    view.scene.positionalLights = [light];
    const x = () =>
      view.render(() => {
        view.draw(spatial);
        return view.bound(spatial, 'OmniLightData').floats[0];
      });
    expect(x()).toBe(1);
    light.transform.setPosition(2, 0, -3);
    expect(x()).toBe(2);
  });

  it('keeps plain light arrays separate when a hook shortens one before a nested draw', () => {
    const outer = new PassView();
    const inner = new PassView();
    const spatial = outer.surface(LIT, 'gl_compatibility');
    specialiseSpatial(spatial, {
      directionalLights: [],
      holdsReflectionProbes: false,
      drawsDirectionalSoftShadows: false,
      heldLights: { omni: true, spot: true },
    });
    outer.scene.positionalLights = [
      lightAt(0, 0, -3, { isSpot: true, cullMask: 1 }),
      lightAt(0, 0, -3, { isSpot: true, cullMask: 2 }),
    ];
    outer.scene.pairedObject = {
      box: new THREE.Box3(new THREE.Vector3(-1, -1, -4), new THREE.Vector3(1, 1, -2)),
      layers: 1,
      lightsBefore: 0,
    };
    const omni = spatial.uniforms.get('omni_light_indices')!;
    const spot = spatial.uniforms.get('spot_light_indices')!;
    if (!('array' in omni && 'array' in spot)) throw new Error('Expected both light index arrays');
    beforeEachDraw(spatial, (draw) => {
      if (draw.scene !== outer.world) return;
      expect(spot.array[0]).toBe(1);
      omni.array.length = 0;
      const original = outer.scene;
      outer.scene = inner.scene;
      inner.render(() => inner.draw(spatial));
      outer.scene = original;
    });
    outer.render(() => {
      outer.draw(spatial);
      expect(spot.array[0]).toBe(1);
      expect(omni.array).toHaveLength(0);
    });
  });

  it('keeps the selected light and its reader when a nested draw throws', () => {
    const outer = new PassView();
    const inner = new PassView();
    const spatial = outer.surface(LIT, 'gl_compatibility');
    selectLights(spatial, []);
    outer.scene.positionalLights = [
      lightAt(1, 0, -3, { cullMask: 1 }),
      lightAt(2, 0, -3, { cullMask: 2 }),
      lightAt(3, 0, -3, { cullMask: 2 }),
    ];
    inner.scene.positionalLights = [lightAt(3, 0, -3)];
    outer.scene.pairedObject = {
      box: new THREE.Box3(new THREE.Vector3(-2, -2, -5), new THREE.Vector3(2, 2, -1)),
      layers: 1,
      lightsBefore: 0,
    };
    const lights = spatial.blocks.get('OmniLightData')!;
    const selected = spatial.uniforms.get('omni_light_indices')!;
    if (!('array' in selected)) throw new Error('Expected the indices of the lights');
    const replacement = lights.sameLayout().words();
    const failure = new Error('Stop the inner render');
    beforeEachDraw(spatial, (draw) => {
      if (draw.scene !== outer.world) return;
      expect(selected.array[0]).toBe(2);
      selected.array[0] = 1;
      lights.readEachDraw(() => replacement);
      const original = outer.scene;
      outer.scene = inner.scene;
      expect(() =>
        inner.render(() => {
          inner.draw(spatial);
          inner.draw(spatial);
          expect(selected.array[0]).toBe(0);
          expect(inner.bound(spatial, 'OmniLightData')).not.toBe(replacement);
          throw failure;
        })
      ).toThrow(failure);
      outer.scene = original;
      expect(selected.array[0]).toBe(1);
    });
    outer.render(() => {
      outer.draw(spatial);
      expect(outer.bound(spatial, 'OmniLightData')).toBe(replacement);
    });
  });

  it.each([false, true])('keeps the outer light rows after a nested draw (same material %s)', (same) => {
    const outer = new PassView();
    const inner = new PassView();
    const spatial = outer.surface(LIT, 'gl_compatibility');
    const other = same ? spatial : inner.surface(LIT, 'gl_compatibility');
    selectLights(spatial, []);
    if (!same) selectLights(other, []);
    outer.scene.positionalLights = [lightAt(1, 0, -3)];
    inner.scene.positionalLights = [lightAt(2, 0, -3)];
    const x = (view: PassView, material: typeof spatial) => view.bound(material, 'OmniLightData').floats[0];
    beforeEachDraw(spatial, (draw) => {
      if (draw.scene !== outer.world) return;
      expect(x(outer, spatial)).toBe(1);
      const original = outer.scene;
      outer.scene = inner.scene;
      inner.render(() => {
        inner.draw(other);
        expect(x(inner, other)).toBe(2);
      });
      outer.scene = original;
      expect(x(outer, spatial)).toBe(1);
    });
    outer.render(() => {
      outer.draw(spatial);
      expect(x(outer, spatial)).toBe(1);
    });
  });

  it.each(['none', 'before', 'copy', 'after'])(
    'keeps the outer shadow matrix across a nested draw (edit %s)',
    (when) => {
      const outer = new PassView();
      const inner = new PassView();
      const spatial = outer.surface(LIT, 'gl_compatibility');
      const directionalLights = [SHADOWED_SUN, ORTHOGONAL_SUN, SHADOWED_SUN];
      outer.scene = { ...outer.scene, directionalLights };
      inner.scene = { ...inner.scene, directionalLights };
      inner.scene.camera.position.x = 2;
      selectLights(spatial, directionalLights.slice(0, 2));
      const custom = new THREE.Matrix4().makeTranslation(3, 4, 5);
      const matrix = () => spatial.uniforms.get('directional_pass_1.shadow_matrix1') as UniformNode<'mat4'>;
      const expected = new THREE.Matrix4().makeScale(0.5, 0.25, -0.125).setPosition(0, 0.5, 0.5);
      beforeEachDraw(spatial, (draw) => {
        if (draw.scene !== outer.world) return;
        expect(matrix().value).toEqual(expected);
        if (when === 'before') matrix().value = custom;
        if (when === 'copy') matrix().value.copy(custom);
        const original = outer.scene;
        outer.scene = inner.scene;
        inner.render(() => {
          inner.draw(spatial);
          expect(matrix().value).toEqual(expected.clone().setPosition(1, 0.5, 0.5));
        });
        outer.scene = original;
        if (when === 'after') matrix().value = custom;
        selectLights(spatial, directionalLights);
      });
      outer.render(() => {
        outer.draw(spatial);
        expect(matrix().value).toEqual(when === 'none' ? expected : custom);
      });
    }
  );

  it.each(['copy', 'replace'] as const)(
    'fills the third sun matrix before a hook edit and restores it on the next draw (%s)',
    (mode) => {
      const view = new PassView();
      const spatial = view.surface(LIT, 'gl_compatibility');
      const lights = [SHADOWED_SUN, ORTHOGONAL_SUN];
      specialiseSpatial(spatial, {
        directionalLights: lights,
        holdsReflectionProbes: false,
        drawsDirectionalSoftShadows: false,
      });
      const split = new THREE.Matrix4().makeScale(2, 3, 4);
      let reads = 0;
      const third = {
        ...ORTHOGONAL_SUN,
        shadow: {
          ...ORTHOGONAL_SUN.shadow!,
          splitMatrix: () => {
            reads++;
            return split;
          },
        },
      };
      const directionalLights = [...lights, third];
      view.scene = { ...view.scene, directionalLights };
      const { spatial: reference } = written(directionalLights);
      const name = 'directional_pass_2.shadow_matrix1';
      // The camera is at the origin. Godot maps the split's depth to 1 - z.
      const expected = new THREE.Matrix4().makeScale(2, 3, -4).setPosition(0, 0, 1);
      const previous = () => spatial.uniforms.get('directional_pass_1.shadow_matrix1') as UniformNode<'mat4'>;
      const earlierEdit = new THREE.Matrix4().makeTranslation(4, 5, 6);
      const index = 'directional_shadow_index';
      const shadowIndex = () => spatial.uniforms.get(index) as UniformNode<'int'>;
      const edit = new THREE.Matrix4().makeTranslation(1, 2, 3);
      const matrix = () => spatial.uniforms.get(name) as UniformNode<'mat4'>;
      expect(expected).not.toEqual(edit);
      expect(spatial.uniforms.has(name)).toBe(false);
      let first = true;
      beforeEachDraw(spatial, () => {
        if (!first) return;
        first = false;
        previous().value = earlierEdit;
        shadowIndex().value = -1;
        copySpecialisations(reference, spatial);
        expect(matrix().value).toEqual(expected);
        if (mode === 'copy') matrix().value.copy(edit);
        else matrix().value = edit;
      });
      view.render(() => {
        reads = 0;
        view.draw(spatial);
        expect(matrix().value).toEqual(edit);
        expect(previous().value).toEqual(earlierEdit);
        expect(shadowIndex().value).toBe(-1);
        const firstReads = reads;
        expect(firstReads).toBeGreaterThan(0);
        view.draw(spatial);
        expect(matrix().value).toEqual(expected);
        expect(shadowIndex().value).toBe(7);
        const original = new THREE.Matrix4().makeScale(0.5, 0.25, -0.125).setPosition(0, 0.5, 0.5);
        expect(previous().value).toEqual(original);
        expect(earlierEdit).toEqual(new THREE.Matrix4().makeTranslation(4, 5, 6));
        expect(edit).toEqual(new THREE.Matrix4().makeTranslation(1, 2, 3));
        expect(reads).toBe(firstReads);
      });
    }
  );

  it('clears and restores retained light and shadow rows as a host removes suns', () => {
    const { spatial, scene, array } = written([SUN, SHADOWED_SUN]);
    const energy = array('DirectionalLights.directional_lights.energy');
    const fade = array('DirectionalShadows.directional_shadows.fade_from');
    const lit = [...energy];
    const shadow = [...fade];
    expect(lit).toContain(SHADOWED_SUN.energy * Math.PI);
    expect(shadow).toContain(-SHADOW.fade.from);

    writeSpatialBindings(spatial, { ...scene, directionalLights: [SUN] });
    expect(energy).toContain(SUN.energy * Math.PI);
    expect(energy).not.toContain(SHADOWED_SUN.energy * Math.PI);
    expect(fade).toEqual(shadow.map(() => 0));

    const dark = { ...scene, directionalLights: [] };
    writeSpatialBindings(spatial, dark);
    expect(energy).toEqual(lit.map(() => 0));
    energy.fill(7);
    fade.fill(-10);
    writeSpatialBindings(spatial, dark);
    expect(energy).toEqual(lit.map(() => 0));
    expect(fade).toEqual(shadow.map(() => 0));

    writeSpatialBindings(spatial, scene);
    expect(energy).toEqual(lit);
    expect(fade).toEqual(shadow);
  });

  it('puts a sun without a shadow in the first slot and a shadowed sun in the last', () => {
    const { array } = written([SHADOWED_SUN, SUN]);
    const energies = array('DirectionalLights.directional_lights.energy');

    expect(energies[0]).toBeCloseTo(2 * Math.PI);
    expect(energies[7]).toBeCloseTo(3 * Math.PI);
    expect(energies.slice(1, 7)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("counts only the suns without a shadow in the base pass's loop", () => {
    const { value } = written([SHADOWED_SUN, SUN]);

    expect(value('scene_data_block.data.directional_light_count')).toBe(1);
    expect(value('scene_data_block.data.directional_shadow_count')).toBe(1);
  });

  it('writes the bake mode above the enabled bit', () => {
    const { array } = written([SUN]);
    expect(array('DirectionalLights.directional_lights.enabled_bake_mode')[0]).toBe(4);
  });

  it("writes a shadowed sun's opacity, split ends and fade in its slot", () => {
    const { array } = written([SHADOWED_SUN]);
    const row = (member: string) => array(`DirectionalShadows.directional_shadows.${member}`)[7];

    expect(array('DirectionalLights.directional_lights.shadow_opacity')[7]).toBe(0.75);
    expect(row('shadow_split_offsets')).toEqual(new THREE.Vector4(10, 25, 60, 100));
    expect([row('fade_from'), row('fade_to')]).toEqual([-80, -100]);
  });

  it("writes the texel size of Godot's default atlas when the scene gives no atlas", () => {
    const { array } = written([SHADOWED_SUN]);

    expect(array('DirectionalShadows.directional_shadows.shadow_atlas_pixel_size')[7]).toBe(1 / 4096);
  });

  it('writes the texel size of the atlas the project sizes, here 1024 (rasterizer_scene_gles3.cpp:1753)', () => {
    const atlas = { depth: new THREE.DepthTexture(1024, 1024), colour: new THREE.Texture({ width: 1024 }) };
    const { array } = written([SHADOWED_SUN], true, undefined, [], atlas);

    expect(array('DirectionalShadows.directional_shadows.shadow_atlas_pixel_size')[7]).toBe(1 / 1024);
  });

  it('turns on the first light pass with four blended splits for the first shadowed sun', () => {
    const { specialisation } = written([SHADOWED_SUN]);
    const additive = 1;
    const pssm4 = 4;
    const blend = 8;

    expect(specialisation('directional_pass_0')).toBe(additive | pssm4 | blend);
    expect(specialisation('directional_pass_1')).toBe(0);
  });

  it('gives a second shadowed sun a light pass of its own, with no splits for an orthogonal shadow', () => {
    const { specialisation } = written([SHADOWED_SUN, ORTHOGONAL_SUN]);
    expect(specialisation('directional_pass_1')).toBe(1);
  });

  it("writes a later pass's split matrix in its own uniform, from its sun's slot", () => {
    const { value, array } = written([SHADOWED_SUN, ORTHOGONAL_SUN]);
    const ownMatrix = value('directional_pass_1.shadow_matrix1') as THREE.Matrix4;
    const rowMatrix = array('DirectionalShadows.directional_shadows.shadow_matrix1')[6] as THREE.Matrix4;

    expect(ownMatrix.elements).toEqual(rowMatrix.elements);
  });

  it('gives the draw one omni row and an omni_light_count of 1', () => {
    const { spatial, value, array } = written([], true, undefined, [OMNI]);
    const { floats, ints } = spatial.blocks.get('OmniLightData')!.node.wordsOf({} as NodeFrame)!;

    expect(value('omni_light_count')).toBe(1);
    expect(array('omni_light_indices')[0]).toBe(0);
    expect(value('spot_light_count')).toBe(0);
    // View space: the camera stands at (0, 1, 3).
    expect([...floats.slice(0, 4)]).toEqual([1, 1, -3, 1 / 4]);
    expect([...floats.slice(8, 12)].map((lane) => lane / Math.PI)).toEqual([
      expect.closeTo(2),
      expect.closeTo(1),
      expect.closeTo(0.5),
      expect.closeTo(1.5 / Math.PI),
    ]);
    expect([floats[7], floats[14], ints[19]]).toEqual([0.25, 1.5, 2]);
  });

  it('turns every light pass off with no shadowed sun', () => {
    const { specialisation } = written([SUN]);
    expect(specialisation('directional_pass_0')).toBe(0);
  });
});

describe("a gl_compatibility program's sky radiance", () => {
  const radianceCube = new THREE.WebGLCubeRenderTarget(4).texture;
  const SKY: SceneSky = {
    layers: new THREE.DataArrayTexture(),
    layerEnergies: [1],
    pixelSize: 1 / 256,
    borderSize: 0,
    worldToSky: new THREE.Matrix3().makeRotation(0.5),
    energyMultiplier: 1,
    ambientContribution: 0.25,
    isAmbientSource: true,
    isReflected: true,
    radianceCube,
  };

  it.each([false, true])('limits a sky override to its draw (late declaration %s)', (late) => {
    const view = new PassView();
    const spatial = view.surface(LIT, 'gl_compatibility');
    const directionalLights = [SHADOWED_SUN, ORTHOGONAL_SUN, SHADOWED_SUN];
    let reads = 0;
    const sky = {
      ...SKY,
      get radianceCube() {
        reads++;
        return radianceCube;
      },
    };
    view.scene = { ...view.scene, directionalLights, sky };
    selectLights(spatial, directionalLights.slice(0, 2));
    const sampler = spatial.textures.get('radiance_map')!;
    const custom = new THREE.CubeTexture();
    let first = true;
    beforeEachDraw(spatial, () => {
      if (!first) return;
      first = false;
      expect(sampler.value).toBe(radianceCube);
      sampler.value = custom;
      if (late) selectLights(spatial, directionalLights);
    });
    view.render(() => {
      view.draw(spatial);
      expect(spatial.uniforms.has('directional_pass_2.shadow_matrix1')).toBe(late);
      expect(sampler.value).toBe(custom);
      view.draw(spatial);
      expect(sampler.value).toBe(radianceCube);
      expect(reads).toBe(1);
    });
  });

  function writtenUnder(sky: SceneSky | undefined) {
    const spatial = transpileSpatial(LIT, { renderingMethod: 'gl_compatibility' });
    const camera = new THREE.PerspectiveCamera(75, 2, 0.05, 4000);
    camera.position.set(0, 1, 3);
    camera.lookAt(1, 0, 0);
    const render = {
      drawsDirectionalSoftShadows: false,
      directionalLights: [],
      holdsReflectionProbes: false,
      ...(sky && { sky }),
    };
    specialiseSpatial(spatial, render);
    writeSpatialBindings(spatial, {
      camera,
      width: 128,
      height: 64,
      time: 0,
      ambientLight: new THREE.Color(0.1, 0.2, 0.3),
      emissiveExposure: 1,
      holdsReflectionProbes: false,
      directionalLights: [],
      hasEnvironment: true,
      ...(sky && { sky }),
    });
    const value = (name: string) => (spatial.uniforms.get(name) as UniformNode<unknown>).value;
    return { spatial, camera, value };
  }

  it("reads the sky's cube under USE_RADIANCE_MAP, as rasterizer_scene_gles3.cpp:3087-3090 binds it", () => {
    const { spatial } = writtenUnder(SKY);

    expect(spatial.specialisations.get('use_radiance_map')!.value).toBe(true);
    expect(spatial.textures.get('radiance_map')!.value).toBe(radianceCube);
    expect(generatedMaterialProgram(spatial.material).fragment).toMatch(/uniform samplerCube /);
  });

  it('reads no cube with no sky, as Godot binds a black one (edge case)', () => {
    const { spatial } = writtenUnder(undefined);

    expect(spatial.specialisations.get('use_radiance_map')!.value).toBe(false);
    expect(generatedMaterialProgram(spatial.material).fragment).not.toMatch(/uniform samplerCube /);
  });

  it("writes the sky's ambient and reflection flags and its share (rasterizer_scene_gles3.cpp:1571-1603)", () => {
    const { value } = writtenUnder(SKY);

    expect([
      value('scene_data_block.data.use_ambient_cubemap'),
      value('scene_data_block.data.use_reflection_cubemap'),
      value('scene_data_block.data.ambient_color_sky_mix'),
    ]).toEqual([true, true, 0.25]);
  });

  it('turns camera space into sky space, as rasterizer_scene_gles3.cpp:1591-1593 writes it', () => {
    const { value, camera } = writtenUnder(SKY);
    const basis = SKY.worldToSky.clone().multiply(new THREE.Matrix3().setFromMatrix4(camera.matrixWorld));
    // The template holds the `mat3x4` as a `mat4` padded with zeros.
    const expected = new THREE.Matrix4().setFromMatrix3(basis);
    expected.elements[15] = 0;

    expect((value('scene_data_block.data.radiance_inverse_xform') as THREE.Matrix4).elements).toEqual(
      expected.elements
    );
  });
});
