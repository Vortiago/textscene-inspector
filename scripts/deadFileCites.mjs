import { spawnSync } from 'node:child_process';
import { posix } from 'node:path';
import { commentSpans } from '../packages/textscene-dev-kit/src/commentSpans.ts';
import { REPO_ROOT } from './repoRoot.mjs';

/** A path that opens a code span. `vscode:glob.ts` and a path in `thirdparty/` are of another tree. */
const FILE_CITE = /`(?!thirdparty\/|\.[\w.]+[`:])((?:[\w@.-]+\/)*[\w@.-]+\.(?:tsx?|mjs|md))(?=[`:])/g;

/** A path with a part named `a` or `b` is an example. */
const EXAMPLE = /(?:^|\/)[ab][./]/;

/** Claude Code loads one from any folder that has it, so a guide names it in a tree with none. */
const LOADED_WHERE_PRESENT = new Set(['CLAUDE.md', 'CLAUDE.local.md']);

const FENCED_BLOCK = /^ *(```|~~~)[^]*?^ *\1/gm;

/** A record replaced whole keeps the names of its own time. One replaced in part still says what holds. */
const REPLACED_WHOLE = /^(?:- Status: |\*\*)Superseded by ADR-\d{4}[:.]/m;

/** The documents whose names are of another tree or time, each with the reason. */
const OTHER_TREE = [
  [/(?:^|\/)CHANGELOG\.md$/, 'a release names the files it changed'],
  [/^docs\/webgpu-tsl-spike\.md$/, 'it reports the prototype commit that it names'],
  [/^\.claude\/(?:rules|agents)\//, 'its paths are examples, or are of the repository that vendors it'],
  [/^\.claude\/skills\/conventional-commits\//, 'its paths are of the repository that vendors it'],
  [/^\.github\/claude-prepare\//, 'it names the files that its own run writes'],
];

/** Whether the document at `path` says what the present tree holds. */
export function namesPresentFiles(path, text) {
  return !OTHER_TREE.some(([pattern]) => pattern.test(path)) && !REPLACED_WHOLE.test(text);
}

const blankLines = (block) => block.replace(/[^\n]+/g, '');

/** The comments of `source`, each on its own lines, so a cite keeps its line number. */
export function commentsOf(source) {
  const spans = commentSpans(source);
  const codeBefore = (at) =>
    source.slice(at === 0 ? 0 : spans[at - 1].index + spans[at - 1].text.length, spans[at].index);
  return spans.map(({ text }, at) => blankLines(codeBefore(at)) + text).join('');
}

const isOfThisTree = (cite) => !EXAMPLE.test(cite) && !LOADED_WHERE_PRESENT.has(cite);

/** Each file of this tree that `text` names in a code span outside a fenced block, with its line. */
function fileCites(text) {
  const lines = text.replace(FENCED_BLOCK, blankLines).split('\n');
  return lines.flatMap((line, index) =>
    [...line.matchAll(FILE_CITE)]
      .map(([, cite]) => ({ cite, line: index + 1 }))
      .filter(({ cite }) => isOfThisTree(cite))
  );
}

const startsWithDots = (cite) => /^\.\.?\//.test(cite);

/** The paths `cite` can mean in the document at `path`: from its folder, and from each folder above. */
function placesOf(cite, path) {
  const folders = posix.dirname(path).split('/');
  const nearest = posix.join(...folders, cite);
  if (startsWithDots(cite)) return [nearest];
  return folders.map((_, depth) => posix.join(...folders.slice(0, depth), cite)).concat(nearest);
}

/** The paths among `paths` that git ignores, so a clean checkout lacks them until a command writes them. */
function gitIgnored(paths) {
  const { status, stdout, stderr } = spawnSync('git', ['-C', REPO_ROOT, 'check-ignore', '-z', '--stdin'], {
    input: paths.join('\0'),
    encoding: 'utf8',
  });
  // Status 1 says that git ignores none of them.
  if (status > 1) throw new Error(`git check-ignore failed: ${stderr}`);
  return stdout.split('\0').filter(Boolean);
}

/** One line for each file that `documents`, text by path, name and that is not one of `files`. */
export function deadFileCites(documents, files, ignoredOf = gitIgnored) {
  const present = new Set(files);
  const endings = new Set(
    files.flatMap((file) => file.split('/').map((_, at, parts) => parts.slice(at).join('/')))
  );
  const isPresent = (cite, places) => (startsWithDots(cite) ? present.has(places[0]) : endings.has(cite));
  const missing = [...documents].flatMap(([path, text]) =>
    fileCites(text)
      .map(({ cite, line }) => ({ cite, places: placesOf(cite, path), at: `${path}:${line}` }))
      .filter(({ cite, places }) => !isPresent(cite, places))
  );
  if (missing.length === 0) return [];
  // Git refuses to answer for a path outside the repository.
  const inRepository = missing.flatMap(({ places }) => places).filter((place) => !place.startsWith('../'));
  const ignored = new Set(inRepository.length > 0 ? ignoredOf(inRepository) : []);
  return missing
    .filter(({ places }) => !places.some((place) => ignored.has(place)))
    .map(({ at, cite }) => `${at}: ${cite}`);
}
