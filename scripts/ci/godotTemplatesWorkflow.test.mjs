import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../repoRoot.mjs';

const workflow = (name) => parse(readFileSync(join(REPO_ROOT, '.github/workflows', name), 'utf8'));

it('publishes the CI image before the template files job pulls it', () => {
  const { jobs } = workflow('godot-templates.yml');
  expect(jobs.image.steps.map((step) => step.uses)).toContain('./.github/actions/ci-image');
  expect(jobs.image.permissions).toEqual({ contents: 'read', packages: 'write' });
  expect(jobs.files.needs).toBe('image');
});

it('lets the forks workflow publish the image through the template files call', () => {
  const { jobs } = workflow('vscode-forks.yml');
  expect(jobs['godot-templates'].permissions).toEqual({ contents: 'read', packages: 'write' });
});
