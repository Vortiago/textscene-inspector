import type { Node, NodeMaterial } from 'three/webgpu';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { uniform, vec4 } from 'three/tsl';
import { generatedMaterialProgram, generatedProgram, oneBackendBuilds } from '../generatedShader.testkit';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { disposeSpatial, transpileSpatial, type SpatialOptions } from './transpileSpatial.js';
import { GlobalShaderUniforms } from '../uniforms/globalShaderUniforms.js';
import { readsLight } from '../pipeline/unlitMaterials.js';
import { particleRows } from '../../godot/scene/multiMesh.js';
import { separateSpecularDrawOf } from '../pipeline/separateSpecularDraws.js';
import { MODE_TABLES } from '../template/modeTables.generated.js';
import { DEFAULT_SHADOW_QUALITY } from '../../godot/rendering/lights/softShadowKernel.js';

/** Godot's default spatial shader (`scene_shader_forward_clustered.cpp:910`), drawn unshaded. */
const DEFAULT_UNSHADED = `shader_type spatial;
render_mode unshaded;
void vertex() {
	ROUGHNESS = 0.8;
}
void fragment() {
	ALBEDO = vec3(0.6);
	ROUGHNESS = 0.8;
	METALLIC = 0.2;
}
`;

function errorOf(source: string): ShadingLanguageError {
  try {
    transpileSpatial(source, { file: 'user.gdshader' });
  } catch (error) {
    if (error instanceof ShadingLanguageError) return error;
    throw error;
  }
  throw new Error('expected a ShadingLanguageError, got none');
}

function program(source = DEFAULT_UNSHADED, options: SpatialOptions = {}) {
  const material = transpileSpatial(source, options).material as unknown as NodeMaterial;
  return generatedProgram({
    vertexNode: material.vertexNode!,
    fragmentNode: material.fragmentNode!,
    contextNode: material.contextNode,
  } as never);
}

describe('transpileSpatial', () => {
  it('builds a shader whose helper writes a local named after a sky built-in', () => {
    const source = `shader_type spatial;
float one() { float EYEDIR = 0.5; EYEDIR += 0.5; return EYEDIR; }
void fragment() { ALBEDO = vec3(one()); }`;

    expect(program(source).fragment).toBe(program(source.replaceAll('EYEDIR', 'value')).fragment);
  });

  it('casts no shadow from a surface that draws only in the alpha pass', () => {
    const alpha = 'shader_type spatial;\nrender_mode unshaded;\nvoid fragment() {\n\tALPHA = 0.5;\n}\n';

    expect(transpileSpatial('shader_type spatial;\nrender_mode unshaded;\n').castsShadow).toBe(true);
    expect(transpileSpatial(alpha).castsShadow).toBe(false);
  });

  describe('repeats', () => {
    const plain = 'shader_type spatial;\nrender_mode unshaded;\n';

    it('repeats a Forward+ surface (render_forward_clustered.cpp:866)', () => {
      expect(transpileSpatial(plain).repeats).toBe(true);
    });

    it('repeats no Mobile surface, whose list draws each element alone', () => {
      expect(transpileSpatial(plain, { renderingMethod: 'mobile' }).repeats).toBe(false);
    });

    it('repeats no surface that reads its own bones or blend shapes', () => {
      expect([
        transpileSpatial(plain, { skinned: true }).repeats,
        transpileSpatial(plain, { blendShapes: true }).repeats,
      ]).toEqual([false, false]);
    });
  });

  it('refuses a shader of another type, at its first line', () => {
    expect(errorOf('shader_type sky;\n').position).toEqual({ file: 'user.gdshader', line: 1, column: 1 });
  });

  it('reads each particle trail section from the MultiMesh rows under particle_trails', () => {
    const trails = 'shader_type spatial;\nrender_mode particle_trails;\nvoid fragment() {}\n';
    const options = { multiMesh: particleRows(1) };

    expect(program(trails, options).vertex).not.toBe(
      program('shader_type spatial;\nvoid fragment() {}\n', options).vertex
    );
  });

  it('lights a sss_mode_skin surface through the skin transmittance profile', () => {
    const transmits =
      'void fragment() { SSS_STRENGTH = 0.0; SSS_TRANSMITTANCE_COLOR = vec4(1.0); SSS_TRANSMITTANCE_DEPTH = 0.5; }\n';
    const skin = program(`shader_type spatial;\nrender_mode sss_mode_skin;\n${transmits}`);

    expect(skin.fragment).not.toBe(program(`shader_type spatial;\n${transmits}`).fragment);
  });

  it('gives a sss_mode_skin surface its own separate specular, which signs the skin strength', () => {
    const scatters = 'void fragment() { SSS_STRENGTH = 0.5; }\n';
    const separateOf = (source: string) => {
      const { material } = transpileSpatial(source);
      return generatedMaterialProgram(separateSpecularDrawOf(material)!.material).fragment;
    };

    expect(separateOf(`shader_type spatial;\nrender_mode sss_mode_skin;\n${scatters}`)).not.toBe(
      separateOf(`shader_type spatial;\n${scatters}`)
    );
  });

  it('lights every surface at its vertices in a project that forces vertex shading', () => {
    const forced = { sceneShading: { isVertexShadingForced: true, hasSpecularOcclusion: true } };
    const lit = 'shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); }\n';
    const vertexLit =
      'shader_type spatial;\nrender_mode vertex_lighting;\nvoid fragment() { ALBEDO = vec3(1.0); }\n';

    expect(program(lit, forced).vertex).toBe(program(vertexLit).vertex);
    expect(program(lit).vertex).not.toBe(program(vertexLit).vertex);
  });

  it('leaves out the specular occlusion of every surface in a project that turns it off', () => {
    const off = { sceneShading: { isVertexShadingForced: false, hasSpecularOcclusion: false } };
    const lit = 'shader_type spatial;\nvoid fragment() { METALLIC = 1.0; }\n';
    const unoccluded =
      'shader_type spatial;\nrender_mode specular_occlusion_disabled;\nvoid fragment() { METALLIC = 1.0; }\n';

    expect(program(lit, off).fragment).toBe(program(unoccluded).fragment);
    expect(program(lit).fragment).not.toBe(program(unoccluded).fragment);
  });

  it('gives a project that forces vertex shading a program of its own', () => {
    const lit = 'shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); }\n';
    const forced = { isVertexShadingForced: true, hasSpecularOcclusion: true };
    const keyOf = (options: SpatialOptions) => transpileSpatial(lit, options).material.codeKey?.source;

    expect(keyOf({ sceneShading: forced })).not.toBe(keyOf({}));
  });

  // scene_forward_clustered.glsl:1222
  it('looks along the line from the eye to each fragment, with no branch for an orthogonal camera', () => {
    const { fragment } = program('shader_type spatial;\nvoid fragment() { ROUGHNESS = 0.1; }\n');

    expect(fragment).toContain('- normalize( vertex_interp )');
    expect(fragment).not.toMatch(/orthographic|orthogonal/i);
  });

  it("draws a lit shader through the scene template's light loop", () => {
    const lit = transpileSpatial(
      'shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); EMISSION = vec3(1.0); }\n'
    );
    expect(lit.uniforms.has('directional_lights.data.direction')).toBe(true);
  });

  it('marks an unshaded shader’s material as reading no light, as Godot draws it without one', () => {
    expect(readsLight(transpileSpatial(DEFAULT_UNSHADED).material)).toBe(false);
  });

  it('keeps a lit shader’s material a reader of the light', () => {
    expect(
      readsLight(transpileSpatial('shader_type spatial;\nvoid fragment() { ALBEDO = vec3(1.0); }\n').material)
    ).toBe(true);
  });

  it('reads the instance from a uniform block, with no sampler of its own', () => {
    expect(program().vertex).not.toMatch(/uniform usampler2D \w+;/);
  });

  it('gives the scene data block one uniform per member, which both stages share', () => {
    const { uniforms } = transpileSpatial(DEFAULT_UNSHADED);
    expect(uniforms.has('scene_data_block.data.projection_matrix')).toBe(true);
    expect(uniforms.has('draw_call.instance_index')).toBe(true);
  });

  it('writes DEPTH into GL’s depth, which is 1 minus Godot’s reversed depth', () => {
    const source = 'shader_type spatial;\nrender_mode unshaded;\nvoid fragment() {\n\tDEPTH = 0.25;\n}\n';
    expect(program(source).fragment).toMatch(/gl_FragDepth = \( 1\.0 - nodeVar\d+ \);/);
  });

  it('keeps gl_Position invariant, as the template declares, so the prepass depth matches', () => {
    expect(program().vertex).toContain('invariant gl_Position;');
  });

  it('writes no depth for a shader that does not name DEPTH', () => {
    expect(program().fragment).not.toContain('gl_FragDepth');
  });

  it('gives the instance buffer a uniform block by its instance name', () => {
    expect(transpileSpatial(DEFAULT_UNSHADED).uniformBlocks.has('instances')).toBe(true);
  });

  it('reads an instance uniform from the buffer that every instance shares', () => {
    const source =
      'shader_type spatial;\nrender_mode unshaded;\ninstance uniform vec3 tint : source_color;\nvoid fragment() {\n\tALBEDO = tint;\n}\n';
    expect(transpileSpatial(source).buffers.has('global_shader_uniforms')).toBe(true);
  });

  it('cuts at alpha 0.5 under alpha to coverage, for a target of one sample', () => {
    const source =
      'shader_type spatial;\nrender_mode unshaded, alpha_to_coverage;\nvoid fragment() {\n\tALPHA = 0.3;\n}\n';
    expect(program(source).fragment).toMatch(/if \( \( nodeVar\d+\.w < 0\.5 \) \) \{\s+discard;/);
  });

  it('forces the alpha to 1 after the cut under alpha_to_coverage_and_one', () => {
    const source =
      'shader_type spatial;\nrender_mode unshaded, alpha_to_coverage_and_one;\nvoid fragment() {\n\tALPHA = 0.3;\n}\n';
    expect(program(source).fragment).toMatch(/discard;\s+\}\s+nodeVar\d+\.w = 1\.0;/);
  });
});

/** The `nodeUniformN` names a stage reads that it never declares. */
function undeclaredUniforms(stage: string): string[] {
  const declared = new Set(
    [...stage.matchAll(/(?:uniform\s+\w+|^\s+\w+)\s+(nodeUniform\d+)\s*(?:\[\s*\d+\s*\])?;/gm)].map(
      (declaration) => declaration[1]
    )
  );
  const read = new Set([...stage.matchAll(/\bnodeUniform\d+\b/g)].map((reading) => reading[0]));
  return [...read].filter((name) => !declared.has(name));
}

describe('transpileSpatial in a gl_compatibility project', () => {
  const LIT = 'shader_type spatial;\nvoid fragment() {\n\tALBEDO = vec3(0.5);\n}\n';
  const compatibility = (source: string) => transpileSpatial(source, { renderingMethod: 'gl_compatibility' });

  it("links the shader into Godot's GLES3 scene template, not Forward+'s", () => {
    const { uniforms } = compatibility(LIT);
    expect(uniforms.has('DirectionalLights.directional_lights.direction')).toBe(true);
    expect(uniforms.has('directional_lights.data.direction')).toBe(false);
  });

  it("decodes the template's sRGB colour into the previewer's linear frame", () => {
    const decode = /0\.0773993808/;
    expect(generatedMaterialProgram(compatibility(LIT).material).fragment).toMatch(decode);
    expect(generatedMaterialProgram(transpileSpatial(LIT).material).fragment).not.toMatch(decode);
  });

  it('writes a point size for every draw, as the GLES3 vertex stage does', () => {
    expect(generatedMaterialProgram(compatibility(LIT).material).vertex).toContain('gl_PointSize');
  });

  it("keeps a source_color sampler in sRGB, as GLES3's template converts ALBEDO itself (scene.glsl:2199)", () => {
    const source =
      'shader_type spatial;\nuniform sampler2D tint : source_color;\nvoid fragment() {\n\tALBEDO = texture(tint, UV).rgb;\n}\n';
    const colourSpaceOf = (spatial: ReturnType<typeof transpileSpatial>) => {
      const tint = spatial.parameters.get('tint')!;
      tint.set(new THREE.DataTexture(new Uint8Array(4), 1, 1));
      return (tint as unknown as { value: { value: THREE.Texture } }).value.value.colorSpace;
    };
    expect([colourSpaceOf(compatibility(source)), colourSpaceOf(transpileSpatial(source))]).toEqual([
      THREE.NoColorSpace,
      THREE.SRGBColorSpace,
    ]);
  });

  /** A shader that reads or writes each built-in GLES3 renames to a GLSL one. */
  const GLSL_BUILT_IN_USES: Readonly<Record<string, string>> = {
    INSTANCE_ID: 'void vertex() {\n\tVERTEX.x += float(INSTANCE_ID);\n}\n',
    VERTEX_ID: 'void vertex() {\n\tVERTEX.x += float(VERTEX_ID);\n}\n',
    FRAGCOORD: 'void fragment() {\n\tALBEDO = vec3(FRAGCOORD.x);\n}\n',
    FRONT_FACING: 'void fragment() {\n\tALBEDO = vec3(FRONT_FACING ? 1.0 : 0.0);\n}\n',
    POINT_COORD: 'void fragment() {\n\tALBEDO = vec3(POINT_COORD, 0.0);\n}\n',
    DEPTH: 'void fragment() {\n\tALBEDO = vec3(0.5);\n\tDEPTH = 0.5;\n}\n',
  };
  const glslBuiltIns = Object.entries(MODE_TABLES['gles3/spatial']!.renames)
    .filter(([, glsl]) => glsl.startsWith('gl_'))
    .map(([name]) => name);

  it.each(glslBuiltIns)('draws a shader that uses %s', (name) => {
    const use = GLSL_BUILT_IN_USES[name];
    expect(use, `a shader that uses ${name}`).toBeDefined();
    const { material } = compatibility(`shader_type spatial;\n${use}`);
    expect(() => generatedMaterialProgram(material)).not.toThrow();
  });
});

describe("a transpiled spatial material's first program", () => {
  it("keys Godot's default shader quality before the first draw, so the first draw keeps its program", () => {
    const material = transpileSpatial(
      'shader_type spatial;\nvoid fragment() { ALBEDO = vec3(0.5); }'
    ).material;
    const { softShadowSamples: taps, penumbraShadowSamples: penumbra } = DEFAULT_SHADOW_QUALITY;
    const softLow = (taps << 8) | (penumbra << 14) | (taps << 20) | (penumbra << 26);
    const mipmapsAndBicubicLightmaps = (1 << 4) | (1 << 5) | (1 << 7);

    expect(material.customProgramCacheKey().split('|').at(-1)!.split(',')).toContain(
      String((softLow | mipmapsAndBicubicLightmaps) >>> 0)
    );
  });
});

describe('a transpiled spatial material built into two programs', () => {
  it('declares every uniform its functions read in the second program too', () => {
    const { material } = transpileSpatial(
      'shader_type spatial;\nvoid fragment() {\n\tALBEDO = vec3(0.6);\n}\n'
    );
    const build = oneBackendBuilds();
    build(material);
    // A uniform read first renumbers every uniform after it, as three's own nodes of a scene do.
    const colour = material.fragmentNode as unknown as ReturnType<typeof vec4>;
    material.fragmentNode = vec4(uniform(0.5).add(colour.xyz), colour.w) as unknown as Node;
    expect(undeclaredUniforms(build(material).fragment)).toEqual([]);
  });
});

describe('the program key of a transpiled spatial material', () => {
  const LIT = 'shader_type spatial;\nvoid fragment() {\n\tALBEDO = vec3(0.6);\n}\n';
  const SAMPLED =
    'shader_type spatial;\nuniform sampler2D tex;\nvoid fragment() {\n\tALBEDO = texture(tex, UV).rgb;\n}\n';
  const keyOf = (spatial: ReturnType<typeof transpileSpatial>) => spatial.material.customProgramCacheKey();

  it('is one key for two translations of one text, so their meshes share one compiled program', () => {
    expect(keyOf(transpileSpatial(LIT))).toBe(keyOf(transpileSpatial(LIT)));
  });

  it('is one key for one text in two files, as the file names only a fault position', () => {
    const [first, second] = [{ file: 'res://a.tres' }, { file: 'res://b.tres' }];
    expect(keyOf(transpileSpatial(LIT, first))).toBe(keyOf(transpileSpatial(LIT, second)));
  });

  it('is one key for the default read of the stored depth and that read named', () => {
    expect(keyOf(transpileSpatial(LIT))).toBe(keyOf(transpileSpatial(LIT, { storedDepthRead: 'fetched' })));
  });

  it('differs for another read of the stored depth', () => {
    expect(keyOf(transpileSpatial(LIT))).not.toBe(
      keyOf(transpileSpatial(LIT, { storedDepthRead: 'sampled' }))
    );
  });

  it('differs for another text', () => {
    expect(keyOf(transpileSpatial(LIT))).not.toBe(keyOf(transpileSpatial(LIT.replace('0.6', '0.5'))));
  });

  it('differs under another rendering method, whose defines change the code', () => {
    const mobile = transpileSpatial(LIT, { renderingMethod: 'mobile' });
    expect(keyOf(transpileSpatial(LIT))).not.toBe(keyOf(mobile));
  });

  it('shares a program for normalised bytes and floats that both sample as vec4', () => {
    const [bytes, floats] = [transpileSpatial(SAMPLED), transpileSpatial(SAMPLED)];
    floats.parameters
      .get('tex')!
      .set(new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType));
    bytes.parameters.get('tex')!.set(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    const build = oneBackendBuilds();
    expect(build(bytes.material)).toEqual(build(floats.material));
    expect(keyOf(bytes)).toBe(keyOf(floats));
  });

  it('is one key when both samplers read textures of one type', () => {
    const [first, second] = [transpileSpatial(SAMPLED), transpileSpatial(SAMPLED)];
    first.parameters.get('tex')!.set(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    second.parameters.get('tex')!.set(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    expect(keyOf(first)).toBe(keyOf(second));
  });
});

describe('disposeSpatial', () => {
  it('frees the material, the added pass material and the row textures', () => {
    const mul = 'shader_type spatial;\nrender_mode blend_mul;\nvoid fragment() {\n\tALBEDO = vec3(0.5);\n}\n';
    const spatial = transpileSpatial(mul, { renderingMethod: 'gl_compatibility' });
    const disposed = [
      spatial.material,
      spatial.addedPassMaterial!,
      ...[...spatial.buffers.values()].map((rows) => rows.texture),
    ].map((freed) => vi.spyOn(freed, 'dispose'));
    disposeSpatial(spatial);

    expect(disposed.map((spy) => spy.mock.calls.length)).toEqual(disposed.map(() => 1));
  });

  it("stops a global sampler's reads of the global", () => {
    const { parameters } = new GlobalShaderUniforms(4096);
    parameters.add('noise', 'sampler2D', null);
    const spatial = transpileSpatial('shader_type spatial;\nglobal uniform sampler2D noise;\n', {
      globals: parameters,
    });
    const freed = vi.spyOn(spatial.parameters.get('noise')!, 'dispose');
    disposeSpatial(spatial);

    expect(freed).toHaveBeenCalledOnce();
  });
});
