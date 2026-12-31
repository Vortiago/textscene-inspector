import { PlaneGeometry, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { PassView } from '../../testing/spatialPass.testkit.js';
import { StatePerRender } from '../pipeline/statePerRender.js';
import { PassTextures } from '../uniforms/passTextures.js';
import { sampledTextures } from '../generatedShader.testkit.js';
import { FrameRowStore } from '../template/rowStore.js';
import { RowBlock } from '../template/rowBlock.js';
import { withGodotAttributes } from './meshAttributes.js';
import { lightAt } from './positionalLights.testkit.js';
import { showSceneElements } from './sceneElements.js';
import { LIT_BUILDS_TIMEOUT_MS } from './textureUnitFit.testkit.js';
import { restoreAfterNestedDraw } from './nestedMaterial.js';
import { beforeEachDraw, writeSpatialBindings } from './spatialBindings.js';

describe('restoreAfterNestedDraw', () => {
  it.each(['first bind', 'live update', 'block upload', 'node update', 'node update on another renderer'])(
    'keeps the outer samplers when a live screen read renders the same shader during a %s',
    (when) => {
      const outer = new PassView();
      const inner = when === 'live update' || when === 'node update' ? outer : new PassView();
      const spatial = outer.directSurface(`shader_type spatial;
render_mode unshaded;
uniform sampler2D screen : hint_screen_texture, filter_nearest;
uniform sampler2D clamped : hint_screen_texture, filter_linear_mipmap_anisotropic, repeat_disable;
void fragment() { ALBEDO = texture(screen, SCREEN_UV).rgb + texture(clamped, SCREEN_UV).rgb; }`);
      const screen = spatial.parameters.get('screen')!.textureNodes![0]!;
      const twin = spatial.parameters.get('clamped')!.textureNodes![0]!;
      const original = new Texture();
      const inside = new Texture();
      const empty = { texture: null };
      let live = new Texture();
      let reads = 0;
      let interrupt = false;
      let draws = 0;
      let nested = 0;
      let drawingInner = false;
      const other = {
        ...inner.scene,
        backBuffers: { color: inside, depth: null, normalRoughness: null },
      };
      beforeEachDraw(spatial, () => {
        if (drawingInner) return writeSpatialBindings(spatial, other);
        draws++;
        writeSpatialBindings(spatial, outer.scene);
      });
      function drawInner() {
        drawingInner = true;
        inner.render(() => {
          inner.draw(spatial);
          expect(screen.value).toBe(inside);
          expect(twin.value).toBe(inside);
        });
        drawingInner = false;
      }
      const color = {
        get texture() {
          reads++;
          if (interrupt) {
            interrupt = false;
            nested++;
            drawInner();
            expect(screen.value).toBe(original);
          }
          return live;
        },
      };
      outer.scene.backBuffers = {
        color: original,
        depth: null,
        normalRoughness: null,
        clamped: { color, depth: empty, normalRoughness: empty },
      };
      outer.render(() => {
        if (when !== 'first bind') outer.draw(spatial);
        if (when === 'block upload') drawInner();
        interrupt = true;
        if (when === 'block upload') outer.bound(spatial, 'scene_data_block');
        else if (when === 'node update' || when === 'node update on another renderer')
          twin.update(outer.frame);
        else outer.draw(spatial);
        expect(nested).toBe(1);
        expect(reads).toBe(when === 'first bind' ? 1 : 2);
        expect(screen.value).toBe(original);
        expect(twin.value).toBe(live);

        live = new Texture();
        twin.update(outer.frame);
        expect(twin.value).toBe(live);
        screen.value = new Texture();
        live = new Texture();
        outer.draw(spatial);
        expect(screen.value).toBe(original);
        expect(twin.value).toBe(live);
        expect(draws).toBe(when === 'live update' ? 3 : 2);
      });
    }
  );

  it(
    'restores both materials even if the first texture reader throws during restoration',
    () => {
      const outer = new PassView();
      const middle = new PassView();
      const inner = new PassView();
      const source = `shader_type spatial;
uniform sampler2D screen : hint_screen_texture, filter_nearest;
void fragment() { ALBEDO = texture(screen, SCREEN_UV).rgb; }`;
      const a = outer.directSurface(source);
      const b = middle.directSurface(source);
      middle.scene.time = 7;
      middle.scene.positionalLights = [lightAt(1, 0, -4)];
      inner.scene.positionalLights = [lightAt(4, 0, -4)];
      const reference = middle.directSurface(source);
      const screenA = a.parameters.get('screen')!.textureNodes![0]!;
      const screenB = b.parameters.get('screen')!.textureNodes![0]!;
      const first = new Texture();
      const second = new Texture();
      const last = new Texture();
      const failure = new Error('The middle screen was released');
      let released = false;
      let nextDraw = false;
      outer.scene.backBuffers = { color: first, depth: null, normalRoughness: null };
      middle.scene.backBuffers = {
        get color() {
          if (released) throw failure;
          return second;
        },
        depth: null,
        normalRoughness: null,
      };
      inner.scene.backBuffers = { color: last, depth: null, normalRoughness: null };
      writeSpatialBindings(reference, middle.scene);
      const expected = reference.blocks.get('scene_data_block')!.words().words.slice();
      beforeEachDraw(a, ({ scene }) => {
        if (scene === inner.world) return writeSpatialBindings(a, inner.scene);
        writeSpatialBindings(a, outer.scene);
        middle.render(() => {
          const restored = middle.draw(b);
          expect(restored.words).toEqual(expected);
          nextDraw = true;
          screenB.value = last;
          middle.draw(b);
          expect(screenB.value).toBe(second);
        });
      });
      beforeEachDraw(b, ({ scene }) => {
        if (scene === inner.world) return writeSpatialBindings(b, inner.scene);
        writeSpatialBindings(b, middle.scene);
        if (nextDraw) return;
        const fog = new FrameRowStore();
        const cluster = new RowBlock([], 'std430', () => undefined, fog);
        showSceneElements(new Map([['cluster_buffer', cluster]]), middle.scene);
        const geometry = withGodotAttributes(new PlaneGeometry());
        const sampled = sampledTextures(b.material, 'fragment', 'texelFetch', geometry);
        const rows = sampled.find((node) => node.value === fog.node.value);
        expect(rows).toBeDefined();
        const render = () =>
          inner.render(() => {
            inner.draw(a);
            inner.draw(b);
            expect(rows!.value).not.toBe(fog.node.value);
            expect(screenA.value).toBe(last);
            expect(screenB.value).toBe(last);
            released = true;
          });
        expect(render).toThrow(failure);
        released = false;
        expect(rows!.value === fog.node.value).toBe(true);
        expect(screenB.value).toBe(second);
        expect(screenA.value).toBe(first);
      });
      outer.render(() => outer.draw(a));
      const next = new Texture();
      screenA.value = next;
      inner.render(() => {});
      expect(screenA.value).toBe(next);
    },
    LIT_BUILDS_TIMEOUT_MS
  );

  it.each(['one draw', 'two draws', 'a failed draw'])("restores the host's sampler after %s", (mode) => {
    const outer = new PassView();
    const inner = new PassView();
    const spatial = outer.directSurface(`shader_type spatial;
uniform sampler2D paint;
void fragment() { ALBEDO = texture(paint, UV).rgb; }`);
    const paint = spatial.parameters.get('paint')!.textureNodes![0]!;
    const inputs = new StatePerRender(() => ({ current: null, textures: new PassTextures() }));
    restoreAfterNestedDraw(spatial, inputs);
    const original = new Texture();
    const inside = new Texture();
    const error = new Error('The nested draw failed');
    beforeEachDraw(spatial, ({ scene }) => {
      const { textures } = inputs.now();
      if (scene === inner.world) {
        textures.bind(paint, inside);
        expect(paint.value).toBe(inside);
        if (mode === 'a failed draw') throw error;
        return;
      }
      textures.bind(paint, original);
      const draw = () =>
        inner.render(() => {
          inner.draw(spatial);
          if (mode === 'two draws') inner.draw(spatial);
        });
      if (mode === 'a failed draw') expect(draw).toThrow(error);
      else draw();
      expect(paint.value).toBe(original);
      paint.value = inside;
      textures.restore();
      expect(paint.value).toBe(original);
    });
    outer.render(() => outer.draw(spatial));
  });

  it.each(['one draw', 'two draws', 'a failed draw'])(
    'restores the outer sampler before the hook resumes after %s',
    (caseName) => {
      const outer = new PassView();
      const inner = new PassView();
      const material = outer.surface(`shader_type spatial;
uniform sampler2D paint : hint_screen_texture, filter_nearest;
void fragment() { ALBEDO = texture(paint, SCREEN_UV).rgb; }`);
      const paint = material.parameters.get('paint')!.textureNodes![0]!;
      const brush = new Texture();
      const first = new Texture();
      const second = new Texture();
      const failure = new Error('Inner view failed');
      let draws = 0;
      beforeEachDraw(material, ({ scene }) => {
        if (scene === inner.world) {
          paint.value = ++draws === 1 ? first : second;
          if (caseName === 'a failed draw') throw failure;
          return;
        }
        paint.value = brush;
        const nested = () =>
          inner.render(() => {
            inner.draw(material);
            expect(paint.value).toBe(first);
            if (caseName === 'two draws') {
              inner.draw(material);
              expect(paint.value).toBe(second);
            }
          });
        if (caseName === 'a failed draw') expect(nested).toThrow(failure);
        else nested();
        expect(paint.value).toBe(brush);
      });
      outer.render(() => outer.draw(material));
      expect(draws).toBe(caseName === 'two draws' ? 2 : 1);
      expect(paint.value).toBe(brush);
    }
  );
});
