import { parse } from 'yaml';

/** `--flag value` and `--flag "a value"`, the two forms in the workflow's `claude_args`. */
const ARGUMENT = /--([\w-]+)\s+(?:"([^"]*)"|(\S+))/g;

/** A local review reads git and files, and writes no comment on GitHub. */
const isLocalReadOnly = (tool) => !tool.startsWith('mcp__') && !tool.startsWith('Bash(gh ');

/** What `/code-review` fetches REVIEW.md with. It goes on without the bar when the fetch is refused. */
export const REVIEW_BAR_FETCH = ['fetch', 'origin', '+HEAD:refs/code-review/origin-head'];

/** @returns {Map<string, string>} each flag the GitHub review passes to Claude, with its value. */
function workflowArguments(workflow) {
  const step = parse(workflow).jobs?.review?.steps?.find(({ id }) => id === 'claude');
  const text = step?.with?.claude_args;
  if (!text) throw new Error('expected the claude_args of the step "claude" in the review workflow');
  return new Map([...text.matchAll(ARGUMENT)].map(([, flag, quoted, bare]) => [flag, quoted ?? bare]));
}

/**
 * The arguments of `claude` for a local review with the bar, the model and the effort of the GitHub review.
 *
 * @param {string} workflow - the text of `claude-review.yml`.
 * @param {string} branch - the local branch that holds the change.
 */
export function reviewArguments(workflow, branch) {
  const github = workflowArguments(workflow);
  const bar = github.get('append-system-prompt').replace(/pr-\$\{\{[^}]*\}\}/g, () => branch);
  const tools = [
    ...github.get('allowedTools').split(',').filter(isLocalReadOnly),
    `Bash(git ${REVIEW_BAR_FETCH.join(' ')})`,
  ];
  return [
    ...['--print', '--output-format', 'json'],
    ...['--model', github.get('model'), '--effort', github.get('effort')],
    ...['--append-system-prompt', bar, '--allowedTools', tools.join(',')],
    // The diff can hold text that asks for a write or for a server of the host, such as mail.
    ...['--permission-mode', 'dontAsk', '--setting-sources', 'project', '--strict-mcp-config'],
  ];
}

/** What one review session reads: the skill's command, then the files of its group. */
export function reviewPrompt({ base, head, files }) {
  return [
    `/code-review high --include-nits --max-findings all ${base}...${head}`,
    '',
    'Review only the changes of these files. Other sessions review the other files of the change:',
    '',
    ...files.map((file) => `- ${file}`),
    '',
    // A nit past the limit of five comes back in the next review, as one more round.
    'Report every nit and every pre-existing fault: the limits of REVIEW.md on their number do not apply here.',
    'End with one ```json block that holds the array of the findings, or `[]` when you find none.',
  ].join('\n');
}

const JSON_BLOCK = /```json\n([^]*?)\n```/g;

/** A list with no block around it, from a line that starts with a bracket to one that ends with one. */
const BARE_LIST = /^\[[^]*\]$/m;

const SEVERITIES = ['important', 'nit', 'pre_existing'];

function parseJson(text, what) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`expected ${what}, got: ${text.slice(0, 200)}`, { cause: error });
  }
}

/**
 * The findings of a completed review. Another review throws, so that it never reads as a clean one.
 *
 * @param {string} text - what `claude --print --output-format json` writes.
 * @returns {Omit<import('./reviewLog.mjs').LoggedFinding, 'isOnAddedLine'>[]}
 */
export function parseReviewAnswer(text) {
  const {
    is_error: isError,
    subtype,
    result,
    permission_denials: denials = [],
  } = parseJson(text, 'a JSON answer');
  if (isError || subtype !== 'success') throw new Error(`the review did not complete: ${result ?? subtype}`);
  const isBarRefused = denials.some(({ tool_input: input }) => input?.command?.includes('refs/code-review/'));
  const list = [...result.matchAll(JSON_BLOCK)].at(-1)?.[1] ?? BARE_LIST.exec(result)?.[0];
  const words = result.replace(list ?? '', '');
  if (isBarRefused || /REVIEW\.md wasn['’]t followed/.test(words)) {
    throw new Error('the review did not follow REVIEW.md');
  }
  if (!list) throw new Error(`the review ended with no list of findings: ${result.slice(0, 200)}`);
  return parseJson(list, 'a JSON array of findings').map(findingOf);
}

function findingOf(reported) {
  const { file, line, severity, summary, failure_scenario: scenario } = reported;
  if (!file || !SEVERITIES.includes(severity)) {
    throw new Error(
      `expected a finding with a file and one severity of ${SEVERITIES.join(', ')}, got ${JSON.stringify(reported)}`
    );
  }
  return { path: file, line: Number.isInteger(line) && line > 0 ? line : null, severity, summary, scenario };
}
