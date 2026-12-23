import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { git, mergeBaseWithMain } from '../githooks/changes.mjs';
import { isNegativeFixture } from '../githooks/negativeFixtures.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { BASELINE_DIR, goldenNameOf } from './baselinePath.mjs';
import { findScene } from './findScene.mjs';
import { GOLDEN_SCENES } from './scenes.mjs';

const TEST = /[\w@./-]+\.(?:test|spec)\.[cm]?[jt]sx?\b/g;
const VARIABLE_LABEL = String.raw`\s*The (?:one variable|variables):`;
const VARIABLE_LINE = new RegExp(`^;${VARIABLE_LABEL}`);
const NO_OTHER_GOLDEN_LINE = /^;\s*No other golden:/;
const CHAPTER_DIR = 'scripts/visual/scenes';
const ENTRY_VARIABLE_LINE = new RegExp(`^//${VARIABLE_LABEL}`);

/** The comment lines above the first section other than `[gd_scene]`. */
function headerLines(text) {
  const lines = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || /^\[gd_scene\b/.test(trimmed)) continue;
    if (!trimmed.startsWith(';')) break;
    lines.push(trimmed);
  }
  return lines;
}

function headerLabelErrors(name, file, lines) {
  const errors = [];
  if (!lines.some((line) => VARIABLE_LINE.test(line))) {
    errors.push(`${name}: ${file} header needs a "; The one variable: …" or "; The variables: …" line`);
  }
  if (!lines.some((line) => NO_OTHER_GOLDEN_LINE.test(line))) {
    errors.push(
      `${name}: ${file} header needs a "; No other golden: …" line on why no other golden shows it`
    );
  }
  return errors;
}

const testsCited = (lines) => lines.flatMap((line) => line.match(TEST) ?? []);

/** Each test a fixture's comments cite that is not in `tracked`: a test can go after its golden is in. */
export function unknownTestCites(tracked, root = REPO_ROOT) {
  const dir = join(root, 'scenes', 'fixtures');
  const isTracked = (test) => {
    const ref = test.replace(/^\.\//, '');
    return tracked.some((path) => path === ref || path.endsWith('/' + ref));
  };
  return readdirSync(dir, { recursive: true })
    .filter((name) => name.endsWith('.tscn'))
    .flatMap((name) => {
      const lines = readFileSync(join(dir, name), 'utf8').split('\n');
      return testsCited(lines.filter((line) => line.startsWith(';')))
        .filter((test) => !isTracked(test))
        .map((test) => `scenes/fixtures/${name.replaceAll(sep, '/')} cites unknown test ${test}`);
    });
}

export function goldenHeaderErrors(scenes, existing, root = REPO_ROOT) {
  const errors = [];
  for (const { name, file } of scenes) {
    if (existing.has(name) || isNegativeFixture(file)) continue;
    const path = findScene(file, root);
    if (!path) {
      errors.push(`${name}: missing fixture ${file}`);
      continue;
    }
    if (!path.startsWith(join(root, 'scenes', 'fixtures') + sep)) continue;
    const lines = headerLines(readFileSync(path, 'utf8'));
    errors.push(...headerLabelErrors(name, file, lines));
    if (!testsCited(lines).length) errors.push(`${name}: ${file} header must cite a tracked test file`);
  }
  return errors;
}

/** The trimmed lines of the comment block above the line at `index`, past an entry's lone `{`. */
function commentLinesAbove(lines, index) {
  let end = index;
  if (lines[end - 1]?.trim() === '{') end -= 1;
  let start = end;
  while (start > 0 && lines[start - 1].trim().startsWith('//')) start -= 1;
  return lines.slice(start, end).map((line) => line.trim());
}

/** Whether an entry's comment opens with its variables, or with a `// Chapter: …` note and then them. */
function opensWithVariables(comment) {
  const [first = ''] = comment;
  return first.startsWith('// Chapter:')
    ? comment.some((line) => ENTRY_VARIABLE_LINE.test(line))
    : ENTRY_VARIABLE_LINE.test(first);
}

/** An entry filed away from the goldens its first word names says why on a `// Chapter: …` line. */
function hasChapterNote(text, name) {
  const lines = text.split('\n');
  const index = lines.findIndex((line) => line.includes(`name: '${name}'`));
  return commentLinesAbove(lines, index).some((line) => line.startsWith('// Chapter:'));
}

/** Each new entry, by `names`, in the chapter texts by path that does not open with its variables. */
export function chapterEntryErrors(names, chapters) {
  const errors = [];
  for (const name of names) {
    for (const [path, text] of chapters) {
      const lines = text.split('\n');
      const index = lines.findIndex((line) => line.includes(`name: '${name}'`));
      if (index === -1) continue;
      if (!opensWithVariables(commentLinesAbove(lines, index))) {
        errors.push(
          `${name}: its entry in ${path} must open with "// The one variable: …" or "// The variables: …"`
        );
      }
    }
  }
  return errors;
}

const ENTRY_NAME = /name: '([^']+)'/g;

const firstWord = (name) => name.split('-')[0];

/** Enough goldens to show the chapter, few enough for one line. */
const KIN_SHOWN = 3;

/** Each golden of the chapter texts by path whose first word only goldens of other chapters share. */
export function chapterPrefixErrors(chapters) {
  const chapterOf = new Map();
  for (const [path, text] of chapters)
    for (const [, name] of text.matchAll(ENTRY_NAME)) chapterOf.set(name, path);
  const byFirstWord = Map.groupBy(chapterOf.keys(), firstWord);
  return [...chapterOf].flatMap(([name, path]) => {
    const kin = byFirstWord.get(firstWord(name)).filter((other) => other !== name);
    const kinChapters = new Set(kin.map((other) => chapterOf.get(other)));
    if (kin.length === 0 || kinChapters.has(path) || hasChapterNote(chapters.get(path), name)) return [];
    const chapterList = [...kinChapters].join(' or ');
    return [
      `${name}: its entry in ${path} belongs in ${chapterList}, beside ${kin.slice(0, KIN_SHOWN).join(', ')}, ` +
        'or says why its chapter holds it on a "// Chapter: …" line',
    ];
  });
}

function readChapters() {
  const dir = join(REPO_ROOT, CHAPTER_DIR);
  return new Map(
    readdirSync(dir)
      .filter((name) => name.endsWith('.mjs'))
      .map((name) => [`${CHAPTER_DIR}/${name}`, readFileSync(join(dir, name), 'utf8')])
  );
}

// CI checks all registrations in the static job. Capture artifacts can lack Git history entirely.
export function checkLocalGoldenHeaders(scenes, root = REPO_ROOT, ci = process.env.CI) {
  if (ci === 'true' || !existsSync(join(root, '.git'))) return;
  checkGoldenHeaders(scenes);
}

export function checkGoldenHeaders(
  scenes,
  base = mergeBaseWithMain('HEAD') ?? 'HEAD',
  chapters = readChapters()
) {
  if (base.startsWith('-')) throw new Error('Expected a base revision, got ' + base);
  // scenes.test.mjs enforces one baseline per registration, even when several share one fixture.
  const previous = git('ls-tree', '-r', '--name-only', base, '--', BASELINE_DIR);
  const existing = new Set(previous.split('\n').map(goldenNameOf));
  const tracked = git('ls-files', '-z', '--', '*.test.*', '*.spec.*')
    .split('\0')
    .filter((path) => path && existsSync(join(REPO_ROOT, path)));
  const added = scenes.filter(({ name }) => !existing.has(name)).map(({ name }) => name);
  const errors = [
    ...chapterPrefixErrors(chapters),
    ...unknownTestCites(tracked),
    ...goldenHeaderErrors(scenes, existing),
    ...chapterEntryErrors(added, chapters),
  ];
  if (errors.length) throw new Error(`[visual] Invalid golden headers\n${errors.join('\n')}`);
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { base: { type: 'string' } } });
  checkGoldenHeaders(GOLDEN_SCENES, values.base);
}
