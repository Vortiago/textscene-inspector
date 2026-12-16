import * as THREE from 'three';
import type { NodeMaterial, TextureNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { recordGodotFormat } from '../../resources/textures/sourceColorSpace.js';
import {
  generatedFragmentShader,
  generatedMaterialProgram,
  oneBackendBuilds,
} from '../generatedShader.testkit';
import { parsedShader } from '../language/parseShader.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { GlobalShaderUniforms } from '../uniforms/globalShaderUniforms.js';
import { disposeCubemapSky, transpileCubemapSky } from './cubemapSky.js';
import { bindRadiance, disposeSky, skyDraws, transpileSky, type SkyDraw } from './transpileSky.js';
import { DEFAULT_SKY } from './defaultSky.testkit';

const READS_RADIANCE = 'shader_type sky;\nvoid sky() { COLOR = texture(RADIANCE, EYEDIR).rgb; }';

/** The colour of a read times the uniform that holds its layer's bake energy. */
const BAKE_ENERGY_SCALE = /\* vec4\( vec3\( nodeUniform\d+ \), 1\.0 \)/;

function fragmentOf(draw: SkyDraw): string {
  return generatedFragmentShader((draw.mesh.material as NodeMaterial).fragmentNode!);
}

/** The test a pass makes on the camera's projection to pick its rows. */
const CAMERA_ROWS = /cameraRowsAreGodots == 1\.0/;

function vertexOf(draw: SkyDraw): string {
  return generatedMaterialProgram(draw.mesh.material).vertex;
}

function errorOf(source: string): ShadingLanguageError {
  try {
    transpileSky(source, { file: 'user.gdshader' });
  } catch (error) {
    if (error instanceof ShadingLanguageError) return error;
    throw error;
  }
  throw new Error('expected a ShadingLanguageError, got none');
}

describe.each(['background', 'octmap', 'cubemap'] as const)('retained %s sky programs', (pass) => {
  it.each(['global', 'local'])('keys every pass on its %s volume representation', (scope) => {
    const source =
      'shader_type sky; render_mode use_half_res_pass, use_quarter_res_pass; ' +
      (scope === 'global' ? 'global ' : '') +
      'uniform sampler3D volume : filter_nearest, repeat_disable; ' +
      'void sky(){ COLOR = texture(volume, vec3(0.135)).rgb; }';
    const build = oneBackendBuilds();
    function open() {
      const { parameters: globals } = new GlobalShaderUniforms(4096);
      const sky =
        pass === 'cubemap'
          ? transpileCubemapSky(parsedShader(source, {}), 'sky.gdshader', { globals })
          : transpileSky(source, { pass, globals });
      const draws = 'pass' in sky ? skyDraws(sky) : [sky];
      const materials = draws.map(({ mesh }) => mesh.material);
      return {
        materials,
        set(texture: THREE.Data3DTexture) {
          if (scope === 'local') sky.parameters.get('volume')!.set(texture);
          else if (globals.textureOf('volume')) globals.set('volume', texture);
          else globals.add('volume', 'sampler3D', texture);
        },
        dispose: () => ('pass' in sky ? disposeSky(sky) : disposeCubemapSky(sky)),
      };
    }
    const sky = open();
    const copies = sky.materials.map((material) => material.clone());
    const draws = [...sky.materials, ...copies];
    const versions = () => draws.map((material) => material.version);
    const keys = () => draws.map((material) => material.customProgramCacheKey());
    const red = new THREE.Data3DTexture(new Uint8Array([96]), 1, 1, 1);
    red.format = THREE.RedFormat;
    const gray = recordGodotFormat(red, 'Lum8');
    const rgba = new THREE.Data3DTexture(new Uint8Array([255, 0, 255, 255]), 1, 1, 1);
    function checkPrograms(texture: THREE.Data3DTexture) {
      const fresh = open();
      fresh.set(texture);
      const programs = fresh.materials.map(build);
      for (const [index, draw] of draws.entries()) {
        const current = build(draw);
        const i = index % programs.length;
        expect(current).toEqual(programs[i]);
        expect(draw.customProgramCacheKey()).not.toBe(fresh.materials[i]!.customProgramCacheKey());
        expect(/vec4\( (node(?:Var|Const)\d+), \1, \1, 1\.0 \)/.test(current.fragment)).toBe(
          texture === gray
        );
      }
      fresh.dispose();
    }
    const before = versions();
    const defaults = keys();
    for (const draw of draws) build(draw);
    sky.set(gray);
    expect(versions()).toEqual(before.map((version) => version + 1));
    checkPrograms(gray);
    const grayKeys = keys();
    grayKeys.forEach((key, i) => expect(key).not.toBe(defaults[i]));
    sky.set(gray.clone());
    expect(keys()).toEqual(grayKeys);
    expect(versions()).toEqual(before.map((version) => version + 1));
    sky.set(rgba);
    checkPrograms(rgba);
    const rgbaKeys = keys();
    rgbaKeys.forEach((key, i) => expect(key).not.toBe(grayKeys[i]));
    sky.set(gray);
    expect(keys()).toEqual(grayKeys);
    sky.set(rgba);
    expect(keys()).toEqual(rgbaKeys);
    sky.dispose();
    for (const copy of copies) copy.dispose();
    const after = versions();
    sky.set(gray);
    expect(versions()).toEqual(after);
  });
});

describe('transpileSky', () => {
  it('refuses a shader of another type, at its first line', () => {
    expect(errorOf('shader_type spatial;\n').position).toEqual({ file: 'user.gdshader', line: 1, column: 1 });
  });

  it("names the user's line for an error in the sky function", () => {
    const source = 'shader_type sky;\n\nvoid sky() {\n\tCOLOR = 1.0;\n}\n';
    expect(errorOf(source).position).toMatchObject({ file: 'user.gdshader', line: 4 });
  });

  it("emits the ALPHA a half pass writes in that pass's program", () => {
    const source =
      'shader_type sky;\nrender_mode use_half_res_pass;\nvoid sky() {\n' +
      '\tALPHA = AT_HALF_RES_PASS ? 0.375 : 1.0;\n\tCOLOR = vec3(0.5);\n}\n';
    expect(fragmentOf(transpileSky(source).half!)).toMatch(/0\.375/);
  });

  it("reads RADIANCE through its octmap coordinate, as Godot's compiler writes the call", () => {
    expect(fragmentOf(transpileSky(READS_RADIANCE))).toMatch(/vec3_to_oct_with_border/);
  });

  it("scales a RADIANCE colour by its layer's bake energy, which Godot stores in the layer", () => {
    expect(fragmentOf(transpileSky(READS_RADIANCE))).toMatch(BAKE_ENERGY_SCALE);
  });

  it('reads the size of a RADIANCE level with no bake energy', () => {
    const source = READS_RADIANCE.replace(/COLOR = .*;/, 'COLOR = vec3(float(textureSize(RADIANCE, 0).x));');
    expect(fragmentOf(transpileSky(source))).not.toMatch(BAKE_ENERGY_SCALE);
  });

  it('reads the bias of a RADIANCE texture call as its level', () => {
    const sky = transpileSky(READS_RADIANCE.replace('EYEDIR)', 'EYEDIR, 2.625)'));
    expect(fragmentOf(sky)).toMatch(/textureLod\([^;]*2\.625/);
  });

  it('reads the size of a RADIANCE level as the ivec2 of one layer, as Godot reads a sampler2D', () => {
    const sky = transpileSky(
      READS_RADIANCE.replace(/COLOR = .*;/, 'ivec2 s = textureSize(RADIANCE, 0); COLOR = vec3(float(s.x));')
    );
    expect(fragmentOf(sky)).toMatch(/textureSize\( \w+, 0 \)\.xy/);
  });

  it.each(['textureQueryLod(RADIANCE, EYEDIR).xyy', 'textureGather(RADIANCE, EYEDIR).rgb'])(
    'reads %s through the octmap coordinate',
    (read) => {
      const sky = transpileSky(READS_RADIANCE.replace('texture(RADIANCE, EYEDIR).rgb', read));
      expect(fragmentOf(sky)).toMatch(/vec3_to_oct_with_border/);
    }
  );

  it('reads the level count of RADIANCE', () => {
    const source = READS_RADIANCE.replace(
      'texture(RADIANCE, EYEDIR).rgb',
      'vec3(float(textureQueryLevels(RADIANCE)))'
    );
    expect(() => fragmentOf(transpileSky(source))).not.toThrow();
  });

  it('refuses textureGrad on RADIANCE, whose cube gradients Godot passes to a 2D read', () => {
    const error = errorOf(
      READS_RADIANCE.replace(
        'texture(RADIANCE, EYEDIR)',
        'textureGrad(RADIANCE, EYEDIR, vec3(0.0), vec3(0.0))'
      )
    );
    expect(error.message).toMatch(/textureGrad\(sampler2D, vec2, vec3, vec3\)/);
  });

  it('reads a black RADIANCE in the octmap pass, as Godot binds there', () => {
    const sky = transpileSky(READS_RADIANCE, { pass: 'octmap' });
    expect(sky.textures.get('radiance')!.value).toBe(sky.unsetRadianceTexture);
  });

  it("refuses RADIANCE passed to the shader's own function, as Godot does", () => {
    const error = errorOf(
      'shader_type sky;\nvec4 f(samplerCube s, vec3 d) { return texture(s, d); }\n' +
        'void sky() { COLOR = f(RADIANCE, EYEDIR).rgb; }\n'
    );
    expect(error.message).toMatch(/Unable to pass RADIANCE texture sampler/);
    expect(error.position).toMatchObject({ line: 3 });
  });

  it('reads the radiance bound to a sky behind the scene', () => {
    const sky = transpileSky(READS_RADIANCE);
    const radiance = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
    bindRadiance(sky, radiance);
    expect(sky.textures.get('radiance')!.value).toBe(radiance);
  });

  it("reads the fog volume's rows top first, as the fog pass writes them, at Godot's screen UV", () => {
    expect(fragmentOf(transpileSky(DEFAULT_SKY))).toMatch(/texture\( nodeUniform\d+, \w+ \)/);
  });

  it('writes no depth', () => {
    expect(transpileSky(DEFAULT_SKY).mesh.material.depthWrite).toBe(false);
  });

  it('tests depth, so it draws only where no surface drew', () => {
    expect(transpileSky(DEFAULT_SKY).mesh.material.depthTest).toBe(true);
  });

  it('draws after every opaque surface, as Godot draws the sky after its opaque pass', () => {
    expect(transpileSky(DEFAULT_SKY).mesh.renderOrder).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('draws no sky while a samplerExternalOES has no texture, as Godot draws none', () => {
    const source =
      'shader_type sky;\nuniform samplerExternalOES s;\nvoid sky() {\n\tCOLOR = texture(s, vec2(0.5)).rgb;\n}\n';
    expect((transpileSky(source).mesh.material as THREE.Material).visible).toBe(false);
  });

  it('draws no clone of the sky mesh while a samplerExternalOES has no texture', () => {
    const source =
      'shader_type sky;\nuniform samplerExternalOES s;\nvoid sky() {\n\tCOLOR = texture(s, vec2(0.5)).rgb;\n}\n';
    expect((transpileSky(source).mesh.clone().material as THREE.Material).visible).toBe(false);
  });

  it('gives one uniform for a member both stages read', () => {
    expect(transpileSky(DEFAULT_SKY).uniforms.has('params.orientation')).toBe(true);
  });

  it('reads a uniform of the material from its slot of bits', () => {
    const sky = transpileSky(
      'shader_type sky;\nuniform vec3 tint : source_color;\nvoid sky() { COLOR = tint; }'
    );
    expect([...sky.parameters.keys()]).toEqual(['tint']);
    expect(generatedFragmentShader((sky.mesh.material as NodeMaterial).fragmentNode!)).toMatch(
      /uvec4 \w+\[1\];/
    );
  });

  it("calls a built-in by its own name and a function of the shader by Godot's id", () => {
    const source =
      'shader_type sky;\nfloat half_of(float x) { return x * 0.5; }\nvoid sky() { COLOR = vec3(fract(half_of(TIME))); }';
    const fragment = (transpileSky(source).mesh.material as NodeMaterial).fragmentNode!;
    expect(generatedFragmentShader(fragment)).toMatch(/fract\(/);
  });

  it("gives each texel of the octmap pass the direction through it, as Godot's octmap pass does", () => {
    const fragment = (transpileSky(DEFAULT_SKY, { pass: 'octmap' }).mesh.material as NodeMaterial)
      .fragmentNode!;
    expect(generatedFragmentShader(fragment)).toMatch(/oct_to_vec3_with_border\(/);
  });

  it('gives each pixel behind the scene the direction of the camera through it', () => {
    const fragment = (transpileSky(DEFAULT_SKY).mesh.material as NodeMaterial).fragmentNode!;
    expect(generatedFragmentShader(fragment)).not.toMatch(/oct_to_vec3_with_border\(/);
  });

  it("reads Godot's default samplers, at 4x anisotropy whatever the project's level", () => {
    const sky = transpileSky(
      'shader_type sky;\nuniform sampler2D v : filter_linear_mipmap_anisotropic;\nvoid sky() { COLOR = texture(v, SKY_COORDS).rgb; }',
      { sampling: { anisotropicFilteringLevel: 0, useNearestMipmapFilter: false } }
    );
    const binding = sky.parameters.get('v')!;
    binding.set(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    expect(((binding as unknown as { value: TextureNode }).value.value as THREE.Texture).anisotropy).toBe(4);
  });

  it('gives equal GLSL for two runs of one text', () => {
    const fragmentOf = () =>
      generatedFragmentShader((transpileSky(DEFAULT_SKY).mesh.material as NodeMaterial).fragmentNode!);
    expect(fragmentOf()).toBe(fragmentOf());
  });

  it('draws no half or quarter pass for a sky without their render modes', () => {
    const sky = transpileSky(DEFAULT_SKY);
    expect([sky.half, sky.quarter]).toEqual([undefined, undefined]);
  });

  it.each(['half', 'quarter'] as const)('draws a %s resolution pass for its render mode', (resolution) => {
    const sky = transpileSky(`shader_type sky;\nrender_mode use_${resolution}_res_pass;\nvoid sky() {}`);
    expect(sky[resolution]?.mesh.material).not.toBe(sky.mesh.material);
  });

  it.each(['half', 'quarter'] as const)(
    'stores a %s pass bottom row first for any camera, as three reads a render target',
    (resolution) => {
      const sky = transpileSky(`shader_type sky;\nrender_mode use_${resolution}_res_pass;\nvoid sky() {}`);
      expect(vertexOf(sky)).toMatch(CAMERA_ROWS);
      expect(vertexOf(sky[resolution]!)).not.toMatch(CAMERA_ROWS);
    }
  );

  it.each([
    ['background', 255],
    ['octmap', 0],
  ] as const)("reads HALF_RES_COLOR with no half pass from Godot's default in the %s", (pass, red) => {
    const sky = transpileSky('shader_type sky;\nvoid sky() { COLOR = HALF_RES_COLOR.rgb; }', { pass });
    const texture = sky.textures.get('half_res')!.value as THREE.DataTexture;
    expect((texture.image.data as Uint8Array)[0]).toBe(red);
  });

  it("frees the sky's default pass texture with the sky", () => {
    const sky = transpileSky('shader_type sky;\nvoid sky() { COLOR = HALF_RES_COLOR.rgb; }');
    const texture = sky.textures.get('half_res')!.value as THREE.Texture;
    let isDisposed = false;
    texture.addEventListener('dispose', () => (isDisposed = true));
    disposeSky(sky);
    expect(isDisposed).toBe(true);
  });

  it("frees the copy a sampler made of the material's texture with the sky", () => {
    const sky = transpileSky(
      'shader_type sky;\nuniform sampler2D v;\nvoid sky() { COLOR = texture(v, SKY_COORDS).rgb; }'
    );
    const binding = sky.parameters.get('v')!;
    binding.set(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    const copy = (binding as unknown as { value: TextureNode }).value.value as THREE.Texture;
    let isDisposed = false;
    copy.addEventListener('dispose', () => (isDisposed = true));
    disposeSky(sky);
    expect(isDisposed).toBe(true);
  });

  it('reads one empty fog volume in every sky, which no sky frees', () => {
    const volumeOf = (sky: SkyDraw) => sky.textures.get('volumetric_fog_texture')!.value;
    expect(volumeOf(transpileSky(DEFAULT_SKY))).toBe(volumeOf(transpileSky(DEFAULT_SKY)));
  });

  it("holds the material's uniforms in one buffer, as Godot's material block, so 20 fit WebGL's 12", () => {
    const blocksWith = (count: number) => {
      const names = Array.from({ length: count }, (_, index) => `u${index}`);
      const source = `shader_type sky;\n${names.map((name) => `uniform float ${name};`).join('\n')}
void sky() { COLOR = vec3(${names.join(' + ')}); }`;
      const fragment = (transpileSky(source).mesh.material as NodeMaterial).fragmentNode!;
      return generatedFragmentShader(fragment).match(/uniform NodeBuffer_\w+ \{/g)?.length;
    };
    expect(blocksWith(1)).toBeGreaterThan(0);
    expect(blocksWith(20)).toBe(blocksWith(1));
  });

  it('reads each LIGHTn_COLOR from a slot of its own', () => {
    const fragments = [0, 1, 2, 3].map((slot) =>
      generatedFragmentShader(
        (
          transpileSky(`shader_type sky;\nvoid sky() { COLOR = LIGHT${slot}_COLOR; }`).mesh
            .material as NodeMaterial
        ).fragmentNode!
      )
    );
    expect(new Set(fragments).size).toBe(4);
  });

  it.each([
    ['half', 'AT_HALF_RES_PASS'],
    ['quarter', 'AT_QUARTER_RES_PASS'],
  ] as const)('draws the %s pass with %s true, and the full pass with it false', (resolution, flag) => {
    const sky = transpileSky(
      `shader_type sky;\nrender_mode use_${resolution}_res_pass;\nvoid sky() { COLOR = ${flag} ? vec3(1.0) : vec3(0.0); }`
    );
    const fragmentOf = (draw = sky as SkyDraw) =>
      generatedFragmentShader((draw.mesh.material as NodeMaterial).fragmentNode!);
    expect(fragmentOf(sky[resolution])).not.toBe(fragmentOf(sky));
  });
});
