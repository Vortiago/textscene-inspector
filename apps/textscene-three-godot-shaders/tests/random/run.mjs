#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { runProbesInGodot } from '../../../../scripts/godot-probes/godotProject.mjs';
import { recordEntry } from '../../../../scripts/godot-probes/record.mjs';
import { withConsumerPage } from '../consumer.mjs';
import { compareRandomPrograms, newDifferences, randomSummary } from '../integration/randomPrograms.mjs';
import { generateFunctionPrograms } from './functionPrograms.mjs';
import { generatePrograms } from './programs.mjs';
import { comparisonReport } from './report.mjs';

const { values } = parseArgs({
  options: {
    seed: { type: 'string', default: String(Math.floor(Math.random() * 2 ** 31)) },
    count: { type: 'string', default: '1000' },
    functions: { type: 'string', default: '250' },
    'no-reduce': { type: 'boolean' },
    report: { type: 'string' },
  },
});
const seed = Number(values.seed);
if (values.report === '') throw new Error('--report needs a path');
const count = Number(values.count);
const functions = Number(values.functions);
const programs = [
  ...generatePrograms({ seed, count }),
  ...generateFunctionPrograms({ seed, count: functions }),
];
const { pixels, godot, adapter } = await runProbesInGodot(programs);
const entries = Object.fromEntries(
  programs.map((program) => [program.name, recordEntry(program, pixels.get(program.name))])
);
const { results, browser } = await withConsumerPage(
  {
    pageDir: join(import.meta.dirname, '../integration/page'),
    module: 'probePage.js',
    harness: 'shaderProbes',
  },
  async (page) => ({
    results: await compareRandomPrograms(page, programs, entries, { reduce: !values['no-reduce'] }),
    browser: page.context().browser().version(),
  })
);
if (values.report) {
  const report = comparisonReport({ seed, count, functions, godot, adapter, browser }, entries, results);
  await writeFile(values.report, JSON.stringify(report, null, 2) + '\n');
}
console.log(`[shader-random] seed ${seed}: ${randomSummary(results)}`);
const failures = newDifferences(results);
for (const failure of failures) console.error(`[shader-random] ${failure}`);
process.exitCode = failures.length === 0 ? 0 : 1;
