import * as THREE from 'three';
import type { NodeFrame, UniformNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CanvasTextureBinding, DEFAULT_CANVAS_MAPS, GODOT_CANVAS_TEXTURE_STATE } from './canvasTexture.js';
import { WHITE } from './canvasInstance.js';
import { GODOT_SAMPLING, type ProjectSampling } from '../uniforms/samplerState.js';
import { specialiseCanvasDraw, transpileCanvasItem } from './transpileCanvas.js';
import { DEFAULT_CANVAS_SHADER } from '../../godot/rendering/defaultCanvasShader.js';
import { setup } from '../../resources/textures/animatedtexture/animatedTexture.testkit.js';

function bound() {
  const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
  const binding = new CanvasTextureBinding(draw);
  const texture = (name: string) => draw.textures.get(name)!.value as THREE.Texture;
  const param = (member: string) => (draw.uniforms.get(`params.${member}`) as UniformNode<unknown>).value;
  return { binding, texture, param };
}

/** The first texel of a data texture. */
const firstTexel = (texture: THREE.Texture) => [...(texture.image as { data: Uint8Array }).data.slice(0, 4)];

const texture8x4 = () => new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);

const renderTarget8x4 = () => new THREE.WebGLRenderTarget(8, 4).texture;

describe('CanvasTextureBinding', () => {
  it('rewrites its own uniform vector while previously returned texel sizes keep their values', () => {
    const a = bound();
    const b = bound();
    const source = texture8x4();
    const first = a.binding.bind(source, GODOT_CANVAS_TEXTURE_STATE);
    const size = a.param('color_texture_pixel_size');
    b.binding.bind(source, GODOT_CANVAS_TEXTURE_STATE);
    expect(b.param('color_texture_pixel_size')).not.toBe(size);
    source.image = { data: new Uint8Array(16 * 8 * 4), width: 16, height: 8 };
    source.needsUpdate = true;
    const resized = a.binding.bind(source, GODOT_CANVAS_TEXTURE_STATE);
    expect(a.param('color_texture_pixel_size')).toBe(size);
    expect(size).toEqual(new THREE.Vector2(1 / 16, 1 / 8));
    expect(b.param('color_texture_pixel_size')).toEqual(new THREE.Vector2(1 / 8, 1 / 4));
    expect(a.binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE)).toBeUndefined();
    expect(a.param('color_texture_pixel_size')).toBe(size);
    expect(size).toEqual(new THREE.Vector2(1, 1));
    expect(first).toEqual({ x: 1 / 8, y: 1 / 4 });
    expect(resized).toEqual({ x: 1 / 16, y: 1 / 8 });
    a.binding.dispose();
    b.binding.dispose();
    source.dispose();
  });

  it('keeps the bound texture list on a resize and replaces it for a different map', () => {
    const { binding, texture } = bound();
    const color = texture8x4();
    const normal = texture8x4();
    const maps = { ...DEFAULT_CANVAS_MAPS, normal };
    const state = { ...GODOT_CANVAS_TEXTURE_STATE, usesLinearColors: true };
    binding.bind(color, state, maps);
    const held = binding.boundTextures;
    color.image = { data: new Uint8Array(16 * 8 * 4), width: 16, height: 8 };
    color.needsUpdate = true;
    expect(binding.bind(color, state, maps)).toEqual({ x: 1 / 16, y: 1 / 8 });
    expect(binding.boundTextures).toBe(held);
    expect(texture('normal_texture').colorSpace).toBe(THREE.NoColorSpace);

    let releases = 0;
    const copy = texture('normal_texture');
    copy.addEventListener('dispose', () => releases++);
    binding.bind(color, state, { ...DEFAULT_CANVAS_MAPS, specular: normal });
    expect(binding.boundTextures).not.toBe(held);
    expect(held[1]).toBe(copy);
    expect(texture('specular_texture')).toBe(copy);
    expect(releases).toBe(0);
    binding.bind(color, state);
    expect(releases).toBe(1);
    binding.dispose();
    color.dispose();
    normal.dispose();
  });

  it('reacquires a disposed source and keeps a shared copy until its final use', () => {
    const { binding, texture } = bound();
    const source = texture8x4();
    const both = { ...DEFAULT_CANVAS_MAPS, normal: source, specular: source };
    binding.bind(source, GODOT_CANVAS_TEXTURE_STATE, both);
    const first = texture('color_texture');
    expect(texture('normal_texture')).toBe(first);
    expect(texture('specular_texture')).toBe(first);
    source.dispose();
    binding.bind(source, GODOT_CANVAS_TEXTURE_STATE, both);
    const second = texture('color_texture');
    expect(second).not.toBe(first);
    let releases = 0;
    second.addEventListener('dispose', () => releases++);
    binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE, both);
    binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE, { ...both, normal: null });
    expect(releases).toBe(0);
    binding.dispose();
    expect(releases).toBe(1);
    binding.bind(source, GODOT_CANVAS_TEXTURE_STATE, both);
    expect(texture('normal_texture')).not.toBe(second);
    binding.dispose();
    source.dispose();
  });

  it('binds the frame an AnimatedTexture shows', () => {
    const { players, player, gl, red } = setup('pause = true');
    const release = players.retain(player, { drawBase: false });
    const { binding, texture } = bound();
    binding.bind(player.proxy, GODOT_CANVAS_TEXTURE_STATE);
    players.draw(gl, 1, true);
    expect(texture('color_texture').image).toEqual(red.rid.image);
    binding.dispose();
    release();
  });

  it("binds Godot's white default texture for a rect with no texture", () => {
    const { binding, texture } = bound();

    binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE);

    expect(firstTexel(texture('color_texture'))).toEqual([255, 255, 255, 255]);
  });

  it('writes a texel size of 1 for no texture and returns none, as the default canvas texture has no diffuse size', () => {
    const { binding, param } = bound();

    const texelSize = binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE);

    expect([param('color_texture_pixel_size'), texelSize]).toEqual([new THREE.Vector2(1, 1), undefined]);
  });

  it('returns the texel size it writes', () => {
    const { binding } = bound();

    expect(binding.bind(texture8x4(), GODOT_CANVAS_TEXTURE_STATE)).toEqual({ x: 1 / 8, y: 1 / 4 });
  });

  it.each([
    [false, THREE.NoColorSpace],
    [true, THREE.SRGBColorSpace],
  ])('reads the texture of a render target with linear colours %s in %s', (usesLinearColors, colorSpace) => {
    const { binding, texture } = bound();

    binding.bind(texture8x4(), { ...GODOT_CANVAS_TEXTURE_STATE, usesLinearColors });

    expect(texture('color_texture').colorSpace).toBe(colorSpace);
  });

  it("writes the texture's texel size", () => {
    const { binding, param } = bound();

    binding.bind(texture8x4(), GODOT_CANVAS_TEXTURE_STATE);

    expect(param('color_texture_pixel_size')).toEqual(new THREE.Vector2(1 / 8, 1 / 4));
  });

  it('refuses a texture whose image has not loaded, as its texel size is unknown', () => {
    const { binding } = bound();

    expect(() => binding.bind(new THREE.Texture(), GODOT_CANVAS_TEXTURE_STATE)).toThrow(/no by no texels/);
  });

  it("binds a copy of the texture with the item's filter and repeat, read as stored", () => {
    const { binding, texture } = bound();
    const source = texture8x4();

    binding.bind(source, { filter: 'nearest', repeat: 'mirror' });

    const copy = texture('color_texture');
    expect([copy === source, copy.magFilter, copy.wrapS, copy.wrapT, copy.colorSpace]).toEqual([
      false,
      THREE.NearestFilter,
      THREE.MirroredRepeatWrapping,
      THREE.MirroredRepeatWrapping,
      THREE.NoColorSpace,
    ]);
  });

  it('binds a new copy when the sampler changes, and frees the old one', () => {
    const { binding, texture } = bound();
    const source = texture8x4();
    binding.bind(source, { filter: 'nearest', repeat: 'disabled' });
    const nearest = texture('color_texture');
    let isFreed = false;
    nearest.addEventListener('dispose', () => (isFreed = true));

    binding.bind(source, { filter: 'linear', repeat: 'disabled' });

    expect([texture('color_texture').magFilter, isFreed]).toEqual([THREE.LinearFilter, true]);
  });

  it('shares one copy of a texture between the bindings of one sampler state', () => {
    const [first, second] = [bound(), bound()];
    const source = texture8x4();

    first.binding.bind(source, GODOT_CANVAS_TEXTURE_STATE);
    second.binding.bind(source, GODOT_CANVAS_TEXTURE_STATE);

    expect(first.texture('color_texture')).toBe(second.texture('color_texture'));
  });

  it("shares Godot's default normal and specular textures between bindings", () => {
    const [first, second] = [bound(), bound()];

    first.binding.bind(texture8x4(), GODOT_CANVAS_TEXTURE_STATE);
    second.binding.bind(texture8x4(), GODOT_CANVAS_TEXTURE_STATE);

    expect(
      ['normal_texture', 'specular_texture'].map((name) => first.texture(name) === second.texture(name))
    ).toEqual([true, true]);
  });

  it('brings the bound copy up to date with its source before a draw', () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    const source = texture8x4();
    new CanvasTextureBinding(draw).bind(source, GODOT_CANVAS_TEXTURE_STATE);
    const node = draw.textures.get('color_texture')!;
    source.image = { data: new Uint8Array(4 * 4 * 4), width: 4, height: 4 };
    source.needsUpdate = true;

    node.update({ renderer: {} } as NodeFrame);

    expect((node.value as THREE.Texture).image).toBe(source.image);
  });

  it("binds Godot's default normal and white specular textures and the white specular colour", () => {
    const { binding, texture, param } = bound();

    binding.bind(texture8x4(), GODOT_CANVAS_TEXTURE_STATE);

    expect([
      firstTexel(texture('normal_texture')),
      firstTexel(texture('specular_texture')),
      param('specular_shininess'),
    ]).toEqual([[128, 128, 255, 255], [255, 255, 255, 255], 0xffffffff]);
  });

  it("binds a CanvasTexture's normal and specular maps raw, with the item's sampler", () => {
    const { binding, texture } = bound();
    const normal = texture8x4();
    const specular = texture8x4();

    binding.bind(
      texture8x4(),
      { filter: 'nearest', repeat: 'mirror', usesLinearColors: true },
      { normal, specular, specularShininess: WHITE }
    );

    const read = (name: string) => {
      const copy = texture(name);
      return [
        copy.source === normal.source || copy.source === specular.source,
        copy.magFilter,
        copy.wrapS,
        copy.colorSpace,
      ];
    };
    expect([read('normal_texture'), read('specular_texture')]).toEqual([
      [false, THREE.NearestFilter, THREE.MirroredRepeatWrapping, THREE.NoColorSpace],
      [false, THREE.NearestFilter, THREE.MirroredRepeatWrapping, THREE.NoColorSpace],
    ]);
  });

  it('packs the specular colour and shininess as unorm8, truncated as Godot casts them', () => {
    const { binding, param } = bound();

    binding.bind(texture8x4(), GODOT_CANVAS_TEXTURE_STATE, {
      normal: null,
      specular: null,
      specularShininess: { r: 0.5, g: 0.25, b: 1, a: 0.1 },
    });

    expect(param('specular_shininess')).toBe(((25 << 24) | (255 << 16) | (63 << 8) | 127) >>> 0);
  });

  it.each([
    ['an image', () => ({ color: texture8x4(), normal: null }), 0],
    ['a render target as the colour', () => ({ color: renderTarget8x4(), normal: null }), 0b1],
    ['a render target as the normal map', () => ({ color: texture8x4(), normal: renderTarget8x4() }), 0b10],
  ])("flips each read of %s that WebGL stores bottom-up, in the draw's own words", (_, textures, flips) => {
    const { binding, param } = bound();
    const { color, normal } = textures();

    binding.bind(color, GODOT_CANVAS_TEXTURE_STATE, { ...DEFAULT_CANVAS_MAPS, normal });

    expect(param('pad0')).toBe(flips);
  });

  it.each([
    ['no map', { normal: null, specularShininess: WHITE }, 0],
    ['a normal map', { normal: texture8x4(), specularShininess: WHITE }, 1 << 9],
    ['a shininess under 0.999', { normal: null, specularShininess: { ...WHITE, a: 0.5 } }, 1 << 10],
  ])('sets the default map flags for %s', (_, maps, flags) => {
    const { binding, param } = bound();

    binding.bind(texture8x4(), GODOT_CANVAS_TEXTURE_STATE, { specular: null, ...maps });

    expect(param('batch_flags')).toBe(flags);
  });
});

describe('CanvasTextureBinding light atlas', () => {
  function litBound(sampling: ProjectSampling = GODOT_SAMPLING) {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    specialiseCanvasDraw(draw, { useLighting: true });
    const binding = new CanvasTextureBinding(draw, sampling);
    const atlasBound = () => draw.textures.get('atlas_texture')!.value as THREE.Texture;
    return { binding, atlasBound };
  }

  const srgbAtlas = () => {
    const atlas = texture8x4();
    atlas.colorSpace = THREE.SRGBColorSpace;
    return atlas;
  };

  it("binds a copy of the light atlas raw, with the item's sampler", () => {
    const { binding, atlasBound } = litBound();
    const atlas = srgbAtlas();

    binding.bind(
      undefined,
      { filter: 'nearest', repeat: 'mirror', usesLinearColors: true },
      undefined,
      atlas
    );

    const copy = atlasBound();
    expect([copy === atlas, copy.magFilter, copy.wrapS, copy.colorSpace]).toEqual([
      false,
      THREE.NearestFilter,
      THREE.MirroredRepeatWrapping,
      THREE.NoColorSpace,
    ]);
  });

  it('shares one copy of the light atlas between the bindings of one sampler state', () => {
    const [first, second] = [litBound(), litBound()];
    const atlas = srgbAtlas();

    first.binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE, undefined, atlas);
    second.binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE, undefined, atlas);

    expect(first.atlasBound()).toBe(second.atlasBound());
  });

  it('shares the copy between bindings whose project samplings are equal but not one object', () => {
    const [first, second] = [litBound({ ...GODOT_SAMPLING }), litBound({ ...GODOT_SAMPLING })];
    const atlas = srgbAtlas();

    first.binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE, undefined, atlas);
    second.binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE, undefined, atlas);

    expect(first.atlasBound()).toBe(second.atlasBound());
  });

  it('binds no light atlas for a bind with none', () => {
    const { binding } = litBound();

    binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE);

    expect(binding.boundTextures).toHaveLength(3);
  });

  it('frees the shared copy with the last binding that holds it', () => {
    const [first, second] = [litBound(), litBound()];
    const atlas = srgbAtlas();
    first.binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE, undefined, atlas);
    second.binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE, undefined, atlas);
    let disposals = 0;
    first.atlasBound().addEventListener('dispose', () => disposals++);

    first.binding.bind(undefined, GODOT_CANVAS_TEXTURE_STATE);
    const whileHeld = disposals;
    second.binding.dispose();

    expect([whileHeld, disposals]).toEqual([0, 1]);
  });
});
