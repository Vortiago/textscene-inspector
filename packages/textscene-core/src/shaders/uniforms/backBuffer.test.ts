import { Texture } from 'three';
import { NodeFrame } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { PassView } from '../../testing/spatialPass.testkit.js';
import { backBufferHintsOf } from './backBuffer.js';

const SOURCE = `shader_type spatial;
uniform sampler2D picture;
uniform sampler2D screen : hint_screen_texture, filter_linear_mipmap_anisotropic, repeat_disable;
uniform sampler2D depth : hint_depth_texture;
uniform sampler2D normal : hint_normal_roughness_texture;
void fragment() {
  ALBEDO = texture(picture, UV).rgb + texture(screen, SCREEN_UV).rgb;
  ALBEDO += texture(depth, SCREEN_UV).rgb + texture(normal, SCREEN_UV).rgb;
}`;

describe('backBufferHintsOf', () => {
  it('keeps the three buffer bindings separate from a material texture', () => {
    const { parameters } = new PassView().directSurface(SOURCE);
    const bindings = backBufferHintsOf(parameters);
    expect(bindings).toHaveLength(3);
    for (const name of ['screen', 'depth', 'normal']) expect(bindings).toContain(parameters.get(name));
    expect(backBufferHintsOf(parameters)).toBe(bindings);
  });

  it('follows the outer live source after a failed read in an inner view', () => {
    const { parameters } = new PassView().directSurface(SOURCE);
    const screen = backBufferHintsOf(parameters).find((item) => item.hint === 'hint_screen_texture')!;
    const live = { texture: new Texture() };
    screen.bindEachRender(live);
    screen.leaveDraw();
    try {
      const missing = {
        get texture(): Texture {
          throw new Error('The nested screen is unavailable');
        },
      };
      expect(() => screen.bindEachRender(missing)).toThrow('The nested screen is unavailable');
    } finally {
      screen.returnToDraw();
    }
    live.texture = new Texture();
    const sampler = screen.value;
    sampler.update(new NodeFrame());
    expect(sampler.value).toBe(live.texture);
  });

  it('keeps no hints for a shader that reads only a material texture', () => {
    const { parameters } = new PassView().directSurface(`shader_type spatial;
uniform sampler2D picture;
void fragment() { ALBEDO = texture(picture, UV).rgb; }`);
    expect(backBufferHintsOf(parameters)).toHaveLength(0);
  });
});
