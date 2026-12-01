import { lineAt } from '../godot-shader-language/cppText.mjs';

/** The file filling each table's actions and the comment its block follows. `gles3/` keys Compatibility. */
export const MODE_TABLE_SOURCES = {
  sky: { file: 'servers/rendering/renderer_rd/environment/sky.cpp' },
  fog: { file: 'servers/rendering/renderer_rd/environment/fog.cpp' },
  particles: { file: 'servers/rendering/renderer_rd/storage_rd/particles_storage.cpp' },
  spatial: { file: 'servers/rendering/renderer_rd/forward_clustered/scene_shader_forward_clustered.cpp' },
  canvas_item: { file: 'servers/rendering/renderer_rd/renderer_canvas_render_rd.cpp' },
  'gles3/spatial': { file: 'drivers/gles3/storage/material_storage.cpp', after: '// Setup Scene compiler' },
  'gles3/sky': { file: 'drivers/gles3/storage/material_storage.cpp', after: '// Setup Sky compiler' },
};

/** `DefaultIdentifierActions`' values, kept by a field the renderer leaves unset (shader_compiler.h:95). */
const DEFAULT_ACTIONS = {
  default_filter: 'FILTER_NEAREST',
  default_repeat: 'REPEAT_DISABLE',
  base_texture_binding_index: 0,
  texture_layout_set: 0,
  base_uniform_string: '',
  global_buffer_array_variable: '',
  instance_uniform_index_variable: '',
  base_varying_index: 0,
  apply_luminance_multiplier: false,
  check_multiview_samplers: false,
};

/** A singleton's setting read at start: each reads its project setting's default, `false`. */
const SINGLETON_SETTING = /^\w+(?:::\w+)*::get_singleton\(\)->\w+(?:\(\))?$/;

/** `String::num` with no decimals given (`core/string/ustring.cpp:1405`): 14 decimals, trailing zeros cut. */
export function godotNum(value) {
  const decimals = Math.abs(value) > 10 ? 14 - Math.floor(Math.log10(Math.abs(value))) : 14;
  return value.toFixed(decimals).replace(/\.?0+$/, '');
}

const MATH_CONSTANTS = { 'Math::PI': Math.PI, 'Math::TAU': 2 * Math.PI, 'Math::E': Math.E };

/** The count of user data slots of a particle (`particles_storage.h`, `MAX_USERDATAS`). */
const MAX_USERDATAS = 6;

const MAPS = ['renames', 'usage_defines', 'render_mode_defines', 'custom_samplers'];

/** A string literal, `String::num` of a constant, a number or an enumerator. */
function valueOf(expression) {
  const text = expression.trim();
  const literal = /^"((?:[^"\\]|\\.)*)"$/.exec(text);
  if (literal) return JSON.parse(`"${literal[1]}"`);
  const num = /^String::num\((Math::\w+)\)$/.exec(text);
  if (num && num[1] in MATH_CONSTANTS) return godotNum(MATH_CONSTANTS[num[1]]);
  if (/^-?\d+$/.test(text)) return Number(text);
  if (text === 'true' || text === 'false') return text === 'true';
  if (SINGLETON_SETTING.test(text)) return false;
  const enumerator = /(?:^|::)(\w+)$/.exec(text);
  if (enumerator) return enumerator[1];
  throw new Error(`expected a literal, String::num or an enumerator in the actions, found ${text}`);
}

/** `if (!setting) {`, whose body runs at the setting's default, `false`. */
function isUnsetSettingBranch(text) {
  const condition = /^if \(!(.+)\) \{$/.exec(text)?.[1];
  return condition !== undefined && (/^\w+$/.test(condition) || SINGLETON_SETTING.test(condition));
}

/** Particle user data loops are unrolled, and a project setting reads as its default, `false`. */
function statements(cpp, { file, after }) {
  const from = after === undefined ? 0 : cpp.indexOf(after);
  if (from < 0) throw new Error(`expected "${after}" in ${file}, found none`);
  const start = cpp.indexOf('ShaderCompiler::DefaultIdentifierActions actions;', from);
  const initialize = /\w+\.initialize\(actions\);/g;
  initialize.lastIndex = start;
  const end = cpp.lastIndexOf('\n', initialize.exec(cpp)?.index ?? -1);
  if (start < 0 || end < 0) throw new Error(`expected the actions of a shader type in ${file}, found none`);
  const firstLine = lineAt(cpp, start);
  const lines = cpp.slice(start, end).split('\n');
  const out = [];
  for (let index = 1; index < lines.length; index += 1) {
    const text = lines[index].replace(/\/\/.*$/, '').trim();
    const line = firstLine + index;
    if (text === '' || text === '}' || /^bool \w+ = GLOBAL_GET\(/.test(text)) continue;
    if (isUnsetSettingBranch(text)) continue;
    if (/^for \(int i = 0; i < ParticlesShader::MAX_USERDATAS; i\+\+\) \{$/.test(text)) {
      const body = [];
      while (!/^\}$/.test(lines[++index].trim())) body.push(lines[index].trim());
      for (let slot = 1; slot <= MAX_USERDATAS; slot += 1)
        for (const each of body) {
          if (each.startsWith('String udname')) continue;
          const unrolled = each
            .replaceAll('udname', `"USERDATA${slot}"`)
            .replaceAll('" + itos(i + 1) + "', `${slot}`)
            .replace(/" \+ itos\(i \+ 1\);$/, `${slot}";`);
          out.push({ text: unrolled, line });
        }
      continue;
    }
    out.push({ text, line });
  }
  return out;
}

/** The mode table of the shader type whose actions `cpp` fills, at `source`. */
export function modeTable(cpp, source) {
  const { file } = source;
  const table = { ...Object.fromEntries(MAPS.map((map) => [map, {}])), ...DEFAULT_ACTIONS };
  for (const { text, line } of statements(cpp, source)) {
    const entry = /^actions\.(\w+)\["(\w+)"\] = (.+);$/.exec(text);
    if (entry && MAPS.includes(entry[1])) {
      table[entry[1]][entry[2]] = valueOf(entry[3]);
      continue;
    }
    const field = /^actions\.(\w+) = (.+);$/.exec(text);
    if (!field) throw new Error(`${file}:${line}: expected an assignment to the actions, found ${text}`);
    table[field[1]] = valueOf(field[2]);
  }
  return table;
}
