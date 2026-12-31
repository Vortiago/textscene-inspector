import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_LIGHTMAPS } from '../../godot/rendering/forwardClustered.js';
import { withGodotAttributes } from './meshAttributes.js';
import { positionalLightWords } from './positionalLights.js';
import { boundSceneElements, showSceneElements } from './sceneElements.js';
import { sampledTextures } from '../generatedShader.testkit.js';
import { FrameRowStore } from '../template/rowStore.js';
import { RowBlock } from '../template/rowBlock.js';
import { LIT_BUILDS_TIMEOUT_MS } from './textureUnitFit.testkit.js';
import { decalAt } from './decalOrder.testkit.js';
import { lightAt } from './positionalLights.testkit.js';
import { frameOf } from './sceneFeatures.testkit.js';
import { beforeEachDraw, writeSpatialBindings } from './spatialBindings.js';
import { PassView } from '../../testing/spatialPass.testkit.js';
import { collectGarbage } from '../../utils/collectGarbage.testkit.js';
import { normalRoughnessDrawOf } from '../pipeline/normalRoughnessDraws.js';

describe('the elements of a nested spatial draw', () => {
  it.each(['depth', 'colour'])(
    'keeps the middle view when the innermost %s draw uses only the outer material',
    (kind) => {
      const outer = new PassView();
      const middle = new PassView();
      const inner = new PassView();
      const a = outer.directSurface();
      const b = middle.surface();
      const material = kind === 'depth' ? normalRoughnessDrawOf(a.material)!.material : a.material;
      const here = lightAt(1, 0, -4);
      const there = lightAt(3, 0, -4);
      outer.scene.positionalLights = [here];
      middle.scene.positionalLights = [there];
      inner.scene.positionalLights = [lightAt(5, 0, -5)];
      inner.scene.drawsColour = kind === 'colour';
      beforeEachDraw(a, ({ scene }) => {
        if (scene === inner.world) return writeSpatialBindings(a, inner.scene);
        writeSpatialBindings(a, outer.scene);
        middle.render(() => middle.draw(b));
        expect(boundSceneElements().lights.omniLights).toEqual([here]);
      });
      beforeEachDraw(b, () => {
        expect(boundSceneElements().lights.omniLights).toEqual([there]);
        const words = boundSceneElements().lights.omni.slice();
        inner.render(() => inner.draw(a, material));
        expect(boundSceneElements().lights.omniLights).toEqual([there]);
        expect(boundSceneElements().lights.omni).toEqual(words);
      });
      outer.render(() => outer.draw(a));
    }
  );

  it.each(['depth', 'colour'])('keeps per-draw lightmap edits through a nested %s pass', (kind) => {
    const outer = new PassView();
    const inner = new PassView();
    const surface = outer.directSurface();
    const material = kind === 'depth' ? normalRoughnessDrawOf(surface.material)!.material : surface.material;
    const lightmap = new THREE.DataArrayTexture();
    const shadowmask = new THREE.DataArrayTexture();
    const customLight = new THREE.DataArrayTexture();
    const customMask = new THREE.DataArrayTexture();
    outer.scene.drawnLightmap = { lightmap, shadowmask };
    inner.scene.drawsColour = kind === 'colour';
    const light = surface.textures.get('lightmap_textures[0]')!;
    const mask = surface.textures.get(`lightmap_textures[${MAX_LIGHTMAPS}]`)!;
    let draws = 0;
    beforeEachDraw(surface, ({ scene }) => {
      if (scene === inner.world) return writeSpatialBindings(surface, inner.scene);
      writeSpatialBindings(surface, outer.scene);
      expect(light.value).toBe(lightmap);
      expect(mask.value).toBe(shadowmask);
      if (++draws > 1) return;
      light.value = customLight;
      mask.value = customMask;
      inner.render(() => inner.draw(surface, material));
      expect(light.value).toBe(customLight);
      expect(mask.value).toBe(customMask);
    });
    outer.render(() => {
      outer.draw(surface);
      outer.draw(surface);
    });
    expect(draws).toBe(2);
  });

  it.each(['draw', 'direct write', 'failed draw'])(
    'releases the sources of a discarded nested %s',
    async (mode) => {
      const outer = new PassView();
      const inner = new PassView();
      const surface = outer.directSurface();
      beforeEachDraw(surface, ({ scene }) =>
        writeSpatialBindings(surface, scene === inner.world ? inner.scene : outer.scene)
      );
      const failure = new Error('The nested render stopped');
      function render() {
        const light = lightAt(3, 0, -4);
        const decal = decalAt(-4);
        const decals = { sources: [decal], atlas: new THREE.Texture(), linearAtlas: new THREE.Texture() };
        const captures = new Uint32Array(16);
        inner.scene = frameOf({ positionalLights: [light], decals, lightmapCaptures: captures });
        const held = [
          new WeakRef(light),
          new WeakRef(decals),
          new WeakRef(decal),
          new WeakRef(decal.matrixWorld),
          new WeakRef(captures),
        ];
        if (mode === 'direct write') {
          const source = lightAt(0, 0, -4);
          outer.scene.positionalLights = [
            {
              ...source,
              get color() {
                showSceneElements(new Map(), inner.scene);
                return source.color;
              },
            },
          ];
          writeSpatialBindings(surface, outer.scene);
        } else {
          outer.render(() => {
            outer.draw(surface);
            const draw = () =>
              inner.render(() => {
                inner.draw(surface);
                if (mode === 'failed draw') throw failure;
              });
            if (mode === 'failed draw') expect(draw).toThrow(failure);
            else draw();
          });
        }
        return { held, atlas: new WeakRef(decals.atlas) };
      }
      const { held, atlas } = render();
      inner.scene = frameOf();
      outer.scene = frameOf();
      // A later colour draw can also clear a nested slot. Check the sources before that draw.
      await collectGarbage(held);
      for (const source of held) expect(source.deref()).toBeUndefined();
      // The last material keeps the atlas until its next draw.
      outer.render(() => outer.draw(surface));
      await collectGarbage([atlas]);
      expect(atlas.deref()).toBeUndefined();
    }
  );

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
});
