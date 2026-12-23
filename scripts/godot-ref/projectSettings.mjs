import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  featureOverrides,
  storedSettings,
} from '../../packages/textscene-core/src/godot/project/features.ts';
import { cEscapeMultiline } from '../../packages/textscene-core/src/godot/string/escapes.ts';
import { sourceServer } from '../sourceServer.mjs';

const CORE = '/packages/textscene-core/src';

/** A name the engine reads without quotes (ustring.cpp:5061). */
const BARE_NAME = /^(?:(?!["=;[\]])[!-~])+$/;

/** Written by the first read. Vite takes a second to load core, so each later read shares it. */
let coreReader;

async function loadCoreReader() {
  const server = await sourceServer();
  try {
    const { parseSettingsFile } = await server.ssrLoadModule(`${CORE}/parser/projectSettingsParser.ts`);
    const { readGameFiles } = await server.ssrLoadModule(`${CORE}/resources/projectSettingsFile.ts`);
    return { parseSettingsFile, readGameFiles };
  } finally {
    await server.close();
  }
}

/**
 * In file order, and empty for a folder `root` with no project file.
 *
 * @canonical What a `project.godot` on disk writes, for a harness script
 */
export async function projectWrites(root) {
  const { parseSettingsFile } = await (coreReader ??= loadCoreReader());
  return parseSettingsFile((await textAt(root, 'res://project.godot')) ?? '').writes;
}

/** `projectWrites` and what the override files that a game loads write over them. */
export async function gameWrites(root) {
  const { readGameFiles } = await (coreReader ??= loadCoreReader());
  const loaded = await readGameFiles({ tryLoad: (path) => textAt(root, path) });
  return loaded ? loaded.flatMap(({ writes }) => writes) : projectWrites(root);
}

async function textAt(root, resPath) {
  const path = resolve(root, resPath.replace(/^res:\/\//, ''));
  return existsSync(path) ? readFile(path, 'utf8') : null;
}

/** `name` as the running project reads it, a string without its quotes, or undefined for no such write. */
export function readSetting(writes, name) {
  const settings = storedSettings(writes);
  return featureOverrides(settings).get(name) ?? settings[name];
}

/** `writes` as text with no heading, less each setting `isDropped` names and all its feature overrides. */
export function withoutSettings(writes, isDropped) {
  return writes
    .filter(([name]) => !isDropped(name.split('.')[0]))
    .map(([name, , written]) => `${writtenName(name)}=${written}`)
    .join('\n');
}

const writtenName = (name) => (BARE_NAME.test(name) ? name : `"${cEscapeMultiline(name)}"`);
