#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { caseHash } from '../../../../../scripts/godot-probes/compute/record.mjs';
import { withConsumerPage, writeJobSummary } from '../../consumer.mjs';
import { COMPUTE_CASES } from '../cases.mjs';
import { compareCases } from '../compare.mjs';
import { ORDERED_LANES, ORDERED_SIZES } from './workload.mjs';

const ANSWERS = JSON.parse(readFileSync(new URL('../godot-compute-answers.json', import.meta.url), 'utf8'));

/** A dispatch that the CPU path accepts must run on the workers, not fall back to the page's thread. */
function pathFailures(runs) {
  return runs.flatMap(({ name, paths }) =>
    paths.filter((path) => path !== 'cpu workers').map((path) => `${name}: ran on ${path}, not on workers`)
  );
}

async function orderedFailures(page) {
  const failures = [];
  for (const size of ORDERED_SIZES) {
    const timing = await page.evaluate((request) => globalThis.timeComputeDispatch(request), {
      text: ORDERED_LANES,
      groups: size.groups,
      bytes: size.bytes,
      workers: 4,
      warmups: 0,
      samples: 1,
    });
    if (timing.hashes[0] !== size.sha256)
      failures.push(
        `ordered lanes, ${size.groups} groups: expected ${size.sha256}, found ${timing.hashes[0]}`
      );
  }
  return failures;
}

async function main() {
  const runs = [];
  const { comparisons, ordered } = await withConsumerPage(
    {
      pageDir: join(import.meta.dirname, 'page'),
      module: 'computePage.js',
      harness: 'shaderCompute',
      // The CPU path draws nothing, so any browser with workers serves.
      launch: () => chromium.launch(),
    },
    async (page) => {
      const run = async (spec) => {
        const result = await page.evaluate((caseSpec) => globalThis.runComputeCase(caseSpec), spec);
        runs.push({ name: spec.name, paths: result.paths });
        return result;
      };
      return {
        comparisons: await compareCases(COMPUTE_CASES, ANSWERS, run, caseHash),
        ordered: await orderedFailures(page),
      };
    }
  );
  const mismatches = comparisons
    .filter((comparison) => !comparison.matches)
    .map((comparison) => `${comparison.name}: ${JSON.stringify(comparison.mismatch)}`);
  const failures = [...mismatches, ...pathFailures(runs), ...ordered];
  const line = `${comparisons.length - mismatches.length} of ${comparisons.length} compute cases match Godot ${ANSWERS.godot} on the package's workers`;
  console.log(`[shader-compute] ${line}`);
  writeJobSummary(`## Compute shaders against Godot\n\n${line}.\n`);
  for (const failure of failures) console.error(`[shader-compute] ${failure}`);
  process.exitCode = failures.length === 0 ? 0 : 1;
}

await main();
