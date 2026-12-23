import { describe, expect, it } from 'vitest';
import { git } from '../githooks/changes.mjs';
import { assertBranchGrantsNothing, readSessionFiles } from './branchGrants.mjs';

const settings = (value) => ({ path: '.claude/settings.json', text: JSON.stringify(value) });
const skill = (header) => ({
  path: '.claude/skills/draw/SKILL.md',
  text: `---\n${header}\n---\n\nDraw it.\n`,
});

describe('assertBranchGrantsNothing', () => {
  it('accepts what this repository gives a session', () => {
    expect(() => assertBranchGrantsNothing(readSessionFiles())).not.toThrow();
  });

  it.each([
    [{ permissions: { allow: ['Bash(pnpm:*)'] } }, 'permissions'],
    [{ apiKeyHelper: 'key.sh' }, 'apiKeyHelper'],
    [{ hooks: {}, disableAllHooks: false, enabledPlugins: { a: true } }, 'disableAllHooks, enabledPlugins'],
  ])('throws on the settings %j (error path)', (value, found) => {
    expect(() => assertBranchGrantsNothing([settings(value)])).toThrow(
      `expected only hooks, includeCoAuthoredBy, gitAttribution in .claude/settings.json, found ${found}`
    );
  });

  it.each([
    ['allowed-tools: Bash(*)', 'allowed-tools'],
    ['name: draw\npermissionMode: bypassPermissions', 'permissionMode'],
    ['hooks: {}\nmcpServers: [mail]', 'hooks, mcpServers'],
  ])('throws on a skill or an agent with the header %j (error path)', (header, found) => {
    expect(() => assertBranchGrantsNothing([skill(header)])).toThrow(
      `expected only name, description, when_to_use, tools, model, color in .claude/skills/draw/SKILL.md, found ${found}`
    );
  });

  it.each([
    '"allowed-tools": Bash(*)',
    '{ allowed-tools: Bash(*) }',
    '  name: draw\n  allowed-tools: Bash(*)',
  ])('throws on a header in another form, %j (error path)', (header) => {
    expect(() => assertBranchGrantsNothing([skill(header)])).toThrow('in .claude/skills/draw/SKILL.md');
  });

  it('names the settings that do not parse (error path)', () => {
    const broken = { path: '.claude/settings.json', text: '{' };
    expect(() => assertBranchGrantsNothing([broken])).toThrow('read .claude/settings.json: ');
  });

  it('reads the lines of a long value, a list and a bare colon as no key (edge case)', () => {
    const header = 'name: draw\ndescription: Use: this\n  hooks: in a line of prose\ntools:\n- Read\n# note';
    expect(() => assertBranchGrantsNothing([skill(header)])).not.toThrow();
  });

  it('takes a rule across the page for no header (edge case)', () => {
    const page = { path: '.claude/hooks/README.md', text: '# Hooks\n\n---\nhooks: here\n---\n' };
    expect(() => assertBranchGrantsNothing([page])).not.toThrow();
  });

  it('accepts a branch with no such file (edge case)', () => {
    expect(() => assertBranchGrantsNothing([])).not.toThrow();
  });
});

describe('readSessionFiles', () => {
  const paths = readSessionFiles().map(({ path }) => path);

  it('reads the settings, the skills and the agents', () => {
    expect(paths).toContain('.claude/settings.json');
    expect(paths).toContain('.claude/skills/fix-issue/SKILL.md');
    expect(paths).toContain('.claude/agents/ste-review.md');
  });

  it('reads the folder of an app too, which a session loads when it reads a file there', () => {
    expect(paths).toContain('apps/textscene-web/.claude/skills/run-textscene-web/SKILL.md');
  });

  it('reads the text of each file, and no script', () => {
    expect(paths.filter((path) => !/\.(?:json|md)$/.test(path))).toEqual([]);
    const [{ path, text }] = readSessionFiles();
    expect(text.trim()).toBe(git('show', `:${path}`));
  });
});
