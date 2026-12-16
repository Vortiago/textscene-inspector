import { readdirSync, readFileSync } from 'node:fs';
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

const TEMPLATES_CALL = './.github/workflows/godot-templates.yml';

/** Each job of each workflow that calls the template files workflow. */
const templateCallers = () =>
  readdirSync(join(REPO_ROOT, '.github/workflows'))
    .filter((name) => /\.ya?ml$/.test(name))
    .flatMap((name) =>
      Object.entries(workflow(name).jobs ?? {})
        .filter(([, job]) => job.uses === TEMPLATES_CALL)
        .map(([id, job]) => ({ caller: `${name}#${id}`, permissions: job.permissions }))
    );

it('finds the callers of the template files workflow', () => {
  expect(templateCallers().map(({ caller }) => caller)).toContain('vscode-forks.yml#godot-templates');
});

it('lets every caller publish the image through the template files call', () => {
  for (const { caller, permissions } of templateCallers()) {
    expect(permissions, caller).toEqual({ contents: 'read', packages: 'write' });
  }
});
