import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { TextureNode } from 'three/webgpu';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { transpileCanvasItem, type TranspiledCanvasItem } from './transpileCanvas.js';
import { CANVAS_GROUP_SHADER, CLIP_CHILDREN_SHADER } from '../../godot/rendering/defaultCanvasShader.js';

/** The texture node the screen uniform of `item` reads. */
const screenNodeOf = (item: TranspiledCanvasItem) =>
  (item.parameters.get('screen_texture') as unknown as { value: TextureNode }).value;

describe('a canvas_item hint_screen_texture uniform', () => {
  it('is refused with the issue that copies the screen while nothing binds one', () => {
    expect(() => transpileCanvasItem(CANVAS_GROUP_SHADER)).toThrow(
      new ShadingLanguageError(
        "'hint_screen_texture' is not transpiled yet (#1524)",
        { file: '', line: 7, column: 1 },
        '#1524'
      )
    );
  });

  it.each([
    ['canvas group', CANVAS_GROUP_SHADER],
    ['clip children', CLIP_CHILDREN_SHADER],
  ])("reads the texture the draw binds in Godot's default %s shader", (_name, shader) => {
    const item = transpileCanvasItem(shader, { bindsScreenTexture: true });
    const buffer = new THREE.Texture();

    item.bindScreenTexture(buffer);

    expect(screenNodeOf(item).value).toBe(buffer);
  });

  it('reads at the UV the shader gives, with no texture matrix three updates each draw', () => {
    const item = transpileCanvasItem(CANVAS_GROUP_SHADER, { bindsScreenTexture: true });

    expect(screenNodeOf(item).updateMatrix).toBe(false);
  });

  it("reads Godot's white default while no texture is bound", () => {
    const item = transpileCanvasItem(CANVAS_GROUP_SHADER, { bindsScreenTexture: true });
    item.bindScreenTexture(new THREE.Texture());

    item.bindScreenTexture(null);

    const white = screenNodeOf(item).value as THREE.DataTexture;
    expect([...white.image.data!.slice(0, 4)]).toEqual([255, 255, 255, 255]);
  });

  it('takes no value from the material, as Godot skips the uniform', () => {
    const item = transpileCanvasItem(CANVAS_GROUP_SHADER, { bindsScreenTexture: true });
    const buffer = new THREE.Texture();
    item.bindScreenTexture(buffer);

    item.parameters.get('screen_texture')!.set(new THREE.Texture());

    expect(screenNodeOf(item).value).toBe(buffer);
  });
});

/** A shader whose screen uniform carries `hints`. */
const readingWith = (hints: string) =>
  `shader_type canvas_item;\nuniform sampler2D screen_texture : hint_screen_texture${hints};\nvoid fragment() {\n\tCOLOR = texture(screen_texture, SCREEN_UV);\n}\n`;

describe("a hint_screen_texture uniform's filter and repeat", () => {
  it.each([
    ['', { isNearest: false, repeats: false, readsLevels: false, picksNearestLevel: false, anisotropy: 1 }],
    [
      ', filter_nearest, repeat_enable',
      { isNearest: true, repeats: true, readsLevels: false, picksNearestLevel: false, anisotropy: 1 },
    ],
    [
      ', filter_nearest_mipmap',
      { isNearest: true, repeats: false, readsLevels: true, picksNearestLevel: false, anisotropy: 1 },
    ],
    [
      ', filter_linear_mipmap_anisotropic, repeat_enable',
      { isNearest: false, repeats: true, readsLevels: true, picksNearestLevel: false, anisotropy: 4 },
    ],
  ])('reads %o as the canvas_item defaults and its hints say', (hints, sampling) => {
    const item = transpileCanvasItem(readingWith(hints), { bindsScreenTexture: true });

    expect((item.parameters.get('screen_texture') as unknown as { sampling: object }).sampling).toEqual(
      sampling
    );
  });
});
