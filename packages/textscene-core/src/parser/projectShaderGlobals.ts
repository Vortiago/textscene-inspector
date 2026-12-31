import {
  GLOBAL_SHADER_PARAMETER_TYPES,
  type GlobalBufferSettings,
  type GlobalShaderParameter,
} from '../godot/rendering/globalShaderBuffer.js';
import { textToVariant } from '../godot/variant/reader/variantReader.js';
import { projectSetting } from './projectSetting.js';
import {
  projectGlobalShaderBufferSize,
  projectRenderingMethod,
  type ProjectSettings,
} from './projectSettingsParser.js';

/** The project's global buffer: its size, its globals in file order, and its instance colour rule. */
export function projectGlobalShaderBuffer(settings: ProjectSettings | null): GlobalBufferSettings {
  return {
    bufferSize: projectGlobalShaderBufferSize(settings),
    globals: projectShaderGlobals(settings),
    linearisesInstanceColours: projectRenderingMethod(settings) !== 'gl_compatibility',
  };
}

const SECTION = 'shader_globals/';

/** `global_shader_parameters_load_settings` (`material_storage.cpp:1756-1838`), in file order. */
function projectShaderGlobals(settings: ProjectSettings | null): readonly GlobalShaderParameter[] {
  return Object.keys(settings ?? {})
    .filter((key) => key.startsWith(SECTION))
    .flatMap(
      (key) => shaderGlobal(key.slice(SECTION.length).split('/')[0]!, projectSetting(settings, key)!) ?? []
    );
}

function shaderGlobal(name: string, text: string): GlobalShaderParameter | undefined {
  const entries = textToVariant(text);
  if (entries.type !== 'DICTIONARY') return undefined;
  const field = (key: string) =>
    entries.value.find((entry) => entry.key.type === 'STRING' && entry.key.value === key)?.value;
  const type = field('type');
  const value = field('value');
  if (type?.type !== 'STRING' || !value) return undefined;
  const known = GLOBAL_SHADER_PARAMETER_TYPES.find((name) => name === type.value);
  return known && { name, type: known, value };
}
