import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gitRepository } from '../githooks/gitRepository.testkit.mjs';
import { assertSessionFilesUnchanged } from './sessionFiles.mjs';

/** A repository with a skill on main, and the branch `draw` checked out. */
function branchOfRepository() {
  const { dir, git, commit } = gitRepository();
  for (const folder of ['.claude/skills/draw', 'apps/web/.claude/agents', 'src'])
    mkdirSync(join(dir, folder), { recursive: true });
  const base = commit('.claude/skills/draw/SKILL.md', 'Draw it.\n');
  git('switch', '-q', '-c', 'draw');
  return { dir, git, commit, check: (run = git) => assertSessionFilesUnchanged(base, run) };
}

describe('assertSessionFilesUnchanged', () => {
  it('accepts a branch that leaves what a session loads as its base has it', () => {
    const { commit, check } = branchOfRepository();
    commit('src/draw.mjs');
    expect(() => check()).not.toThrow();
  });

  it.each([
    '.claude/settings.json',
    '.claude/skills/draw/SKILL.md',
    'apps/web/.claude/agents/draw.md',
    'AGENTS.md',
    'src/CLAUDE.md',
    'CLAUDE.local.md',
  ])('throws on a branch that changes %s (error path)', (path) => {
    const { commit, check } = branchOfRepository();
    commit(path);
    expect(() => check()).toThrow(`The branch changes what a review session loads:\n${path}\n`);
  });

  it.each(['.claude/skills/src', 'src/.claude'])('throws on %s as a link to a folder (edge case)', (path) => {
    const { dir, git, check } = branchOfRepository();
    symlinkSync(join(dir, 'src'), join(dir, path));
    git('add', '.');
    git('commit', '-q', '-m', 'link');
    expect(() => check()).toThrow(`\n${path}\n`);
  });

  it('throws on a folder in capitals, which some disks take for the same one (edge case)', () => {
    const { dir, commit, check } = branchOfRepository();
    mkdirSync(join(dir, 'src/.Claude'));
    commit('src/.Claude/settings.json');
    expect(() => check()).toThrow('\nsrc/.Claude/settings.json\n');
  });

  it('finds the same files from a folder inside the repository (edge case)', () => {
    const { dir, git, commit, check } = branchOfRepository();
    commit('.claude/settings.json');
    expect(() => check((...args) => git('-C', join(dir, 'src'), ...args))).toThrow(
      '\n.claude/settings.json\n'
    );
  });

  it('says how to go on with a branch that you trust', () => {
    const { commit, check } = branchOfRepository();
    commit('.claude/settings.json');
    expect(() => check()).toThrow('run the command again with --trust-branch');
  });
});
