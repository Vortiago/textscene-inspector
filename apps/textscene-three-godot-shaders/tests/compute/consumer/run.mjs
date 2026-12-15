#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { caseHash } from '../../../../../scripts/godot-probes/compute/record.mjs';
import { withConsumerPage, writeJobSummary } from '../../consumer.mjs';
import { COMPUTE_CASES } from '../cases.mjs';
import { IMAGE_CASES } from '../imageCases.mjs';
import { compareCases } from '../compare.mjs';
import { ORDERED_LANES, ORDERED_SIZES } from './workload.mjs';

const SWIFTSHADER_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

const ANSWERS = JSON.parse(readFileSync(new URL('../godot-compute-answers.json', import.meta.url), 'utf8'));

/** Every dispatch runs where its path says: on the workers, or as WebGL2 draws for an image case. */
function pathFailures(runs) {
  return runs.flatMap(({ name, paths, reasons, isGpu }) => {
    const imageSpec = IMAGE_CASES.find((spec) => spec.name === name);
    const expected = isGpu && imageSpec ? imageSpec.pathWithGpu : 'cpu workers';
    return paths.flatMap((path, index) =>
      path === expected ? [] : [`${name}: ran on ${path}, not ${expected}, as ${reasons[index]}`]
    );
  });
}

/** Each case on the workers, then each again with WebGL2 offered, both against Godot's answers. */
async function comparedRuns(page, runs) {
  const comparisons = [];
  for (const isGpu of [false, true]) {
    const run = async (spec) => {
      const result = await page.evaluate(
        ([caseSpec, gpu]) => globalThis.runComputeCase(caseSpec, gpu),
        [spec, isGpu]
      );
      runs.push({ name: spec.name, paths: result.paths, reasons: result.reasons, isGpu });
      return result;
    };
    const compared = await compareCases(COMPUTE_CASES, ANSWERS, run, caseHash);
    comparisons.push(...compared.map((comparison) => ({ ...comparison, isGpu })));
  }
  return comparisons;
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
  const { comparisons, ordered, live } = await withConsumerPage(
    {
      pageDir: join(import.meta.dirname, 'page'),
      module: 'computePage.js',
      harness: 'shaderCompute',
      // SwiftShader ships with Chromium, so the WebGL2 path runs on any host; lavapipe is not needed here.
      launch: () => chromium.launch({ args: SWIFTSHADER_ARGS }),
    },
    async (page) => {
      return {
        comparisons: await comparedRuns(page, runs),
        ordered: await orderedFailures(page),
        live: await page.evaluate(() => globalThis.runLiveScenarios()),
      };
    }
  );
  const mismatches = comparisons
    .filter((comparison) => !comparison.matches)
    .map(
      (comparison) =>
        `${comparison.name}${comparison.isGpu ? ' (WebGL2 offered)' : ''}: ${JSON.stringify(comparison.mismatch)}`
    );
  const failures = [...mismatches, ...pathFailures(runs), ...ordered, ...live];
  const gpuCount = runs.filter((run) => run.paths.includes('webgl2')).length;
  const line = `${comparisons.length - mismatches.length} of ${comparisons.length} compute runs match Godot ${ANSWERS.godot}: each case on the package's workers, then with WebGL2 offered (${gpuCount} ran as draws)`;
  console.log(`[shader-compute] ${line}`);
  writeJobSummary(`## Compute shaders against Godot\n\n${line}.\n`);
  for (const failure of failures) console.error(`[shader-compute] ${failure}`);
  process.exitCode = failures.length === 0 ? 0 : 1;
}

await main();
