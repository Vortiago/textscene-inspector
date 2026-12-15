import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../repoRoot.mjs';

const read = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');
const { jobs } = parse(read('.github/workflows/ci.yml'));
const action = './.github/actions/cache-vscode-test';
const [select, cache] = parse(read(action + '/action.yml')).runs.steps;
const lookup = jobs['vscode-stable'];
const floor = JSON.parse(read('apps/textscene-vscode/package.json')).engines.vscode.slice(1);

function runStep(step, env) {
  const dir = mkdtempSync(join(tmpdir(), 'vscode-ci-'));
  const files = {
    LOOKUPS: join(dir, 'lookups'),
    GITHUB_OUTPUT: join(dir, 'output'),
    GITHUB_ENV: join(dir, 'env'),
  };
  try {
    for (const file of Object.values(files)) writeFileSync(file, '');
    const mock = `import {appendFileSync} from 'node:fs';
    globalThis.fetch = async () => {
      appendFileSync(process.env.LOOKUPS, 'x');
      return Response.json([process.env.RELEASE]);
    }`;
    const { status, error } = spawnSync('bash', ['-eo', 'pipefail', '-c', step.run], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        ...files,
        ...env,
        NODE_OPTIONS: '--import=data:text/javascript,' + encodeURIComponent(mock),
      },
    });
    if (error) throw error;
    return {
      status,
      lookups: readFileSync(files.LOOKUPS).length,
      output: readFileSync(files.GITHUB_OUTPUT, 'utf8'),
      exported: readFileSync(files.GITHUB_ENV, 'utf8'),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('VS Code CI versions', () => {
  it('runs one standalone lookup unless the change is shader-only', () => {
    expect(lookup.needs).toBe('changes');
    expect(lookup.if).toBe("needs.changes.outputs.shader-only != 'true'");
    expect(lookup.strategy).toBeUndefined();
    expect(lookup.steps).toMatchObject([
      { uses: expect.stringMatching(/^actions\/checkout@/) },
      { uses: expect.stringMatching(/^actions\/setup-node@/), with: { 'node-version-file': '.nvmrc' } },
      { id: 'version', env: { TEXTSCENE_VSCODE_VERSION: 'stable' } },
    ]);
    expect(lookup.outputs.version).toBe('${{ steps.version.outputs.version }}');
    expect(Object.keys(jobs).filter((key) => jobs[key].needs?.includes('vscode-stable'))).toEqual([
      'integration',
      'installed',
      'ci-ok',
    ]);
    expect(jobs['ci-ok'].steps[0].run).toContain('"vscode-stable": $shaderOnly');
  });

  it('keeps the stable platforms and both Linux minimum builds', () => {
    const { os, vscode, include } = jobs.integration.strategy.matrix;
    expect(os).toContain('refs/heads/main');
    expect([...os.matchAll(/\[[^\]]+\]/g)].map(([list]) => JSON.parse(list))).toEqual([
      ['ubuntu-latest', 'macos-latest', 'windows-latest'],
      ['ubuntu-latest', 'windows-latest'],
    ]);
    expect(vscode).toEqual(['stable']);
    expect(include).toEqual([{ os: 'ubuntu-latest', vscode: 'min' }]);
    expect(jobs.installed.strategy.matrix).toEqual({ vscode: ['stable', 'min'] });
    expect(jobs.installed['runs-on']).toBe('ubuntu-latest');
    expect(cache.with.key).toBe(
      'vscode-test-v1-${{ runner.os }}-${{ runner.arch }}-${{ steps.version.outputs.version }}'
    );
    expect(select.env.STABLE_VERSION).toBe('${{ inputs.stable-version }}');
  });

  it.each(['integration', 'installed'])(
    'passes the shared output to %s and allows min on lookup failure',
    (name) => {
      const job = jobs[name];
      expect(job.if).toContain('!cancelled()');
      expect(job.if).toContain("needs.changes.outputs.shader-only != 'true'");
      for (const need of job.needs.filter((key) => key !== 'vscode-stable')) {
        expect(job.if).toContain(`needs.${need}.result == 'success'`);
      }
      expect(job.env.TEXTSCENE_VSCODE_VERSION).toBe('${{ matrix.vscode }}');
      expect(job.steps.find((step) => step.uses === action).with['stable-version']).toBe(
        "${{ needs.vscode-stable.result == 'success' && needs.vscode-stable.outputs.version || '' }}"
      );
    }
  );

  it('looks up stable once and exports that exact cache version on each consumer', () => {
    const step = lookup.steps.at(-1);
    const result = runStep(step, { ...step.env, RELEASE: '1.151.0' });
    expect(result).toMatchObject({ status: 0, lookups: 1, output: 'version=1.151.0\n' });
    const version = result.output.trim().split('=')[1];
    expect(runStep(select, { TEXTSCENE_VSCODE_VERSION: 'stable', STABLE_VERSION: version })).toEqual({
      status: 0,
      lookups: 0,
      output: result.output,
      exported: 'TEXTSCENE_VSCODE_VERSION=1.151.0\n',
    });
  });

  it('does not publish a version on a failed lookup', () => {
    const step = lookup.steps.at(-1);
    expect(runStep(step, { ...step.env, RELEASE: 'invalid' })).toMatchObject({ status: 1, output: '' });
  });

  it.each([
    ['min', floor],
    ['1.111.1', '1.111.1'],
  ])('resolves %s offline even without stable data', (requested, version) => {
    expect(runStep(select, { TEXTSCENE_VSCODE_VERSION: requested, STABLE_VERSION: '' })).toEqual({
      status: 0,
      lookups: 0,
      output: `version=${version}\n`,
      exported: `TEXTSCENE_VSCODE_VERSION=${version}\n`,
    });
  });

  it.each(['', 'stable', 'min', '1.2', '1.2.3\nEXTRA=value'])(
    'rejects shared output %j without a lookup',
    (version) => {
      expect(runStep(select, { TEXTSCENE_VSCODE_VERSION: 'stable', STABLE_VERSION: version })).toEqual({
        status: 1,
        lookups: 0,
        output: '',
        exported: '',
      });
    }
  );
});
