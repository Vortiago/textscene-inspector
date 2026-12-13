#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runProbesInGodot } from '../../../../scripts/godot-probes/godotProject.mjs';
import { recordEntry } from '../../../../scripts/godot-probes/record.mjs';
import { withConsumerPage } from '../consumer.mjs';
import {
  compareRandomOutputs,
  compareRandomPrograms,
  newDifferences,
  randomSummary,
} from '../integration/randomPrograms.mjs';
import { randomOptions } from './options.mjs';
import { generateFunctionPrograms } from './functionPrograms.mjs';
import { generatePrograms } from './programs.mjs';
import { comparisonReport } from './report.mjs';

const { seed, count, functions, skipReduction, report } = randomOptions(process.argv.slice(2));
const compare = skipReduction ? compareRandomOutputs : compareRandomPrograms;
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
    results: await compare(page, programs, entries),
    browser: page.context().browser().version(),
  })
);
console.log(`[shader-random] seed ${seed}: ${randomSummary(results)}`);
const failures = newDifferences(results);
for (const failure of failures) console.error(`[shader-random] ${failure}`);
process.exitCode = failures.length === 0 ? 0 : 1;

if (report) {
  const data = comparisonReport({ seed, count, functions, godot, adapter, browser }, entries, results);
  try {
    await writeFile(report, JSON.stringify(data, null, 2) + '\n');
  } catch (error) {
    console.error(`[shader-random] could not write ${report}: ${error.message}`);
    process.exitCode = 1;
  }
}
