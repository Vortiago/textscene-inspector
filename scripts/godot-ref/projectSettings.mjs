import {
  featureOverrides,
  storedSettings,
} from '../../packages/textscene-core/src/godot/project/features.ts';
import {
  INITIAL_SCAN_STATE,
  isIncompleteState,
  scanValueChunk,
  stripLineComment,
} from '../../packages/textscene-core/src/godot/variant/valueScan.ts';

/** To the first `]` with no backslash before it (variant_parser.cpp:1757). */
const HEADING = /^\[((?:[^\]]|(?<=\\)\])*)\]/;
const ASSIGNMENT = /^(?:"((?:[^"\\]|\\.)*)"|([^\s="]+))\s*=(.*)$/;
/** A name the engine reads without quotes (ustring.cpp:5061). */
const BARE_NAME = /^(?:(?!["=;[\]])[!-~])+$/;

const DISABLE_OVERRIDE_FILES = 'application/config/disable_project_settings_override';
const NAMED_OVERRIDE_FILE = 'application/config/project_settings_override';

/** In file order, each heading and key joined to one name (project_settings.cpp:982). */
function writtenSettings(ini) {
  const written = [];
  let section = '';
  let scan = INITIAL_SCAN_STATE;
  for (const line of (ini ?? '').split(/\r?\n/)) {
    const code = stripLineComment(line, scan.inString);
    if (isIncompleteState(scan)) {
      written.at(-1).value += `\n${code}`;
      scan = scanValueChunk(code, scan);
      continue;
    }
    const heading = HEADING.exec(code.trimStart());
    if (heading) section = heading[1].trim() || section;
    const assignment = heading ? null : ASSIGNMENT.exec(code.trimStart());
    if (!assignment) continue;
    const [, quotedKey, bareKey, value] = assignment;
    const key = quotedKey ?? bareKey;
    written.push({ name: section ? `${section}/${key}` : key, value });
    scan = scanValueChunk(value, INITIAL_SCAN_STATE);
  }
  return written;
}

/** `name` as the running project reads it, a string without its quotes, or undefined where `ini` has none. */
export function readSetting(ini, name) {
  const settings = storedSettings(
    writtenSettings(ini).map((written) => [written.name, settingValue(written.value.trim())])
  );
  return featureOverrides(settings).get(name) ?? settings[name];
}

/** A string without its quotes, and null for a Nil. */
function settingValue(value) {
  return value === 'null' || value === 'nil' ? null : value.replace(/^"([\s\S]*)"$/, '$1');
}

/** `ini` with no heading and without the settings `isDropped` names, each with all its feature overrides. */
export function withoutSettings(ini, isDropped) {
  return settingLines(writtenSettings(ini).filter(({ name }) => !isDropped(name.split('.')[0])));
}

/** `ini` under the override files, which a game loads and the editor not (project_settings.cpp:773, :872). */
export async function gameSettings(ini, readFileText) {
  const loaded = await loadOver(ini, 'res://override.cfg', readFileText);
  return loadOver(loaded, readSetting(loaded, NAMED_OVERRIDE_FILE), readFileText);
}

async function loadOver(ini, path, readFileText) {
  if (!path || readSetting(ini, DISABLE_OVERRIDE_FILES) === 'true') return ini;
  const override = await readFileText(path);
  return override === null ? ini : settingLines([ini, override].flatMap(writtenSettings));
}

function settingLines(written) {
  return written
    .map(({ name, value }) => `${BARE_NAME.test(name) ? name : `"${name}"`}=${value.trim()}`)
    .join('\n');
}
