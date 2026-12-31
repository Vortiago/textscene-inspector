import { describe, expect, it } from 'vitest';
import { variant } from '../godot/variant/value/variant';
import { parseProjectSettings } from './projectSettingsParser';
import { projectGlobalShaderBuffer } from './projectShaderGlobals';

const projectShaderGlobals = (settings: Parameters<typeof projectGlobalShaderBuffer>[0]) =>
  projectGlobalShaderBuffer(settings).globals;

const globalsOf = (section: string) =>
  projectShaderGlobals(parseProjectSettings(`[shader_globals]\n\n${section}`));

describe('projectGlobalShaderBuffer globals', () => {
  it('reads each global as Godot writes it, a type and a value over several lines', () => {
    expect(globalsOf('tint={\n"type": "color",\n"value": Color(1, 0, 0, 1)\n}\n')).toEqual([
      { name: 'tint', type: 'color', value: variant('COLOR', { r: 1, g: 0, b: 0, a: 1 }) },
    ]);
  });

  it('keeps the order of the file', () => {
    const globals = globalsOf(
      'b={\n"type": "float",\n"value": 0.25\n}\na={\n"type": "vec3",\n"value": Vector3(0.2, 0.4, 0.6)\n}\n'
    );
    expect(globals.map(({ name }) => name)).toEqual(['b', 'a']);
  });

  it('gives a global the value of its override, and each override a global of its own name', () => {
    const globals = globalsOf(
      ['tint', 1, 'tint.pc', 2, 'lone.pc', 3, 'web', 4, 'web.web', 5]
        .map((part) =>
          typeof part === 'string' ? `${part}={\n"type": "float",\n` : `"value": ${part}.0\n}\n`
        )
        .join('')
    );
    expect(globals.map(({ name, value }) => [name, value.value])).toEqual([
      ['tint', 2],
      ['tint.pc', 2],
      ['lone.pc', 3],
      ['web', 4],
      ['web.web', 5],
    ]);
  });

  it('reads a sampler value as the path of its texture', () => {
    expect(globalsOf('tex={\n"type": "sampler2D",\n"value": "res://atlas.png"\n}\n')).toEqual([
      { name: 'tex', type: 'sampler2D', value: variant('STRING', 'res://atlas.png') },
    ]);
  });

  it('skips an entry with no type, no value or a type Godot does not name', () => {
    const globals = globalsOf(
      'a={\n"value": 1.0\n}\nb={\n"type": "float"\n}\nc={\n"type": "vec5",\n"value": 1.0\n}\nd={\n"type": "int",\n"value": 3\n}\n'
    );
    expect(globals.map(({ name }) => name)).toEqual(['d']);
  });

  it('names a global by the part of its key after the first slash, as get_slicec does', () => {
    expect(globalsOf('a/b={\n"type": "float",\n"value": 1.0\n}\n').map(({ name }) => name)).toEqual(['a']);
  });

  it('reads no global from a project without the section, or from no project', () => {
    expect(projectShaderGlobals(parseProjectSettings('[application]\n\nconfig/name="x"\n'))).toEqual([]);
    expect(projectShaderGlobals(null)).toEqual([]);
  });
});

describe('projectGlobalShaderBuffer instance colours', () => {
  it.each([
    ['gl_compatibility', false],
    ['mobile', true],
    ['forward_plus', true],
  ])('has %s linearise instance colours: %s', (method, linearises) => {
    const settings = parseProjectSettings(`[rendering]\n\nrenderer/rendering_method="${method}"\n`);

    expect(projectGlobalShaderBuffer(settings).linearisesInstanceColours).toBe(linearises);
  });

  it('linearises instance colours with no project', () => {
    expect(projectGlobalShaderBuffer(null).linearisesInstanceColours).toBe(true);
  });
});
