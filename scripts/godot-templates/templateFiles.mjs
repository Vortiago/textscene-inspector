import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { godotVersion } from '../godot-shader-language/readSource.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';

/** The templates of Godot's RenderingDevice renderers, Forward+ and Mobile. */
export const RD_TEMPLATE_DIR = 'servers/rendering/renderer_rd/shaders';

/** Godot's template directories, each with its key prefix: an `#include` resolves under its own prefix. */
export const TEMPLATE_DIRS = [
  { dir: RD_TEMPLATE_DIR, prefix: '' },
  { dir: 'drivers/gles3/shaders', prefix: 'gles3/' },
];

/** The file the transpiler's link step reads, in core's source. Git ignores it. */
export const TEMPLATE_FILES_PATH = join(
  REPO_ROOT,
  'packages/textscene-core/src/shaders/template/templateFiles.generated.ts'
);

/** Godot's third-party code, which a template includes by its path from the Godot tree. */
export const THIRDPARTY_DIR = 'thirdparty';

/** The FSR templates, left out of the module: with their AMD includes they add about 110 KB of gzip. */
export const WAITS_FOR_FSR = /(^|\/)fsr/;

export const GODOT_LICENCE = ` * Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.`;

/** Every `.glsl` file under `dir`, by its path from `dir`, sorted. */
export function glslFiles(dir) {
  const files = [];
  const walk = (at) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.glsl')) files.push(relative(dir, path).replaceAll('\\', '/'));
    }
  };
  walk(dir);
  return files.sort();
}

/** The paths a text includes, as `glsl_builders.py` resolves them: `thirdparty/` from the tree root. */
function includedPaths(text, path) {
  const code = stripTemplateComments(text, path);
  return Array.from(code.matchAll(/^\s*#include\s+"([^"]+)"/gm), ([, included]) =>
    included.startsWith(`${THIRDPARTY_DIR}/`) ? included : posix.join(dirname(path), included)
  );
}

/** The template files the module holds, by their path from `dir`: every `.glsl` file but FSR's. */
export function templateFileNames(dir) {
  return glslFiles(dir).filter((file) => !WAITS_FOR_FSR.test(file));
}

/** The `thirdparty/` files that `templates` include, directly or through each other, sorted. */
function thirdpartyPaths(godotDir, templates) {
  const found = new Set();
  const read = (path, text) => {
    for (const included of includedPaths(text, path)) {
      if (!included.startsWith(`${THIRDPARTY_DIR}/`) || found.has(included)) continue;
      found.add(included);
      read(included, readFileSync(join(godotDir, included), 'utf8'));
    }
  };
  for (const { path } of templates) read(path, readFileSync(join(godotDir, path), 'utf8'));
  return [...found].sort();
}

/** Each template file of Godot's tree at `godotDir`: its path from the tree and its key in the module. */
export function templatePaths(godotDir) {
  return TEMPLATE_DIRS.flatMap(({ dir, prefix }) =>
    templateFileNames(join(godotDir, dir)).map((file) => ({
      path: `${dir}/${file}`,
      key: `${prefix}${file}`,
    }))
  );
}

/** The FSR templates and the `thirdparty/` files they include, by module key, as the module strips them. */
export function fsrTemplateFiles(godotDir) {
  const templates = TEMPLATE_DIRS.flatMap(({ dir, prefix }) =>
    glslFiles(join(godotDir, dir))
      .filter((file) => WAITS_FOR_FSR.test(file))
      .map((file) => ({ path: `${dir}/${file}`, key: `${prefix}${file}` }))
  );
  const included = thirdpartyPaths(godotDir, templates).map((path) => ({ path, key: path }));
  return Object.fromEntries(
    [...templates, ...included].map(({ path, key }) => [
      key,
      stripTemplateComments(readFileSync(join(godotDir, path), 'utf8'), key),
    ])
  );
}

export function stripTemplateComments(text, path) {
  // Comment markers in quoted paths are literal, and a comment can follow multiplication directly.
  const parts = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*|\/\*.*?(?:\*\/|$)|\*\/(?![*/])|["']/gs;
  const lines = text.split(/(\r\n?|\n)/);
  let blockLine = 0;
  let directive = false;
  for (let i = 0; i < lines.length; i += 2) {
    let line = lines[i];
    if (blockLine) {
      const end = line.indexOf('*/');
      if (end < 0) {
        lines[i] = directive ? '\\' : '';
        continue;
      }
      blockLine = 0;
      line = ' '.repeat(end + 2) + line.slice(end + 2);
    }
    const masked = line.replace(parts, (part) => {
      if (part === '*/' || part.length === 1) throw new Error(`${path}:${i / 2 + 1}: unmatched ${part}`);
      if (part[0] !== '/') return part;
      if (part.startsWith('/*') && part.indexOf('*/', 2) < 0) blockLine = i / 2 + 1;
      return ' '.repeat(part.length);
    });
    const code = masked === lines[i] ? masked : masked.trimEnd();
    directive ||= /^\s*#/.test(code);
    // A directive interrupted by a block comment resumes after it on the same logical line.
    if (blockLine && directive) lines[i] = code + '\\';
    // Trimming up to a backslash would continue a directive onto the next line.
    else lines[i] = code.endsWith('\\') && code !== masked ? code + ' ' : code;
    directive &&= lines[i].endsWith('\\');
  }
  if (blockLine) throw new Error(`${path}:${blockLine}: unmatched /*`);
  return lines.join('');
}

export function renderTemplateFiles(godotDir) {
  const version = godotVersion(readFileSync(join(godotDir, 'version.py'), 'utf8'));
  const files = templatePaths(godotDir).map(({ path, key }) => [
    key,
    readFileSync(join(godotDir, path), 'utf8'),
  ]);
  return renderTemplateModule(version, files);
}

export function renderTemplateModule(version, files) {
  // Package notices are selected by copyright lines in the bundle's inputs.
  const copyrights = new Set();
  const entries = files.map(([key, text]) => {
    for (const [, line] of text.matchAll(/^\s*(?:\/\/|\*) (Copyright\b.*)$/gm)) copyrights.add(line);
    return `  ${JSON.stringify(key)}: ${JSON.stringify(stripTemplateComments(text, key))},`;
  });
  const dirs = TEMPLATE_DIRS.map(({ dir }) => `\`${dir}/\``).join(' and ');
  return `/**
 * GENERATED by \`scripts/godot-templates/install.mjs\` from Godot ${version}'s ${dirs}. Do not edit.
 * Renderer templates without comments, on Godot's lines. Compatibility paths start with \`gles3/\`.
${[...copyrights].map((line) => ` * ${line}`).join('\n')}
${GODOT_LICENCE}
 */

export const TEMPLATE_FILES: Readonly<Record<string, string>> = {
${entries.join('\n')}
};
`;
}
