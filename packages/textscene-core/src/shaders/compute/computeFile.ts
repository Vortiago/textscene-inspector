import { TEMPLATE_FILES } from '../template/templateFiles.generated.js';
import type { StageLine } from '../template/stages.js';
import { ComputeRefusal } from './computeRefusal.js';

/** A user's compute file: its path, its text, and how it reads a file it includes. */
export interface ComputeSource {
  readonly path: string;
  readonly text: string;
  /** The text of the file at `path` as the file includes it, or nothing for a missing file. */
  readonly readInclude?: (path: string) => string | undefined;
  /** The name of a `#[versions]` entry. A file without that section has one version, `''`. */
  readonly version?: string;
}

/** The files `ShaderIncludeDB` serves before the project's (`renderer_scene_render_rd.cpp:1684`). */
const BUILT_IN_INCLUDES: Readonly<Record<string, string>> = {
  'godot/decal_data_inc.glsl': 'decal_data_inc.glsl',
  'godot/light_data_inc.glsl': 'light_data_inc.glsl',
  'godot/scene_data_inc.glsl': 'scene_data_inc.glsl',
};

const STAGES = ['vertex', 'fragment', 'tesselation_control', 'tesselation_evaluation', 'compute'];

/** The parts of a file `RDShaderFile::parse_versions_from_text` reads (`rendering_device_binds.cpp:40`). */
interface FileParts {
  readonly versions: Map<string, string>;
  readonly stageLines: Map<string, StageLine[]>;
}

/** A line Godot reads before its first section, where a comment line is skipped (`:96`). */
const isCommentLine = (text: string) => text.startsWith('//') || text.startsWith('/*');

/** The lines of the compute stage of `source` at its version, with `VERSION_DEFINES` replaced. */
export function computeStageLines(source: ComputeSource): StageLine[] {
  const { versions, stageLines } = fileParts(source);
  const stages = [...stageLines.keys()];
  if (!stageLines.has('compute'))
    throw new ComputeRefusal(
      'file error',
      `expected a #[compute] section, found ${stages.join(', ') || 'none'}`,
      at(source.path, 1)
    );
  if (stages.length > 1)
    throw new ComputeRefusal(
      'file error',
      'When writing compute shaders, [compute] mustbe the only stage present.',
      at(source.path, 1)
    );
  const version = source.version ?? '';
  const defines = versions.size === 0 && version === '' ? '' : versions.get(version);
  if (defines === undefined)
    throw new ComputeRefusal(
      'file error',
      `expected a version named "${version}", found ${[...versions.keys()].join(', ')}`,
      at(source.path, 1)
    );
  return withVersionDefines(stageLines.get('compute')!, defines);
}

const at = (file: string, line: number) => ({ file, line, column: 1 });

function fileParts(source: ComputeSource): FileParts {
  const versions = new Map<string, string>();
  const stageLines = new Map<string, StageLine[]>();
  let stage: StageLine[] | undefined;
  let isReadingVersions = false;
  const lines = source.text.split('\n');
  for (const [index, line] of lines.entries()) {
    const position = at(source.path, index + 1);
    const stripped = line.trim();
    if (stripped.startsWith('#[') && stripped.endsWith(']')) {
      const section = stripped.slice(2, -1).trim();
      if (section === 'versions') {
        if (stageLines.size > 0)
          throw new ComputeRefusal(
            'file error',
            'Invalid shader file, #[versions] must be the first section found.',
            position
          );
        isReadingVersions = true;
      } else if (STAGES.includes(section)) {
        if (stageLines.has(section))
          throw new ComputeRefusal(
            'file error',
            `Invalid shader file, stage appears twice: ${section}`,
            position
          );
        stage = [];
        stageLines.set(section, stage);
        isReadingVersions = false;
      }
      continue;
    }
    if (!stage && stripped !== '' && isCommentLine(stripped)) continue;
    if (isReadingVersions) {
      if (stripped !== '') readVersion(stripped, versions, position);
      continue;
    }
    if (!stage) {
      if (stripped !== '')
        throw new ComputeRefusal(
          'file error',
          `Text was found that does not belong to a valid section: ${stripped}`,
          position
        );
      continue;
    }
    if (stripped.startsWith('#include')) stage.push(...includedLines(stripped, source, index + 1));
    else stage.push({ text: line, file: source.path, line: index + 1 });
  }
  return { versions, stageLines };
}

/** `name = "<defines with C escaping>";`, Godot's version syntax (`:107`). */
function readVersion(text: string, versions: Map<string, string>, position: ReturnType<typeof at>): void {
  const syntax = 'Version syntax is `version = "<defines with C escaping>";`.';
  if (!text.includes('='))
    throw new ComputeRefusal('file error', `Missing \`=\` in '${text}'. ${syntax}`, position);
  if (!text.includes(';'))
    throw new ComputeRefusal('file error', `Missing \`;\` in '${text}'. ${syntax}`, position);
  const [name = '', value = ''] = text
    .split(';')[0]!
    .split('=')
    .map((part) => part.trim());
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
    throw new ComputeRefusal(
      'file error',
      `Version names must be valid identifiers, found '${name}' instead.`,
      position
    );
  if (!value.startsWith('"') || !value.endsWith('"') || value.length < 2)
    throw new ComputeRefusal(
      'file error',
      `Version text must be quoted using "", instead found '${value}'.`,
      position
    );
  versions.set(name, `\n${unescapeC(value.slice(1, -1))}\n\n`);
}

const C_ESCAPES: Readonly<Record<string, string>> = {
  n: '\n',
  t: '\t',
  r: '\r',
  '"': '"',
  "'": "'",
  '\\': '\\',
  a: '\x07',
  b: '\b',
  f: '\f',
  v: '\v',
};

/** `String::c_unescape`: the escapes of a C string literal. */
const unescapeC = (text: string) =>
  text.replace(/\\(.)/g, (whole, letter: string) => C_ESCAPES[letter] ?? whole);

/** The lines an `#include` adds, framed by the empty lines Godot adds around the text (`:132`). */
function includedLines(stripped: string, source: ComputeSource, line: number): StageLine[] {
  const position = at(source.path, line);
  const quoted = stripped.replace('#include', '').trim();
  if (!quoted.startsWith('"') || !quoted.endsWith('"') || quoted.length < 2)
    throw new ComputeRefusal(
      'file error',
      `Malformed #include syntax, expected #include "<path>", found instead: ${quoted}`,
      position
    );
  const path = quoted.slice(1, -1).trim();
  const builtIn = BUILT_IN_INCLUDES[path];
  const text = builtIn ? TEMPLATE_FILES[builtIn] : source.readInclude?.(includePath(source.path, path));
  if (!text) throw new ComputeRefusal('file error', `#include failed for file '${path}'.`, position);
  const included = `\n${text}\n`.split('\n').slice(0, -1);
  const file = builtIn ? path : includePath(source.path, path);
  return included.map((lineText, index) => ({ text: lineText, file, line: index }));
}

/** A relative include is relative to the folder of the file that includes it (`resource_importer_shader_file.cpp:80`). */
function includePath(from: string, path: string): string {
  if (path.startsWith('/') || path.includes('://')) return path;
  const folder = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
  return normalised(`${folder}${path}`);
}

function normalised(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/** `VERSION_DEFINES` replaced as text, each added line placed where the word was. */
function withVersionDefines(lines: readonly StageLine[], defines: string): StageLine[] {
  return lines.flatMap((line) =>
    line.text.includes('VERSION_DEFINES')
      ? line.text
          .replaceAll('VERSION_DEFINES', defines)
          .split('\n')
          .map((text) => ({ ...line, text }))
      : [line]
  );
}
