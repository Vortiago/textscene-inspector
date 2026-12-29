import { Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { PassView } from '../../testing/spatialPass.testkit.js';
import { PassTextures } from '../uniforms/passTextures.js';
import { restoreAfterNestedDraw } from './nestedMaterial.js';
import { beforeEachDraw, writeSpatialBindings } from './spatialBindings.js';

describe('restoreAfterNestedDraw', () => {
  it('restores both materials even if the first texture reader throws during restoration', () => {
    const outer = new PassView();
    const middle = new PassView();
    const inner = new PassView();
    const source = `shader_type spatial;
uniform sampler2D screen : hint_screen_texture, filter_nearest;
void fragment() { ALBEDO = texture(screen, SCREEN_UV).rgb; }`;
    const a = outer.directSurface(source);
    const b = middle.directSurface(source);
    const screenA = a.parameters.get('screen')!.textureNodes![0]!;
    const screenB = b.parameters.get('screen')!.textureNodes![0]!;
    const first = new Texture();
    const second = new Texture();
    const last = new Texture();
    const failure = new Error('The middle screen was released');
    let released = false;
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
    beforeEachDraw(a, ({ scene }) => {
      if (scene === inner.world) return writeSpatialBindings(a, inner.scene);
      writeSpatialBindings(a, outer.scene);
      middle.render(() => middle.draw(b));
    });
    beforeEachDraw(b, ({ scene }) => {
      if (scene === inner.world) return writeSpatialBindings(b, inner.scene);
      writeSpatialBindings(b, middle.scene);
      const render = () =>
        inner.render(() => {
          inner.draw(a);
          inner.draw(b);
          expect(screenA.value).toBe(last);
          expect(screenB.value).toBe(last);
          released = true;
        });
      expect(render).toThrow(failure);
      released = false;
      expect(screenB.value).toBe(second);
      expect(screenA.value).toBe(first);
    });
    outer.render(() => outer.draw(a));
    const next = new Texture();
    screenA.value = next;
    inner.render(() => {});
    expect(screenA.value).toBe(next);
  });

  it.each(['one draw', 'two draws', 'a failed draw'])(
    'restores the outer sampler before the hook resumes after %s',
    (caseName) => {
      const outer = new PassView();
      const inner = new PassView();
      const material = outer.surface(`shader_type spatial;
uniform sampler2D paint;
void fragment() { ALBEDO = texture(paint, UV).rgb; }`);
      const paint = material.parameters.get('paint')!.textureNodes![0]!;
      const textures = new PassTextures();
      textures.bind(paint, new Texture());
      restoreAfterNestedDraw(material, textures);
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
