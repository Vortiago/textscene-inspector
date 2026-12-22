import { cUnescape } from '../../godot/string/escapes.js';
import { getBaseDir, isAbsolutePath, pathJoin, simplifyPath } from '../../godot/string/string.js';
import { BUILT_IN_SHADER_INCLUDES } from '../../godot/rendering/shaderIncludes.js';
import { TEMPLATE_FILES } from '../template/templateFiles.generated.js';
import type { StageLine } from '../template/stages.js';
import { LINE_STEPS, lineCountOf, spendCompileWork, spendLinesOf } from '../language/compileWork.js';
import type { SourcePosition } from '../language/shadingLanguageError.js';
import { ComputeRefusal } from './computeRefusal.js';
import { shownValue } from './shownValue.js';

/** A user's compute file: its path, its text, and how it reads a file it includes. */
export interface ComputeSource {
  readonly path: string;
  readonly text: string;
  /** The text of the file at `path` as the file includes it, or nothing for a missing file. */
  readonly readInclude?: (path: string) => string | undefined;
  /** The name of a `#[versions]` entry. A file without that section has one version, `''`. */
  readonly version?: string;
}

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
      `expected a version named ${shownValue(version)}, found ${[...versions.keys()].join(', ')}`,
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
  let stageCharacters = 0;
  checkSourcePath(source.path, at(String(source.path).slice(0, PATH_CHARACTERS_AT_MOST), 1));
  checkSourceText(source.text, 'this file', at(source.path, 1));
  spendLinesOf(source.text, at(source.path, 1));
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
        stageCharacters = 0;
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
    if (!stripped.startsWith('#include')) {
      stage.push({ text: line, file: source.path, line: index + 1 });
      continue;
    }
    const included = includedText(stripped, source, index + 1);
    stageCharacters += included.text.length;
    checkStageCharacters(stageCharacters, 'the includes of this stage', position);
    for (const includedLine of linesOf(included, position)) stage.push(includedLine);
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
  const { name, value } = versionParts(text);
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
  versions.set(name, `\n${cUnescape(value.slice(1, -1))}\n\n`);
}

/** The first two `=` slices before the first `;`, found without a part for each separator. */
function versionParts(text: string): { name: string; value: string } {
  const head = text.slice(0, text.indexOf(';'));
  const equals = head.indexOf('=');
  if (equals === -1) return { name: head.trim(), value: '' };
  const next = head.indexOf('=', equals + 1);
  return {
    name: head.slice(0, equals).trim(),
    value: head.slice(equals + 1, next === -1 ? undefined : next).trim(),
  };
}

/** Godot sets no limit, so a file, its includes or defines could grow unbounded. Its largest is 106 KB. */
const STAGE_CHARACTERS_AT_MOST = 4 * 1024 * 1024;

function checkStageCharacters(characters: number, what: string, position: SourcePosition): void {
  if (characters > STAGE_CHARACTERS_AT_MOST)
    throw new ComputeRefusal(
      'unsupported',
      `${what}: expected at most ${STAGE_CHARACTERS_AT_MOST} characters, found ${characters}`,
      position
    );
}

/** Refuses text that is not a string, or that is longer than a stage may hold, before it is read. */
export function checkSourceText(
  text: unknown,
  what: string,
  position: SourcePosition
): asserts text is string {
  if (typeof text !== 'string')
    throw new ComputeRefusal(
      'unsupported',
      `${what}: expected text that is a string, found ${shownValue(text)}`,
      position
    );
  checkStageCharacters(text.length, what, position);
}

/** Windows' MAX_PATH: a worker gets a copy of the path at each source position, so length multiplies. */
const PATH_CHARACTERS_AT_MOST = 260;

export function checkSourcePath(path: unknown, position: SourcePosition): asserts path is string {
  if (typeof path !== 'string')
    throw new ComputeRefusal(
      'unsupported',
      `expected a path that is a string, found ${typeof path}`,
      position
    );
  if (path.length > PATH_CHARACTERS_AT_MOST)
    throw new ComputeRefusal(
      'unsupported',
      `expected a path of at most ${PATH_CHARACTERS_AT_MOST} characters, found ${path.length}`,
      position
    );
}

interface IncludedText {
  readonly text: string;
  readonly file: string;
}

function includedText(stripped: string, source: ComputeSource, line: number): IncludedText {
  const position = at(source.path, line);
  const quoted = stripped.replace('#include', '').trim();
  if (!quoted.startsWith('"') || !quoted.endsWith('"') || quoted.length < 2)
    throw new ComputeRefusal(
      'file error',
      `Malformed #include syntax, expected #include "<path>", found instead: ${quoted}`,
      position
    );
  const path = quoted.slice(1, -1).trim();
  checkSourcePath(path, position);
  const builtIn = BUILT_IN_SHADER_INCLUDES[path];
  const file = builtIn ? path : includePath(source.path, path);
  checkSourcePath(file, position);
  const text = builtIn ? TEMPLATE_FILES[builtIn] : source.readInclude?.(file);
  if (!text) throw new ComputeRefusal('file error', `#include failed for file '${path}'.`, position);
  checkSourceText(text, `the include ${file}`, position);
  return { text, file };
}

/** The lines an `#include` adds, framed by the empty lines Godot adds around the text (`:132`). */
function linesOf({ text, file }: IncludedText, position: SourcePosition): StageLine[] {
  spendLinesOf(text, position);
  const included = `\n${text}\n`.split('\n').slice(0, -1);
  return included.map((lineText, index) => ({ text: lineText, file, line: index }));
}

/** A relative include starts from its includer's folder (resource_importer_shader_file.cpp:80). */
const includePath = (from: string, path: string): string =>
  isAbsolutePath(path) ? path : simplifyPath(pathJoin(getBaseDir(from), path));

const VERSION_DEFINES = 'VERSION_DEFINES';

/** `VERSION_DEFINES` replaced as text, each added line placed where the word was. */
function withVersionDefines(lines: readonly StageLine[], defines: string): StageLine[] {
  const added = defines.length - VERSION_DEFINES.length;
  let characters = 0;
  let replaced = 0;
  for (const { text } of lines) {
    const count = text.split(VERSION_DEFINES).length - 1;
    characters += text.length + count * added;
    replaced += count;
  }
  if (!lines.length) return [];
  const position = at(lines[0]!.file, 1);
  checkStageCharacters(characters, 'the version defines of this stage', position);
  spendCompileWork(replaced * lineCountOf(defines) * LINE_STEPS, position);
  return lines.flatMap((line) =>
    line.text.includes(VERSION_DEFINES)
      ? // eslint-disable-next-line work/nested-loop-spends-work -- spent above as `replaced` times the lines of `defines`.
        line.text
          .replaceAll(VERSION_DEFINES, defines)
          .split('\n')
          .map((text) => ({ ...line, text }))
      : [line]
  );
}
