import { relative, resolve, sep } from 'node:path';
import { parse } from 'yaml';
import { REPO_ROOT } from '../repoRoot.mjs';
import { failureReason, resultOf } from './claudeSession.mjs';

/** `--flag value` and `--flag "a value"`, the two forms in the workflow's `claude_args`. */
const ARGUMENT = /--([\w-]+)\s+(?:"([^"]*)"|(\S+))/g;

/** A local review reads git and files, and writes no comment on GitHub. */
const isLocalReadOnly = (tool) => !tool.startsWith('mcp__') && !tool.startsWith('Bash(gh ');

/** What `/code-review` fetches REVIEW.md with. It goes on without the bar when the fetch is refused. */
export const REVIEW_BAR_FETCH = ['fetch', 'origin', '+HEAD:refs/code-review/origin-head'];

/** `git diff`, `git log` and `git show` write their output to any file this option names. */
const GIT_WRITES_A_FILE = 'Bash(git *--output*)';

/** Reads the value of a flag that the GitHub review passes to Claude. */
function workflowArguments(workflow) {
  const step = parse(workflow).jobs?.review?.steps?.find(({ id }) => id === 'claude');
  const text = step?.with?.claude_args;
  if (!text) throw new Error('expected the claude_args of the step "claude" in the review workflow');
  const values = new Map(
    [...text.matchAll(ARGUMENT)].map(([, flag, quoted, bare]) => [flag, quoted ?? bare])
  );
  return (flag) => {
    if (values.has(flag)) return values.get(flag);
    throw new Error(`expected --${flag} in the claude_args of the review workflow`);
  };
}

/**
 * The arguments of `claude` for a local review with the bar, the model and the effort of the GitHub review.
 *
 * @param {string} workflow - the text of `claude-review.yml`.
 * @param {string} branch - the local branch that holds the change.
 */
export function reviewArguments(workflow, branch) {
  const valueOf = workflowArguments(workflow);
  const bar = valueOf('append-system-prompt').replace(/pr-\$\{\{[^}]*\}\}/g, () => branch);
  const tools = [
    ...valueOf('allowedTools').split(',').filter(isLocalReadOnly),
    `Bash(git ${REVIEW_BAR_FETCH.join(' ')})`,
  ];
  return [
    ...['--print', '--output-format', 'json'],
    ...['--model', valueOf('model'), '--effort', valueOf('effort')],
    ...['--append-system-prompt', bar, '--allowedTools', tools.join(',')],
    ...['--disallowedTools', GIT_WRITES_A_FILE],
    // The diff can hold text that asks for a write or for a server of the host, such as mail.
    ...['--permission-mode', 'dontAsk', '--setting-sources', 'project', '--strict-mcp-config'],
  ];
}

/** A second look at a whole file always finds something new, so the review of a fix reads the fix alone. */
const fixScope = (branchBase) => [
  `These changes fix a branch that starts at ${branchBase}, and earlier reviews read the rest of the branch.`,
  'Report what these changes break or leave half fixed.',
  `Call a fault pre-existing only when ${branchBase} has it too.`,
  '',
];

/**
 * What one review session reads: the skill's command, then the files of its group.
 *
 * @param {{ base: string, head: string, files: string[], branchBase: string }} range - from the base of the
 *   branch, or from the commit that the last review of the files read.
 */
export function reviewPrompt({ base, head, files, branchBase }) {
  return [
    `/code-review high --include-nits --max-findings all ${base}...${head}`,
    '',
    'Review only the changes of these files. Other sessions review the other files of the change:',
    '',
    ...files.map((file) => `- ${file}`),
    '',
    ...(base === branchBase ? [] : fixScope(branchBase)),
    // A nit past the limit of five comes back in the next review, as one more round.
    'Report every nit and every pre-existing fault: the limits of REVIEW.md on their number do not apply here.',
    'End with one ```json block that holds the array of the findings, or `[]` when you find none.',
  ].join('\n');
}

/** The line a JSON list starts on, at any indent. A Markdown link starts with a bracket too. */
const LIST_START = /^\s*\[\s*(?:[{\]]|$)/;

/** What `/code-review` says of a review with no bar. */
const BAR_LEFT_OUT = /REVIEW\.md (?:wasnt|was not) followed/;
/** A report about this file quotes that sentence, and the quote ends with it. */
const QUOTED_BAR_LEFT_OUT = /["“'‘`]REVIEW\.md (?:wasn['’]t|was not) followed[.:,]?["”'’`]/g;
const MARKUP = /[*_`"“”'‘’]/g;

const isBarLeftOut = (words) => BAR_LEFT_OUT.test(words.replace(QUOTED_BAR_LEFT_OUT, '').replace(MARKUP, ''));

const SEVERITIES = ['important', 'nit', 'pre_existing'];

/** The two fields of each finding, in a list, in a bullet or alone. A sentence can quote one of them. */
const listsAFinding = (words) => /"severity"\s*:/.test(words) && /"summary"\s*:/.test(words);

/** The last list of a report, which can quote another one before it, and the words around it. */
function splitReport(report) {
  const lines = report.split('\n');
  const start = lines.findLastIndex((line) => LIST_START.test(line));
  if (start === -1) return { words: report };
  const list = lines.splice(start, listLength(lines.slice(start))).join('\n');
  return { list, words: lines.join('\n') };
}

/** How many lines the list on the first one takes: all of them for a list that does not read. */
function listLength(lines) {
  const isEnd = (line, index) => line.trimEnd().endsWith(']') && isJson(lines.slice(0, index + 1).join('\n'));
  return lines.findIndex(isEnd) + 1 || lines.length;
}

function isJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function parseAnswer(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`expected a JSON answer, got: ${text}`, { cause: error });
  }
}

/** The answer does not say whether the session tried a refused read of the bar again. */
const READS_THE_BAR = /\bfetch\b[^&|;]*refs\/code-review\/|\bshow\b[^&|;]*:REVIEW\.md/;

/**
 * The findings of a completed review. Another review throws, so that it never reads as a clean one.
 *
 * @param {string} text - what `claude --print --output-format json` writes.
 * @returns {Omit<import('./reviewLog.mjs').LoggedFinding, 'isOnChangedLine'>[]}
 */
export function parseReviewAnswer(text) {
  const answer = resultOf(parseAnswer(text));
  const { is_error: isError, subtype, result, permission_denials: denials = [] } = answer;
  if (isError || subtype !== 'success') {
    throw new Error(`the review did not complete: ${failureReason(answer)}`);
  }
  const isBarRefused = denials.some(({ tool_input: input }) => READS_THE_BAR.test(input?.command));
  const { list, words } = splitReport(result);
  if (isBarRefused || isBarLeftOut(words)) {
    throw new Error(`the review did not follow REVIEW.md: ${result}`);
  }
  if (!list) throw new Error(`the review ended with no list of findings: ${result}`);
  if (listsAFinding(words)) {
    throw new Error(`expected every finding in the last list, found others before it: ${result}`);
  }
  return findingsOf(list);
}

/** A list that does not read is in no log, so its error holds the words of the review. */
function findingsOf(list) {
  try {
    return JSON.parse(list).map(findingOf);
  } catch (error) {
    throw new Error(`expected a JSON array of findings: ${error.message}, in this list:\n${list}`, {
      cause: error,
    });
  }
}

/** A session reads files by their whole path, and can name one that way. */
const repositoryPath = (file) => relative(REPO_ROOT, resolve(REPO_ROOT, file)).split(sep).join('/');

/** REVIEW.md writes a severity as `🟣 **Pre-existing**`, and the skill as `pre_existing`. */
const severityOf = ({ severity }) =>
  String(severity)
    .replace(/[^\w -]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[- ]/g, '_');

function findingOf(reported) {
  const { file, line, summary, failure_scenario: scenario } = reported;
  const severity = severityOf(reported);
  if (!file || !summary || !SEVERITIES.includes(severity)) {
    throw new Error(
      `expected a finding with a file, a summary and one severity of ${SEVERITIES.join(', ')}, got ${JSON.stringify(reported)}`
    );
  }
  return {
    path: repositoryPath(file),
    line: Number.isInteger(line) && line > 0 ? line : null,
    severity,
    summary,
    scenario,
  };
}
