import { Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { PassView } from '../../testing/spatialPass.testkit.js';
import { PassTextures } from '../uniforms/passTextures.js';
import { restoreAfterNestedDraw } from './nestedMaterial.js';
import { beforeEachDraw } from './spatialBindings.js';

describe('restoreAfterNestedDraw', () => {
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
