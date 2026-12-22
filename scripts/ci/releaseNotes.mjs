#!/usr/bin/env node
/**
 * Writes the notes for one package's GitHub Release. The notes list the user-facing commits
 * since the package's previous tag that touch the package or a package it ships, grouped by
 * Conventional Commit type. An annotated tag's message goes first, as the highlights.
 * Prints the Markdown on stdout.
 *
 * `--changelog <tag>` prints the notes of `<tag>` and of every lower tag of its package
 * instead, as the CHANGELOG.md that the extension ships.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '../repoRoot.mjs';
import { releasedPackageDirs } from '../workspace.mjs';
import { RELEASE_PACKAGES, listTags, parseReleaseTag, releaseHistory } from './releaseVersion.mjs';

/** The sections of the notes, in order. A commit of any other type is not user-facing. */
const SECTIONS = [
  { title: 'Breaking changes', includes: (commit) => commit.isBreaking },
  { title: 'Features', includes: (commit) => commit.type === 'feat' },
  { title: 'Fixes', includes: (commit) => commit.type === 'fix' },
  { title: 'Performance', includes: (commit) => commit.type === 'perf' },
];

/**
 * Scopes of repository tooling. A `perf(githooks)` commit can touch a package's manifest, yet
 * ships nothing.
 */
const TOOLING_SCOPES = new Set(['ci', 'devcontainer', 'githooks', 'lint', 'visual']);

/** A looser copy of the grammar that the commit-msg hook enforces in conventional-commits/validate.sh. */
const HEADER_RE = /^(\w+)(?:\(([^)]*)\))?(!)?: (.+)$/;
const BREAKING_FOOTER_RE = /^BREAKING[ -]CHANGE: /m;

/** The ASCII separators `readCommits` asks git for: they never occur in a commit message. */
const FIELD_SEPARATOR = '\x1f';
const RECORD_SEPARATOR = '\x1e';

/**
 * @param {string} releasePackage - a key of `RELEASE_PACKAGES`, already checked by releaseVersion.mjs.
 * @returns {string[]} the repo-relative directories whose commits belong in its notes.
 */
export function releaseSources(releasePackage) {
  return releasedPackageDirs(RELEASE_PACKAGES[releasePackage]);
}

/**
 * @param {string} log - `git log` output in the `readCommits` format.
 * @returns {{ type: string, description: string, isBreaking: boolean }[]} one entry per
 *   commit whose header is a Conventional Commit outside a tooling scope, newest first.
 */
export function parseCommitLog(log) {
  return log
    .split(RECORD_SEPARATOR)
    .map((record) => record.trim())
    .filter(Boolean)
    .flatMap((record) => {
      const [subject, body = ''] = record.split(FIELD_SEPARATOR);
      const header = HEADER_RE.exec(subject);
      if (!header) return [];
      const [, type, scope, bang, description] = header;
      if (TOOLING_SCOPES.has(scope)) return [];
      return [{ type, description, isBreaking: Boolean(bang) || BREAKING_FOOTER_RE.test(body) }];
    });
}

/**
 * @param {string} ref - `git for-each-ref` output in the `readHighlights` format.
 * @returns {string} the tag message, or '' for a lightweight tag.
 */
export function parseTagMessage(ref) {
  const [objectType, message = ''] = ref.split(FIELD_SEPARATOR);
  return objectType === 'tag' ? message.trim() : '';
}

function renderSections(commits) {
  const sections = SECTIONS.map(({ title, includes }) => {
    const entries = commits.filter(includes).map((commit) => `- ${commit.description}`);
    return entries.length ? `## ${title}\n\n${entries.join('\n')}` : '';
  }).filter(Boolean);
  return sections.length ? sections.join('\n\n') : 'No user-facing changes.';
}

/**
 * @param {{ highlights: string, commits: ReturnType<typeof parseCommitLog>, compareUrl: string }}
 *   release - `compareUrl` is '' when the repository URL is unknown.
 * @returns {string} the Markdown notes of a release that follows an earlier tag.
 */
export function renderReleaseNotes({ highlights, commits, compareUrl }) {
  const changelog = compareUrl && `**Full changelog**: ${compareUrl}`;
  return [highlights, renderSections(commits), changelog].filter(Boolean).join('\n\n');
}

/**
 * @param {string} notes - the Markdown of one release's notes.
 * @returns {string} the notes with each heading one level lower, to sit under a release heading.
 */
export function demoteHeadings(notes) {
  return notes.replace(/^#{1,5} /gm, '#$&');
}

/**
 * @param {{ version: string, date: string, notes: string }[]} releases - newest first. `date`
 *   is `YYYY-MM-DD`.
 * @returns {string} the Markdown changelog, one section per release.
 */
export function renderChangelog(releases) {
  const sections = releases.map(
    ({ version, date, notes }) => `## ${version} (${date})\n\n${demoteHeadings(notes)}`
  );
  return ['# Changelog', ...sections].join('\n\n');
}

function git(args) {
  return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' });
}

function readCommits(previousTag, tag, releasePackage) {
  const format = `--format=%s${FIELD_SEPARATOR}%b${RECORD_SEPARATOR}`;
  const range = `${previousTag}..${tag}`;
  return git(['log', '--no-merges', format, range, '--', ...releaseSources(releasePackage)]);
}

/** The subject and the body, not `%(contents)`, which also holds a signed tag's signature. */
function readHighlights(tag) {
  const format = `--format=%(objecttype)${FIELD_SEPARATOR}%(contents:subject)%0a%0a%(contents:body)`;
  return git(['for-each-ref', format, `refs/tags/${tag}`]);
}

/** The tagger date of an annotated tag, the commit date of a lightweight one. */
function readTagDate(tag) {
  const date = git(['for-each-ref', '--format=%(creatordate:short)', `refs/tags/${tag}`]).trim();
  if (!date) throw new Error(`expected the tag ${tag} in the repository, found none`);
  return date;
}

function compareUrl(previousTag, tag) {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY } = process.env;
  if (!GITHUB_SERVER_URL || !GITHUB_REPOSITORY) return '';
  return `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/compare/${previousTag}...${tag}`;
}

/** A first release lists no commits: the whole history would be its changelog. */
function writeNotes(tag, releasePackage, previousTag) {
  const highlights = parseTagMessage(readHighlights(tag));
  if (!previousTag) return highlights || 'First public release.';
  return renderReleaseNotes({
    highlights,
    commits: parseCommitLog(readCommits(previousTag, tag, releasePackage)),
    compareUrl: compareUrl(previousTag, tag),
  });
}

function writeChangelog(tag) {
  const releasePackage = parseReleaseTag(tag)?.package;
  const releases = releaseHistory(tag, listTags()).map((release) => ({
    version: release.version,
    date: readTagDate(release.tag),
    notes: writeNotes(release.tag, releasePackage, release.previousTag),
  }));
  return renderChangelog(releases);
}

function write(args) {
  if (args[0] === '--changelog') return writeChangelog(args[1] ?? '');
  const [tag = '', releasePackage = '', previousTag = ''] = args;
  return writeNotes(tag, releasePackage, previousTag);
}

function main() {
  try {
    console.log(write(process.argv.slice(2)));
  } catch (error) {
    console.error(`[releaseNotes] ${error.message}`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
