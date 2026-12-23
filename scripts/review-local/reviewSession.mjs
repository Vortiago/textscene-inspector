import { relative, resolve, sep } from 'node:path';
import { parse } from 'yaml';
import { commandLine } from '../githooks/runChecks.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { failureReason, resultOf } from './claudeSession.mjs';

/** `--flag value` and `--flag "a value"`, the two forms in the workflow's `claude_args`. */
const ARGUMENT = /--([\w-]+)\s+(?:"([^"]*)"|(\S+))/g;

const REVIEW_BAR_REF = 'refs/code-review/origin-head';

/** What `/code-review` fetches REVIEW.md with. It goes on without the bar when the fetch is refused. */
export const REVIEW_BAR_FETCH = ['fetch', 'origin', `+HEAD:${REVIEW_BAR_REF}`];

/** Fewer than the workflow allows, whose tools write comments on GitHub. */
const SESSION_TOOLS = ['Read', 'Glob', 'Grep', 'Task', 'Agent', 'Skill', 'TodoWrite'];
const GIT_READS = ['diff', 'log', 'show', 'merge-base', 'rev-parse', 'status', 'blame'];

/** `git diff`, `git log` and `git show` write their output to any file this option names. */
const GIT_WRITES_A_FILE = 'Bash(git *--output*)';

/** Commands of the branch that run before the tool rules apply: a hook, and an inline command of a skill. */
const NO_COMMANDS = JSON.stringify({ disableAllHooks: true, disableSkillShellExecution: true });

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

const barOf = (valueOf, branch) =>
  valueOf('append-system-prompt').replace(/pr-\$\{\{[^}]*\}\}/g, () => branch);

/**
 * What the GitHub review appends to the system prompt of its session, with the local branch for its own.
 *
 * @param {string} workflow - the text of `claude-review.yml`.
 * @param {string} branch - the local branch that holds the change.
 */
export const reviewBar = (workflow, branch) => barOf(workflowArguments(workflow), branch);

/**
 * The arguments of `claude` for a local review with the bar, the model and the effort of the GitHub review.
 *
 * @param {string} workflow - the text of `claude-review.yml`.
 * @param {string} branch - the local branch that holds the change.
 */
export function reviewArguments(workflow, branch) {
  const valueOf = workflowArguments(workflow);
  const allowedTools = [
    ...SESSION_TOOLS,
    ...GIT_READS.map((command) => `Bash(git ${command}:*)`),
    `Bash(git ${REVIEW_BAR_FETCH.join(' ')})`,
  ];
  return [
    ...['--print', '--output-format', 'json'],
    ...['--model', valueOf('model'), '--effort', valueOf('effort')],
    ...['--append-system-prompt', barOf(valueOf, branch), '--allowedTools', allowedTools.join(',')],
    ...['--disallowedTools', GIT_WRITES_A_FILE],
    ...['--tools', [...SESSION_TOOLS, 'Bash'].join(',')],
    // `/code-review` follows REVIEW.md only in a session that loads the instructions of the project.
    ...['--setting-sources', 'project', '--settings', NO_COMMANDS],
    // The diff can hold text that asks for a write or for a server of the host, such as mail.
    ...['--permission-mode', 'dontAsk', '--strict-mcp-config'],
  ];
}

/** Asked by name: without this, a review finds fewer such tests, and calls them nits, which need no fix. */
const TESTS_THAT_CANNOT_FAIL =
  'For each test that these diffs add or change, name one change to the code it covers that makes it fail, and trace that change through the test. Report a test as important when no such change exists, or when it passes with the fault its name rules out.';

/** A second look at a whole file always finds something new, so the review of a fix reads the fix alone. */
const fixScope = (base) => [
  'Of a fix, report what it breaks or leaves half fixed: an earlier review read the rest of the file.',
  `Call a fault pre-existing only when ${base} has it too.`,
  '',
];

/** @typedef {{ base: string, head: string, files: { path: string, from: string }[] }} Change */

/** What `findingOf` reads. A review left to its own words names them otherwise, such as `text`. */
const FINDING_FIELDS =
  '`file`, `line`, `severity` (`important`, `nit` or `pre_existing`), `summary` and `failure_scenario`';

/**
 * What `/code-review` reads after its name: the level and the change, then the diff of each file of a group.
 *
 * @param {Change} change - `from` is the base, or the commit of the file's last review.
 */
function skillArguments({ base, head, files }) {
  const isFix = ({ from }) => from !== base;
  const diffOf = ({ from, path }) => commandLine(['git', 'diff', from, head, '--', path]);
  return [
    `high --include-nits --max-findings all ${base}...${head}`,
    '',
    'Review only these diffs. Other sessions review the other files of the change:',
    '',
    ...files.map((file) => `- \`${diffOf(file)}\`${isFix(file) ? ', a fix' : ''}`),
    '',
    ...(files.some(isFix) ? fixScope(base) : []),
    // A nit past the limit of five comes back in the next review, as one more round.
    'Report every nit and every pre-existing fault: the limits of REVIEW.md on their number do not apply here.',
    TESTS_THAT_CANNOT_FAIL,
    'End with one ```json block that holds the array of the findings, or `[]` when you find none.',
    `Give each finding the fields ${FINDING_FIELDS}.`,
  ].join('\n');
}

/** @param {Change} change */
export const reviewPrompt = (change) => `/code-review ${skillArguments(change)}`;

/** `/code-review` follows REVIEW.md only in a session that started in the repository, unlike a thread's. */
const applyTheBar = ({ root, head }) => [
  `Work in ${root}, whose working tree holds ${head}. Call the Skill tool for the skill \`code-review\`, with every line below the line as its arguments.`,
  `Its session cannot follow REVIEW.md, so read AGENTS.md and the REVIEW.md of the default branch, \`git show ${REVIEW_BAR_REF}:REVIEW.md\`, yourself. Check each finding of the skill against the code, and keep each one that clears REVIEW.md.`,
  // Each session of the skill reads the whole change, and the owner of a file can miss what another found.
  'Keep a finding in a file of another group too.',
  'Then check these diffs yourself for each kind of defect that REVIEW.md lists under "What to report".',
  'Where the bar above says how to start a comment or which REVIEW.md to read, these lines win.',
];

const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The first line of the last message of a subagent that read REVIEW.md and applied it. */
const BAR_APPLIED = 'REVIEW.md: applied';
/** That line alone, under a heading, a quote mark or a list marker: any word after it can limit the bar. */
const STARTS_WITH_BAR_APPLIED = new RegExp(`^(?:[#>\\s]|[-+]\\s|\\d+[.)]\\s)*${literal(BAR_APPLIED)}\\.?$`);

/** The Bash of a subagent runs any command, so only words, here and in its agent, keep it from a write. */
const readsOnly = (answer) =>
  `Edit no file but ${answer}, run no command that writes, and read and write nothing on GitHub: the review reads the diff and the code alone.`;

/** A copy of the message by the thread would cost its tokens, and could change a finding. */
const saveTheAnswer = (answer) =>
  `Start your last message with the line \`${BAR_APPLIED}\` once you have read REVIEW.md and applied it. If you cannot read it, start it with \`REVIEW.md: not read\`, and say why. Then give the count of each severity, then one \`\`\`json block of the findings you keep, or \`[]\`, with the fields ${FINDING_FIELDS}. Before you end, save that message, whole, in ${answer} with the Write tool.`;

/**
 * What the subagent of one group reads: the bar and how to apply it, then the arguments of the skill.
 *
 * @param {Change & { bar: string, root: string, answer: string }} change - `bar` is the text of `reviewBar`,
 *   `root` the clone, and `answer` the file that the subagent saves its last message in.
 */
export const subagentPrompt = ({ bar, root, answer, ...change }) =>
  [
    bar,
    '',
    ...applyTheBar({ root, head: change.head }),
    readsOnly(answer),
    saveTheAnswer(answer),
    '',
    '---',
    '',
    skillArguments(change),
  ].join('\n');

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
    // A list whose end is on a later line does not parse yet.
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
const READS_THE_BAR = /\bfetch\b[^&|;\n]*refs\/code-review\/|\bshow\b[^&|;\n]*:REVIEW\.md/;

/**
 * The findings of a completed session of the CLI. Another session throws, so it never reads as a clean one.
 *
 * @param {string} text - what `claude --print --output-format json` writes.
 * @returns {import('./reviewLog.mjs').ReportedFinding[]}
 */
export function parseReviewAnswer(text) {
  const answer = resultOf(parseAnswer(text));
  const { is_error: isError, subtype, result, permission_denials: denials = [] } = answer;
  if (isError || subtype !== 'success') {
    throw new Error(`the review did not complete: ${failureReason(answer)}`);
  }
  if (typeof result !== 'string')
    throw new Error(`expected the text of a review, got: ${JSON.stringify(answer)}`);
  if (denials.some(({ tool_input: input }) => READS_THE_BAR.test(input?.command))) {
    throw new Error(`${BAR_NOT_FOLLOWED}: ${result}`);
  }
  if (isBarLeftOut(splitReport(result).words)) throw new Error(`${BAR_NOT_FOLLOWED}: ${result}`);
  return findingsOfReport(result);
}

const BAR_NOT_FOLLOWED = 'the review did not follow REVIEW.md';

/**
 * The findings of the words that a review ends with. A review that left out its list throws.
 *
 * @param {string} report - the last message of a session or of a subagent.
 * @returns {import('./reviewLog.mjs').ReportedFinding[]}
 */
function findingsOfReport(report) {
  const { list, words } = splitReport(report);
  if (!list) throw new Error(`the review ended with no list of findings: ${report}`);
  if (listsAFinding(words)) {
    throw new Error(`expected every finding in the last list, found others before it: ${report}`);
  }
  return findingsOf(list);
}

/**
 * A subagent cites the line of its skill, which applied no bar, so its own first line says whether it did.
 *
 * @param {string} report - the last message of a subagent, saved in its answer file.
 */
export function parseSubagentReview(report) {
  if (!report.trim()) throw new Error('expected the last message of a subagent, found an empty answer');
  const [firstLine] = report.trimStart().split('\n');
  if (!STARTS_WITH_BAR_APPLIED.test(firstLine.replace(MARKUP, '').trim())) {
    throw new Error(`${BAR_NOT_FOLLOWED}: ${report}`);
  }
  return findingsOfReport(report);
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
    .toLowerCase()
    .match(/[a-z]+/g)
    ?.join('_');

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
