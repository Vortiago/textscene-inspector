import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../repoRoot.mjs';

const { steps } = parse(readFileSync(join(REPO_ROOT, '.github/actions/setup/action.yml'), 'utf8')).runs;

it('provides npm before pnpm installs itself and restores the store before the workspace install', () => {
  const node = steps.findIndex((step) => step.uses?.startsWith('actions/setup-node@'));
  const pnpm = steps.findIndex((step) => step.uses?.startsWith('pnpm/action-setup@'));
  const install = steps.findIndex((step) => step.run?.startsWith('pnpm install'));
  expect(node).toBeGreaterThanOrEqual(0);
  expect(pnpm).toBeGreaterThan(node);
  expect(install).toBeGreaterThan(pnpm);
  expect(steps[node].with['node-version-file']).toBe('.nvmrc');
  expect(steps[node].with['package-manager-cache']).toBe(false);
  expect(steps[node].with.cache).toBeUndefined();
  expect(steps[pnpm].with.cache).toBe(true);
});
