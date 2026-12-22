import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';

const FIXTURE = import.meta.dirname + '/fixture';

/** Vitest does not run inside a Vitest worker, so a child process counts the cases of the fixture. */
async function countInChild(modules) {
  const script = `
    import { countCases } from ${JSON.stringify(import.meta.dirname + '/countCases.mjs')};
    const { counts, notRun } = await countCases(${JSON.stringify(FIXTURE)}, ${JSON.stringify(modules)},
      { base: ${JSON.stringify(FIXTURE)}, globalSetup: [] });
    console.log(JSON.stringify({ counts: Object.fromEntries(counts), notRun, exitCode: process.exitCode ?? 0 }));`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('VITEST')));
  const args = ['--input-type=module', '-e', script];
  const { stdout } = await promisify(execFile)(process.execPath, args, { env, cwd: FIXTURE });
  return JSON.parse(stdout.trim().split('\n').at(-1));
}

/** How many cases of `fixture/paint.cases.mjs` call each export of `fixture/paint.mjs`. */
const CASES = {
  direct: 1,
  inTableRow: 3,
  inLoopValue: 2,
  fromTable: 3,
  fromSpreadTable: 4,
  throughHelper: 2,
  inBeforeEach: 2,
  asCallback: 1,
  asBody: 1,
  throughNamespace: 1,
  throughDynamicImport: 1,
  inFailedCase: 1,
  inConcurrentCases: 2,
  calledTwice: 1,
  throughCall: 1,
  inSkippedCase: 0,
  neverCalled: 0,
  byAnotherExport: 0,
  callsAnother: 1,
  Constructed: 1,
  Subclassed: 1,
  StaticOnly: 1,
  Thrown: 1,
  throwing: 1,
  wrapped: 1,
  nestedComponent: 1,
  constant: 0,
  default: 1,
};

describe('countCases', () => {
  let result;

  beforeAll(async () => {
    result = await countInChild([
      { path: 'paint.mjs', names: Object.keys(CASES), tests: ['paint.cases.mjs'] },
      {
        path: 'mixer.mjs',
        names: ['callsPaint', 'afterPaintMock', 'afterDefault'],
        tests: ['mixer.cases.mjs'],
      },
      { path: 'primer.mjs', names: ['calledBeforeCases'], tests: ['primer.cases.mjs'] },
      { path: 'broken.mjs', names: ['untold'], tests: ['broken.cases.mjs'] },
    ]);
  }, 60_000);

  it.each(Object.entries(CASES))('counts the cases that call %s', (name, cases) => {
    expect(result.counts[`paint.mjs#${name}`]).toBe(cases);
  });

  it('credits each later case with a call made before the cases', () => {
    expect(result.counts['primer.mjs#calledBeforeCases']).toBe(3);
  });

  it('keeps a mock of another counted module for the module under test', () => {
    expect(result.counts['mixer.mjs#afterPaintMock']).toBe(1);
  });

  it('keeps a default export that it does not count', () => {
    expect(result.counts['mixer.mjs#afterDefault']).toBe(1);
  });

  it('names a test file that does not load, and none whose teardown fails', () => {
    expect(result.notRun).toEqual([`${FIXTURE}/broken.cases.mjs`]);
  });

  it('names a test file that Vitest does not find', async () => {
    const { notRun } = await countInChild([
      { path: 'primer.mjs', names: ['calledBeforeCases'], tests: ['missing.cases.mjs'] },
    ]);
    expect(notRun).toEqual([`${FIXTURE}/missing.cases.mjs`]);
  }, 60_000);

  it('leaves the exit code to its caller when a test fails', () => {
    expect(result.exitCode).toBe(0);
  });
});
