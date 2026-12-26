import * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { writeSpatialBindings, type BackBufferTextures } from './spatialBindings.js';
import { disposeSpatial, transpileSpatial, type TranspiledSpatial } from './transpileSpatial.js';
import { oneBackendBuilds } from '../generatedShader.testkit.js';

/** A shader whose uniform `buffer` carries `hint`, read in `fragment()`. */
const readingWith = (hint: string) =>
  `shader_type spatial;\nrender_mode unshaded;\nuniform sampler2D buffer : ${hint};\nvoid fragment() {\n\tALBEDO = texture(buffer, SCREEN_UV).rgb;\n}\n`;

function bind(spatial: TranspiledSpatial, backBuffers?: BackBufferTextures): void {
  writeSpatialBindings(spatial, {
    camera: new THREE.PerspectiveCamera(),
    width: 64,
    height: 32,
    time: 0,
    ambientLight: new THREE.Color(),
    emissiveExposure: 1,
    hasEnvironment: false,
    directionalLights: [],
    ...(backBuffers && { backBuffers }),
  });
}

/** The texture node the uniform `buffer` of `spatial` reads. */
const bufferNodeOf = (spatial: TranspiledSpatial) =>
  (spatial.parameters.get('buffer') as unknown as { value: TextureNode }).value;

const BUFFERS = [
  ['hint_screen_texture', 'color'],
  ['hint_depth_texture', 'depth'],
  ['hint_normal_roughness_texture', 'normalRoughness'],
] as const;

describe('a spatial uniform of a back buffer hint', () => {
  it.each(BUFFERS)('keeps the sampler layout when two %s reads share one copy', (hint, buffer) => {
    const source = `shader_type spatial;
      render_mode unshaded;
      uniform sampler2D sharp : ${hint}, filter_nearest;
      uniform sampler2D blurred : ${hint}, filter_linear_mipmap;
      void fragment() {
        ALBEDO = texture(sharp, SCREEN_UV).rgb + textureLod(blurred, SCREEN_UV, 1.0).rgb;
      }`;
    const unbound = transpileSpatial(source);
    const bound = transpileSpatial(source);
    const target = new THREE.WebGLRenderTarget(64, 32, {
      type: buffer === 'depth' ? THREE.FloatType : THREE.HalfFloatType,
      format: buffer === 'depth' ? THREE.RedFormat : THREE.RGBAFormat,
    });
    bind(bound, { color: null, depth: null, normalRoughness: null, [buffer]: target.texture });
    expect(bound.material.customProgramCacheKey()).toBe(unbound.material.customProgramCacheKey());
    const build = oneBackendBuilds();
    expect(build(bound.material)).toEqual(build(unbound.material));
    disposeSpatial(bound);
    disposeSpatial(unbound);
    target.dispose();
  });

  it.each(BUFFERS)('%s reads the %s buffer of the frame', (hint, buffer) => {
    const spatial = transpileSpatial(readingWith(hint));
    const texture = new THREE.Texture();

    bind(spatial, { color: null, depth: null, normalRoughness: null, [buffer]: texture });

    expect(bufferNodeOf(spatial).value).toBe(texture);
  });

  it('reads the screen buffer of the frame in Compatibility', () => {
    const spatial = transpileSpatial(readingWith('hint_screen_texture'), {
      renderingMethod: 'gl_compatibility',
    });
    const texture = new THREE.Texture();

    bind(spatial, { color: texture, depth: null, normalRoughness: null });

    expect(bufferNodeOf(spatial).value).toBe(texture);
  });

  it.each(['mobile', 'gl_compatibility'])('is refused for the normal-roughness buffer in %s', (method) => {
    expect(() =>
      transpileSpatial(readingWith('hint_normal_roughness_texture'), { renderingMethod: method })
    ).toThrow();
  });
});

/** A shader that reads the screen anisotropically through the uniform `buffer`, with `repeat`. */
const anisotropicWith = (repeat: string) =>
  readingWith(`hint_screen_texture, filter_linear_mipmap_anisotropic, ${repeat}`);

/** Back buffers whose clamped reads find `clamped.texture` in the screen's place. */
const withClampedScreen = (
  screen: THREE.Texture,
  clamped: { texture: THREE.Texture }
): BackBufferTextures => {
  const live = { texture: null };
  return {
    color: screen,
    depth: null,
    normalRoughness: null,
    clamped: { color: clamped, depth: live, normalRoughness: live },
  };
};

describe('a clamped anisotropic read of a back buffer', () => {
  it('reads the texture the frame holds for clamped reads', () => {
    const spatial = transpileSpatial(anisotropicWith('repeat_disable'));
    const twin = new THREE.Texture();

    bind(spatial, withClampedScreen(new THREE.Texture(), { texture: twin }));

    expect(bufferNodeOf(spatial).value).toBe(twin);
  });

  it("reads again at each render, as a frame's copy picks the twin or the buffer", () => {
    const spatial = transpileSpatial(anisotropicWith('repeat_disable'));
    const clamped = { texture: new THREE.Texture() };
    bind(spatial, withClampedScreen(new THREE.Texture(), clamped));
    const twin = new THREE.Texture();

    clamped.texture = twin;
    (bufferNodeOf(spatial) as unknown as { update(): void }).update();

    expect(bufferNodeOf(spatial).value).toBe(twin);
  });

  it('is a read of its own uniform, which three merges for no other read of the buffer', () => {
    const spatial = transpileSpatial(anisotropicWith('repeat_disable'));

    expect(bufferNodeOf(spatial).mergeable).toBe(false);
  });
});

describe('a repeating anisotropic read of a back buffer', () => {
  it('reads the buffer itself', () => {
    const spatial = transpileSpatial(anisotropicWith('repeat_enable'));
    const screen = new THREE.Texture();

    bind(spatial, withClampedScreen(screen, { texture: new THREE.Texture() }));

    expect(bufferNodeOf(spatial).value).toBe(screen);
  });
});

describe('a spatial back buffer the frame holds none of', () => {
  /** The red texel of the texture `buffer` reads with no frame buffer bound. */
  const unboundTexelOf = (hint: string) => {
    const spatial = transpileSpatial(readingWith(hint));
    bind(spatial);
    return (bufferNodeOf(spatial).value.image as { data: ArrayLike<number> }).data[0];
  };

  it("reads Godot's depth default, the half float 1.0 of its D16 texture, through the depth decode", () => {
    expect(1 - unboundTexelOf('hint_depth_texture')!).toBeCloseTo(0x3c00 / 0xffff, 6);
  });
});

describe('a projected read of a back buffer', () => {
  const projecting = (
    declaration: string,
    functions = '',
    call = 'textureProj(buffer, vec3(SCREEN_UV, 1.0))'
  ) => `shader_type spatial;\n${declaration}\n${functions}void fragment() {\n\tALBEDO = ${call}.rgb;\n}\n`;

  it('is refused in Forward+, as Godot cuts its coordinate to two lanes', () => {
    expect(() => transpileSpatial(projecting('uniform sampler2D buffer : hint_depth_texture;'))).toThrow(
      /textureProj/
    );
  });

  it('is refused through a function parameter that is passed the buffer', () => {
    const functions =
      'vec4 read(sampler2D source, vec2 uv) {\n\treturn textureProjLod(source, vec3(uv, 1.0), 0.0);\n}\n';
    const source = projecting(
      'uniform sampler2D buffer : hint_screen_texture;',
      functions,
      'read(buffer, SCREEN_UV)'
    );

    expect(() => transpileSpatial(source)).toThrow(/textureProjLod/);
  });

  it('is refused through the overload a call reaches, before one with fewer parameters', () => {
    const functions =
      'vec4 read(sampler2D plain, sampler2D source) {\n\treturn textureProj(source, vec3(1.0));\n}\n' +
      'vec4 read(sampler2D plain) {\n\treturn textureProj(plain, vec3(1.0));\n}\n';
    const source = projecting(
      'uniform sampler2D other;\nuniform sampler2D buffer : hint_screen_texture;',
      functions,
      'read(other, buffer)'
    );

    expect(() => transpileSpatial(source)).toThrow(/for 'source'/);
  });

  it('transpiles on a plain sampler', () => {
    expect(() => transpileSpatial(projecting('uniform sampler2D buffer;'))).not.toThrow();
  });

  it('transpiles in Compatibility, which keeps the whole coordinate', () => {
    const source = projecting('uniform sampler2D buffer : hint_screen_texture;');

    expect(() => transpileSpatial(source, { renderingMethod: 'gl_compatibility' })).not.toThrow();
  });
});
