import { describe, expect, it } from 'vitest';
import { parseTscnContent } from '../../../scene/parseScene.js';
import { nodeReference } from '../../reading/index.js';
import { PARTICLES_SHADER_MATERIAL } from './particlesKind.js';
import { parsedShader } from '../../../shaders/language/parseShader.js';
import type { ProjectShaderOptions } from '../../../shaders/rendererShaderOptions.js';
import { staticSnapshot } from '../../reading/staticSnapshot.testkit.js';
import { readShaderIncludes } from './shaderIncludes.js';
import type { ShaderText } from './types.js';

const BASE: ProjectShaderOptions = { decoders: {}, renderingMethod: 'forward_plus' };
const PATH = 'res://patterns/shade.gdshaderinc';
const CODE = 'uniform float shade = 0.5;';

function shaderAt(file: string, path = 'shade.gdshaderinc'): ShaderText {
  return { code: `shader_type spatial;\n#include "${path}"\n`, file, parameters: {}, textures: {} };
}

function read(shader: ShaderText, files: Record<string, string>, base = BASE) {
  const options = readShaderIncludes(staticSnapshot(files), shader, base, false);
  if (!options || options === 'needs-decoders') throw new Error('expected a complete read');
  return parsedShader(shader.code, options);
}

describe('readShaderIncludes', () => {
  it('shares one revision between two surfaces of the same shader', () => {
    const shader = shaderAt('res://patterns/m.gdshader');
    const snapshot = staticSnapshot({ [PATH]: CODE });
    const first = readShaderIncludes(snapshot, shader, BASE, false);
    expect(first).not.toBe(BASE);
    expect(readShaderIncludes(snapshot, shader, BASE, false)).toBe(first);
    expect(readShaderIncludes(staticSnapshot({ [PATH]: CODE + ' ' }), shader, BASE, false)).not.toBe(first);
  });

  it('keeps the same options when a second material sets different uniforms', () => {
    const snapshot = staticSnapshot({ [PATH]: CODE });
    const shader = shaderAt('res://patterns/m.gdshader');
    const first = readShaderIncludes(snapshot, shader, BASE, false);
    const second = { ...shader, parameters: { shade: '0.875' } };
    expect(readShaderIncludes(snapshot, second, BASE, false)).toBe(first);
  });

  it('keeps independent reads when two shader files use the same include', () => {
    const snapshot = staticSnapshot({ [PATH]: CODE });
    const shader = shaderAt('res://patterns/m.gdshader');
    const other = shaderAt('res://patterns/new.gdshader');
    const first = readShaderIncludes(snapshot, shader, BASE, false);
    expect(readShaderIncludes(snapshot, other, BASE, false)).not.toBe(first);
    expect(readShaderIncludes(snapshot, { ...shader }, BASE, false)).toBe(first);
  });

  it('uses the folder of the scene that declared a built-in shader', () => {
    const path = 'res://patterns/room.tscn';
    const scene = [
      '[gd_scene format=3]',
      '[sub_resource type="Shader" id="shader"]',
      'code = "shader_type particles;\\n#include \\"shade.gdshaderinc\\"\\n"',
      '[sub_resource type="ShaderMaterial" id="material"]',
      'shader = SubResource("shader")',
      '[node name="Room" type="Node"]',
    ].join('\n');
    const tables = parseTscnContent(scene, path).sceneGraph!.scenes.get(path)!;
    const reference = nodeReference('SubResource("material")', tables);
    const shader = staticSnapshot({}).read(reference, PARTICLES_SHADER_MATERIAL).value!;
    expect(shader.file).toBe(path + '::shader');
    const { tree } = read(shader, { [PATH]: CODE, 'res://shade.gdshaderinc': 'uniform float wrong;' });
    expect(tree.uniforms[0]?.name).toBe('shade');
  });

  it.each(['res://patterns/m.gdshader', 'res://patterns/m.tres::Body'])(
    'reads a relative path from %s',
    (file) => {
      const { tree } = read(shaderAt(file), { [PATH]: CODE });
      expect(tree.uniforms[0]?.defaultValue).toEqual([0.5]);
    }
  );

  it('loads a ShaderInclude resource stored as text through the same kind', () => {
    const shader = shaderAt('SubResource("code")', 'res://lib.tres');
    const text = `[gd_resource type="ShaderInclude" format=3]\n[resource]\ncode = "${CODE}"`;
    expect(read(shader, { 'res://lib.tres': text }).tree.uniforms[0]?.name).toBe('shade');
  });

  it('selects an include using the current renderer', () => {
    const shader = shaderAt('res://patterns/m.gdshader');
    const files = {
      [PATH]:
        '#if CURRENT_RENDERER == RENDERER_MOBILE\n#include "mobile.gdshaderinc"\n#else\n#include "normal.gdshaderinc"\n#endif',
      'res://patterns/mobile.gdshaderinc': CODE,
    };
    expect(read(shader, files, { ...BASE, renderingMethod: 'mobile' }).tree.uniforms[0]?.name).toBe('shade');
    expect(() => read(shader, files)).toThrow();
  });

  it('refuses a Shader in place of a ShaderInclude', () => {
    const shader = shaderAt('res://patterns/m.gdshader', 'lib.gdshader');
    expect(() => read(shader, { 'res://patterns/lib.gdshader': CODE })).toThrow();
  });

  it('leaves cycle detection to the shader preprocessor', () => {
    const shader = shaderAt('res://patterns/m.gdshader');
    expect(() => read(shader, { [PATH]: '#include "shade.gdshaderinc"' })).toThrow();
  });
});
