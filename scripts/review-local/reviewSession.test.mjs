import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../repoRoot.mjs';
import { parse } from 'yaml';
import {
  parseReviewAnswer,
  parseSubagentReview,
  REVIEW_BAR_FETCH,
  reviewArguments,
  reviewBar,
  reviewPrompt,
  subagentPrompt,
} from './reviewSession.mjs';

const readRepoFile = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const workflow = readRepoFile('.github/workflows/claude-review.yml');

/** The value after `flag` in a list of command arguments. */
const valueOf = (args, flag) => args[args.indexOf(flag) + 1];

describe('reviewArguments', () => {
  const args = reviewArguments(workflow, 'claude/draws');

  it('takes the bar of the GitHub review from its workflow, for the local branch', () => {
    const prompt = valueOf(args, '--append-system-prompt');
    expect(prompt).toContain('REVIEW.md is the bar of this review and overrides your default review habits');
    expect(prompt).toContain('The branch claude/draws holds the pull request.');
    expect(prompt).not.toContain('${{');
  });

  it('takes the model and the effort of the GitHub review', () => {
    expect(valueOf(args, '--model')).toBe('opus');
    expect(valueOf(args, '--effort')).toBe('medium');
  });

  const READS = ['Read', 'Glob', 'Grep', 'Task', 'Agent', 'Skill', 'TodoWrite'];

  it('allows the read-only tools alone, and no server of the host', () => {
    const git = ['diff', 'log', 'show', 'merge-base', 'rev-parse', 'status', 'blame'];
    expect(valueOf(args, '--allowedTools').split(',')).toEqual([
      ...READS,
      ...git.map((command) => `Bash(git ${command}:*)`),
      'Bash(git fetch origin +HEAD:refs/code-review/origin-head)',
    ]);
    expect(args).toContain('--strict-mcp-config');
  });

  it('takes no tool from the workflow', () => {
    const wider = workflow.replace('--allowedTools "Read,', '--allowedTools "Write,Bash(pnpm:*),Read,');
    expect(wider).not.toBe(workflow);
    expect(reviewArguments(wider, 'claude/draws')).toEqual(args);
  });

  it('offers the session no tool that edits a file', () => {
    expect(valueOf(args, '--tools').split(',')).toEqual([...READS, 'Bash']);
  });

  it('runs no hook and no inline command of the branch it reviews', () => {
    const settings = JSON.parse(valueOf(args, '--settings'));
    expect(settings).toEqual({ disableAllHooks: true, disableSkillShellExecution: true });
  });

  it('loads the project and no settings of the user, since /code-review follows REVIEW.md only then', () => {
    expect(valueOf(args, '--setting-sources')).toBe('project');
  });

  it('refuses the option that lets git write a file on the host', () => {
    expect(valueOf(args, '--disallowedTools')).toBe('Bash(git *--output*)');
  });

  it('throws on a workflow with no review step', () => {
    expect(() => reviewArguments('jobs: {}', 'main')).toThrow(
      'expected the claude_args of the step "claude" in the review workflow'
    );
  });

  it('names the argument that the workflow lacks', () => {
    expect(() => reviewArguments(workflow.replace('--model opus', '--model=opus'), 'main')).toThrow(
      'expected --model in the claude_args of the review workflow'
    );
  });

  it('names the bar that a workflow lacks', () => {
    expect(() => reviewBar(workflow.replace('--append-system-prompt', '--system'), 'main')).toThrow(
      'expected --append-system-prompt in the claude_args of the review workflow'
    );
  });
});

describe('the local-review subagent', () => {
  const [, frontmatter] = readRepoFile('.claude/agents/local-review.md').split(/^---\r?\n/m);
  const agent = parse(frontmatter);
  const args = reviewArguments(workflow, 'claude/draws');

  it('reads, searches, runs git, starts reviewer agents and the skill, saves its answer, and has no other tool', () => {
    expect(agent.tools.split(', ')).toEqual(['Read', 'Glob', 'Grep', 'Agent', 'Skill', 'Bash', 'Write']);
  });

  it('has the model and the effort of the GitHub review', () => {
    expect([agent.model, agent.effort]).toEqual([valueOf(args, '--model'), valueOf(args, '--effort')]);
  });
});

describe('subagentPrompt', () => {
  const change = { base: 'b1', head: 'h1', files: [{ path: 'a/one.ts', from: 'b1' }] };
  const bar = reviewBar(workflow, 'claude/draws');
  const prompt = subagentPrompt({ bar, root: '/clone', answer: '/round/1.answer.md', ...change });

  it('starts with the bar that a session of the CLI has in its system prompt', () => {
    expect(bar).toBe(valueOf(reviewArguments(workflow, 'claude/draws'), '--append-system-prompt'));
    expect(prompt.startsWith(`${bar}\n`)).toBe(true);
  });

  it('ends with the arguments that a session of the CLI gives the skill, below a line', () => {
    expect(prompt.endsWith(`\n---\n\n${reviewPrompt(change).slice('/code-review '.length)}`)).toBe(true);
  });

  it('works in the clone that holds the reviewed commit', () => {
    expect(prompt).toContain('Work in /clone, whose working tree holds h1.');
  });

  it('applies REVIEW.md to the findings of the skill, which cannot follow it in a thread', () => {
    expect(prompt).toContain('read AGENTS.md and the REVIEW.md of the default branch');
    expect(prompt).toContain('keep each one that clears REVIEW.md');
  });

  it('reads REVIEW.md from the ref that the fetch of the bar writes, not from the branch', () => {
    const [, ref] = REVIEW_BAR_FETCH.at(-1).split(':');
    expect(prompt).toContain(`\`git show ${ref}:REVIEW.md\``);
  });

  it('puts its own lines over the orders of the bar on the start of a comment and on which REVIEW.md to read', () => {
    expect(prompt).toContain(
      'Where the bar above says how to start a comment or which REVIEW.md to read, these lines win.'
    );
  });

  it('keeps a finding of the skill in a file of another group, which reads the whole change', () => {
    expect(prompt).toContain('Keep a finding in a file of another group too.');
  });

  it('asks for a review that edits no file but its answer, and reads nothing on GitHub', () => {
    expect(prompt).toContain(
      'Edit no file but /round/1.answer.md, run no command that writes, and read and write nothing on GitHub'
    );
  });

  it('has the subagent save its last message, whole, in the answer file', () => {
    expect(prompt).toContain('save that message, whole, in /round/1.answer.md with the Write tool');
  });

  it('asks for the first line that the parse reads, and for its other line when REVIEW.md does not read', () => {
    expect(prompt).toContain('Start your last message with the line `REVIEW.md: applied`');
    expect(prompt).toContain('start it with `REVIEW.md: not read`');
  });
});

describe('reviewPrompt', () => {
  const promptFor = (...files) => reviewPrompt({ base: 'b1', head: 'h1', files });
  const NEW = { path: 'a/one.ts', from: 'b1' };
  const FIX = { path: 'b/two.ts', from: 'r1' };

  it('asks for the level of the GitHub review', () => {
    const [level] = /\/code-review \w+/.exec(promptFor(NEW));
    expect(workflow).toContain(`prompt: '${level} --comment`);
  });

  it('asks for the small findings too, over the files of one group', () => {
    const prompt = promptFor(NEW, { path: 'c/three.ts', from: 'b1' });
    expect(prompt.split('\n')[0]).toBe('/code-review high --include-nits --max-findings all b1...h1');
    expect(prompt).toContain('- `git diff b1 h1 -- a/one.ts`\n- `git diff b1 h1 -- c/three.ts`\n');
    expect(prompt).not.toContain('fix');
  });

  it('asks of a fix what it breaks, and names the base that a pre-existing fault stands on', () => {
    const prompt = promptFor(NEW, FIX);
    expect(prompt).toContain('- `git diff b1 h1 -- a/one.ts`\n- `git diff r1 h1 -- b/two.ts`, a fix\n');
    expect(prompt).toContain('Of a fix, report what it breaks or leaves half fixed');
    expect(prompt).toContain('only when b1 has it too');
  });

  it('quotes a path for the shell, where a space would make two of it (edge case)', () => {
    expect(promptFor({ path: "a/it's one.ts", from: 'b1' })).toContain(
      `git diff b1 h1 -- 'a/it'\\''s one.ts'`
    );
  });

  it('asks for the block that the answer is read from, with the fields of each finding', () => {
    expect(promptFor(NEW)).toContain('```json');
    expect(promptFor(NEW)).toContain(
      '`file`, `line`, `severity` (`important`, `nit` or `pre_existing`), `summary`'
    );
  });

  it('asks of each changed test for a change of the code that makes it fail, and calls one with none important', () => {
    expect(promptFor(NEW)).toContain('name one change to the code it covers that makes it fail');
    expect(promptFor(NEW)).toContain('Report a test as important when no such change exists');
  });

  it('lifts the limits of REVIEW.md, so that no nit waits for the next review', () => {
    expect(promptFor(NEW)).toContain('Report every nit and every pre-existing fault');
  });
});

describe('parseSubagentReview', () => {
  const reported = { file: 'a/one.ts', line: 7, summary: 'It counts twice.', severity: 'important' };
  const report = (words, findings) => `${words}\n\n\`\`\`json\n${JSON.stringify(findings)}\n\`\`\``;
  const applied = (words) => `REVIEW.md: applied\n\n${words}`;

  it('gives the findings of a report that starts with the line of an applied bar', () => {
    expect(parseSubagentReview(report(applied('I read both files.'), [reported]))).toEqual([
      { path: 'a/one.ts', line: 7, severity: 'important', summary: 'It counts twice.', scenario: undefined },
    ]);
  });

  it.each([
    '**`REVIEW.md: applied`**',
    '## REVIEW.md: applied.',
    '> REVIEW.md: applied',
    'REVIEW.md: applied  \r',
    '- REVIEW.md: applied',
    '1. REVIEW.md: applied',
  ])('reads that line in markup, in a list or with trailing spaces, as %s (edge case)', (line) => {
    expect(parseSubagentReview(report(line, []))).toEqual([]);
  });

  it('names an empty answer, which a subagent that stopped leaves', () => {
    expect(() => parseSubagentReview(' \n')).toThrow(
      'expected the last message of a subagent, found an empty answer'
    );
  });

  it('reads a report that cites the line of the skill, which did not apply the bar', () => {
    const words = "The skill said: REVIEW.md wasn't followed: this session didn't start in this repository.";
    expect(parseSubagentReview(report(applied(words), []))).toEqual([]);
  });

  it.each([
    [
      'says it could not read REVIEW.md',
      "REVIEW.md: not read, since git show failed.\n\nREVIEW.md wasn't followed.",
    ],
    ['leaves out the line', 'I read both files.'],
    ['says the bar was applied only in part', 'REVIEW.md: applied in part'],
    ['limits the bar after a comma', 'REVIEW.md: applied, in part'],
    ['limits the bar after a stop', 'REVIEW.md: applied. Not to the tests.'],
    ['limits the bar in a list', '- REVIEW.md: applied in part'],
    ['puts the line after its words', `I read both files.\n${applied('')}`],
  ])('throws on a report that %s', (_, words) => {
    expect(() => parseSubagentReview(report(words, []))).toThrow('the review did not follow REVIEW.md');
  });

  it('throws on an answer with no list, such as a summary of the review', () => {
    expect(() => parseSubagentReview(applied('The review found two faults.'))).toThrow(
      'the review ended with no list of findings'
    );
  });
});

describe('parseReviewAnswer', () => {
  const reported = {
    file: 'a/one.ts',
    line: 7,
    summary: 'It counts twice. Fix: count once.',
    failure_scenario: 'Two draws of one mesh.',
    severity: 'nit',
  };
  const report = (findings) =>
    `I read both files.\n\n\`\`\`json\n${JSON.stringify(findings, null, 2)}\n\`\`\``;
  const answer = (fields) =>
    JSON.stringify({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: report([reported]),
      permission_denials: [],
      ...fields,
    });

  it('gives the findings of a completed review', () => {
    expect(parseReviewAnswer(answer())).toEqual([
      {
        path: 'a/one.ts',
        line: 7,
        severity: 'nit',
        summary: 'It counts twice. Fix: count once.',
        scenario: 'Two draws of one mesh.',
      },
    ]);
  });

  it.each([undefined, 0, '7'])('gives a finding on the whole file no line, for the line %s', (line) => {
    const result = report([{ ...reported, line }]);
    expect(parseReviewAnswer(answer({ result }))[0].line).toBeNull();
  });

  it.each([
    ['an empty list', 'I read both files.\n\n[]', 0],
    [
      'a list on many lines',
      `Two.\n\n${JSON.stringify([reported, reported], null, 2)}\n\nRead every file.`,
      2,
    ],
  ])('reads %s with no block around it', (_, result, count) => {
    expect(parseReviewAnswer(answer({ result }))).toHaveLength(count);
  });

  it('reads a finding about the sentence that names a missing bar (edge case)', () => {
    const summary = "It never prints that REVIEW.md wasn't followed.";
    expect(parseReviewAnswer(answer({ result: report([{ ...reported, summary }]) }))).toHaveLength(1);
  });

  it.each([
    `"REVIEW.md wasn't followed."`,
    `"REVIEW.md wasn't followed"`,
    `'REVIEW.md wasn't followed'`,
    "`REVIEW.md wasn't followed`",
  ])('reads a report that quotes the sentence in its words, as %s (edge case)', (quote) => {
    const result = `The parser looks for ${quote}.\n${report([])}`;
    expect(parseReviewAnswer(answer({ result }))).toEqual([]);
  });

  it('reads a report whose words quote the severity of a finding (edge case)', () => {
    const result = `The test expects \`got {"severity":"nit"}\`.\n${report([reported])}`;
    expect(parseReviewAnswer(answer({ result }))).toHaveLength(1);
  });

  it.each([
    ['Important', 'important'],
    ['Pre-existing', 'pre_existing'],
    ['🟣 **Pre-existing**', 'pre_existing'],
    ['_Nit_', 'nit'],
  ])('reads the severity %s as REVIEW.md writes it', (severity, read) => {
    const result = report([{ ...reported, severity }]);
    expect(parseReviewAnswer(answer({ result }))[0].severity).toBe(read);
  });

  it.each([
    ['finding', report([reported, { file: 'b.ts' }])],
    ['quote', report([{ ...reported, summary: 'a '.repeat(200) }, reported]).replace('Two', '"Two"')],
  ])('gives the words of every finding when one %s does not read', (_, result) => {
    expect(() => parseReviewAnswer(answer({ result }))).toThrow('It counts twice. Fix: count once.');
  });

  it('reads the indented list of a bullet, not one that the report quotes before it', () => {
    const list = report([reported])
      .split('\n')
      .map((line) => `  ${line}`)
      .join('\n');
    const result = `It gives\n\`\`\`json\n[]\n\`\`\`\n- Findings:\n${list}`;
    expect(parseReviewAnswer(answer({ result }))).toHaveLength(1);
  });

  it.each([
    ['on an indented line', `[\n  ${JSON.stringify(reported)}]\n\nRead every file.`],
    ['before a space', `[\n  ${JSON.stringify(reported)}\n] \n\nRead every file.`],
    [
      'below a line that ends with a bracket',
      '[\n  {"file": "a.ts", "severity": "nit", "summary": "a", "at": [1]\n}]',
    ],
  ])('reads a list whose last bracket stands %s (edge case)', (_, result) => {
    expect(parseReviewAnswer(answer({ result }))).toHaveLength(1);
  });

  it('reads a review that was refused another command on the fetched commit', () => {
    const command =
      'git fetch origin main && git show refs/code-review/origin-head:AGENTS.md > /tmp/agents.md';
    expect(parseReviewAnswer(answer({ permission_denials: [refused(command)] }))).toHaveLength(1);
  });

  it.each([
    ['on one line', ' && '],
    ['on two lines', '\n'],
  ])('reads a review that was refused a command that only holds the name of the bar, %s', (_, between) => {
    const command = `git show 11484922:scripts/a.mjs > /tmp/a.mjs${between}grep ":REVIEW.md" /tmp/a.mjs`;
    expect(parseReviewAnswer(answer({ permission_denials: [refused(command)] }))).toHaveLength(1);
  });

  it('reads the result out of the messages that a verbose session writes', () => {
    const messages = [{ type: 'system' }, { type: 'result', ...JSON.parse(answer({})) }];
    expect(parseReviewAnswer(JSON.stringify(messages))).toHaveLength(1);
    expect(() => parseReviewAnswer('[{ "type": "system" }]')).toThrow(
      'expected a message with the result, found system'
    );
  });

  it.each([`${REPO_ROOT}/a/one.ts`, './a/one.ts'])('gives the file %s its path in the repository', (file) => {
    expect(parseReviewAnswer(answer({ result: report([{ ...reported, file }]) }))[0].path).toBe('a/one.ts');
  });

  it('gives no finding for a clean review (edge case)', () => {
    expect(parseReviewAnswer(answer({ result: report([]) }))).toEqual([]);
  });

  it.each([
    ['a config', '```json\n{ "a": 1 }\n```', report([reported])],
    ['an empty list', '```json\n[]\n```', JSON.stringify([reported])],
    ['a list on many lines', '```json\n[\n  1\n]\n```', JSON.stringify([reported], null, 2)],
  ])('reads the last list, not %s that the report quotes (edge case)', (_, quoted, list) => {
    const result = `It gives\n${quoted}\nand then\n${list}\n\n[REVIEW.md](REVIEW.md) is the bar.`;
    expect(parseReviewAnswer(answer({ result }))).toHaveLength(1);
  });

  const FETCH = 'git fetch origin +HEAD:refs/code-review/origin-head';
  const refused = (command) => ({ tool_name: 'Bash', tool_input: { command } });
  it.each([
    ['a review that stopped', answer({ is_error: true, result: 'usage limit' }), 'usage limit'],
    [
      'a review that stopped with no result',
      answer({ subtype: 'error_max_turns', result: undefined, errors: ['Reached maximum number of turns'] }),
      'Reached maximum number of turns',
    ],
    [
      'a review that stopped with an empty result',
      answer({ is_error: true, result: '', errors: ['the service is overloaded'] }),
      'the service is overloaded',
    ],
    ['a completed review with no text', answer({ result: undefined }), 'expected the text of a review'],
    [
      'a review with no list of findings, with its last words',
      answer({ result: `${'A long report. '.repeat(20)}It counts twice.` }),
      'It counts twice.',
    ],
    [
      'a last list that does not read, whatever list comes before it',
      answer({ result: '[]\n\n[\n  { "file": "a.ts",\n]' }),
      'expected a JSON array of findings',
    ],
    [
      'a severity outside the three',
      answer({ result: report([{ ...reported, severity: 'high' }]) }),
      '"severity":"high"',
    ],
    ['a finding with no file', answer({ result: report([{ severity: 'nit' }]) }), 'got {"severity":"nit"}'],
    [
      'a finding with no summary',
      answer({ result: report([{ file: 'a.ts', severity: 'nit' }]) }),
      'expected a finding with a file, a summary',
    ],
    [
      'a report with findings before its last list, which holds none',
      answer({ result: `${report([reported])}\n\nNo other finding:\n\n[]` }),
      'It counts twice.',
    ],
    [
      'a report with findings on one line before its last list',
      answer({ result: `${JSON.stringify([reported])}\n\nNo other finding:\n\n[]` }),
      'It counts twice.',
    ],
    [
      'a report with its findings as bullets before its last list',
      answer({ result: `- ${JSON.stringify(reported)}\n\nNo other finding:\n\n[]` }),
      'It counts twice.',
    ],
    ['no answer', '', 'expected a JSON answer'],
    ['a review that could not fetch its bar', answer({ permission_denials: [refused(FETCH)] }), 'REVIEW.md'],
    [
      'a review that could not read its bar at the base',
      answer({ permission_denials: [refused('git show 11484922:REVIEW.md')] }),
      'REVIEW.md',
    ],
    [
      'a review that left out its bar',
      answer({ result: "REVIEW.md wasn't followed: this session didn't start in this repository.\n\n[]" }),
      'did not follow REVIEW.md',
    ],
    [
      'a review that says so in the full form of the verb',
      answer({ result: 'Note: `REVIEW.md` was not followed, as the fetch failed.\n\n[]' }),
      'did not follow REVIEW.md',
    ],
    ...['**REVIEW.md**', '**`REVIEW.md`**', '"REVIEW.md"', '_REVIEW.md_'].map((name) => [
      `a review that says so of ${name}`,
      answer({ result: `${name} wasn't followed.\n\n[]` }),
      'did not follow REVIEW.md',
    ]),
    ...['git --no-pager show 11484922:REVIEW.md', `git -C /repo ${FETCH.slice('git '.length)}`].map(
      (command) => [
        `a review that was refused "${command}"`,
        answer({ permission_denials: [refused(command)] }),
        'REVIEW.md',
      ]
    ),
  ])('throws on %s', (_, text, reason) => {
    expect(() => parseReviewAnswer(text)).toThrow(reason);
  });
});
